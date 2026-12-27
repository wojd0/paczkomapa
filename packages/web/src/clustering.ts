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

const PIN_SLOT_WIDTH_PX = 33;
const PIN_SLOT_HEIGHT_PX = 39;
const SEARCH_STEP_PX = 6;
const SEARCH_ANGLES = 24;

function toWorldPixel(lat: number, lon: number, worldPx: number): [number, number] {
  const sin = Math.sin((lat * Math.PI) / 180);
  return [
    ((lon + 180) / 360) * worldPx,
    (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * worldPx,
  ];
}

function fromWorldPixel(x: number, y: number, worldPx: number): [number, number] {
  return [
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / worldPx))) * 180) / Math.PI,
    (x / worldPx) * 360 - 180,
  ];
}

export function spreadColocatedPoints<T extends { id: string; lat: number; lon: number }>(
  items: readonly T[],
  zoom: number,
): PositionedPoint<T>[] {
  const out: PositionedPoint<T>[] = items.map((item) => ({
    item,
    displayLat: item.lat,
    displayLon: item.lon,
  }));
  if (zoom < 17 || items.length < 2) return out;

  const worldPx = 256 * Math.pow(2, zoom);
  const grid = new Map<string, [number, number][]>();

  const isFree = (x: number, y: number) => {
    const col = Math.floor(x / PIN_SLOT_WIDTH_PX);
    const row = Math.floor(y / PIN_SLOT_HEIGHT_PX);
    for (let c = col - 1; c <= col + 1; c++) {
      for (let r = row - 1; r <= row + 1; r++) {
        for (const [px, py] of grid.get(`${c}:${r}`) ?? []) {
          if (Math.abs(px - x) < PIN_SLOT_WIDTH_PX && Math.abs(py - y) < PIN_SLOT_HEIGHT_PX) {
            return false;
          }
        }
      }
    }
    return true;
  };

  const occupy = (x: number, y: number) => {
    const key = `${Math.floor(x / PIN_SLOT_WIDTH_PX)}:${Math.floor(y / PIN_SLOT_HEIGHT_PX)}`;
    const cell = grid.get(key);
    if (cell) cell.push([x, y]);
    else grid.set(key, [[x, y]]);
  };

  const findSlot = (x: number, y: number): [number, number] => {
    if (isFree(x, y)) return [x, y];
    for (let radius = SEARCH_STEP_PX; ; radius += SEARCH_STEP_PX) {
      for (let k = 0; k < SEARCH_ANGLES; k++) {
        const angle = (2 * Math.PI * k) / SEARCH_ANGLES - Math.PI / 2;
        const cx = x + Math.cos(angle) * radius;
        const cy = y + Math.sin(angle) * radius;
        if (isFree(cx, cy)) return [cx, cy];
      }
    }
  };

  const order = items
    .map((_, idx) => idx)
    .sort((a, b) => items[a]!.id.localeCompare(items[b]!.id));

  for (const idx of order) {
    const item = items[idx]!;
    const [x, y] = toWorldPixel(item.lat, item.lon, worldPx);
    const [slotX, slotY] = findSlot(x, y);
    occupy(slotX, slotY);
    if (slotX === x && slotY === y) continue;
    const [displayLat, displayLon] = fromWorldPixel(slotX, slotY, worldPx);
    out[idx] = { item, displayLat, displayLon };
  }

  return out;
}
