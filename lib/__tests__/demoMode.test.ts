import { describe, expect, it } from 'vitest';
import { isManilaRush, parseDemoAt, parseRain, readDemoParams } from '../demoMode';

// 2026-12-09 13:00 Manila = 05:00 UTC
const REAL = Date.UTC(2026, 11, 9, 5, 0);
const manilaHM = (ms: number) => {
  const d = new Date(ms + 8 * 3600_000);
  return `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};

describe('parseDemoAt', () => {
  it('moves the clock to the given Manila time today', () => {
    expect(manilaHM(REAL + parseDemoAt('22:15', REAL)!)).toBe('22:15');
    expect(manilaHM(REAL + parseDemoAt('2215', REAL)!)).toBe('22:15');
    expect(manilaHM(REAL + parseDemoAt('10:15pm', REAL)!)).toBe('22:15');
    expect(manilaHM(REAL + parseDemoAt('7:05am', REAL)!)).toBe('7:05');
  });
  it('real time for now / empty / garbage', () => {
    expect(parseDemoAt('now', REAL)).toBeNull();
    expect(parseDemoAt(null, REAL)).toBeNull();
    expect(parseDemoAt('25:00', REAL)).toBeNull();
    expect(parseDemoAt('evening', REAL)).toBeNull();
  });
});

describe('readDemoParams', () => {
  it('carries only the overrides to the next page', () => {
    const p = readDemoParams('?at=22:15&rain=on&from=Cubao%20(MRT-3)&to=Ayala%20(MRT-3)', REAL);
    expect(p.offsetMs).not.toBeNull();
    expect(p.rain).toBe('on');
    expect(p.from).toBe('Cubao (MRT-3)');
    expect(p.to).toBe('Ayala (MRT-3)');
    expect(p.carry).toBe('?at=22%3A15&rain=on');
  });
  it('no params, no overrides', () => {
    expect(readDemoParams('', REAL)).toEqual({ offsetMs: null, rain: null, from: null, to: null, carry: '' });
  });
  it('parseRain accepts on/off only', () => {
    expect(parseRain('ON')).toBe('on');
    expect(parseRain('off')).toBe('off');
    expect(parseRain('maybe')).toBeNull();
  });
});

describe('isManilaRush', () => {
  it('uses Manila hours, 7-9 AM and 5-7 PM', () => {
    expect(isManilaRush(Date.UTC(2026, 11, 9, 0, 30))).toBe(true);   // 8:30 AM
    expect(isManilaRush(Date.UTC(2026, 11, 9, 14, 15))).toBe(false); // 10:15 PM
    expect(isManilaRush(Date.UTC(2026, 11, 9, 9, 30))).toBe(true);   // 5:30 PM
  });
});
