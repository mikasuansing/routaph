/**
 * ParaPo multimodal routing engine — Phase A: time-dependent A*
 *
 * Pure module: no Next.js, Supabase, or Redis imports.
 * Takes a TransitGraph + PlanQuery, returns ranked Itinerary[].
 *
 * Multi-objective: runs three independent searches with different cost weights
 * to produce fastest, fewest-transfers, and cheapest itineraries.
 */

import { computeFare, findFareRule } from './fares';
import { DWELL_MIN, RAIL_OPS_CONFIG, expectedWaitMin, railOps } from './railOpsConfig';
import { floodSegmentKey, haversineKm, nearestStops, walkMinutes } from './utils';
import type {
  FloodHazard,
  GraphEdge,
  Itinerary,
  Leg,
  Line,
  Mode,
  Objective,
  PlanQuery,
  RideLeg,
  Stop,
  TransitGraph,
  WalkLeg,
} from './types';

// ---------------------------------------------------------------------------
// Cost weights per objective
// ---------------------------------------------------------------------------
type Weights = {
  timeFactor: number;       // multiplier on ride/walk time
  transferPenalty: number;  // extra minutes per transfer
  fareFactor: number;       // weight of fare in cost function
};

/** Cap on how many options the planner offers before it stops helping. */
const MAX_ITINERARIES = 4;

/**
 * An alternative may be slower than the best route — that's the point — but
 * past some margin it stops being a choice and becomes noise.
 *
 * The margin is deliberately generous. Metro Manila rail runs on its own
 * right-of-way while everything else sits in the same traffic, so a road
 * alternative is routinely two to three times slower than the train over
 * the same corridor. That is exactly the trade a commuter makes when the
 * queue at the turnstile is out the door, so cutting it off near 2x would
 * hide the honest answer on most rail trips.
 */
const ALT_MAX_DURATION_RATIO = 3;

const WEIGHTS: Record<Objective, Weights> = {
  fastest:          { timeFactor: 1,    transferPenalty: 5,  fareFactor: 0    },
  fewest_transfers: { timeFactor: 1,    transferPenalty: 30, fareFactor: 0    },
  cheapest:         { timeFactor: 0.3,  transferPenalty: 3,  fareFactor: 2    },
};

/**
 * Walking is never discounted. `cheapest` weights time at 0.3x so a slower
 * ride can win on fare, but applying that to walking made a 1.3 km walk
 * look nearly free and the planner offered it. Riders feel every minute on
 * foot (heat, rain, crossing EDSA), so walk minutes always count in full.
 */
function walkWeight(w: Weights): number {
  return Math.max(w.timeFactor, 1);
}

// ---------------------------------------------------------------------------
// Rush-hour congestion (time-dependent routing, §7.3)
// Road modes crawl in EDSA traffic; rail keeps its own right-of-way and only
// suffers platform/queue delay. Applied to ride times when the departure
// falls in Metro Manila rush windows (or when the caller forces `rush`).
// ---------------------------------------------------------------------------
const RUSH_MULT_ROAD = 1.6;
const RUSH_MULT_RAIL = 1.15;

export function isRushHour(d: Date): boolean {
  const manilaHour = (d.getUTCHours() + 8) % 24; // Asia/Manila is UTC+8, no DST
  return (manilaHour >= 7 && manilaHour < 9) || (manilaHour >= 17 && manilaHour < 19);
}

type RideMult = (mode: Mode) => number;

function rushRideMult(rush: boolean): RideMult {
  if (!rush) return () => 1;
  return (mode) => (mode === 'mrt' || mode === 'lrt' ? RUSH_MULT_RAIL : RUSH_MULT_ROAD);
}

