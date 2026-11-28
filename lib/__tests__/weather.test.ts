import { describe, it, expect } from 'vitest';
import { interpretForecast, type OpenMeteoForecast } from '../weather';

const TIMES = ['2026-11-28T13:00', '2026-11-28T14:00', '2026-11-28T15:00', '2026-11-28T16:00', '2026-11-28T17:00', '2026-11-28T18:00'];

function forecast(overrides: Partial<OpenMeteoForecast> = {}): OpenMeteoForecast {
  return {
    current: { precipitation: 0, rain: 0 },
    hourly: { time: TIMES, precipitation_probability: [10, 20, 15, 10, 5, 5], rain: [0, 0, 0, 0, 0, 0] },
    ...overrides,
  };
}
const hourly = (precipitation_probability: number[], rain: number[]) =>
  ({ time: TIMES, precipitation_probability, rain });

describe('interpretForecast', () => {
  it('a dry forecast raises no advisory and no flood-aware routing', () => {
    const r = interpretForecast(forecast());
    expect(r.level).toBe('none');
    expect(r.floodAware).toBe(false);
    expect(r.heavyRainExpected).toBe(false);
    expect(r.message).toBe('No rain expected');
  });

  it('real 2026-11-28 forecast: 100% chance of 0.6 mm/h is LIGHT rain, not "heavy"', () => {
    const r = interpretForecast(forecast({
      hourly: hourly([66, 94, 100, 100, 90, 64], [0.1, 0.1, 0.6, 0.6, 0, 0]),
    }));
    expect(r.level).toBe('light');
    expect(r.floodAware).toBe(false);
    expect(r.heavyRainExpected).toBe(false);
    expect(r.startsAt).toBe('3 PM');
    expect(r.message).toBe('Light rain likely around 3 PM: bring an umbrella');
    expect(r.message).not.toMatch(/heavy/i);
  });

  it('moderate rain (2.5-7.5 mm/h) warns of delays and turns on flood-aware routing', () => {
    const r = interpretForecast(forecast({ hourly: hourly([10, 80, 85, 40, 5, 5], [0, 3.2, 4.0, 0, 0, 0]) }));
    expect(r.level).toBe('moderate');
    expect(r.floodAware).toBe(true);
    expect(r.heavyRainExpected).toBe(false);
    expect(r.message).toMatch(/^Rain expected around 2 PM/);
  });

  it('heavy rain (>= 7.5 mm/h, PAGASA yellow) says heavy', () => {
    const r = interpretForecast(forecast({ current: { precipitation: 9, rain: 9 } }));
    expect(r.level).toBe('heavy');
    expect(r.floodAware).toBe(true);
    expect(r.heavyRainExpected).toBe(true);
    expect(r.message).toMatch(/^Heavy rain right now/);
  });

  it('does not flag a trace of drizzle currently falling', () => {
    expect(interpretForecast(forecast({ current: { precipitation: 0.1, rain: 0.1 } })).level).toBe('none');
  });

  it('ignores a high probability if the forecast amount is negligible', () => {
    const r = interpretForecast(forecast({ hourly: hourly([10, 20, 90, 90, 30, 10], [0, 0, 0.05, 0.05, 0, 0]) }));
    expect(r.level).toBe('none');
  });

  it('ignores real rain amounts if the probability stays below 70%', () => {
    const r = interpretForecast(forecast({ hourly: hourly([10, 20, 30, 40, 30, 10], [0, 0, 9.0, 9.0, 0, 0]) }));
    expect(r.level).toBe('none');
  });

  it('reports the max probability across the forecast window', () => {
    const r = interpretForecast(forecast({ hourly: hourly([10, 45, 82, 40, 5, 5], [0, 0, 0, 0, 0, 0]) }));
    expect(r.maxProbabilityPercent).toBe(82);
  });
});
