import { haversineKm, withLastScannedAt } from './geo.js';
import { applyOsmFallback, matchOsmLockerPositions, matchOsmPois } from './osm.js';
import {
  readCarrierMeta,
  readCarrierPoints,
  readOsmPois,
  readPositions,
  type LocationSources,
  type Positions,
} from './storage.js';
import { CARRIER_IDS, type ApiParcelPoint, type CarrierId, type ParcelPoint } from './types.js';

const OUTLIER_KM = 0.1;
const CONSENSUS_KM = 0.05;
const MIN_CONSENSUS_CARRIERS = 2;
const OSM_CONFIRM_KM = 0.05;
const GEOCODE_OUTLIER_KM: Record<ParcelPoint['type'], number> = { pudo: 0.1, locker: 0.5 };
const UNCONFIRMED_LIMIT_KM = 2;

function foldText(value: string): string {
  return value
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function addressKey(point: Pick<ParcelPoint, 'address'>): string | null {
  const { street, building, postal_code: postalCode } = point.address;
  const line = foldText([street, building].filter(Boolean).join(' '))
    .replace(/^(ulica|ul|aleja|aleje|al|plac|pl|osiedle|os)\b\.?\s*/, '')
    .replace(/[^a-z0-9/]+/g, ' ')
    .trim();
  if (!postalCode || !/[a-z]{2}/.test(line) || !/\d/.test(line)) return null;
  return `${postalCode}|${line}`;
}

export function geocodeKey(point: Pick<ParcelPoint, 'address'>): string | null {
  const key = addressKey(point);
  const city = foldText(point.address.city ?? '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return key && city ? key.replace('|', `|${city}|`) : null;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

type Position = Positions[string];

function distanceKm(point: ParcelPoint, [lat, lon]: Position): number {
  return haversineKm(point.lat, point.lon, lat, lon);
}

function consensusPosition(others: ParcelPoint[]): Position | undefined {
  if (others.length === 0) return undefined;
  const lat = median(others.map((q) => q.lat));
  const lon = median(others.map((q) => q.lon));
  const agreeing = others.filter((q) => haversineKm(q.lat, q.lon, lat, lon) <= CONSENSUS_KM);
  const carriers = new Set(agreeing.map((q) => q.carrier));
  if (carriers.size < MIN_CONSENSUS_CARRIERS || agreeing.length * 2 <= others.length) return undefined;
  return [Math.round(lat * 1_000_000) / 1_000_000, Math.round(lon * 1_000_000) / 1_000_000];
}

function isTrusted(point: ParcelPoint, target: Position, others: (Position | undefined)[]): boolean {
  if (distanceKm(point, target) <= UNCONFIRMED_LIMIT_KM) return true;
  return others.some((other) => other && haversineKm(...target, ...other) <= OUTLIER_KM);
}

function choosePosition(
  point: ParcelPoint,
  consensus: Position | undefined,
  { osmRef, osm, osmNearby, geocode }: Partial<Record<'osmRef' | 'osm' | 'osmNearby' | 'geocode', Position>>,
): Position | undefined {
  if (osmRef && isTrusted(point, osmRef, [consensus, geocode])) return osmRef;
  if ([osm, osmNearby].some((seen) => seen && distanceKm(point, seen) <= OSM_CONFIRM_KM)) return undefined;

  const [target, outlierKm] = consensus
    ? [consensus, OUTLIER_KM]
    : osm
      ? [osm, OUTLIER_KM]
      : [geocode, GEOCODE_OUTLIER_KM[point.type]];
  if (!target || distanceKm(point, target) <= outlierKm) return undefined;

  const others = [consensus, osm, geocode].filter((other) => other !== target);
  return isTrusted(point, target, others) ? target : undefined;
}

export function alignPointsToAddress<T extends ParcelPoint>(
  points: readonly T[],
  sources: LocationSources = {},
): T[] {
  const groups = new Map<string, ParcelPoint[]>();
  for (const p of points) {
    const key = p.status === 'active' ? addressKey(p) : null;
    if (!key) continue;
    const group = groups.get(key);
    if (group) group.push(p);
    else groups.set(key, [p]);
  }

  return points.map((p) => {
    if (p.status !== 'active') return p;
    let position = sources.overrides?.[p.id];
    if (!position) {
      const key = addressKey(p);
      const fullKey = geocodeKey(p);
      position = choosePosition(
        p,
        consensusPosition(key ? groups.get(key)!.filter((q) => q.carrier !== p.carrier) : []),
        {
          osmRef: sources.osmRef?.[p.id],
          osm: sources.osm?.[p.id],
          osmNearby: sources.osmNearby?.[p.id],
          geocode: fullKey ? sources.geocodes?.[fullKey] : undefined,
        },
      );
    }
    return position ? { ...p, lat: position[0], lon: position[1] } : p;
  });
}

export function readApiPoints(dataDir: string): Record<CarrierId, ApiParcelPoint[]> {
  const pois = readOsmPois(dataDir);
  const byCarrier = {} as Record<CarrierId, ApiParcelPoint[]>;
  const points: ParcelPoint[] = [];
  const matches = new Map<CarrierId, ReturnType<typeof matchOsmPois>>();
  for (const carrier of CARRIER_IDS) {
    const own = readCarrierPoints(dataDir, carrier);
    byCarrier[carrier] = [];
    matches.set(carrier, matchOsmPois(carrier, own, pois));
    for (const point of own) points.push(point);
  }

  const aligned = alignPointsToAddress(points, {
    overrides: readPositions(dataDir, 'overrides'),
    ...matchOsmLockerPositions(points, pois),
    osm: readPositions(dataDir, 'osm'),
    geocodes: readPositions(dataDir, 'geocodes'),
  });

  const metas = new Map(CARRIER_IDS.map((carrier) => [carrier, readCarrierMeta(dataDir, carrier)]));
  for (const p of aligned) {
    const apiPoint = withLastScannedAt(p, metas.get(p.carrier));
    byCarrier[p.carrier].push(applyOsmFallback(apiPoint, matches.get(p.carrier)?.get(p.id)));
  }
  return byCarrier;
}
