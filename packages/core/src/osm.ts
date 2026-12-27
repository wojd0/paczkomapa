import { haversineKm, inBBox } from './geo.js';
import { cleanText, detectIs247, normalizeAddress } from './normalize.js';
import type { Positions } from './storage.js';
import type { ApiParcelPoint, CarrierId, OsmFillField, OsmPoi, ParcelPoint } from './types.js';

const REF_MATCH_MAX_KM = 0.3;
const PROXIMITY_MATCH_MAX_KM = 0.03;
const CELL_DEG = 0.01;

const CARRIER_PATTERNS: Record<CarrierId, RegExp> = {
  inpost: /inpost|paczkomat/i,
  orlen: /orlen/i,
  poczta_polska: /pocztex|poczta polska/i,
  dpd: /\bdpd\b/i,
  gls: /\bgls\b/i,
  dhl: /\bdhl\b/i,
};

const CARRIER_REF_KEYS: Record<CarrierId, string[]> = {
  inpost: ['ref:InPost', 'ref:inpost'],
  orlen: ['ref:Orlen', 'ref:orlen'],
  poczta_polska: ['ref:Poczta Polska', 'ref:Pocztex'],
  dpd: ['ref:DPD', 'ref:dpd'],
  gls: ['ref:GLS', 'ref:gls'],
  dhl: ['ref:DHL', 'ref:dhl'],
};

const BRAND_KEYS = [
  'brand',
  'operator',
  'network',
  'name',
  'post_office:brand',
  'post_office:operator',
  'post_office:service_provider',
];

const OSM_DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const PL_DAYS = ['Pn', 'Wt', 'Śr', 'Czw', 'Pt', 'So', 'Nd'];

export interface OsmElement {
  type?: string;
  id?: number;
  lat?: number;
  lon?: number;
  center?: { lat?: number; lon?: number };
  tags?: Record<string, string>;
}

function parseOsmDays(selector: string): string[] | null {
  const out: string[] = [];
  for (const part of selector.split(',')) {
    const token = part.trim();
    if (token === 'PH') continue;
    const days = token.split('-').map((d) => OSM_DAYS.indexOf(d));
    if (days.length > 2 || days.some((d) => d < 0)) return null;
    out.push(days.map((d) => PL_DAYS[d]).join('-'));
  }
  return out;
}

export function convertOsmOpeningHours(raw: string | undefined): string | undefined {
  const value = cleanText(raw);
  if (!value) return undefined;
  if (value === '24/7') return value;

  const range = String.raw`(?:[01]?\d|2[0-4]):[0-5]\d\s*-\s*(?:[01]?\d|2[0-4]):[0-5]\d`;
  const ruleRe = new RegExp(
    String.raw`^(?:([A-Za-z]{2}(?:\s*[-,]\s*[A-Za-z]{2})*)\s+)?(off|closed|${range}(?:\s*,\s*${range})*)$`,
  );
  const out: string[] = [];
  for (const rule of value.split(';')) {
    if (!rule.trim()) continue;
    const match = ruleRe.exec(rule.trim());
    if (!match) return undefined;
    const days = parseOsmDays(match[1]?.replace(/\s+/g, '') ?? 'Mo-Su');
    if (!days) return undefined;
    const hours = match[2] === 'off' || match[2] === 'closed' ? 'nieczynne' : match[2]!.replace(/\s*-\s*/g, '-');
    for (const day of days) out.push(`${day} ${hours}`);
  }
  return out.length > 0 ? out.join('; ') : undefined;
}

