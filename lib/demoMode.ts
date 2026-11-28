/**
 * Presentation overrides read from the page URL. Pure, browser-safe.
 *
 *   ?at=22:15         pretend it is 10:15 PM in Manila today (the clock then
 *                     keeps ticking from there). ?at=now, or no param, = real time.
 *   ?rain=on|off      force the rain banner and flood-aware routing on/off.
 *   ?from=..&to=..    pre-fill a trip by stop name and plan it on load.
 *
 * Only ever changes what THIS browser shows; nothing is sent anywhere
 * except as the normal departAt / floodAware fields of a plan request.
 */

const MANILA_OFFSET_MS = 8 * 60 * 60_000; // UTC+8, no DST

/**
 * Milliseconds to add to the real clock so it reads `at` (Manila time,
 * today), or null for real time. Accepts "22:15", "2215", "10:15pm".
 */
export function parseDemoAt(at: string | null | undefined, realNowMs: number = Date.now()): number | null {
  if (!at) return null;
  const v = at.trim().toLowerCase();
  if (v === '' || v === 'now') return null;
  const m = v.match(/^(\d{1,2}):?(\d{2})\s*(am|pm)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3] === 'pm' ? 12 : 0);
  }
  if (h > 23 || min > 59) return null;
  const manila = new Date(realNowMs + MANILA_OFFSET_MS);
  const target = Date.UTC(manila.getUTCFullYear(), manila.getUTCMonth(), manila.getUTCDate(), h, min) - MANILA_OFFSET_MS;
  return target - realNowMs;
}

export type RainOverride = 'on' | 'off' | null;

export function parseRain(v: string | null | undefined): RainOverride {
  const s = v?.trim().toLowerCase();
  return s === 'on' || s === 'off' ? s : null;
}

export type DemoParams = {
  offsetMs: number | null;
  rain: RainOverride;
  from: string | null;
  to: string | null;
  /** The override params to carry to the next page, e.g. "?at=22:15". */
  carry: string;
};

export function readDemoParams(search: string, realNowMs: number = Date.now()): DemoParams {
  const q = new URLSearchParams(search);
  const offsetMs = parseDemoAt(q.get('at'), realNowMs);
  const rain = parseRain(q.get('rain'));
  const carry = new URLSearchParams();
  if (offsetMs !== null) carry.set('at', q.get('at')!);
  if (rain) carry.set('rain', rain);
  const c = carry.toString();
  return { offsetMs, rain, from: q.get('from'), to: q.get('to'), carry: c ? `?${c}` : '' };
}

/** Is `nowMs` (already demo-adjusted) in a Manila rush window, 7-9 AM or 5-7 PM? */
export function isManilaRush(nowMs: number): boolean {
  const h = new Date(nowMs + MANILA_OFFSET_MS).getUTCHours();
  return (h >= 7 && h < 9) || (h >= 17 && h < 19);
}
