import { describe, it, expect } from 'vitest';
import { nearestStationEntrance, type AlightedFrom } from '../stationEntrances';
import { getGraph } from '../graph';

const offMrt3 = (stopId: number): AlightedFrom => ({ type: 'ride', line: { name: 'MRT-3' }, to: { id: stopId } });
const AYALA = 210;
const GUADALUPE = 208;

describe('nearestStationEntrance', () => {
  it('returns null unless the rider just got off MRT-3', () => {
    expect(nearestStationEntrance({ type: 'ride', line: { name: 'LRT-2' }, to: { id: 301 } }, 14.6, 121.0)).toBeNull();
    expect(nearestStationEntrance({ type: 'ride', line: { name: 'EDSA Carousel' }, to: { id: 7 } }, 14.6, 121.0)).toBeNull();
    expect(nearestStationEntrance({ type: 'walk' }, 14.6, 121.0)).toBeNull();
    expect(nearestStationEntrance(undefined, 14.6, 121.0)).toBeNull();
  });

  it('picks the east entrance when the destination is east of the station', () => {
    expect(nearestStationEntrance(offMrt3(AYALA), 14.5487, 121.0400)!.label).toBe('east side of EDSA');
  });

  it('picks the west entrance when the destination is west of the station', () => {
    expect(nearestStationEntrance(offMrt3(AYALA), 14.5487, 121.0100)!.label).toBe('west side of EDSA');
  });

  it('stays close to the station centroid (small offset, not a distant landmark)', () => {
    const station = { lat: 14.566719, lng: 121.045438 };
    const result = nearestStationEntrance(offMrt3(GUADALUPE), station.lat, station.lng + 0.01)!;
    const distKm = Math.sqrt((result.lat - station.lat) ** 2 + (result.lng - station.lng) ** 2) * 111;
    expect(distKm).toBeLessThan(0.2);
  });

  it('works for every MRT-3 station in the network, whatever it is named', () => {
    const mrt3 = [...getGraph().lines.values()].find(l => l.line.name === 'MRT-3')!;
    expect(mrt3.stops.length).toBe(13);
    for (const stop of mrt3.stops) {
      expect(nearestStationEntrance(offMrt3(stop.id), 14.6, 121.05), stop.name).not.toBeNull();
    }
  });
});
