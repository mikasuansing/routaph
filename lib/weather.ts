/**
 * Rain/flood advisory — Open-Meteo (no API key), Metro Manila.
 * Server-only: the fetch happens in the API route, never from the
 * browser, so this stays inside the single-API-boundary rule and lets us
 * cache the result briefly instead of hitting Open-Meteo on every planner
 * load.
 */

// Roughly central across the routable network (QC/Cubao area) — a single
// citywide advisory, not per-station, so exact placement isn't critical.
const METRO_MANILA_LAT = 14.6091;
const METRO_MANILA_LNG = 121.0223;

export type OpenMeteoForecast = {
  current: { precipitation: number; rain: number };
  hourly: { time?: string[]; precipitation_probability: number[]; rain: number[] };
};

export async function fetchOpenMeteoForecast(): Promise<OpenMeteoForecast> {
  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${METRO_MANILA_LAT}&longitude=${METRO_MANILA_LNG}` +
    `&current=precipitation,rain&hourly=precipitation_probability,rain` +
    `&forecast_hours=6&timezone=Asia%2FManila`;

  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Open-Meteo request failed: ${res.status}`);
  return res.json();
}

/** none < light < moderate < heavy, by PAGASA rainfall-intensity bands. */
export type RainLevel = 'none' | 'light' | 'moderate' | 'heavy';

export type RainAdvisory = {
  level: RainLevel;
  /** Penalize flood-prone road segments (moderate rain or worse). */
  floodAware: boolean;
  /** Kept for older cached clients: true only at PAGASA "heavy" or above. */
  heavyRainExpected: boolean;
  currentPrecipitationMm: number;
  maxProbabilityPercent: number;
  /** Manila clock time of the first rainy hour in the window, e.g. "3 PM". */
  startsAt: string | null;
  message: string;
};

/*
 * Thresholds (mm of rain per hour). PAGASA rainfall-intensity bands:
 * light < 2.5, moderate 2.5-7.5, heavy 7.5-15 (PAGASA's yellow rainfall
 * warning starts at 7.5 mm/h), intense 15-30, torrential > 30.
 * A forecast hour counts only when Open-Meteo also gives it >= 70% chance,
 * so a low-confidence model blip never raises a banner.
 *
 * Flood-aware routing switches on from MODERATE: Metro Manila's flood-prone
 * roads go under in sustained moderate rain, not only at PAGASA "heavy".
 */
const LIGHT_MM = 0.5;
const MODERATE_MM = 2.5;
const HEAVY_MM = 7.5;
const FORECAST_PROBABILITY_THRESHOLD = 70;

const RANK: Record<RainLevel, number> = { none: 0, light: 1, moderate: 2, heavy: 3 };

function levelFor(mm: number): RainLevel {
  if (mm >= HEAVY_MM) return 'heavy';
  if (mm >= MODERATE_MM) return 'moderate';
  if (mm >= LIGHT_MM) return 'light';
  return 'none';
}

function clockLabel(isoLocal: string | undefined): string | null {
  // Open-Meteo returns Manila wall-clock times ("2026-11-28T15:00") because
  // the request sets timezone=Asia/Manila.
  const m = isoLocal?.match(/T(\d{2}):/);
  if (!m) return null;
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`;
}

export function interpretForecast(forecast: OpenMeteoForecast): RainAdvisory {
  const currentMm = forecast.current?.precipitation ?? 0;
  const probabilities = forecast.hourly?.precipitation_probability ?? [];
  const rains = forecast.hourly?.rain ?? [];
  const times = forecast.hourly?.time ?? [];

  const maxProbability = probabilities.length > 0 ? Math.max(...probabilities) : 0;

  const nowLevel = levelFor(currentMm);
  let forecastLevel: RainLevel = 'none';
  let firstRainyHour = -1;
  probabilities.forEach((p, i) => {
    if (p < FORECAST_PROBABILITY_THRESHOLD) return;
    const lv = levelFor(rains[i] ?? 0);
    if (lv === 'none') return;
    if (firstRainyHour === -1) firstRainyHour = i;
    if (RANK[lv] > RANK[forecastLevel]) forecastLevel = lv;
  });

  const level: RainLevel = RANK[nowLevel] >= RANK[forecastLevel] ? nowLevel : forecastLevel;
  const rainingNow = nowLevel !== 'none';
  const startsAt = rainingNow ? null : clockLabel(times[firstRainyHour]);
  const when = rainingNow ? 'right now' : startsAt ? `around ${startsAt}` : 'soon';

  const message =
    level === 'heavy'    ? `Heavy rain ${rainingNow ? 'right now' : `expected ${when}`}: jeepney/bus delays and flooding likely, consider rail`
    : level === 'moderate' ? `Rain ${rainingNow ? 'right now' : `expected ${when}`}: jeepney/bus delays likely, consider rail`
    : level === 'light'    ? `Light rain ${rainingNow ? 'right now' : `likely ${when}`}: bring an umbrella`
    : 'No rain expected';

  return {
    level,
    floodAware: RANK[level] >= RANK.moderate,
    heavyRainExpected: level === 'heavy',
    currentPrecipitationMm: currentMm,
    maxProbabilityPercent: maxProbability,
    startsAt,
    message,
  };
}