export function parseOsmElement(element: OsmElement): OsmPoi | null {
  const tags = element.tags ?? {};
  const lat = element.lat ?? element.center?.lat;
  const lon = element.lon ?? element.center?.lon;
  if (!element.type || !element.id || lat === undefined || lon === undefined) return null;

  const haystack = BRAND_KEYS.map((k) => tags[k]).filter(Boolean).join(' ');
  const carriers: OsmPoi['carriers'] = {};
  for (const carrier of Object.keys(CARRIER_PATTERNS) as CarrierId[]) {
    const refKey = CARRIER_REF_KEYS[carrier].find((k) => tags[k]);
    if (refKey || CARRIER_PATTERNS[carrier].test(haystack)) {
      carriers[carrier] = cleanText(refKey ? tags[refKey] : undefined) ?? null;
    }
  }
  const matched = Object.keys(carriers) as CarrierId[];
  if (matched.length === 0) return null;

  const locker =
    tags['amenity'] === 'parcel_locker' ||
    (tags['amenity'] === 'vending_machine' && tags['vending'] === 'parcel_pickup');
  if (locker && matched.length === 1) {
    carriers[matched[0]!] ??= cleanText(tags['ref']) ?? null;
  }

  const poi: OsmPoi = {
    id: `${element.type}/${element.id}`,
    lat,
    lon,
    type: locker ? 'locker' : 'pudo',
    carriers,
  };

  const hours = convertOsmOpeningHours(tags['opening_hours']);
  if (hours) poi.opening_hours = hours;
  const description = cleanText(tags['description:pl'] ?? tags['description'])?.slice(0, 500);
  if (description) poi.location_description = description;
  const address = normalizeAddress({
    street: tags['addr:street'] ?? tags['addr:place'],
    building: tags['addr:housenumber'],
    city: tags['addr:city'],
    postal_code: tags['addr:postcode'],
  });
  if (Object.keys(address).length > 0) poi.address = address;
  if (tags['wheelchair'] === 'yes') poi.wheelchair_accessible = true;
  if (tags['wheelchair'] === 'no') poi.wheelchair_accessible = false;

  const useful =
    locker ||
    poi.opening_hours ||
    poi.location_description ||
    poi.address ||
    poi.wheelchair_accessible !== undefined;
  return useful ? poi : null;
}

function normalizeRef(ref: string): string {
  return ref.replace(/\s+/g, '').toUpperCase();
}

function cellKey(lat: number, lon: number): string {
  return `${Math.floor(lat / CELL_DEG)}:${Math.floor(lon / CELL_DEG)}`;
}

function buildGrid<T extends { lat: number; lon: number }>(items: readonly T[]): Map<string, T[]> {
  const grid = new Map<string, T[]>();
  for (const item of items) {
    const key = cellKey(item.lat, item.lon);
    const cell = grid.get(key);
    if (cell) cell.push(item);
    else grid.set(key, [item]);
  }
  return grid;
}

function nearby<T extends { lat: number; lon: number }>(
  grid: Map<string, T[]>,
  lat: number,
  lon: number,
  maxKm: number,
): T[] {
  const out: T[] = [];
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      for (const item of grid.get(cellKey(lat + i * CELL_DEG, lon + j * CELL_DEG)) ?? []) {
        if (haversineKm(lat, lon, item.lat, item.lon) <= maxKm) out.push(item);
      }
    }
  }
  return out;
}

export function matchOsmPois(
  carrier: CarrierId,
  points: readonly ParcelPoint[],
  pois: readonly OsmPoi[],
): Map<string, OsmPoi> {
  const active = points.filter((p) => p.status !== 'removed');
  const candidates = pois.filter((poi) => carrier in poi.carriers);
  const matches = new Map<string, OsmPoi>();
  const claimed = new Set<string>();

  const byRef = new Map(active.map((p) => [normalizeRef(p.external_id), p]));
  for (const poi of candidates) {
    const ref = poi.carriers[carrier];
    const point = ref ? byRef.get(normalizeRef(ref)) : undefined;
    if (!point || matches.has(point.id)) continue;
    if (haversineKm(point.lat, point.lon, poi.lat, poi.lon) > REF_MATCH_MAX_KM) continue;
    matches.set(point.id, poi);
    claimed.add(poi.id);
  }

  const pointGrid = buildGrid(active.filter((p) => !matches.has(p.id)));
  const poiGrid = buildGrid(candidates.filter((poi) => !claimed.has(poi.id)));
  for (const poi of candidates) {
    if (claimed.has(poi.id)) continue;
    const near = nearby(pointGrid, poi.lat, poi.lon, PROXIMITY_MATCH_MAX_KM).filter(
      (p) => p.type === poi.type,
    );
    if (near.length !== 1) continue;
    const point = near[0]!;
    const rivals = nearby(poiGrid, point.lat, point.lon, PROXIMITY_MATCH_MAX_KM).filter(
      (other) => other.type === point.type,
    );
    if (rivals.length === 1) matches.set(point.id, poi);
  }

  return matches;
}