// ---------------------------------------------------------------------------
// Flood-aware routing (docs/flood-data.md)
// While it's raining, a road segment crossing a flood hazard zone is costed
// as if it took this many times longer. That is a RANKING device, not a
// prediction: nobody publishes how long a flooded EDSA crawl actually takes,
// so displayed durations stay unpenalized and the leg is tagged instead.
// The penalty is added unweighted so it bites under every objective,
// including `cheapest`, where time only counts 0.3x.
// ---------------------------------------------------------------------------
const FLOOD_COST_MULT: Record<FloodHazard, number> = { 2: 2, 3: 3 };

type FloodLookup = (lineId: number, fromStopId: number, toStopId: number) => FloodHazard | undefined;

const NO_FLOOD: FloodLookup = () => undefined;

function floodLookup(segments: Map<string, FloodHazard>): FloodLookup {
  return (lineId, from, to) => segments.get(floodSegmentKey(lineId, from, to));
}

// ---------------------------------------------------------------------------
// Realistic rail time (railOpsConfig.ts): platform wait, station dwell and
// interchange buffers. Rail segment times themselves are calibrated in the
// graph builder. Peak headways apply whenever the plan is in rush mode.
// ---------------------------------------------------------------------------
function railOpsFor(mode: Mode, lineName: string) {
  return mode === 'mrt' || mode === 'lrt' ? railOps(lineName) : undefined;
}

/** Expected wait on boarding: half the headway for rail, a flat estimate for road. */
function boardingWaitMin(mode: Mode, lineName: string, peak: boolean): number {
  const ops = railOpsFor(mode, lineName);
  if (ops) return expectedWaitMin(ops, peak);
  return RAIL_OPS_CONFIG.roadWaitMin[mode] ?? 0;
}

/** Buffer for changing onto `mode` after another ride. */
function transferBufferMin(mode: Mode): number {
  return mode === 'mrt' || mode === 'lrt'
    ? RAIL_OPS_CONFIG.railInterchangeBufferMin
    : RAIL_OPS_CONFIG.roadTransferBufferMin;
}

// ---------------------------------------------------------------------------
// Priority queue (binary min-heap keyed on f = g + h)
// g = actual weighted cost; f = priority for the heap.
// ---------------------------------------------------------------------------
interface PQItem {
  stopId: number;
  currentLineId: number | null;
  f: number;           // priority = g + h (heap key)
  g: number;           // actual accumulated weighted cost
  actualTimeMin: number;
  actualFare: number;
  distOnLine: number;  // km ridden since boarding currentLineId (fare is per boarding)
  transfers: number;
  prev: PQItem | null;
  prevEdge: GraphEdge | null;
  prevLineId: number | null;
  /**
   * True once the egress walk from this stop to the actual destination has
   * been added to `g`. Only a finished item may end the search.
   */
  finished?: true;
}

class MinHeap {
  private h: PQItem[] = [];

  push(item: PQItem): void {
    this.h.push(item);
    this.up(this.h.length - 1);
  }

  pop(): PQItem | undefined {
    if (this.h.length === 0) return undefined;
    const top = this.h[0];
    const last = this.h.pop()!;
    if (this.h.length > 0) { this.h[0] = last; this.down(0); }
    return top;
  }

  get size(): number { return this.h.length; }

  private up(i: number): void {
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.h[p].f <= this.h[i].f) break;
      [this.h[p], this.h[i]] = [this.h[i], this.h[p]];
      i = p;
    }
  }

  private down(i: number): void {
    const n = this.h.length;
    while (true) {
      let s = i;
      const l = 2 * i + 1, r = l + 1;
      if (l < n && this.h[l].f < this.h[s].f) s = l;
      if (r < n && this.h[r].f < this.h[s].f) s = r;
      if (s === i) break;
      [this.h[s], this.h[i]] = [this.h[i], this.h[s]];
      i = s;
    }
  }
}

