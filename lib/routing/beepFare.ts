/**
 * Rider-specific fare display: beep vs cash, and the student discount.
 * Pure, zero framework imports. Every number comes from ./fareConfig.ts.
 *
 * This does NOT change the engine's computed fare (lib/routing/fares.ts):
 * that fare is the regular beep/stored-value price, the baseline every DB
 * fare row and the DOTr matrices are quoted in. This module only adjusts
 * the DISPLAYED number for the rider's own situation:
 *
 * Beep vs cash
 * - LRT-1 (LRMC, not covered by the DOTr discount): cash/SJT costs ~25%
 *   more than beep. Flat approximation of a stepped matrix.
 * - MRT-3: single-journey tickets were discontinued in 2026, so beep is
 *   required. Cash shows a note, not a different number.
 * - LRT-2: the 2026 DOTr 50% applies to beep and cash alike.
 * - Bus, jeepney: no beep-specific pricing.
 *
 * Student (FARE_CONFIG.student)
 * Discounts are NEVER stacked. When several could apply, the rider is shown
 * the LOWEST resulting fare, with a note saying which one it is.
 * - LRT-1: 50% off the single-journey ticket (school ID at the counter).
 *   Beep isn't eligible, so the student SJT (0.5 x 1.25 x beep fare) beats
 *   paying full beep fare. Shown whether or not the rider has beep.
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

function nonStudentFare(leg: FareLegLike, hasBeep: boolean): BeepFareAdjustment {
  if (leg.line.name === 'LRT-1') {
    if (hasBeep) return { displayFare: leg.fare };
    return {
      displayFare: round2(leg.fare * FARE_CONFIG.beep.lrt1CashMultiplier),
      note: 'Cash/SJT ~20% more than Beep on LRT-1',
    };
  }
  if (leg.line.name === 'MRT-3' && !hasBeep) {
    return { displayFare: leg.fare, note: 'Cash tickets discontinued — Beep card required at MRT-3' };
  }
  if (leg.line.name === 'LRT-2' && !hasBeep) {
    return { displayFare: leg.fare, note: 'Same discounted fare on cash or Beep' };
  }
  return { displayFare: leg.fare };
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
    // LRT-1: the student discount is on the single-journey ticket.
    const sjt = leg.fare * FARE_CONFIG.beep.lrt1CashMultiplier;
    const studentFare = s.railSjtOnly ? sjt * (1 - s.railRate) : leg.fare * (1 - s.railRate);
    if (studentFare < regular.displayFare) {
      return {
        displayFare: round2(studentFare),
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