const LOCKER_NEARBY_KM = 0.15;
const PILOT_BBOX = { minLat: 49.17, maxLat: 50.52, minLon: 19.08, maxLon: 21.43 };

export function matchOsmLockerPositions(
  points: readonly ParcelPoint[],
  pois: readonly OsmPoi[],
): { osmRef: Positions; osmNearby: Positions } {
  const osmRef: Positions = {};
  const osmNearby: Positions = {};
  const lockers = pois.filter((poi) => poi.type === 'locker' && inBBox(poi.lat, poi.lon, PILOT_BBOX));

  for (const carrier of Object.keys(CARRIER_PATTERNS) as CarrierId[]) {
    const own = points.filter((p) => p.carrier === carrier && p.status === 'active' && p.type === 'locker');
    const candidates = lockers.filter((poi) => carrier in poi.carriers);
    const byRef = new Map<string, OsmPoi[]>();
    for (const poi of candidates) {
      const ref = poi.carriers[carrier];
      if (!ref) continue;
      const key = normalizeRef(ref);
      byRef.set(key, [...(byRef.get(key) ?? []), poi]);
    }

    const used = new Set<OsmPoi>();
    const unmatched: ParcelPoint[] = [];
    for (const point of own) {
      const found = byRef.get(normalizeRef(point.external_id));
      if (found?.length === 1) {
        osmRef[point.id] = [found[0]!.lat, found[0]!.lon];
        used.add(found[0]!);
      } else {
        unmatched.push(point);
      }
    }

    const freeGrid = buildGrid(candidates.filter((poi) => !used.has(poi)));
    const pointGrid = buildGrid(unmatched);
    for (const point of unmatched) {
      const near = nearby(freeGrid, point.lat, point.lon, LOCKER_NEARBY_KM);
      if (near.length !== 1) continue;
      if (nearby(pointGrid, near[0]!.lat, near[0]!.lon, LOCKER_NEARBY_KM).length !== 1) continue;
      osmNearby[point.id] = [near[0]!.lat, near[0]!.lon];
    }
  }
  return { osmRef, osmNearby };
}

export function applyOsmFallback(point: ApiParcelPoint, poi: OsmPoi | undefined): ApiParcelPoint {
  if (!poi) return point;
  const fields: OsmFillField[] = [];
  const out: ApiParcelPoint = { ...point, address: { ...point.address } };

  for (const key of ['street', 'building', 'city', 'postal_code'] as const) {
    const value = poi.address?.[key];
    if (!out.address[key] && value) {
      if (key === 'building' && (!poi.address?.street || point.address.street)) continue;
      out.address[key] = value;
      fields.push(key);
    }
  }

  if (!out.location_description && poi.location_description) {
    out.location_description = poi.location_description;
    fields.push('location_description');
  }

  if (!out.opening_hours && poi.opening_hours) {
    const is247 = detectIs247(poi.opening_hours);
    if (!out.is_24_7 || is247) {
      out.opening_hours = poi.opening_hours;
      out.is_24_7 = is247;
      fields.push('opening_hours');
    }
  }

  if (out.wheelchair_accessible === undefined && poi.wheelchair_accessible !== undefined) {
    out.wheelchair_accessible = poi.wheelchair_accessible;
    fields.push('wheelchair_accessible');
  }

  if (fields.length === 0) return point;
  out.osm = { id: poi.id, fields };
  return out;
}
