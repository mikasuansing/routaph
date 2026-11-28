/**
 * Regression tests for the common trips a rider (and the Dec 9 demo) will
 * try first. Each must end AT the requested station, with no walk the trip
 * doesn't need.
 *
 * Stops are referenced by id, not name, so station renames can't break
 * these. Ids mirror the live DB (see lib/routing/graph.ts seed).
 *
 * The original bug: MRT-3 Cubao -> Ayala got off at Buendia and walked
 * 0.88 km, because the search stopped at the first stop near the
 * destination without costing the walk from it.
 */
import { describe, expect, it } from 'vitest';
import { planRoute } from '../engine';
import { getGraph } from '../graph';
import type { Itinerary, Mode, Objective, RideLeg } from '../types';
import { RAIL_OPS_CONFIG } from '../railOpsConfig';

const STOP = {
  CUBAO_MRT3: 204,
  AYALA_MRT3: 210,
  TAFT_MRT3: 212,
  RECTO_LRT2: 301,
  CUBAO_LRT2: 302,
  KATIPUNAN_LRT2: 303,
  ANTIPOLO_LRT2: 306,
  MONUMENTO_LRT1: 418,
  BACLARAN_LRT1: 401,
  ORTIGAS_MRT3: 205,
  NORTH_AVE_MRT3: 201,
  EDSA_LRT1: 402,
  VITO_CRUZ_LRT1: 405,
  DR_SANTOS_LRT1: 441,
  FPJ_LRT1: 420,
  MONUMENTO_CAROUSEL: 1,
  PITX_CAROUSEL: 436,
} as const;

const LINE = { CAROUSEL: 1, MRT3: 3, LRT2: 4, LRT1: 5 } as const;

// A Wednesday at 11:00 Manila time: off-peak, well inside rail hours.
const DEPART = new Date('2026-12-09T03:00:00Z');

function plan(
  fromId: number,
  toId: number,
  opts: { excludeModes?: Mode[]; preference?: Objective } = {},
): Itinerary[] {
  const g = getGraph();
  const from = g.nodes.get(fromId)!.stop;
  const to = g.nodes.get(toId)!.stop;
  return planRoute(g, {
    originLat: from.lat, originLng: from.lng,
    destLat: to.lat, destLng: to.lng,
    departAt: DEPART, rush: false,
    ...opts,
  });
}

function rides(it: Itinerary): RideLeg[] {
  return it.legs.filter((l): l is RideLeg => l.type === 'ride');
}

function best(its: Itinerary[]): Itinerary {
  expect(its.length).toBeGreaterThan(0);
  return its[0];
}

/** One ride on `lineId`, from -> to, and not a single walking leg. */
function expectDirectRide(it: Itinerary, lineId: number, fromId: number, toId: number): void {
  expect(it.legs.filter(l => l.type === 'walk')).toEqual([]);
  const r = rides(it);
  expect(r).toHaveLength(1);
  expect(r[0].line.id).toBe(lineId);
  expect(r[0].from.id).toBe(fromId);
  expect(r[0].to.id).toBe(toId);
  expect(it.transfers).toBe(0);
}

