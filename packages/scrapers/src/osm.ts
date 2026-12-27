import { parseOsmElement, readOsmPois, writeOsmPois, type OsmElement, type OsmPoi } from '@paczkomapa/core';
import { fetchWithRetry } from './http.js';
import type { FetchLike } from './types.js';

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const OVERPASS_QUERY =
  '[out:json][timeout:300];area["ISO3166-1"="PL"][admin_level=2]->.pl;(' +
  'nwr["amenity"="parcel_locker"](area.pl);' +
  'nwr["amenity"="vending_machine"]["vending"="parcel_pickup"](area.pl);' +
  'nwr["post_office"="post_partner"](area.pl);' +
  'nwr["post_office:brand"](area.pl);' +
  ');out center tags;';

export async function refreshOsmPois(options: {
  dataDir: string;
  fetchImpl: FetchLike;
  force?: boolean;
}): Promise<number> {
  const res = await fetchWithRetry(
    OVERPASS_URL,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ data: OVERPASS_QUERY }).toString(),
    },
    { fetchImpl: options.fetchImpl, timeoutMs: 360_000, retryBaseDelayMs: 15_000 },
  );
  const json = (await res.json()) as { elements?: OsmElement[]; remark?: string };
  if (json.remark) {
    throw new Error(`Overpass returned a partial result: ${json.remark}`);
  }
  const pois = (json.elements ?? [])
    .map(parseOsmElement)
    .filter((p): p is OsmPoi => p !== null);
  const previous = readOsmPois(options.dataDir).length;
  if (!options.force && (pois.length === 0 || pois.length < previous * 0.5)) {
    throw new Error(`Outage guard triggered for OSM: incoming=${pois.length}, existing=${previous}`);
  }
  writeOsmPois(options.dataDir, pois);
  return pois.length;
}
