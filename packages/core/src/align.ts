import { haversineKm, withLastScannedAt } from './geo.js';
import { applyOsmFallback, matchOsmLockerPositions, matchOsmPois } from './osm.js';
import {
  readCarrierMeta,
  readCarrierPoints,
  readNameHits,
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
const SAME_SOURCE_KM = 0.001;
const NAME_HIT_KM = 0.25;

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

function independentSources(points: ParcelPoint[]): ParcelPoint[] {
  const sources: ParcelPoint[] = [];
  for (const p of points) {
    const known = sources.some(
      (s) => s.carrier === p.carrier || haversineKm(s.lat, s.lon, p.lat, p.lon) <= SAME_SOURCE_KM,
    );
    if (!known) sources.push(p);
  }
  return sources;
}

interface Consensus {
  position: Position;
  members: ParcelPoint[];
}

function addressConsensus(group: ParcelPoint[]): Consensus | 'tie' | undefined {
  const clusters = group.map((seed) => {
    const members = group.filter((q) => haversineKm(seed.lat, seed.lon, q.lat, q.lon) <= CONSENSUS_KM);
    const sources = independentSources(members);
    const position: Position = [
      Math.round(median(sources.map((q) => q.lat)) * 1_000_000) / 1_000_000,
      Math.round(median(sources.map((q) => q.lon)) * 1_000_000) / 1_000_000,
    ];
    return { position, members, size: sources.length };
  });
  const size = Math.max(...clusters.map((c) => c.size));
  if (size < MIN_CONSENSUS_CARRIERS) return undefined;
  const best = clusters.filter((c) => c.size === size);
  const first = best[0]!;
  if (best.some((c) => haversineKm(...first.position, ...c.position) > OUTLIER_KM)) return 'tie';
  return first;
}

function consensusFor(point: ParcelPoint, consensus: Consensus | undefined): Position | undefined {
  if (!consensus) return undefined;
  if (distanceKm(point, consensus.position) <= OUTLIER_KM) return consensus.position;
  const others = independentSources(consensus.members.filter((q) => q.carrier !== point.carrier));
  return others.length >= MIN_CONSENSUS_CARRIERS ? consensus.position : undefined;
}

function choosePosition(
  point: ParcelPoint,
  consensus: Consensus | 'tie' | undefined,
  { osmRef, osm, osmNearby, geocode }: Partial<Record<'osmRef' | 'osm' | 'osmNearby' | 'geocode', Position>>,
  nameHits: Position[],
): Position | undefined {
  const agreed = consensus === 'tie' ? undefined : consensusFor(point, consensus);
  const isTrusted = (target: Position, others: (Position | undefined)[]): boolean =>
    distanceKm(point, target) <= UNCONFIRMED_LIMIT_KM ||
    others.some((other) => other && haversineKm(...target, ...other) <= OUTLIER_KM);

  if (osmRef && isTrusted(osmRef, [agreed, geocode])) return osmRef;
  if (point.carrier === 'inpost' && point.type === 'locker') return undefined;
  if (consensus === 'tie') return undefined;
  if ([osm, osmNearby].some((seen) => seen && distanceKm(point, seen) <= OSM_CONFIRM_KM)) return undefined;

  const [target, outlierKm] = agreed
    ? [agreed, OUTLIER_KM]
    : osm
      ? [osm, OUTLIER_KM]
      : [geocode, GEOCODE_OUTLIER_KM[point.type]];
  if (!target || distanceKm(point, target) <= outlierKm) return undefined;

  const nameAtOld = Math.min(...nameHits.map((hit) => distanceKm(point, hit)));
  const nameAtTarget = Math.min(...nameHits.map((hit) => haversineKm(...target, ...hit)));
  if (nameAtOld <= NAME_HIT_KM && nameAtOld < nameAtTarget) return undefined;
  if (nameAtTarget <= NAME_HIT_KM && nameAtTarget < nameAtOld) return target;

  const others = [agreed, osm, geocode].filter((other) => other !== target);
  return isTrusted(target, others) ? target : undefined;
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

  const consensus = new Map([...groups].map(([key, group]) => [key, addressConsensus(group)]));

  return points.map((p) => {
    if (p.status !== 'active') return p;
    let position = sources.overrides?.[p.id];
    if (!position) {
      const key = addressKey(p);
      const fullKey = geocodeKey(p);
      position = choosePosition(
        p,
        key ? consensus.get(key) : undefined,
        {
          osmRef: sources.osmRef?.[p.id],
          osm: sources.osm?.[p.id],
          osmNearby: sources.osmNearby?.[p.id],
          geocode: fullKey ? sources.geocodes?.[fullKey] : undefined,
        },
        sources.names?.[p.id] ?? [],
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
    names: readNameHits(dataDir),
  });

  const metas = new Map(CARRIER_IDS.map((carrier) => [carrier, readCarrierMeta(dataDir, carrier)]));
  for (const p of aligned) {
    const apiPoint = withLastScannedAt(p, metas.get(p.carrier));
    byCarrier[p.carrier].push(applyOsmFallback(apiPoint, matches.get(p.carrier)?.get(p.id)));
  }
  return byCarrier;
}
