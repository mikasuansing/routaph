/**
 * Rider-specific fare display: beep vs cash, and the student discount.
 * Pure, zero framework imports. Every number comes from ./fareConfig.ts.
 *
 * This does NOT change the engine's computed fare (lib/routing/fares.ts):
 * that fare is the per-km beep/stored-value estimate the router optimizes
 * on. This module turns it into what the rider would actually pay:
 *
 * Beep vs cash (single-journey ticket, SJT)
 * - MRT-3 and LRT-2: the 2026 DOTr 50% applies to SJTs, beep and cashless
 *   alike, so cash costs the same discounted fare (rounded up to whole
 *   pesos, because SJTs are sold in whole pesos).
 * - LRT-1 (LRMC, not covered by the DOTr discount): SJT costs ~25% more
 *   than beep, capped at the SJT matrix maximum.
 * - Beep amounts are rounded to the line's matrix step (whole pesos, or
 *   half pesos on discounted LRT-2).
 * - Bus, jeepney: paid in cash to the driver/conductor; no beep pricing.
 *
 * Student (FARE_CONFIG.student)
 * Discounts are NEVER stacked. When several could apply, the rider is shown
 * the LOWEST resulting fare, with a note saying which one it is.
 * - LRT-1: 50% off the single-journey ticket (school ID at the counter).
 *   Beep isn't eligible, so the student SJT beats paying full beep fare.
 *   Shown whether or not the rider has beep.
 * - MRT-3 / LRT-2: the student 50% and the general 50% are both "half the
 *   regular fare", so the student price equals what everyone already pays.
 * - Bus / jeepney: 20% off under RA 11314.
 */
import { FARE_CONFIG } from './fareConfig';

export type BeepFareAdjustment = {
  displayFare: number;
  note?: string;
};

export type RiderFarePrefs = { hasBeep: boolean; isStudent: boolean };

/** Minimal duck-typed leg shape shared with lastTrain.ts's LegLike. */
export type FareLegLike = { mode: string; line: { name: string }; fare: number };

const round2 = (n: number): number => Math.round(n * 100) / 100;

const RAIL_LINES = ['MRT-3', 'LRT-1', 'LRT-2'];
const isRail = (leg: FareLegLike): boolean => RAIL_LINES.includes(leg.line.name);

/** Beep deduction: the per-km estimate snapped to the line's matrix step. */
function beepPrice(leg: FareLegLike): number {
  const step = FARE_CONFIG.rounding.beepStepByLine[leg.line.name] ?? 0.01;
  return round2(Math.round(leg.fare / step) * step);
}

/** Single-journey ticket before any student discount, uncapped and unrounded. */
function sjtBase(leg: FareLegLike): number {
  const mult = leg.line.name === 'LRT-1' ? FARE_CONFIG.beep.lrt1CashMultiplier : 1;
  const max = FARE_CONFIG.sjtMaxByLine[leg.line.name];
  const raw = leg.fare * mult;
  return max !== undefined ? Math.min(raw, max) : raw;
}

/** Cash/SJT: sold in whole pesos, so always round UP. */
function ceilPesos(n: number): number {
  const step = FARE_CONFIG.rounding.sjtStepPesos;
  return Math.ceil(n / step - 1e-9) * step;
}

function nonStudentFare(leg: FareLegLike, hasBeep: boolean): BeepFareAdjustment {
  if (!isRail(leg)) return { displayFare: round2(leg.fare) };
  if (hasBeep) return { displayFare: beepPrice(leg) };
  const sjt = ceilPesos(sjtBase(leg));
  if (leg.line.name === 'LRT-1') {
    return { displayFare: sjt, note: 'Single-journey ticket: ~20% more than Beep on LRT-1' };
  }
  return { displayFare: sjt, note: 'Single-journey ticket: same discounted fare as Beep, in whole pesos' };
}

/** The fare this rider would actually pay on one ride leg, as an estimate. */
export function riderFare(leg: FareLegLike, prefs: RiderFarePrefs): BeepFareAdjustment {
  const regular = nonStudentFare(leg, prefs.hasBeep);
  if (!prefs.isStudent) return regular;

  const s = FARE_CONFIG.student;
  const line = leg.line.name;

  if ((s.railLines as readonly string[]).includes(line)) {
    if ((FARE_CONFIG.generalDiscount.lines as readonly string[]).includes(line)) {
      // Both discounts are 50% of the regular fare: no stacking, same price.
      return {
        displayFare: regular.displayFare,
        note: 'Student 50% equals the current 50% discount for everyone (not stacked)',
      };
    }
    // LRT-1: the student discount is on the single-journey ticket,
    // which is sold in whole pesos.
    const studentFare = s.railSjtOnly
      ? ceilPesos(sjtBase(leg) * (1 - s.railRate))
      : beepPrice({ ...leg, fare: leg.fare * (1 - s.railRate) });
    if (studentFare < regular.displayFare) {
      return {
        displayFare: studentFare,
        note: s.railSjtOnly
          ? 'Student 50% on a single-journey ticket: buy at the counter with your school ID'
          : 'Student 50%: show your school ID',
      };
    }
    return regular;
  }

  if ((s.roadModes as readonly string[]).includes(leg.mode)) {
    return {
      displayFare: round2(leg.fare * (1 - s.roadRate)),
      note: 'Student 20% (RA 11314): show your school ID',
    };
  }

  return regular;
}

/** Sums rider fares across ride legs; walk legs are always free. */
export function riderTotalFare(legs: FareLegLike[], prefs: RiderFarePrefs): number {
  return round2(legs.reduce((sum, leg) => sum + riderFare(leg, prefs).displayFare, 0));
}

/** Beep-only view (no student discount). Kept for existing callers. */
export function beepAdjustedFare(leg: FareLegLike, hasBeep: boolean): BeepFareAdjustment {
  return riderFare(leg, { hasBeep, isStudent: false });
}

/** Sums beep-adjusted fares across ride legs; walk legs are always free. */
export function beepAdjustedTotalFare(legs: FareLegLike[], hasBeep: boolean): number {
  return legs.reduce((sum, leg) => sum + beepAdjustedFare(leg, hasBeep).displayFare, 0);
}