describe('demo trips end at the requested station', () => {
  it('MRT-3 Cubao -> Ayala stays on the train to Ayala (was: Buendia + 0.88 km walk)', () => {
    const its = plan(STOP.CUBAO_MRT3, STOP.AYALA_MRT3);
    expectDirectRide(best(its), LINE.MRT3, STOP.CUBAO_MRT3, STOP.AYALA_MRT3);
    // No itinerary at all may alight at Buendia and walk on.
    for (const it of its) {
      for (const r of rides(it)) expect(r.to.id).not.toBe(209);
    }
  });

  it('MRT-3 Cubao -> Taft Avenue', () => {
    expectDirectRide(best(plan(STOP.CUBAO_MRT3, STOP.TAFT_MRT3)), LINE.MRT3, STOP.CUBAO_MRT3, STOP.TAFT_MRT3);
  });

  it('LRT-2 Recto -> Antipolo', () => {
    expectDirectRide(best(plan(STOP.RECTO_LRT2, STOP.ANTIPOLO_LRT2)), LINE.LRT2, STOP.RECTO_LRT2, STOP.ANTIPOLO_LRT2);
  });

  it('LRT-1 Monumento -> Baclaran', () => {
    expectDirectRide(best(plan(STOP.MONUMENTO_LRT1, STOP.BACLARAN_LRT1)), LINE.LRT1, STOP.MONUMENTO_LRT1, STOP.BACLARAN_LRT1);
  });

  it('MRT-3 -> LRT-2 interchange at Cubao (Ayala -> Katipunan, trains only)', () => {
    // Trains only: with LRT-2's 2026 headway the parallel Route 3 bus can
    // edge it out on this pair, which is a fair answer; this test is about
    // the interchange itself.
    const it = best(plan(STOP.AYALA_MRT3, STOP.KATIPUNAN_LRT2, { excludeModes: ['bus', 'jeepney'] }));
    const r = rides(it);
    expect(r.map(l => l.line.id)).toEqual([LINE.MRT3, LINE.LRT2]);
    expect(r[0].from.id).toBe(STOP.AYALA_MRT3);
    expect(r[0].to.id).toBe(STOP.CUBAO_MRT3);
    expect(r[1].from.id).toBe(STOP.CUBAO_LRT2);
    expect(r[1].to.id).toBe(STOP.KATIPUNAN_LRT2);
    // The only walk is the Cubao station-to-station transfer itself.
    const walks = it.legs.filter(l => l.type === 'walk');
    expect(walks).toHaveLength(1);
    expect(walks[0].distKm).toBeLessThan(0.5);
    expect(it.transfers).toBe(1);
    // Interchange buffer applies to the second boarding only.
    expect(r[0].transferBufferMin).toBeUndefined();
    expect(r[1].transferBufferMin).toBe(RAIL_OPS_CONFIG.railInterchangeBufferMin);
  });

  it('MRT-3 -> LRT-1 transfer at EDSA-Taft (Ortigas -> Vito Cruz)', () => {
    const it = best(plan(STOP.ORTIGAS_MRT3, STOP.VITO_CRUZ_LRT1));
    const r = rides(it);
    expect(r.map(l => l.line.id)).toEqual([LINE.MRT3, LINE.LRT1]);
    expect(r[0].to.id).toBe(STOP.TAFT_MRT3);
    expect(r[1].from.id).toBe(STOP.EDSA_LRT1);
    expect(r[1].to.id).toBe(STOP.VITO_CRUZ_LRT1);
    expect(it.legs.filter(l => l.type === 'walk')).toHaveLength(1);
  });

  it('EDSA Carousel Monumento -> PITX (bus only) rides to PITX', () => {
    const it = best(plan(STOP.MONUMENTO_CAROUSEL, STOP.PITX_CAROUSEL, { excludeModes: ['mrt', 'lrt'] }));
    expectDirectRide(it, LINE.CAROUSEL, STOP.MONUMENTO_CAROUSEL, STOP.PITX_CAROUSEL);
  });

  it('EDSA Carousel is offered as the no-transfer option on Monumento -> PITX', () => {
    const its = plan(STOP.MONUMENTO_CAROUSEL, STOP.PITX_CAROUSEL, { preference: 'fewest_transfers' });
    const it = best(its);
    expect(it.transfers).toBe(0);
    const last = rides(it).at(-1)!;
    // Ends at PITX itself or at the LRT-1 PITX station beside it - never
    // short of it with a long walk.
    const egress = it.legs.at(-1)!;
    expect(egress.type === 'walk' ? egress.distKm : 0).toBeLessThan(0.25);
    expect([STOP.PITX_CAROUSEL, 439]).toContain(last.to.id);
  });

  it('never alights early when the destination is a station on the same line', () => {
    // Every MRT-3 pair: a single ride, ending exactly at the destination.
    const mrt3 = getGraph().lines.get(LINE.MRT3)!.stops;
    for (const a of mrt3) {
      for (const b of mrt3) {
        if (a.id === b.id) continue;
        const it = best(plan(a.id, b.id));
        const r = rides(it);
        expect(r.at(-1)?.to.id, `${a.name} -> ${b.name}`).toBe(b.id);
      }
    }
  });
});

/**
 * Travel times must stay within ±20% of the published end-to-end figures
 * in railOpsConfig.ts (in-vehicle time, terminal to terminal), and every
 * rail boarding must carry the expected platform wait.
 */
describe('rail travel times are calibrated to published end-to-end times', () => {
  const within20 = (actual: number, target: number) => {
    expect(actual).toBeGreaterThanOrEqual(target * 0.8);
    expect(actual).toBeLessThanOrEqual(target * 1.2);
  };
  const cases: [string, number, number, number][] = [
    ['MRT-3', LINE.MRT3, STOP.NORTH_AVE_MRT3, STOP.TAFT_MRT3],
    ['LRT-1', LINE.LRT1, STOP.DR_SANTOS_LRT1, STOP.FPJ_LRT1],
    ['LRT-2', LINE.LRT2, STOP.RECTO_LRT2, STOP.ANTIPOLO_LRT2],
  ];

  for (const [name, lineId, from, to] of cases) {
    const ops = RAIL_OPS_CONFIG.lines[name];

    it(`${name} terminal to terminal ≈ ${ops.endToEndMin} min in the train, plus the off-peak wait`, () => {
      const it = best(plan(from, to, { excludeModes: ['bus', 'jeepney'] }));
      const r = rides(it);
      expect(r).toHaveLength(1);
      expect(r[0].line.id).toBe(lineId);
      within20(r[0].durationMin, ops.endToEndMin);
      expect(r[0].waitMin).toBe(Math.round(ops.headwayOffPeakMin / 2));
      within20(it.totalDurationMin, ops.endToEndMin + ops.headwayOffPeakMin / 2);
    });

    it(`${name} uses the peak headway in rush-hour mode`, () => {
      const g = getGraph();
      const a = g.nodes.get(from)!.stop, b = g.nodes.get(to)!.stop;
      const its = planRoute(g, {
        originLat: a.lat, originLng: a.lng, destLat: b.lat, destLng: b.lng,
        departAt: DEPART, rush: true, excludeModes: ['bus', 'jeepney'],
      });
      expect(rides(its[0])[0].waitMin).toBe(Math.round(ops.headwayPeakMin / 2));
    });
  }

  it('Cubao -> Ayala on MRT-3 is no longer an optimistic 12 minutes', () => {
    const it = best(plan(STOP.CUBAO_MRT3, STOP.AYALA_MRT3));
    // 7 of 12 MRT-3 segments, ~30 min end to end -> ~17-18 min in the train.
    within20(rides(it)[0].durationMin, 17.5);
    expect(it.totalDurationMin).toBeGreaterThan(17);
  });
});