// ---------------------------------------------------------------------------
// A* search
// ---------------------------------------------------------------------------
function search(
  graph: TransitGraph,
  originStopId: number,
  /** Candidate alighting stops -> walking minutes from that stop to the destination. */
  destEgressMin: Map<number, number>,
  destLat: number,
  destLng: number,
  w: Weights,
  initialG = 0,
  excludeLineSet?: Set<number>,
  excludeModeSet?: Set<Mode>,
  rideMult: RideMult = () => 1,
  flood: FloodLookup = NO_FLOOD,
  peak = false,
): PQItem | null {
  const MAX_SPEED_KMH = 60;

  function heuristic(stopId: number): number {
    const node = graph.nodes.get(stopId);
    if (!node) return 0;
    const distKm = haversineKm(node.stop.lat, node.stop.lng, destLat, destLng);
    return (distKm / MAX_SPEED_KMH) * 60 * w.timeFactor;
  }

  const pq = new MinHeap();
  // visited key: stopId + lineId (state includes which line we're on)
  const visited = new Map<string, number>();

  pq.push({
    stopId: originStopId,
    currentLineId: null,
    f: initialG + heuristic(originStopId),
    g: initialG,
    actualTimeMin: 0,
    actualFare: 0,
    distOnLine: 0,
    transfers: 0,
    prev: null,
    prevEdge: null,
    prevLineId: null,
  });

  while (pq.size > 0) {
    const cur = pq.pop()!;

    // A finished item carries the full door-to-door cost, egress walk
    // included, so the first one popped is the true optimum.
    if (cur.finished) return cur;

    const stateKey = `${cur.stopId}:${cur.currentLineId ?? 'x'}`;

    if (visited.has(stateKey) && visited.get(stateKey)! <= cur.g) continue;
    visited.set(stateKey, cur.g);

    // Reaching a candidate stop does NOT end the search: the walk from it to
    // the real destination still has to be paid. Returning here used to let
    // MRT-3 Cubao -> Ayala stop one station early at Buendia and walk 0.88 km,
    // because Buendia is popped before Ayala and the walk was never costed.
    // Instead, queue a finished item priced with the egress walk and keep
    // searching; it wins only if nothing cheaper turns up first.
    // (prev !== null prevents terminating at the origin.)
    const egressMin = destEgressMin.get(cur.stopId);
    if (egressMin !== undefined && cur.prev !== null) {
      const g = cur.g + egressMin * walkWeight(w);
      pq.push({ ...cur, g, f: g, finished: true });
    }

    const node = graph.nodes.get(cur.stopId);
    if (!node) continue;

    for (const edge of node.edges) {
      if (edge.type === 'ride') {
        // Skip excluded lines or modes (F13 disruption reroute / F15 trip tracking)
        if (excludeLineSet?.has(edge.lineId)) continue;
        const lineMode = graph.lines.get(edge.lineId)?.line.mode;
        if (lineMode && excludeModeSet?.has(lineMode)) continue;

        const boarding = cur.currentLineId !== edge.lineId;
        const transferPenalty = boarding ? w.transferPenalty : 0;
        const transfers = boarding && cur.currentLineId !== null
          ? cur.transfers + 1
          : cur.transfers;

        const lineData = graph.lines.get(edge.lineId);
        const mode = lineData?.line.mode ?? 'bus';
        // Fare is charged PER BOARDING (§7.4): extending a ride only pays the
        // marginal fare of the extra distance, not another base fare. Charging
        // computeFare per edge made long single-line rides look absurdly
        // expensive and broke the `cheapest` objective.
        const distOnLine = boarding ? edge.distKm : cur.distOnLine + edge.distKm;
        const prevBoardingFare = boarding ? 0 : computeFare(mode, cur.distOnLine, edge.lineId, graph.fareRules);
        const fare = computeFare(mode, distOnLine, edge.lineId, graph.fareRules) - prevBoardingFare;
        const rideTime = edge.timeMin * rideMult(mode);
        const hazard = flood(edge.lineId, cur.stopId, edge.toStopId);
        const floodCost = hazard ? rideTime * (FLOOD_COST_MULT[hazard] - 1) : 0;

        // Wait for the train on boarding, dwell at each station passed
        // through, and a buffer when this boarding is a transfer.
        const ops = railOpsFor(mode, lineData?.line.name ?? '');
        const dwell = !boarding && ops ? DWELL_MIN : 0;
        const wait = boarding ? boardingWaitMin(mode, lineData?.line.name ?? '', peak) : 0;
        const buffer = boarding && cur.currentLineId !== null ? transferBufferMin(mode) : 0;
        const stepTime = rideTime + dwell + wait + buffer;

        const addedCost =
          stepTime * w.timeFactor +
          transferPenalty +
          fare * w.fareFactor +
          floodCost;

        const ng = cur.g + addedCost;
        const f = ng + heuristic(edge.toStopId);

        const nextKey = `${edge.toStopId}:${edge.lineId}`;
        if (visited.has(nextKey) && visited.get(nextKey)! <= ng) continue;

        pq.push({
          stopId: edge.toStopId,
          currentLineId: edge.lineId,
          f,
          g: ng,
          actualTimeMin: cur.actualTimeMin + stepTime,
          actualFare: cur.actualFare + fare,
          distOnLine,
          transfers,
          prev: cur,
          prevEdge: edge,
          prevLineId: cur.currentLineId,
        });
      } else {
        // transfer walk
        // Use -1 to distinguish "was on a vehicle, now walking" from null "at origin"
        // so the next boarding correctly increments the transfer counter
        const newLineId = cur.currentLineId !== null ? -1 : null;
        const addedCost = edge.timeMin * walkWeight(w);
        const ng = cur.g + addedCost;
        const f = ng + heuristic(edge.toStopId);

        const nextKey = `${edge.toStopId}:${newLineId ?? 'x'}`;
        if (visited.has(nextKey) && visited.get(nextKey)! <= ng) continue;

        pq.push({
          stopId: edge.toStopId,
          currentLineId: newLineId,
          f,
          g: ng,
          actualTimeMin: cur.actualTimeMin + edge.timeMin,
          actualFare: cur.actualFare,
          distOnLine: 0, // walking off ends the boarding
          transfers: cur.transfers,
          prev: cur,
          prevEdge: edge,
          prevLineId: cur.currentLineId,
        });
      }
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Path reconstruction → Itinerary
// ---------------------------------------------------------------------------
function reconstructItinerary(
  result: PQItem,
  graph: TransitGraph,
  originLat: number, originLng: number, originName: string,
  originStopId: number,
  destLat: number, destLng: number, destName: string,
  destStopId: number,
  objective: Objective,
  rideMult: RideMult = () => 1,
  flood: FloodLookup = NO_FLOOD,
  peak = false,
): Itinerary {
  // Collect path nodes bottom-up
  const chain: PQItem[] = [];
  let cur: PQItem | null = result;
  while (cur) { chain.push(cur); cur = cur.prev; }
  chain.reverse();

  const legs: Leg[] = [];

  // Access walk: origin → first stop
  const firstStop = graph.nodes.get(originStopId)!.stop;
  const accessDist = haversineKm(originLat, originLng, firstStop.lat, firstStop.lng);
  if (accessDist > 0.05) {
    legs.push({
      type: 'walk',
      fromName: originName,
      toName: firstStop.name,
      fromLat: originLat, fromLng: originLng,
      toLat: firstStop.lat, toLng: firstStop.lng,
      distKm: accessDist,
      durationMin: Math.round(walkMinutes(accessDist)),
    } satisfies WalkLeg);
  }

  // Ride/transfer legs
  let i = 1;
  while (i < chain.length) {
    const edge = chain[i].prevEdge;
    if (!edge) { i++; continue; }

    if (edge.type === 'ride') {
      const lineId = edge.lineId;
      const lineData = graph.lines.get(lineId)!;
      const line: Line = lineData.line;

      // Collect all consecutive ride nodes on the same line
      const rideStopIds: number[] = [chain[i - 1].stopId];
      let totalDist = 0;
      let totalTime = 0;
      let floodSegments = 0;
      let floodHazard: FloodHazard | undefined;

      while (i < chain.length && chain[i].prevEdge?.type === 'ride' &&
             (chain[i].prevEdge as { lineId: number }).lineId === lineId) {
        const e = chain[i].prevEdge as { distKm: number; timeMin: number };
        const hazard = flood(lineId, chain[i - 1].stopId, chain[i].stopId);
        if (hazard) {
          floodSegments++;
          if (!floodHazard || hazard > floodHazard) floodHazard = hazard;
        }
        rideStopIds.push(chain[i].stopId);
        totalDist += e.distKm;
        totalTime += e.timeMin * rideMult(line.mode); // congestion-adjusted
        i++;
      }
      // Fare is per boarding (one call for the whole leg, not per segment)
      const totalFare = computeFare(line.mode, totalDist, lineId, graph.fareRules);
      const fareRule = findFareRule(line.mode, lineId, graph.fareRules);

      const fromStop = graph.nodes.get(rideStopIds[0])!.stop;
      const toStop = graph.nodes.get(rideStopIds[rideStopIds.length - 1])!.stop;
      const stops = rideStopIds.map(id => graph.nodes.get(id)!.stop);

      // Rail: dwell at every intermediate station, plus the expected wait
      // for the train. A transfer onto any line adds its buffer.
      const ops = railOpsFor(line.mode, line.name);
      const dwellTotal = ops ? DWELL_MIN * Math.max(0, rideStopIds.length - 2) : 0;
      const waitMin = boardingWaitMin(line.mode, line.name, peak);
      const isTransfer = legs.some(l => l.type === 'ride');
      const bufferMin = isTransfer ? transferBufferMin(line.mode) : 0;

      legs.push({
        type: 'ride',
        mode: line.mode,
        line,
        from: fromStop,
        to: toStop,
        stops,
        distKm: Math.round(totalDist * 10) / 10,
        durationMin: Math.round(totalTime + dwellTotal),
        ...(waitMin > 0 ? { waitMin: Math.round(waitMin) } : {}),
        ...(bufferMin > 0 ? { transferBufferMin: bufferMin } : {}),
        fare: Math.round(totalFare * 100) / 100,
        ...(fareRule ? {
          fareRule: {
            baseFare:       Math.round(fareRule.baseFare * 100) / 100,
            perKmRate:      Math.round(fareRule.perKmRate * 100) / 100,
            flagDistanceKm: fareRule.flagDistanceKm ?? 4,
          },
        } : {}),
        ...(floodHazard ? { floodProne: { hazard: floodHazard, segments: floodSegments } } : {}),
      } satisfies RideLeg);
    } else {
      // transfer walk — shown inline only if long enough
      if (edge.timeMin > 1) {
        const fromStop = graph.nodes.get(chain[i - 1].stopId)!.stop;
        const toStop = graph.nodes.get(chain[i].stopId)!.stop;
        legs.push({
          type: 'walk',
          fromName: fromStop.name,
          toName: toStop.name,
          fromLat: fromStop.lat, fromLng: fromStop.lng,
          toLat: toStop.lat, toLng: toStop.lng,
          distKm: edge.distKm,
          durationMin: Math.round(edge.timeMin),
        } satisfies WalkLeg);
      }
      i++;
    }
  }

  // Egress walk: last stop → destination
  const lastStop = graph.nodes.get(destStopId)!.stop;
  const egressDist = haversineKm(lastStop.lat, lastStop.lng, destLat, destLng);
  if (egressDist > 0.05) {
    legs.push({
      type: 'walk',
      fromName: lastStop.name,
      toName: destName,
      fromLat: lastStop.lat, fromLng: lastStop.lng,
      toLat: destLat, toLng: destLng,
      distKm: egressDist,
      durationMin: Math.round(walkMinutes(egressDist)),
    } satisfies WalkLeg);
  }

  // Transfer walks can chain (stop -> stop -> stop). A rider walks that as
  // one stretch, so show it as one step instead of "walk | walk".
  for (let k = legs.length - 1; k > 0; k--) {
    const a = legs[k - 1], b = legs[k];
    if (a.type === 'walk' && b.type === 'walk') {
      legs.splice(k - 1, 2, {
        ...a,
        toName: b.toName, toLat: b.toLat, toLng: b.toLng,
        distKm: a.distKm + b.distKm,
        durationMin: a.durationMin + b.durationMin,
      } satisfies WalkLeg);
    }
  }

  const totalFare = legs.reduce((s, l) => s + (l.type === 'ride' ? l.fare : 0), 0);
  // Door to door: every leg's time, plus platform waits and transfer buffers.
  const totalDuration = legs.reduce(
    (s, l) => s + l.durationMin + (l.type === 'ride' ? (l.waitMin ?? 0) + (l.transferBufferMin ?? 0) : 0),
    0,
  );

  return {
    legs,
    totalDurationMin: Math.round(totalDuration),
    totalFare: Math.round(totalFare * 100) / 100,
    transfers: result.transfers,
    objective,
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
export function planRoute(graph: TransitGraph, query: PlanQuery): Itinerary[] {
  const { originLat, originLng, destLat, destLng } = query;

  // Trivially close — no transit routing needed
  if (haversineKm(originLat, originLng, destLat, destLng) < 0.05) return [];

  const excludeLineSet = query.excludeLines?.length
    ? new Set(query.excludeLines)
    : undefined;
  const excludeModeSet = query.excludeModes?.length
    ? new Set(query.excludeModes)
    : undefined;

  const objectives: Objective[] = query.preference
    ? [query.preference]
    : ['fastest', 'fewest_transfers', 'cheapest'];

  const allStops = [...graph.nodes.values()].map(n => n.stop);
  const originCandidates = nearestStops(originLat, originLng, allStops, 3, 2);
  const destCandidates   = nearestStops(destLat, destLng, allStops, 3, 2);

  if (originCandidates.length === 0 || destCandidates.length === 0) return [];

  const destEgressMin = new Map(destCandidates.map(c => [c.stop.id, walkMinutes(c.distKm)]));

  const results: Itinerary[] = [];
  const seen = new Set<string>(); // deduplicate by (first-stop, last-stop, line-sequence)

  // Time-dependent routing: congestion multiplier from explicit flag or departure hour
  const rush = query.rush ?? isRushHour(query.departAt ?? new Date());
  const rideMult = rushRideMult(rush);

  // Flood-aware only when asked AND the hazard data actually loaded, so a
  // plan never claims to have avoided floods it knew nothing about.
  const floodActive = !!query.floodAware && (graph.floodSegments?.size ?? 0) > 0;
  const flood = floodActive ? floodLookup(graph.floodSegments!) : NO_FLOOD;

  for (const obj of objectives) {
    const w = WEIGHTS[obj];
    let best: PQItem | null = null;
    let bestOriginStop: Stop | null = null;
    let bestDestStop: Stop | null = null;

    for (const { stop: oStop, distKm: accessDist } of originCandidates) {
      // Seed the search with the access-walk cost so farther origin stops
      // are correctly penalised relative to closer ones.
      const initialG = walkMinutes(accessDist) * walkWeight(w);
      const result = search(graph, oStop.id, destEgressMin, destLat, destLng, w, initialG, excludeLineSet, excludeModeSet, rideMult, flood, rush);
      if (!result) continue;

      if (!best || result.g < best.g) {
        best = result;
        bestOriginStop = oStop;
        // find which dest stop was reached
        bestDestStop = destCandidates.find(c => c.stop.id === result.stopId)?.stop
          ?? destCandidates[0].stop;
      }
    }

    if (!best || !bestOriginStop || !bestDestStop) continue;

    const itinerary = reconstructItinerary(
      best, graph,
      originLat, originLng, 'Origin',
      bestOriginStop.id,
      destLat, destLng, 'Destination',
      bestDestStop.id,
      obj,
      rideMult,
      flood,
      rush,
    );

    // Simple dedup key
    const dedupKey = itinerary.legs
      .filter(l => l.type === 'ride')
      .map(l => `${(l as RideLeg).line.id}:${(l as RideLeg).from.id}-${(l as RideLeg).to.id}`)
      .join('|');

    if (!seen.has(dedupKey)) {
      seen.add(dedupKey);
      results.push(itinerary);
    }
  }

  // ── Mode-diverse alternatives ─────────────────────────────────────────────
  // The three objectives often agree, collapsing to a single itinerary — and
  // then the planner looks like it thinks there is only one way to make the
  // trip. Metro Manila almost always has another: a bus down the same road
  // as the rail line, a jeepney where the train is queued out the door.
  // So re-run the search with each line the winner used taken away, and keep
  // whatever genuinely different route falls out.
  if (results.length > 0 && results.length < MAX_ITINERARIES) {
    const primaryLineIds = results[0].legs
      .filter((l): l is RideLeg => l.type === 'ride')
      .map(l => l.line.id);

    for (const lineId of primaryLineIds) {
      if (results.length >= MAX_ITINERARIES) break;

      // At peak, roads slow by RUSH_MULT_ROAD while rail slows by only
      // RUSH_MULT_RAIL, so an unchanged ratio would quietly disqualify road
      // alternatives during the commute — the exact hours a rider most wants
      // to know there is another way. Widening the cap by that same
      // disparity makes "is this a real alternative" mean the same thing at
      // 6pm as it does at 2pm.
      const altRatioCap = rush
        ? ALT_MAX_DURATION_RATIO * (RUSH_MULT_ROAD / RUSH_MULT_RAIL)
        : ALT_MAX_DURATION_RATIO;

      const without = new Set(excludeLineSet ?? []);
      without.add(lineId);

      const w = WEIGHTS.fastest;
      let best: PQItem | null = null;
      let bestOriginStop: Stop | null = null;
      let bestDestStop: Stop | null = null;

      for (const { stop: oStop, distKm: accessDist } of originCandidates) {
        const initialG = walkMinutes(accessDist) * walkWeight(w);
        const result = search(graph, oStop.id, destEgressMin, destLat, destLng, w, initialG, without, excludeModeSet, rideMult, flood, rush);
        if (!result) continue;
        if (!best || result.g < best.g) {
          best = result;
          bestOriginStop = oStop;
          bestDestStop = destCandidates.find(c => c.stop.id === result.stopId)?.stop
            ?? destCandidates[0].stop;
        }
      }

      if (!best || !bestOriginStop || !bestDestStop) continue;

      const alt = reconstructItinerary(
        best, graph,
        originLat, originLng, 'Origin',
        bestOriginStop.id,
        destLat, destLng, 'Destination',
        bestDestStop.id,
        'fastest',
        rideMult,
        flood,
        rush,
      );

      // A detour several times longer isn't a real choice, it's a warning.
      if (alt.totalDurationMin > results[0].totalDurationMin * altRatioCap) continue;

      const key = alt.legs
        .filter(l => l.type === 'ride')
        .map(l => `${(l as RideLeg).line.id}:${(l as RideLeg).from.id}-${(l as RideLeg).to.id}`)
        .join('|');
      if (key === '' || seen.has(key)) continue;

      seen.add(key);
      results.push({ ...alt, alternative: true });
    }
  }

  return floodActive ? results.map(r => ({ ...r, floodAware: true as const })) : results;
}
