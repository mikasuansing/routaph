import type { MetadataRoute } from 'next';
import { BRAND, BRAND_FULL_TITLE } from '@/lib/brand';

// Served at /manifest.webmanifest (same URL the service worker precaches).
// Replaces the static public/manifest.webmanifest so the installed app's
// name comes from lib/brand.ts like everything else.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: BRAND_FULL_TITLE,
    short_name: BRAND.name,
    description: BRAND.description,
    start_url: '/planner',
    display: 'standalone',
    background_color: '#F3EEE2',
    theme_color: '#2947DE',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    ],
  };
}
