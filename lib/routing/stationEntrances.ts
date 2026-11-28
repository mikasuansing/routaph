/**
 * MRT-3 dual-entrance awareness — pure, zero framework imports.
 *
 * Every MRT-3 station is elevated over EDSA with separate station
 * buildings/entrances on the EAST and WEST side of the highway, linked by
 * a footbridge (verified via LRTA/rider guides, 2026-07) — not every
 * entrance leads to both directions, so which side you exit from matters
 * for the last-mile walk. ParaPo's `stops` table has no entrance-level
 * geometry (checked: id/name/geom only), so rather than fabricate
 * gate-by-gate data with no source, this models just the documented
 * two-sided structure: small offsets from the station's centroid stop
 * coordinate, east and west of the highway. Scoped to MRT-3 only, per the
 * roadmap's own fallback — it's the line where this matters most (a rail
 * line that runs straight up a highway median) and the one we can verify.
 *
 * Display-only: does not change the routing engine's computed distance,
 * duration, or fare for the leg — those stay centroid-based like every
 * other stop in this app. This only repoints the walking target + adds a
 * "which side to exit" hint for the FINAL leg of a trip.
 */

import { haversineKm } from './utils';

type Entrance = { lat: number; lng: number; label: string };

// Offset from the station centroid, small enough to stay "at the station"
// but large enough to meaningfully favor the correct side of EDSA.
const OFFSET_DEG = 0.0006; // ~65m at this latitude

function entrancesFor(lat: number, lng: number): { east: Entrance; west: Entrance } {
  return {
    east: { lat, lng: lng + OFFSET_DEG, label: 'east side of EDSA' },
    west: { lat, lng: lng - OFFSET_DEG, label: 'west side of EDSA' },
  };
}

/**
 * MRT-3 station centroids by STOP ID (not name, so station renames can't
 * silently break this; they already had once). Coordinates mirror the live
 * DB / seed (OSM relation 109159).
 */
const MRT3_STATIONS: Record<number, { lat: number; lng: number }> = {
  201: { lat: 14.651694, lng: 121.032633 }, // North Avenue
  202: { lat: 14.642449, lng: 121.038645 }, // Quezon Avenue
  203: { lat: 14.635333, lng: 121.043275 }, // GMA-Kamuning
  204: { lat: 14.619478, lng: 121.051057 }, // Cubao
  213: { lat: 14.607541, lng: 121.056574 }, // Santolan-Annapolis
  205: { lat: 14.587341, lng: 121.056519 }, // Ortigas
  206: { lat: 14.581102, lng: 121.053408 }, // Shaw Boulevard
  207: { lat: 14.573093, lng: 121.047644 }, // Boni
  208: { lat: 14.566719, lng: 121.045438 }, // Guadalupe
  209: { lat: 14.553952, lng: 121.033684 }, // Buendia
  210: { lat: 14.548755, lng: 121.027540 }, // Ayala
  211: { lat: 14.541743, lng: 121.019050 }, // Magallanes
  212: { lat: 14.537597, lng: 121.001890 }, // Taft Avenue
};

export const MRT3_LINE_NAME = 'MRT-3';

export type NearestEntrance = { lat: number; lng: number; label: string };

/** The ride leg the rider just got off (minimal duck type). */
export type AlightedFrom = { type: string; line?: { name: string }; to?: { id: number } } | undefined;

/**
 * When the rider has just got off MRT-3, returns the entrance (east/west of
 * EDSA) closer to their destination. Returns null for anything else: other
 * lines, bus stops, or no previous ride. Callers fall back to the stop's
 * own centroid, unchanged.
 */
export function nearestStationEntrance(
  alightedFrom: AlightedFrom,
  destLat: number,
  destLng: number,
): NearestEntrance | null {
  if (alightedFrom?.type !== 'ride' || alightedFrom.line?.name !== MRT3_LINE_NAME) return null;
  const station = alightedFrom.to ? MRT3_STATIONS[alightedFrom.to.id] : undefined;
  if (!station) return null;

  const { east, west } = entrancesFor(station.lat, station.lng);
  const distEast = haversineKm(east.lat, east.lng, destLat, destLng);
  const distWest = haversineKm(west.lat, west.lng, destLat, destLng);
  return distEast <= distWest ? east : west;
}
