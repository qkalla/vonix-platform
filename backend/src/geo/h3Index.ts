import { gridDiskDistances, latLngToCell } from "h3-js";

export const H3_MATCH_RESOLUTION = 8;
export const H3_MATCH_RADIUS_RINGS = 2;

const ringLookupCache = new Map<string, Map<string, number>>();

export function cellFor(latitude: number, longitude: number): string {
  return latLngToCell(latitude, longitude, H3_MATCH_RESOLUTION);
}

function ringLookup(originCell: string): Map<string, number> {
  const cached = ringLookupCache.get(originCell);
  if (cached) return cached;
  const rings = gridDiskDistances(originCell, H3_MATCH_RADIUS_RINGS);
  const lookup = new Map<string, number>();
  rings.forEach((ring, distance) => {
    for (const cell of ring) lookup.set(cell, distance);
  });
  if (ringLookupCache.size > 500) ringLookupCache.clear();
  ringLookupCache.set(originCell, lookup);
  return lookup;
}

export function cellProximityRank(
  originCell: string,
  candidateCell: string,
): number {
  return ringLookup(originCell).get(candidateCell) ?? H3_MATCH_RADIUS_RINGS + 1;
}
