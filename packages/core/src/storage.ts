import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  CARRIER_IDS,
  CARRIER_INFO,
  type CarrierId,
  type CarrierScanMeta,
  type GlobalMeta,
  type OsmPoi,
  type ParcelPoint,
} from './types.js';

export function carrierPointsPath(dataDir: string, carrier: CarrierId): string {
  return join(dataDir, 'carriers', `${carrier}.jsonl`);
}

export function carrierMetaPath(dataDir: string, carrier: CarrierId): string {
  return join(dataDir, 'carriers', `${carrier}.meta.json`);
}

export function globalMetaPath(dataDir: string): string {
  return join(dataDir, 'meta.json');
}

export function atomicWriteFile(filePath: string, content: string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, content, 'utf8');
  renameSync(tmpPath, filePath);
}

export type Positions = Record<string, [lat: number, lon: number]>;

export interface LocationSources {
  overrides?: Positions;
  osmRef?: Positions;
  osm?: Positions;
  osmNearby?: Positions;
  geocodes?: Positions;
  names?: NameHits;
}

export type NameHits = Record<string, [lat: number, lon: number][]>;

export function readNameHits(dataDir: string): NameHits {
  const filePath = join(dataDir, 'osm', 'names.json');
  if (!existsSync(filePath)) return {};
  return JSON.parse(readFileSync(filePath, 'utf8')) as NameHits;
}

export function writeNameHits(dataDir: string, hits: NameHits): void {
  const lines = Object.keys(hits)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${JSON.stringify(hits[key])}`);
  atomicWriteFile(join(dataDir, 'osm', 'names.json'), `{\n${lines.join(',\n')}\n}\n`);
}

function positionsPath(dataDir: string, name: Exclude<keyof LocationSources, 'names'>): string {
  return join(dataDir, name === 'osm' ? 'osm/addresses.json' : `${name}.json`);
}

export function readPositions(dataDir: string, name: Exclude<keyof LocationSources, 'names'>): Positions {
  const filePath = positionsPath(dataDir, name);
  if (!existsSync(filePath)) return {};
  return JSON.parse(readFileSync(filePath, 'utf8')) as Positions;
}

export function writePositions(dataDir: string, name: Exclude<keyof LocationSources, 'names'>, positions: Positions): void {
  const lines = Object.keys(positions)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${JSON.stringify(positions[key])}`);
  atomicWriteFile(positionsPath(dataDir, name), `{\n${lines.join(',\n')}\n}\n`);
}

export function createEmptyCarrierMeta(carrier: CarrierId): CarrierScanMeta {
  const info = CARRIER_INFO[carrier];
  return {
    carrier,
    display_name: info.display_name,
    source_url: info.source_url,
    last_scan_started_at: null,
    last_scan_finished_at: null,
    last_success_at: null,
    last_status: 'never',
    last_error: null,
    duration_ms: 0,
    total_active: 0,
    total_inactive: 0,
    total_removed: 0,
    lockers_active: 0,
    pudo_active: 0,
    enriched_count: 0,
    last_diff: {
      added: 0,
      modified: 0,
      removed: 0,
      restored: 0,
      unchanged: 0,
      enriched_this_run: 0,
    },
  };
}

export function readCarrierPoints(dataDir: string, carrier: CarrierId): ParcelPoint[] {
  const filePath = carrierPointsPath(dataDir, carrier);
  if (!existsSync(filePath)) return [];
  const raw = readFileSync(filePath, 'utf8');
  if (!raw.trim()) return [];
  const lines = raw.split('\n');
  const points: ParcelPoint[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    points.push(JSON.parse(trimmed) as ParcelPoint);
  }
  return points;
}

export function writeCarrierPoints(
  dataDir: string,
  carrier: CarrierId,
  points: readonly ParcelPoint[],
): void {
  const filePath = carrierPointsPath(dataDir, carrier);
  const sorted = [...points].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const payload = sorted.length > 0 ? `${sorted.map((p) => JSON.stringify(p)).join('\n')}\n` : '';
  atomicWriteFile(filePath, payload);
}

export function readCarrierMeta(dataDir: string, carrier: CarrierId): CarrierScanMeta {
  const filePath = carrierMetaPath(dataDir, carrier);
  if (!existsSync(filePath)) return createEmptyCarrierMeta(carrier);
  return JSON.parse(readFileSync(filePath, 'utf8')) as CarrierScanMeta;
}

export function writeCarrierMeta(dataDir: string, meta: CarrierScanMeta): void {
  atomicWriteFile(carrierMetaPath(dataDir, meta.carrier), `${JSON.stringify(meta, null, 2)}\n`);
}

export function readGlobalMeta(dataDir: string): GlobalMeta | null {
  const filePath = globalMetaPath(dataDir);
  if (!existsSync(filePath)) return null;
  return JSON.parse(readFileSync(filePath, 'utf8')) as GlobalMeta;
}

export function writeGlobalMeta(dataDir: string, meta: GlobalMeta): void {
  atomicWriteFile(globalMetaPath(dataDir), `${JSON.stringify(meta, null, 2)}\n`);
}

export function rebuildGlobalMeta(dataDir: string, nowIso = new Date().toISOString()): GlobalMeta {
  const carriers = {} as Record<CarrierId, CarrierScanMeta>;
  let total_active = 0;
  let total_lockers_active = 0;
  let total_pudo_active = 0;
  let total_removed = 0;
  let last_scan_at: string | null = null;

  for (const id of CARRIER_IDS) {
    const meta = readCarrierMeta(dataDir, id);
    carriers[id] = meta;
    total_active += meta.total_active;
    total_lockers_active += meta.lockers_active;
    total_pudo_active += meta.pudo_active;
    total_removed += meta.total_removed;
    if (meta.last_scan_finished_at && (!last_scan_at || meta.last_scan_finished_at > last_scan_at)) {
      last_scan_at = meta.last_scan_finished_at;
    }
  }

  const globalMeta: GlobalMeta = {
    schema_version: 1,
    project: 'paczkomapa',
    license_code: 'AGPL-3.0-or-later',
    license_data: 'ODbL-1.0',
    generated_at: nowIso,
    last_scan_at,
    total_active,
    total_lockers_active,
    total_pudo_active,
    total_removed,
    carriers,
  };

  writeGlobalMeta(dataDir, globalMeta);
  return globalMeta;
}

export function osmPoisPath(dataDir: string): string {
  return join(dataDir, 'osm', 'pois.jsonl');
}

export function readOsmPois(dataDir: string): OsmPoi[] {
  const filePath = osmPoisPath(dataDir);
  if (!existsSync(filePath)) return [];
  return readFileSync(filePath, 'utf8')
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as OsmPoi);
}

export function writeOsmPois(dataDir: string, pois: readonly OsmPoi[]): void {
  const sorted = [...pois].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  atomicWriteFile(osmPoisPath(dataDir), sorted.map((p) => `${JSON.stringify(p)}\n`).join(''));
}
