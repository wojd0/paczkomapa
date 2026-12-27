import {
  CARRIER_IDS,
  geocodeKey,
  parseOsmElement,
  readCarrierPoints,
  readOsmPois,
  writeOsmPois,
  writePositions,
  type CarrierId,
  type OsmElement,
  type OsmPoi,
  type ParcelPoint,
  type Positions,
} from '@paczkomapa/core';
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

const ADDRESS_QUERY =
  '[out:json][timeout:240];area["ISO3166-2"="PL-12"]->.a;(' +
  'nwr(area.a)["amenity"="post_office"];' +
  'nwr(area.a)["shop"]["name"]["addr:housenumber"];' +
  'nwr(area.a)["amenity"]["name"]["addr:housenumber"];' +
  ');out center tags;';

const GENERIC_NAME_WORDS = new Set([
  'sklep', 'punkt', 'paczka', 'paczki', 'urzad', 'pocztowy', 'filia', 'agencja', 'pocztowa',
  'spozywczy', 'market', 'firma', 'handlowa', 'kiosk', 'salon',
]);

interface OsmObject {
  lat: number;
  lon: number;
  tags: Record<string, string>;
}

function fold(value: string): string {
  return value
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function nameWords(name: string): string[] {
  return fold(name)
    .split(/[^a-z]+/)
    .filter((word) => word.length >= 4 && !GENERIC_NAME_WORDS.has(word));
}

function placeKey(address: ParcelPoint['address']): string | null {
  const key = geocodeKey({ address: { ...address, postal_code: 'x' } });
  return key ? key.slice(2) : null;
}

function matchCarrierPudo(carrier: CarrierId, points: ParcelPoint[], objects: OsmObject[]): Positions {
  const byPlace = new Map<string, OsmObject[]>();
  for (const object of objects) {
    if (object.tags['amenity'] === 'parcel_locker') continue;
    const key = placeKey({
      city: object.tags['addr:city'] ?? object.tags['addr:place'],
      street: object.tags['addr:street'] ?? object.tags['addr:place'],
      building: object.tags['addr:housenumber'],
    });
    if (key) byPlace.set(key, [...(byPlace.get(key) ?? []), object]);
  }

  const result: Positions = {};
  for (const point of points) {
    const key = placeKey(point.address);
    const words = new Set(nameWords(point.name));
    const found = (key ? (byPlace.get(key) ?? []) : []).filter(
      (o) =>
        (carrier === 'poczta_polska' && o.tags['amenity'] === 'post_office') ||
        nameWords(o.tags['name'] ?? '').some((word) => words.has(word)),
    );
    if (found.length === 1) result[point.id] = [found[0]!.lat, found[0]!.lon];
  }
  return result;
}

export function matchOsmAddresses(
  points: readonly ParcelPoint[],
  elements: readonly OsmElement[],
): Positions {
  const objects: OsmObject[] = elements.flatMap((e) => {
    const lat = e.lat ?? e.center?.lat;
    const lon = e.lon ?? e.center?.lon;
    return lat !== undefined && lon !== undefined ? [{ lat, lon, tags: e.tags ?? {} }] : [];
  });

  const result: Positions = {};
  for (const carrier of CARRIER_IDS) {
    const own = points.filter((p) => p.carrier === carrier && p.status === 'active' && p.type === 'pudo');
    Object.assign(result, matchCarrierPudo(carrier, own, objects));
  }
  return result;
}

export async function refreshOsmAddresses(options: {
  dataDir: string;
  fetchImpl: FetchLike;
}): Promise<number> {
  const res = await fetchWithRetry(
    OVERPASS_URL,
    { method: 'POST', body: new URLSearchParams({ data: ADDRESS_QUERY }) },
    { fetchImpl: options.fetchImpl, timeoutMs: 300_000, retryBaseDelayMs: 15_000 },
  );
  const json = (await res.json()) as { elements?: OsmElement[]; remark?: string };
  if (json.remark || !json.elements?.length) {
    throw new Error(json.remark ?? 'empty Overpass response');
  }
  const points = CARRIER_IDS.flatMap((carrier) => readCarrierPoints(options.dataDir, carrier));
  const matched = matchOsmAddresses(points, json.elements);
  writePositions(options.dataDir, 'osm', matched);
  return Object.keys(matched).length;
}
