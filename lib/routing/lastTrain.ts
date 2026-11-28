/**
 * Last-train awareness: pure time math, zero framework imports.
 *
 * Config below holds the LAST DEPARTURE from each terminal, per line and
 * direction, in Asia/Manila time. The last train at an intermediate station
 * is estimated as terminal departure + (stations from terminal x a
 * deliberately LOW minutes-per-station figure). Erring low means we may
 * warn a few minutes early, never tell a rider "you'll make it" when they
 * won't. Every time shown to riders says "around".
 *
 * Sources (gathered 2026-11-28, fare/schedule guides and news, NOT the
 * operators' own notices; see TODOs):
 * - MRT-3: last trip from North Avenue 10:30 PM weekdays, 9:30 PM weekends
 *   (ProjectLIGTAS, Escape Manila, Jon to the World, 2026 guides).
 * - LRT-1: effective 2026-10-15, last train from Dr. Santos 10:30 PM
 *   weekdays / 9:30 PM weekends, from Fernando Poe Jr. 10:45 PM / 9:45 PM
 *   (Netspeed Software, citing LRMC).
 * - LRT-2: last trip from Antipolo 9:00 PM, from Recto 9:30 PM, every day
 *   including weekends (Netspeed Software citing LRTA; Escape Manila).
 */

export type DayTimes = { weekdayMin: number; weekendMin: number };

export type RailLineSchedule = {
  /** Station stop ids in line order (must match the DB / seed sequence). */
  stopIds: readonly number[];
  /** Low-side estimate of minutes between consecutive stations. */
  minPerStation: number;
  /** Trains running in increasing stopIds order (departing stopIds[0]). */
  forward: { terminal: string } & DayTimes;
  /** Trains running in decreasing stopIds order (departing the last id). */
  backward: { terminal: string } & DayTimes;
};

const hm = (h: number, m: number): number => h * 60 + m;

export const RAIL_LAST_TRAINS: Record<string, RailLineSchedule> = {
  'MRT-3': {
    stopIds: [201, 202, 203, 204, 213, 205, 206, 207, 208, 209, 210, 211, 212],
    minPerStation: 2,
    // North Avenue -> Taft Avenue
    forward: { terminal: 'North Avenue', weekdayMin: hm(22, 30), weekendMin: hm(21, 30) }, // TODO(verify): confirm with DOTr MRT-3 advisory
    // Taft Avenue -> North Avenue. One guide lists 11:09 PM weekdays from
    // Taft; most say 10:30 PM. Using the earlier figure until confirmed.
    backward: { terminal: 'Taft Avenue', weekdayMin: hm(22, 30), weekendMin: hm(21, 30) }, // TODO(verify): 10:30 PM vs 11:09 PM
  },
  'LRT-1': {
    stopIds: [441, 440, 439, 438, 437, 401, 402, 403, 404, 405, 406, 407, 408, 409, 410, 411, 412, 413, 414, 415, 416, 417, 418, 419, 420],
    minPerStation: 2,
    // Dr. Santos -> Fernando Poe Jr.
    forward: { terminal: 'Dr. Santos', weekdayMin: hm(22, 30), weekendMin: hm(21, 30) }, // TODO(verify): LRMC notice effective 2026-10-15
    // Fernando Poe Jr. -> Dr. Santos
    backward: { terminal: 'Fernando Poe Jr.', weekdayMin: hm(22, 45), weekendMin: hm(21, 45) }, // TODO(verify): LRMC notice effective 2026-10-15
  },
  'LRT-2': {
    stopIds: [301, 307, 308, 309, 310, 311, 312, 302, 313, 303, 304, 305, 306],
    minPerStation: 2,
    // Recto -> Antipolo (same every day)
    forward: { terminal: 'Recto', weekdayMin: hm(21, 30), weekendMin: hm(21, 30) }, // TODO(verify): LRTA train operating schedule
    // Antipolo -> Recto (same every day)
    backward: { terminal: 'Antipolo', weekdayMin: hm(21, 0), weekendMin: hm(21, 0) }, // TODO(verify): LRTA train operating schedule
  },
};

/** Warn when boarding falls within this many minutes of the last train. */
export const FINAL_CALL_MIN = 30;

/**
 * Before this Manila time the overnight shutdown is still on: a trip
 * starting at 1 AM can't ride tonight's last train or the first one yet.
 */
const SERVICE_DAY_START_MIN = hm(4, 0);

const MANILA_OFFSET_MS = 8 * 60 * 60_000; // UTC+8, no DST

/** Minutes past midnight and weekend flag, in Asia/Manila. */
function manilaClock(at: Date): { minOfDay: number; weekend: boolean } {
  const m = new Date(at.getTime() + MANILA_OFFSET_MS);
  const day = m.getUTCDay();
  return { minOfDay: m.getUTCHours() * 60 + m.getUTCMinutes(), weekend: day === 0 || day === 6 };
}

