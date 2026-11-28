import { describe, it, expect } from 'vitest';
import {
  checkLastTrain, formatClockTime, lastDepartureMin, lastTrainMessage, missesLastTrain,
  RAIL_LAST_TRAINS, type LegLike,
} from '../lastTrain';
import { getGraph } from '../graph';

/** A Manila wall-clock time (UTC+8) as a Date, independent of the test machine's zone. */
function manila(y: number, mo: number, d: number, h: number, mi: number): Date {
  return new Date(Date.UTC(y, mo - 1, d, h - 8, mi));
}
// Wednesday 2026-12-09 (demo day) and Saturday 2026-12-12.
const wed = (h: number, m: number) => manila(2026, 12, 9, h, m);
const sat = (h: number, m: number) => manila(2026, 12, 12, h, m);

const CUBAO_MRT = { id: 204, name: 'Cubao (MRT)' };
const AYALA_MRT = { id: 210, name: 'Ayala (MRT)' };
const NORTH_AVE = { id: 201, name: 'North Avenue' };

function mrt(from = CUBAO_MRT, to = AYALA_MRT, durationMin = 12): LegLike {
  return { type: 'ride', mode: 'mrt', line: { name: 'MRT-3' }, from, to, durationMin };
}

describe('lastDepartureMin', () => {
  const s = RAIL_LAST_TRAINS['MRT-3'];
  it('adds travel time from the terminal in the direction of travel', () => {
    // Southbound from North Ave (index 0) leaves at 22:30; Cubao is index 3.
    expect(lastDepartureMin(s, 204, 210, false)).toBe(22 * 60 + 30 + 3 * s.minPerStation);
    expect(lastDepartureMin(s, 201, 210, false)).toBe(22 * 60 + 30);
  });
  it('uses the other terminal for the opposite direction', () => {
    // Northbound from Cubao: Taft is index 12, Cubao index 3 -> 9 stations out.
    expect(lastDepartureMin(s, 204, 201, false)).toBe(22 * 60 + 30 + 9 * s.minPerStation);
  });
  it('falls back to the earlier terminal time when direction is unknown', () => {
    const l1 = RAIL_LAST_TRAINS['LRT-1'];
    expect(lastDepartureMin(l1, undefined, undefined, false)).toBe(22 * 60 + 30);
  });
  it('uses weekend times on weekends', () => {
    expect(lastDepartureMin(s, 201, 210, true)).toBe(21 * 60 + 30);
  });
});

describe('checkLastTrain', () => {
  it('returns no warning well before closing', () => {
    expect(checkLastTrain([mrt()], wed(14, 0))).toEqual([]);
  });

  it('warns within 30 minutes of the last train, naming the boarding station', () => {
    // Last southbound from Cubao ~22:36; boarding at 22:10 is 26 min before.
    const [w] = checkLastTrain([mrt()], wed(22, 10));
    expect(w.status).toBe('final_call');
    expect(w.stationName).toBe('Cubao (MRT)');
    expect(lastTrainMessage(w)).toBe(`Last MRT-3 train from Cubao (MRT) leaves around ${formatClockTime(w.closesAt)}`);
    expect(formatClockTime(w.closesAt)).toMatch(/10:36/);
  });

  it('does not warn 31+ minutes before', () => {
    expect(checkLastTrain([mrt()], wed(22, 0))).toEqual([]);
  });

  it('flags closed once boarding is after the last train', () => {
    const [w] = checkLastTrain([mrt()], wed(22, 40));
    expect(w.status).toBe('closed');
    expect(missesLastTrain([mrt()], wed(22, 40))).toBe(true);
    expect(lastTrainMessage(w)).toMatch(/^Misses the last train/);
  });

  it('treats the small hours as closed (no service before 4 AM)', () => {
    expect(checkLastTrain([mrt()], manila(2026, 12, 10, 1, 0))[0].status).toBe('closed');
  });

  it('checks a later leg using cumulative elapsed time', () => {
    const legs: LegLike[] = [
      mrt(AYALA_MRT, CUBAO_MRT, 20),
      { type: 'walk', durationMin: 6 },
      // Board LRT-2 at Cubao eastbound 26 min after 21:00 -> 21:26.
      // Last eastbound from Recto 21:30 + 7 stations x 2 = 21:44 -> final call.
      { type: 'ride', mode: 'lrt', line: { name: 'LRT-2' }, from: { id: 302, name: 'Cubao (LRT-2)' }, to: { id: 303, name: 'Katipunan (LRT-2)' }, durationMin: 4 },
    ];
    const result = checkLastTrain(legs, wed(21, 0));
    expect(result.map(r => r.lineName)).toEqual(['LRT-2']);
    expect(result[0].legIndex).toBe(2);
    expect(result[0].status).toBe('final_call');
  });

  it('ignores non-rail legs (bus, jeepney, walk)', () => {
    const legs: LegLike[] = [
      { type: 'ride', mode: 'bus', line: { name: 'EDSA Carousel' }, durationMin: 40 },
      { type: 'ride', mode: 'jeepney', line: { name: 'Katipunan Jeepney' }, durationMin: 40 },
    ];
    expect(checkLastTrain(legs, wed(23, 0))).toEqual([]);
  });

  it('uses the earlier weekend time on Saturday', () => {
    // 21:45 Saturday: past the ~21:36 weekend last train from Cubao.
    expect(checkLastTrain([mrt()], sat(21, 45))[0].status).toBe('closed');
    // Same clock time on a weekday is a final call, not closed.
    expect(checkLastTrain([mrt()], wed(21, 45))).toEqual([]);
  });

  it('starting at the terminal uses the terminal time exactly', () => {
    const [w] = checkLastTrain([mrt(NORTH_AVE, AYALA_MRT)], wed(22, 20));
    expect(formatClockTime(w.closesAt)).toMatch(/10:30/);
  });
});

describe('rail schedule config matches the network', () => {
  it('stop order per line equals the seed / DB route sequence', () => {
    const g = getGraph();
    const byName = new Map([...g.lines.values()].map(l => [l.line.name, l.stops.map(s => s.id)]));
    for (const [line, sched] of Object.entries(RAIL_LAST_TRAINS)) {
      expect(byName.get(line), line).toEqual([...sched.stopIds]);
    }
  });
});
