/**
 * The app's name, tagline and store/metadata copy, in ONE place.
 *
 * Renaming the app means editing this file only (renamed Routa -> ByaHero
 * on 2026-11-28):
 * page titles, the PWA manifest (app/manifest.ts), the wordmark in every
 * header, the privacy page and the error screens all read from here.
 *
 * Internal identifiers are deliberately NOT derived from this: localStorage
 * keys ('parapo:*'), the service-worker cache version and CSS class names
 * stay fixed so a rename never wipes a rider's saved settings or cache.
 */
export const BRAND = {
  /** Short name: wordmark, home-screen label, "Back to <name>". */
  name: 'ByaHero',
  /** Shown after the name in the browser tab and install prompt. */
  tagline: 'Metro Manila Commute Intelligence',
  /** One-sentence description for search results and the PWA manifest. */
  description:
    'Plan Metro Manila commutes on LRT-1, LRT-2, MRT-3 and the EDSA Carousel: fare estimates, ETAs and live trip tracking. Free, no account needed.',
} as const;

/** "ByaHero · Metro Manila Commute Intelligence" */
export const BRAND_FULL_TITLE = `${BRAND.name} · ${BRAND.tagline}`;

/** "Privacy Policy · ByaHero" */
export function pageTitle(page: string): string {
  return `${page} · ${BRAND.name}`;
}
