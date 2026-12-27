import type { CarrierId, PointRecord } from './types';

export interface SearchablePoint {
  record: PointRecord;
  idNorm: string;
  nameNorm: string;
  cityNorm: string;
  postalNorm: string;
  postalDigits: string;
  haystack: string;
}

export interface CityIndexEntry {
  city: string;
  cityNorm: string;
  count: number;
  bbox: [[number, number], [number, number]];
}

export interface GeocodedPlace {
  lat: number;
  lon: number;
  displayName: string;
  bbox?: [[number, number], [number, number]];
}

export function normalizeSearchText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildSearchableIndex(records: readonly PointRecord[]): SearchablePoint[] {
  const out: SearchablePoint[] = new Array(records.length);
  for (let i = 0; i < records.length; i++) {
    const r = records[i]!;
    const idNorm = normalizeSearchText(r.external_id);
    const nameNorm = normalizeSearchText(r.name);
    const cityNorm = normalizeSearchText(r.city);
    const postalNorm = normalizeSearchText(r.postal);
    const postalDigits = postalNorm.replace(/\D+/g, '');
    out[i] = {
      record: r,
      idNorm,
      nameNorm,
      cityNorm,
      postalNorm,
      postalDigits,
      haystack: `${idNorm} ${nameNorm} ${cityNorm} ${postalNorm} ${postalDigits}`,
    };
  }
  return out;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function computeRobustBBox(
  lats: number[],
  lons: number[],
): [[number, number], [number, number]] {
  const medLat = median(lats);
  const medLon = median(lons);
  const cosLat = Math.max(0.2, Math.cos((medLat * Math.PI) / 180));
  const maxDeg = 0.225; // ~25 km radius around the city's median point

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  let kept = 0;

  for (let i = 0; i < lats.length; i++) {
    const lat = lats[i]!;
    const lon = lons[i]!;
    if (Math.abs(lat - medLat) <= maxDeg && Math.abs(lon - medLon) * cosLat <= maxDeg) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      kept++;
    }
  }

  if (kept === 0) {
    return [
      [Math.min(...lats), Math.min(...lons)],
      [Math.max(...lats), Math.max(...lons)],
    ];
  }
  return [
    [minLat, minLon],
    [maxLat, maxLon],
  ];
}

export function buildCityIndex(records: readonly PointRecord[]): CityIndexEntry[] {
  const byNorm = new Map<
    string,
    { names: Map<string, number>; lats: number[]; lons: number[] }
  >();

  for (const r of records) {
    const rawCity = r.city.trim();
    if (!rawCity) continue;
    const norm = normalizeSearchText(rawCity);
    if (norm.length < 2) continue;

    let entry = byNorm.get(norm);
    if (!entry) {
      entry = { names: new Map(), lats: [], lons: [] };
      byNorm.set(norm, entry);
    }
    entry.names.set(rawCity, (entry.names.get(rawCity) ?? 0) + 1);
    entry.lats.push(r.lat);
    entry.lons.push(r.lon);
  }

  const out: CityIndexEntry[] = [];
  for (const [cityNorm, entry] of byNorm) {
    let bestName = cityNorm;
    let bestFreq = -1;
    for (const [name, freq] of entry.names) {
      if (freq > bestFreq) {
        bestFreq = freq;
        bestName = name;
      }
    }
    out.push({
      city: bestName,
      cityNorm,
      count: entry.lats.length,
      bbox: computeRobustBBox(entry.lats, entry.lons),
    });
  }
  out.sort((a, b) => b.count - a.count);
  return out;
}

export function searchCities(
  cities: readonly CityIndexEntry[],
  query: string,
  limit = 3,
): CityIndexEntry[] {
  const qNorm = normalizeSearchText(query);
  if (qNorm.length < 2 || limit <= 0 || looksLikeAddressQuery(query)) return [];

  const matches: Array<{ rank: number; entry: CityIndexEntry }> = [];
  for (const entry of cities) {
    if (entry.cityNorm === qNorm) {
      matches.push({ rank: 3, entry });
    } else if (entry.cityNorm.startsWith(qNorm)) {
      matches.push({ rank: 2, entry });
    } else if (qNorm.length >= 4 && entry.cityNorm.includes(qNorm)) {
      matches.push({ rank: 1, entry });
    }
  }
  matches.sort((a, b) => b.rank - a.rank || b.entry.count - a.entry.count);
  return matches.slice(0, limit).map((m) => m.entry);
}

function scoreEntry(
  entry: SearchablePoint,
  qNorm: string,
  qDigits: string,
  tokens: readonly string[],
  activeCarriers: ReadonlySet<CarrierId>,
): number {
  for (const tok of tokens) {
    if (!entry.haystack.includes(tok)) return -1;
  }

  const carrierBonus = activeCarriers.has(entry.record.carrier) ? 40 : 0;

  if (entry.idNorm === qNorm) return 1000 + carrierBonus;
  if (entry.nameNorm === qNorm) return 950 + carrierBonus;
  if (entry.idNorm.startsWith(qNorm)) return 700 + carrierBonus;
  if (qDigits.length >= 4 && entry.postalDigits === qDigits) return 600 + carrierBonus;
  if (entry.postalNorm.startsWith(qNorm) || (qDigits.length >= 2 && entry.postalDigits.startsWith(qDigits))) {
    return 500 + carrierBonus;
  }
  if (entry.cityNorm === qNorm) return 450 + carrierBonus;
  if (entry.cityNorm.startsWith(qNorm)) return 350 + carrierBonus;
  if (entry.nameNorm.startsWith(qNorm)) return 250 + carrierBonus;
  if (entry.idNorm.includes(qNorm)) return 180 + carrierBonus;
  return 100 + carrierBonus;
}

