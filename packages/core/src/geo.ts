import type { ApiParcelPoint, CarrierScanMeta, ParcelPoint } from './types.js';

const EARTH_RADIUS_KM = 6371.0088;

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export interface BBox {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
}

export function inBBox(lat: number, lon: number, bbox: BBox): boolean {
  return lat >= bbox.minLat && lat <= bbox.maxLat && lon >= bbox.minLon && lon <= bbox.maxLon;
}

export function parseBBox(raw: string): BBox | null {
  const parts = raw.split(',').map((v) => Number(v.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [minLon, minLat, maxLon, maxLat] = parts as [number, number, number, number];
  if (minLon > maxLon || minLat > maxLat) return null;
  return { minLon, minLat, maxLon, maxLat };
}

/**
 * Deterministic 64-bucket FNV-1a shard ID (`00`..`3f`).
 * Keep in sync with `packages/web/src/shard.ts`.
 */
export function shardBucketForId(id: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const bucket = (hash >>> 0) & 0x3f;
  return bucket.toString(16).padStart(2, '0');
}

export function withLastScannedAt(
  point: ParcelPoint,
  meta: Pick<CarrierScanMeta, 'last_success_at' | 'last_scan_finished_at'> | null | undefined,
): ApiParcelPoint {
  return {
    ...point,
    last_scanned_at: meta?.last_success_at ?? meta?.last_scan_finished_at ?? null,
  };
}

export function formatAddressLine(point: Pick<ParcelPoint, 'address'>): string {
  const streetPart = [point.address.street, point.address.building].filter(Boolean).join(' ');
  const cityPart = [point.address.postal_code, point.address.city].filter(Boolean).join(' ');
  return [streetPart, cityPart].filter(Boolean).join(', ');
}
