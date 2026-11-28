/**
 * CENTRAL FARE CONFIG: every fare number the app uses outside the DB.
 *
 * Pure data, zero imports, so the routing engine, the graph loader and the
 * planner UI all read the same values. When LTFRB / DOTr / LRMC change a
 * fare, update this file, bump `version`, set `reviewedOn`, and redeploy.
 * That is the whole "update within a week" process.
 *
 * What lives where:
 *  - Per-route base fare + per-km rate: the `fares` DB table (one row per
 *    route per effective date; the loader picks the newest). The DB value
 *    wins for routes that have a row.
 *  - Everything else (mode fallbacks, rail ceilings, beep vs cash, student
 *    discounts, the Settings fare table): HERE.
 *
 * Every fare shown in the app is an ESTIMATE. Rail fares are published as
 * stepped matrices; the per-km rates below only approximate them.
 *
 * Sources are news coverage and fare guides, not the official circulars,
 * unless stated. Values marked TODO(verify) must be checked against an
 * official LTFRB / DOTr / LRTA / LRMC notice before being relied on.
 */

export const FARE_CONFIG = {
  version: '2026.11.28-1',
  reviewedOn: '2026-11-28',

  /**
   * Mode-level fallback rules, used only for a line with no DB `fares` row.
   * Road: LTFRB per-km with no ceiling (inventing one would be worse than
   * the overshoot). Road hike effective 2026-09-28 (Philstar, Top Gear, PNA).
   * Every bus is priced A/C and every jeepney traditional (see BASELINE 7.4).
   */
  modeDefaults: {
    jeepney: { baseFare: 14, perKmRate: 2.0, flagDistanceKm: 4 },
    bus:     { baseFare: 18, perKmRate: 2.98, flagDistanceKm: 5 },
    // Rail defaults describe the DOTr-discounted MRT-3 / LRT-2 matrices.
    mrt:     { baseFare: 6, perKmRate: 0.48, flagDistanceKm: 0, maxFare: 14 },
    lrt:     { baseFare: 8, perKmRate: 0.46, flagDistanceKm: 0, maxFare: 18 },
  },

  /**
   * Published single-journey ceilings, by line name. Rail matrices have a
   * maximum, so the per-km approximation is clamped to it.
   */
  /**
   * LRT-1 (LRMC) has its own DB fare row; this copy only feeds the Settings
   * table. Keep in step with the newest `fares` row for LRT-1.
   */
  lrt1Reference: { baseFare: 16.25, perKmRate: 1.47 },

  maxFareByLine: {
    'MRT-3': 14,          // P6-14 matrix after the 50% DOTr discount (2026-03-23)
    'LRT-2': 18,          // P8-18 matrix after the 50% DOTr discount (2026-03-23)
    'LRT-1': 52,          // beep P16-52 (lrmc.ph notice 2025-04-02; SJT is P20-55)
    'EDSA Carousel': 75.5, // Monumento-PITX ceiling, see migration 010. TODO(verify) after the 2026-09-28 road hike
  } as Record<string, number>,

  /**
   * General (non-student) discounts already baked into the DB fare rows.
   * DOTr 50% on MRT-3 and LRT-2 since 2026-03-23, "until further notice";
   * could be lifted without warning. LRT-1 (LRMC) is NOT covered.
   */
  generalDiscount: {
    rate: 0.5,
    lines: ['MRT-3', 'LRT-2'],
    since: '2026-03-23',
  },

  /** Beep (stored value) vs cash single-journey ticket (SJT). */
  beep: {
    /**
     * LRT-1 cash/SJT costs ~25% more than beep (beep P16-52 vs SJT P20-55,
     * lrmc.ph 2025-04-02). Flat approximation of a stepped matrix.
     */
    lrt1CashMultiplier: 1.25,

    /**
     * MRT-3 and LRT-2 sell single-journey tickets at the same discounted
     * price as beep: DOTr's 2026-03-20 announcement says the 50% applies to
     * SJTs, stored-value (beep) cards and cashless payments alike (Philstar
     * 2026-03-20). There is NO cash surcharge on these two lines.
     */
    sameCashPriceLines: ['MRT-3', 'LRT-2'],
  },

  /**
   * How fares are rounded for display. Fares are computed per km, so raw
   * values like P10.36 never appear on a real ticket.
   *  - Cash / single-journey tickets are sold in whole pesos: round UP.
   *  - Beep deductions follow each line's matrix steps. Discounted LRT-2
   *    beep fares include half pesos (P6.50, P16.50 in 2026 fare guides),
   *    MRT-3 (P6-14) and LRT-1 (P16-52) beep matrices are whole pesos.
   *    Rounded to the nearest step. TODO(verify) against the official
   *    LRTA / DOTr-MRT3 / LRMC matrices.
   */
  rounding: {
    sjtStepPesos: 1,
    beepStepByLine: { 'MRT-3': 1, 'LRT-1': 1, 'LRT-2': 0.5 } as Record<string, number>,
  },

  /**
   * Single-journey ticket ceilings, where the SJT matrix tops out below
   * what beep x multiplier would give. LRT-1 SJT max P55 (lrmc.ph
   * 2025-04-02); LRT-2 SJT max P18 (2026 fare guides; TODO(verify)).
   */
  sjtMaxByLine: { 'LRT-1': 55, 'LRT-2': 18, 'MRT-3': 14 } as Record<string, number>,

  /**
   * Student discounts. Never stacked: when more than one discount applies,
   * the rider is shown the LOWEST resulting fare (RA 11314 sec. 6: the
   * student discount can't be claimed on top of a higher discount).
   */
  student: {
    /**
     * Rail: DOTr raised the student discount on LRT-1, LRT-2 and MRT-3 from
     * 20% to 50% effective 2025-06-20, reported to run until 2028
     * (Philstar 2025-06-21; GMA News).
     * TODO(verify): 2025 reporting says it applies to single-journey
     * tickets bought at the counter with a school ID, NOT to beep cards.
     * Confirm this is still true, and confirm it doesn't stack with the
     * 2026 general 50% on MRT-3 / LRT-2 (we assume it doesn't).
     */
    railRate: 0.5,
    railLines: ['LRT-1', 'LRT-2', 'MRT-3'],
    railSince: '2025-06-20',
    railSjtOnly: true,
    /**
     * Road: RA 11314 (Student Fare Discount Act, 2019), 20% off regular
     * fares on jeepneys, buses and UV Express, including weekends and
     * holidays. LTFRB reiterated it in Nov 2025 (Manila Bulletin
     * 2025-11-19). The 20% rate is in the law itself.
     */
    roadRate: 0.2,
    roadModes: ['jeepney', 'bus'],
  },
} as const;

/** Rows for the "2026 fare rates" table in Settings, derived from the config. */
export function fareTableRows(): [string, string][] {
  const d = FARE_CONFIG.modeDefaults;
  return [
    ['MRT-3', `₱${d.mrt.baseFare} min · ₱${d.mrt.perKmRate.toFixed(2)}/km ½-price`],
    ['LRT-2', `₱${d.lrt.baseFare} min · ₱${d.lrt.perKmRate.toFixed(2)}/km ½-price`],
    ['LRT-1', `₱${FARE_CONFIG.lrt1Reference.baseFare} min · ₱${FARE_CONFIG.lrt1Reference.perKmRate.toFixed(2)}/km`],
    ['Bus', `₱${d.bus.baseFare} first ${d.bus.flagDistanceKm} km · ₱${d.bus.perKmRate.toFixed(2)}/km`],
    ['Jeepney', `₱${d.jeepney.baseFare} first ${d.jeepney.flagDistanceKm} km · ₱${d.jeepney.perKmRate.toFixed(2)}/km`],
  ];
}