export type LastTrainStatus = 'ok' | 'final_call' | 'closed';

export type LastTrainCheck = {
  legIndex: number;
  status: LastTrainStatus;
  lineName: string;
  /** Station the rider boards at, e.g. "Cubao (MRT)". */
  stationName: string;
  boardsAt: Date;
  /** Estimated last departure from the boarding station. */
  closesAt: Date;
};

type StopRef = { id: number; name: string };

/** Minimal duck-typed leg shape: works with any Itinerary.legs (server or client copies). */
export type LegLike =
  | { type: 'walk'; durationMin: number }
  | { type: 'ride'; mode: string; line: { name: string }; durationMin: number; from?: StopRef; to?: StopRef; waitMin?: number; transferBufferMin?: number };

/**
 * Last departure (minutes past Manila midnight) from the rider's boarding
 * station, in their direction of travel. Falls back to the EARLIER of the
 * two terminal times when direction can't be told (unknown stop ids).
 */
export function lastDepartureMin(
  schedule: RailLineSchedule,
  fromId: number | undefined,
  toId: number | undefined,
  weekend: boolean,
): number {
  const pick = (d: DayTimes): number => (weekend ? d.weekendMin : d.weekdayMin);
  const i = fromId === undefined ? -1 : schedule.stopIds.indexOf(fromId);
  const j = toId === undefined ? -1 : schedule.stopIds.indexOf(toId);
  if (i < 0 || j < 0 || i === j) {
    return Math.min(pick(schedule.forward), pick(schedule.backward));
  }
  if (j > i) return pick(schedule.forward) + i * schedule.minPerStation;
  return pick(schedule.backward) + (schedule.stopIds.length - 1 - i) * schedule.minPerStation;
}

/**
 * Checks every rail (mrt/lrt) leg in an itinerary against that line's last
 * train, given a departure time `now`. Returns one entry per rail leg that
 * is a final call or already closed; legs safely inside service hours are
 * omitted.
 */
export function checkLastTrain(legs: LegLike[], now: Date = new Date()): LastTrainCheck[] {
  const warnings: LastTrainCheck[] = [];
  let elapsedMin = 0;

  for (let legIndex = 0; legIndex < legs.length; legIndex++) {
    const leg = legs[legIndex];
    // Changing lines takes time before you reach the next platform.
    if (leg.type === 'ride') elapsedMin += leg.transferBufferMin ?? 0;
    if (leg.type === 'ride' && (leg.mode === 'mrt' || leg.mode === 'lrt')) {
      const schedule = RAIL_LAST_TRAINS[leg.line.name];
      if (schedule) {
        const boardsAt = new Date(now.getTime() + elapsedMin * 60_000);
        const { minOfDay, weekend } = manilaClock(boardsAt);
        const lastMin = lastDepartureMin(schedule, leg.from?.id, leg.to?.id, weekend);
        const closesAt = new Date(boardsAt.getTime() + (lastMin - minOfDay) * 60_000);

        const minutesToClose = lastMin - minOfDay;
        let status: LastTrainStatus = 'ok';
        if (minOfDay < SERVICE_DAY_START_MIN || minutesToClose <= 0) status = 'closed';
        else if (minutesToClose <= FINAL_CALL_MIN) status = 'final_call';

        if (status !== 'ok') {
          warnings.push({
            legIndex, status,
            lineName: leg.line.name,
            stationName: leg.from?.name ?? leg.line.name,
            boardsAt, closesAt,
          });
        }
      }
    }
    elapsedMin += leg.durationMin + (leg.type === 'ride' ? leg.waitMin ?? 0 : 0);
  }

  return warnings;
}

/** Worst first: a closed line always outranks a final call. */
export function worstLastTrainCheck(checks: LastTrainCheck[]): LastTrainCheck | null {
  if (checks.length === 0) return null;
  return checks.find(c => c.status === 'closed') ?? checks[0];
}

/** True when some rail leg of the trip can't be ridden before its last train. */
export function missesLastTrain(legs: LegLike[], now: Date = new Date()): boolean {
  return checkLastTrain(legs, now).some(c => c.status === 'closed');
}

/** "10:30 PM", always in Manila time regardless of the device's zone. */
export function formatClockTime(d: Date): string {
  return d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
}

/** Rider-facing sentence, e.g. "Last MRT-3 train from Cubao (MRT) leaves around 10:38 PM". */
export function lastTrainMessage(c: LastTrainCheck): string {
  const time = formatClockTime(c.closesAt);
  return c.status === 'closed'
    ? `Misses the last train: the last ${c.lineName} train from ${c.stationName} leaves around ${time}`
    : `Last ${c.lineName} train from ${c.stationName} leaves around ${time}`;
}
