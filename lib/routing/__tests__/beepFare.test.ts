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

  it('MRT-3 sells single-journey tickets at the same discounted fare (no "cash discontinued" claim)', () => {
    const leg: FareLegLike = { mode: 'mrt', line: { name: 'MRT-3' }, fare: 10 };
    expect(beepAdjustedFare(leg, true)).toEqual({ displayFare: 10 });
    const cash = beepAdjustedFare(leg, false);
    expect(cash.displayFare).toBe(10);
    expect(cash.note).toMatch(/same discounted fare/i);
    expect(cash.note).not.toMatch(/discontinued|required/i);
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
    expect(r.displayFare).toBe(13); // 50% of the P25 SJT = P12.50, sold as P13
    expect(r.displayFare).toBeLessThan(20);
    expect(r.note).toMatch(/single-journey/);
    // Same student fare without beep: it's bought at the counter either way.
    expect(riderFare(leg, { hasBeep: false, isStudent: true }).displayFare).toBe(13);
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

describe('rounding: SJT whole pesos up, beep to the line matrix step', () => {
  const leg = (name: string, fare: number): FareLegLike =>
    ({ mode: name === 'MRT-3' ? 'mrt' : 'lrt', line: { name }, fare });
  const cash = { hasBeep: false, isStudent: false };
  const beep = { hasBeep: true, isStudent: false };

  it('cash/SJT fares round UP to the next whole peso on every line', () => {
    expect(riderFare(leg('MRT-3', 10.36), cash).displayFare).toBe(11);
    expect(riderFare(leg('LRT-2', 15.37), cash).displayFare).toBe(16);
    expect(riderFare(leg('LRT-1', 36.56), cash).displayFare).toBe(46); // 36.56 x 1.25 = 45.70
    expect(riderFare(leg('MRT-3', 12), cash).displayFare).toBe(12);     // already whole
  });

  it('beep: whole pesos on MRT-3 and LRT-1, half pesos on discounted LRT-2', () => {
    expect(riderFare(leg('MRT-3', 10.36), beep).displayFare).toBe(10);
    expect(riderFare(leg('LRT-1', 36.56), beep).displayFare).toBe(37);
    expect(riderFare(leg('LRT-2', 15.37), beep).displayFare).toBe(15.5);
  });

  it('LRT-1 SJT never exceeds the P55 matrix maximum', () => {
    expect(riderFare(leg('LRT-1', 52), cash).displayFare).toBe(55);
  });

  it('road fares are not rail-rounded', () => {
    const bus: FareLegLike = { mode: 'bus', line: { name: 'EDSA Carousel' }, fare: 25.05 };
    expect(riderFare(bus, cash).displayFare).toBe(25.05);
  });
});
