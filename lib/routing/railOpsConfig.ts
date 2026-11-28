/**
 * CENTRAL RAIL OPERATIONS CONFIG: how long rail trips really take.
 *
 * Pure data, zero imports (lib/routing stays framework-free). The graph
 * builder calibrates each rail line's running time from `endToEndMin`, and
 * the engine adds, per rail boarding:
 *   - an expected platform wait of half the headway (peak headway when the
 *     plan is in rush-hour mode, off-peak otherwise),
 *   - a dwell time at every intermediate station passed,
 *   - an interchange buffer (stairs, footbridge, turnstiles, ticket queue)
 *     when the rail boarding follows another ride.
 *
 * Calibration: in-vehicle time terminal-to-terminal = running time + dwell
 * x intermediate stations = `endToEndMin`. Running time is split across
 * segments in proportion to their length.
 *
 * Sources gathered 2026-11-28 are commuter guides and news, NOT operator
 * timetables. Every value marked TODO(verify) should be checked against
 * DOTr-MRT3 / LRTA / LRMC before being quoted as fact. All app times are
 * labelled estimates.
 */

export type RailLineOps = {
  /** Published terminal-to-terminal in-vehicle time, minutes. */
  endToEndMin: number;
  /** Minutes between trains in the rush-hour peak. */
  headwayPeakMin: number;
  /** Minutes between trains off-peak. */
  headwayOffPeakMin: number;
};

export const RAIL_OPS_CONFIG = {
  version: '2026.11.28-1',

  /** Stop at each intermediate station (doors + boarding). Brief: 30-45 s. */
  dwellSec: 40,

  /**
   * Extra time to change trains on top of the walk between the two
   * stations (stairs, footbridges, turnstiles, buying a ticket).
   * TODO(verify): no published figure; 4 min is a conservative estimate for
   * Cubao (MRT-3/LRT-2), EDSA-Taft (LRT-1/MRT-3) and Doroteo Jose-Recto.
   */
  railInterchangeBufferMin: 4,

  /** Boarding buffer when changing onto a bus or jeepney (pre-existing value). */
  roadTransferBufferMin: 3,

  /**
   * Expected wait to board road modes. Without this, only rail paid a wait
   * and the planner pushed riders off the train for a bus that "arrives
   * instantly". No headway is published for the EDSA Carousel or Route 3,
   * and jeepneys leave when full. TODO(verify): rough field estimates.
   */
  roadWaitMin: { bus: 4, jeepney: 3 } as Record<string, number>,

  lines: {
    /**
     * MRT-3, North Avenue -> Taft Avenue: ~30 min end to end (Jon to the
     * World 2026 guide; Business Diary MRT-3 guide; trains.ph). One guide
     * says 35-45 min at peak, which the peak wait + rush multiplier cover.
     * Headway: "around five minutes", with a goal of two (Manila Bulletin,
     * 2026-01-02). TODO(verify): off-peak headway is not published.
     */
    'MRT-3': { endToEndMin: 30, headwayPeakMin: 5, headwayOffPeakMin: 8 },

    /**
     * LRT-1, Dr. Santos -> Fernando Poe Jr. (Cavite Extension included):
     * ~50-55 min end to end (Out of Town Blog LRT-1 station guide, 2025).
     * Headway 3-5 min at peak (Expressway.ph LRT-1 guide).
     * TODO(verify): LRMC timetable; off-peak headway is an estimate.
     */
    'LRT-1': { endToEndMin: 52, headwayPeakMin: 4, headwayOffPeakMin: 7 },

    /**
     * LRT-2, Recto -> Antipolo: ~40 min end to end, "LRTA times at about
     * 40 minutes" (Expressway.ph / Parkinganph LRT-2 guides, 2026).
     * Headway: 12-14 min in 2026 due to limited fleet (one 2026 guide citing
     * LRTA); older guides say 4-8 min. Using the 2026 figure.
     * TODO(verify): LRTA current headway.
     */
    'LRT-2': { endToEndMin: 40, headwayPeakMin: 12, headwayOffPeakMin: 14 },
  } as Record<string, RailLineOps>,
} as const;

export function railOps(lineName: string): RailLineOps | undefined {
  return RAIL_OPS_CONFIG.lines[lineName];
}

export const DWELL_MIN = RAIL_OPS_CONFIG.dwellSec / 60;

/** Expected platform wait: half the headway. */
export function expectedWaitMin(ops: RailLineOps, peak: boolean): number {
  return (peak ? ops.headwayPeakMin : ops.headwayOffPeakMin) / 2;
}