export function searchPoints(
  indexed: readonly SearchablePoint[],
  query: string,
  activeCarriers: ReadonlySet<CarrierId>,
  limit = 12,
): PointRecord[] {
  const qNorm = normalizeSearchText(query);
  if (qNorm.length < 2 || limit <= 0) return [];

  const tokens = qNorm.split(' ').filter(Boolean);
  const qDigits = qNorm.replace(/\D+/g, '');
  const top: Array<{ score: number; record: PointRecord; order: number }> = [];
  let minScoreInTop = -1;

  for (let i = 0; i < indexed.length; i++) {
    const entry = indexed[i]!;
    const score = scoreEntry(entry, qNorm, qDigits, tokens, activeCarriers);
    if (score < 0) continue;

    if (top.length < limit) {
      top.push({ score, record: entry.record, order: i });
      if (top.length === limit) {
        top.sort((a, b) => b.score - a.score || a.order - b.order);
        minScoreInTop = top[top.length - 1]!.score;
      }
    } else if (score > minScoreInTop) {
      top[top.length - 1] = { score, record: entry.record, order: i };
      top.sort((a, b) => b.score - a.score || a.order - b.order);
      minScoreInTop = top[top.length - 1]!.score;
    }
  }

  top.sort((a, b) => b.score - a.score || a.order - b.order);
  return top.map((item) => item.record);
}

export function looksLikeAddressQuery(query: string): boolean {
  const trimmed = query.trim();
  if (trimmed.length < 4) return false;
  if (/^[A-Za-z]{2,4}\s+\d{2,}[A-Za-z0-9]*$/.test(trimmed)) return false;
  if (trimmed.includes(',')) return true;
  if (/\b(?:ul|al|os|aleja|ulica|plac|osiedle)\.?\s+/i.test(trimmed)) return true;
  if (/\bpl\.\s+/i.test(trimmed)) return true;
  if (trimmed.includes(' ') && /\d/.test(trimmed)) return true;
  return false;
}

export type EnterAction =
  | { type: 'click-active' }
  | { type: 'select-city'; city: CityIndexEntry }
  | { type: 'select-point'; point: PointRecord }
  | { type: 'geocode' }
  | { type: 'noop' };

export function resolveEnterAction(params: {
  trimmed: string;
  hasActiveVisibleOption: boolean;
  exactCityHit: CityIndexEntry | undefined;
  exactIdHit: PointRecord | undefined;
  exactNameHit?: PointRecord | undefined;
  topPointHit: PointRecord | undefined;
}): EnterAction {
  const { trimmed, hasActiveVisibleOption, exactCityHit, exactIdHit, exactNameHit, topPointHit } = params;
  if (trimmed.length < 2) return { type: 'noop' };
  if (hasActiveVisibleOption) return { type: 'click-active' };
  if (exactIdHit) return { type: 'select-point', point: exactIdHit };
  if (exactNameHit) return { type: 'select-point', point: exactNameHit };
  if (exactCityHit) return { type: 'select-city', city: exactCityHit };
  if (!topPointHit || looksLikeAddressQuery(trimmed)) return { type: 'geocode' };
  return { type: 'select-point', point: topPointHit };
}

function parseFiniteCoord(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function parseNominatimResult(raw: unknown): GeocodedPlace | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const first = raw[0];
  if (!first || typeof first !== 'object') return null;

  const obj = first as Record<string, unknown>;
  const lat = parseFiniteCoord(obj['lat']);
  const lon = parseFiniteCoord(obj['lon']);
  const displayName = typeof obj['display_name'] === 'string' ? obj['display_name'].trim() : '';

  if (lat === null || lon === null || !displayName) return null;
  if (lat < -85 || lat > 85 || lon < -180 || lon > 180) return null;

  let bbox: GeocodedPlace['bbox'];
  const rawBox = obj['boundingbox'];
  if (Array.isArray(rawBox) && rawBox.length === 4) {
    const south = parseFiniteCoord(rawBox[0]);
    const north = parseFiniteCoord(rawBox[1]);
    const west = parseFiniteCoord(rawBox[2]);
    const east = parseFiniteCoord(rawBox[3]);
    if (
      south !== null &&
      north !== null &&
      west !== null &&
      east !== null &&
      south <= north &&
      west <= east
    ) {
      bbox = [
        [Math.max(-85, south), Math.max(-180, west)],
        [Math.min(85, north), Math.min(180, east)],
      ];
    }
  }

  return bbox ? { lat, lon, displayName, bbox } : { lat, lon, displayName };
}
