import { describe, it, expect } from 'vitest';
import { beepAdjustedFare, beepAdjustedTotalFare, riderFare, riderTotalFare, type FareLegLike } from '../beepFare';

describe('beepAdjustedFare', () => {
  it('LRT-1 costs more on cash than beep, with a note', () => {
    const leg: FareLegLike = { mode: 'lrt', line: { name: 'LRT-1' }, fare: 20 };
    expect(beepAdjustedFare(leg, true)).toEqual({ displayFare: 20 });
    const cash = beepAdjustedFare(leg, false);
    expect(cash.displayFare).toBeCloseTo(25, 2);
    expect(cash.note).toMatch(/20%/);
  });

  it('MRT-3 fare is unchanged but flags that cash is not accepted', () => {
    const leg: FareLegLike = { mode: 'mrt', line: { name: 'MRT-3' }, fare: 10 };
    expect(beepAdjustedFare(leg, true)).toEqual({ displayFare: 10 });
    const cash = beepAdjustedFare(leg, false);
    expect(cash.displayFare).toBe(10);
    expect(cash.note).toMatch(/discontinued/i);
  });

  it('LRT-2 fare is identical either way (discount applies to both)', () => {
    const leg: FareLegLike = { mode: 'lrt', line: { name: 'LRT-2' }, fare: 12 };
    expect(beepAdjustedFare(leg, true)).toEqual({ displayFare: 12 });
    expect(beepAdjustedFare(leg, false).displayFare).toBe(12);
  });

  it('bus and jeepney are unaffected by the toggle', () => {
    const bus: FareLegLike = { mode: 'bus', line: { name: 'EDSA Carousel' }, fare: 18 };
    const jeep: FareLegLike = { mode: 'jeepney', line: { name: 'Katipunan Jeepney' }, fare: 14 };
    expect(beepAdjustedFare(bus, false).displayFare).toBe(18);
    expect(beepAdjustedFare(jeep, false).displayFare).toBe(14);
  });
});

describe('beepAdjustedTotalFare', () => {
  it('sums adjusted fares across a mixed-mode itinerary', () => {
    const legs: FareLegLike[] = [
      { mode: 'lrt', line: { name: 'LRT-1' }, fare: 20 },
      { mode: 'bus', line: { name: 'EDSA Carousel' }, fare: 18 },
    ];
    expect(beepAdjustedTotalFare(legs, true)).toBeCloseTo(38, 2);
    expect(beepAdjustedTotalFare(legs, false)).toBeCloseTo(25 + 18, 2);
  });
});

describe('riderFare: student discount (never stacked, lowest fare wins)', () => {
  const student = { hasBeep: true, isStudent: true };

  it('MRT-3 and LRT-2: student 50% does not stack with the general 50%', () => {
    for (const name of ['MRT-3', 'LRT-2']) {
      const leg: FareLegLike = { mode: name === 'MRT-3' ? 'mrt' : 'lrt', line: { name }, fare: 12 };
      const r = riderFare(leg, student);
      expect(r.displayFare).toBe(12);
      expect(r.note).toMatch(/not stacked/);
    }
  });

  it('LRT-1: student pays 50% of the single-journey fare, lower than full beep fare', () => {
    const leg: FareLegLike = { mode: 'lrt', line: { name: 'LRT-1' }, fare: 20 };
    const r = riderFare(leg, student);
    expect(r.displayFare).toBeCloseTo(20 * 1.25 * 0.5, 2); // 12.50
    expect(r.displayFare).toBeLessThan(20);
    expect(r.note).toMatch(/single-journey/);
    // Same student fare without beep: it's bought at the counter either way.
    expect(riderFare(leg, { hasBeep: false, isStudent: true }).displayFare).toBeCloseTo(12.5, 2);
  });

  it('bus and jeepney: 20% off under RA 11314', () => {
    const bus: FareLegLike = { mode: 'bus', line: { name: 'EDSA Carousel' }, fare: 30 };
    const jeep: FareLegLike = { mode: 'jeepney', line: { name: 'Katipunan Jeepney' }, fare: 14 };
    expect(riderFare(bus, student).displayFare).toBeCloseTo(24, 2);
    expect(riderFare(jeep, student).displayFare).toBeCloseTo(11.2, 2);
    expect(riderFare(jeep, student).note).toMatch(/RA 11314/);
  });

  it('student off leaves fares exactly as the beep toggle had them', () => {
    const leg: FareLegLike = { mode: 'lrt', line: { name: 'LRT-1' }, fare: 20 };
    expect(riderFare(leg, { hasBeep: false, isStudent: false })).toEqual(beepAdjustedFare(leg, false));
  });

  it('riderTotalFare sums per leg', () => {
    const legs: FareLegLike[] = [
      { mode: 'mrt', line: { name: 'MRT-3' }, fare: 10 },
      { mode: 'bus', line: { name: 'EDSA Carousel' }, fare: 20 },
    ];
    expect(riderTotalFare(legs, student)).toBeCloseTo(10 + 16, 2);
  });
});
