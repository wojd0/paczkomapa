import { CARRIER_ORDER, type CarrierId } from './types';

/**
 * Supercluster config aligned 1:1 with Leaflet's 256px tile pixels (`extent: 256`).
 * The default extent of 512 effectively halves the pixel radius on Leaflet maps.
 */
export const CLUSTER_CONFIG = {
  extent: 256,
  radius: 82,
  maxZoom: 16,
  minPoints: 2,
} as const;

export const CARRIER_BIT: Record<CarrierId, number> = {
  inpost: 1 << 0,
  orlen: 1 << 1,
  poczta_polska: 1 << 2,
  dpd: 1 << 3,
  gls: 1 << 4,
  dhl: 1 << 5,
};

export function carriersFromMask(mask: number): CarrierId[] {
  const out: CarrierId[] = [];
  for (const id of CARRIER_ORDER) {
    if ((mask & CARRIER_BIT[id]) !== 0) out.push(id);
  }
  return out;
}

export function singleCarrierFromMask(mask: number): CarrierId | null {
  if (mask === 0 || (mask & (mask - 1)) !== 0) return null;
  for (const id of CARRIER_ORDER) {
    if (mask === CARRIER_BIT[id]) return id;
  }
  return null;
}

export function formatClusterCount(count: number): string {
  if (count < 1000) return String(count);
  if (count < 10_000) {
    const k = count / 1000;
    const rounded = Math.round(k * 10) / 10;
    return Number.isInteger(rounded) ? `${rounded}k` : `${rounded.toFixed(1)}k`;
  }
  return `${Math.round(count / 1000)}k`;
}

export type ClusterTier = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

export interface ClusterVisualSpec {
  size: number;
  tier: ClusterTier;
  label: string;
  singleCarrier: CarrierId | null;
}

export function clusterVisualSpec(count: number, singleCarrier: CarrierId | null): ClusterVisualSpec {
  const label = formatClusterCount(count);
  if (count >= 25_000) return { size: 54, tier: 'xl', label, singleCarrier };
  if (count >= 5000) return { size: 48, tier: 'lg', label, singleCarrier };
  if (count >= 500) return { size: 42, tier: 'md', label, singleCarrier };
  if (count >= 50) return { size: 36, tier: 'sm', label, singleCarrier };
  return { size: 30, tier: 'xs', label, singleCarrier };
}

export interface PositionedPoint<T> {
  item: T;
  displayLat: number;
  displayLon: number;
}

const COLOCATION_THRESHOLD_DEG = 0.00014; // ~15m latitude (~10m lon in Poland)

/**
 * Fans out co-located unclustered points (e.g. multiple carriers inside one store)
 * into a non-overlapping deterministic ring at street zoom (`zoom >= 17`) without
 * mutating the underlying record coordinates or missing points across grid boundaries.
 */
export function spreadColocatedPoints<T extends { lat: number; lon: number }>(
  items: readonly T[],
  zoom: number,
): PositionedPoint<T>[] {
  if (zoom < 17 || items.length < 2) {
    return items.map((item) => ({ item, displayLat: item.lat, displayLon: item.lon }));
  }

  const visited = new Uint8Array(items.length);
  const groups: number[][] = [];
  const cosRef = Math.max(0.2, Math.cos((items[0]!.lat * Math.PI) / 180));
  const threshSq = COLOCATION_THRESHOLD_DEG * COLOCATION_THRESHOLD_DEG;

  for (let i = 0; i < items.length; i++) {
    if (visited[i]) continue;
    visited[i] = 1;
    const seed = items[i]!;
    const group = [i];
    for (let j = i + 1; j < items.length; j++) {
      if (visited[j]) continue;
      const other = items[j]!;
      const dLat = other.lat - seed.lat;
      const dLon = (other.lon - seed.lon) * cosRef;
      if (dLat * dLat + dLon * dLon <= threshSq) {
        visited[j] = 1;
        group.push(j);
      }
    }
    if (group.length >= 2) groups.push(group);
  }

  const out: PositionedPoint<T>[] = items.map((item) => ({
    item,
    displayLat: item.lat,
    displayLon: item.lon,
  }));

  const worldPx = 256 * Math.pow(2, zoom);

  for (const indices of groups) {
    const count = indices.length;
    // Guarantee >= 34px chord separation between neighboring pin centers
    const ringPx = Math.max(20, Math.ceil(34 / (2 * Math.sin(Math.PI / count))));
    for (let k = 0; k < count; k++) {
      const idx = indices[k]!;
      const item = items[idx]!;
      const angle = (2 * Math.PI * k) / count - Math.PI / 2;
      const cosLat = Math.max(0.2, Math.cos((item.lat * Math.PI) / 180));
      const dLon = ((Math.cos(angle) * ringPx) / worldPx) * 360;
      const dLat = ((Math.sin(angle) * ringPx) / worldPx) * 360 * cosLat;
      out[idx] = {
        item,
        displayLat: item.lat + dLat,
        displayLon: item.lon + dLon,
      };
    }
  }

  return out;
}
