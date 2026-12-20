import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import {
  CARRIER_IDS,
  CARRIER_INFO,
  haversineKm,
  inBBox,
  parseBBox,
  readCarrierMeta,
  readCarrierPoints,
  readGlobalMeta,
  rebuildGlobalMeta,
  withLastScannedAt,
  type ApiParcelPoint,
  type CarrierId,
  type GlobalMeta,
} from '@paczkomapa/core';
import {
  GOOGLE_MY_MAPS_MAX_POINTS,
  appleMapsUrl,
  buildKmz,
  googleMapsUrl,
  osmUrl,
  toAppleVCard,
  toCsv,
  toGeoJsonString,
  toGpx,
  toKml,
  toOsmXml,
} from '@paczkomapa/exporters';
import { Hono } from 'hono';
import { cors } from 'hono/cors';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.gpx': 'application/gpx+xml; charset=utf-8',
  '.kml': 'application/vnd.google-earth.kml+xml; charset=utf-8',
  '.kmz': 'application/vnd.google-earth.kmz',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.osm': 'application/xml; charset=utf-8',
  '.vcf': 'text/vcard; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

export interface PointStore {
  globalMeta: GlobalMeta;
  allPoints: ApiParcelPoint[];
  byId: Map<string, ApiParcelPoint>;
  loadedAt: string;
}

export function loadPointStore(dataDir: string): PointStore {
  const globalMeta = readGlobalMeta(dataDir) ?? rebuildGlobalMeta(dataDir);
  const allPoints: ApiParcelPoint[] = [];
  const byId = new Map<string, ApiParcelPoint>();

  for (const carrier of CARRIER_IDS) {
    const meta = readCarrierMeta(dataDir, carrier);
    const points = readCarrierPoints(dataDir, carrier);
    for (const p of points) {
      const apiPoint = withLastScannedAt(p, meta);
      allPoints.push(apiPoint);
      byId.set(apiPoint.id, apiPoint);
    }
  }

  return {
    globalMeta,
    allPoints,
    byId,
    loadedAt: new Date().toISOString(),
  };
}

export interface PointFilterQuery {
  carriers?: Set<CarrierId>;
  type?: 'locker' | 'pudo';
  is247?: boolean;
  includeRemoved?: boolean;
  q?: string;
  city?: string;
  lat?: number;
  lon?: number;
  radiusKm?: number;
  bbox?: { minLon: number; minLat: number; maxLon: number; maxLat: number };
}

export interface MatchedPoint {
  point: ApiParcelPoint;
  distance_km?: number;
}

export function filterPoints(
  points: readonly ApiParcelPoint[],
  filter: PointFilterQuery,
): MatchedPoint[] {
  const qLower = filter.q?.trim().toLowerCase();
  const cityLower = filter.city?.trim().toLowerCase();
  const hasRadius =
    typeof filter.lat === 'number' &&
    typeof filter.lon === 'number' &&
    Number.isFinite(filter.lat) &&
    Number.isFinite(filter.lon);
  const radiusKm = Math.min(Math.max(filter.radiusKm ?? 5, 0.05), 100);

  const matches: MatchedPoint[] = [];
  for (const p of points) {
    if (!filter.includeRemoved && p.status === 'removed') continue;
    if (filter.carriers && filter.carriers.size > 0 && !filter.carriers.has(p.carrier)) continue;
    if (filter.type && p.type !== filter.type) continue;
    if (filter.is247 && !p.is_24_7) continue;
    if (cityLower && !(p.address.city?.toLowerCase().includes(cityLower))) continue;
    if (filter.bbox && !inBBox(p.lat, p.lon, filter.bbox)) continue;

    if (qLower) {
      const hay = [
        p.external_id,
        p.name,
        p.address.city,
        p.address.street,
        p.address.postal_code,
        p.partner,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(qLower)) continue;
    }

    if (hasRadius) {
      const dist = haversineKm(filter.lat!, filter.lon!, p.lat, p.lon);
      if (dist > radiusKm) continue;
      matches.push({ point: p, distance_km: Math.round(dist * 1000) / 1000 });
    } else {
      matches.push({ point: p });
    }
  }

  if (hasRadius) {
    matches.sort((a, b) => (a.distance_km ?? 0) - (b.distance_km ?? 0));
  }
  return matches;
}

function parseCarrierFilter(raw: string | undefined): Set<CarrierId> | undefined {
  if (!raw) return undefined;
  const set = new Set<CarrierId>();
  for (const part of raw.split(',')) {
    const id = part.trim() as CarrierId;
    if ((CARRIER_IDS as readonly string[]).includes(id)) set.add(id);
  }
  return set.size > 0 ? set : undefined;
}

function safeStaticFile(rootDir: string, reqPath: string): string | null {
  const cleanRel = normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, '').replace(/^\/+/, '');
  const rootResolved = resolve(rootDir);
  const full = resolve(rootResolved, cleanRel);
  if (!full.startsWith(rootResolved)) return null;
  if (existsSync(full) && statSync(full).isFile()) return full;
  return null;
}

export interface ServerHandle {
  app: Hono;
  reload(): void;
  getStore(): PointStore;
}

export function createApp(options: {
  dataDir: string;
  staticDataDir?: string;
  webDistDir?: string;
  exportsDir?: string;
}): ServerHandle {
  let store = loadPointStore(options.dataDir);
  const app = new Hono();

  app.use('/api/*', cors());

  app.get('/health', (c) =>
    c.json({
      status: 'ok',
      loaded_at: store.loadedAt,
      last_scan_at: store.globalMeta.last_scan_at,
      total_active: store.globalMeta.total_active,
    }),
  );

  app.get('/api/v1/meta', (c) => c.json(store.globalMeta));

  app.get('/api/v1/carriers', (c) => {
    const carriers = CARRIER_IDS.map((id) => ({
      ...store.globalMeta.carriers[id],
      color: CARRIER_INFO[id].color,
      short_name: CARRIER_INFO[id].short_name,
      homepage: CARRIER_INFO[id].homepage,
    }));
    return c.json({
      generated_at: store.globalMeta.generated_at,
      last_scan_at: store.globalMeta.last_scan_at,
      carriers,
    });
  });

  app.get('/api/v1/points', (c) => {
    const q = c.req.query();
    const limit = Math.min(Math.max(Number(q['limit'] ?? 50) || 50, 1), 500);
    const offset = Math.max(Number(q['offset'] ?? 0) || 0, 0);
    const lat = q['lat'] !== undefined ? Number(q['lat']) : undefined;
    const lon = q['lon'] !== undefined ? Number(q['lon']) : undefined;
    const radiusKm = q['radius_km'] !== undefined ? Number(q['radius_km']) : undefined;
    const bbox = q['bbox'] ? parseBBox(q['bbox']) ?? undefined : undefined;
    const type = q['type'] === 'locker' || q['type'] === 'pudo' ? q['type'] : undefined;

    if (q['bbox'] && !bbox) {
      return c.json({ error: 'Invalid bbox format. Use minLon,minLat,maxLon,maxLat.' }, 400);
    }

    const matched = filterPoints(store.allPoints, {
      carriers: parseCarrierFilter(q['carrier']),
      type,
      is247: q['is_24_7'] === 'true' || q['is_24_7'] === '1',
      includeRemoved: q['include_removed'] === 'true' || q['include_removed'] === '1',
      q: q['q'],
      city: q['city'],
      lat,
      lon,
      radiusKm: radiusKm !== undefined ? Math.min(radiusKm, 50) : undefined,
      bbox,
    });

    const slice = matched.slice(offset, offset + limit).map((m) =>
      m.distance_km !== undefined ? { ...m.point, distance_km: m.distance_km } : m.point,
    );

    return c.json({
      meta: {
        last_scan_at: store.globalMeta.last_scan_at,
        total: matched.length,
        returned: slice.length,
        offset,
        limit,
      },
      items: slice,
    });
  });

  app.get('/api/v1/points/:id', (c) => {
    const rawId = decodeURIComponent(c.req.param('id'));
    const point = store.byId.get(rawId);
    if (!point) {
      return c.json({ error: 'Point not found', id: rawId }, 404);
    }
    return c.json({
      ...point,
      links: {
        google_maps: googleMapsUrl(point.lat, point.lon, point.name),
        apple_maps: appleMapsUrl(point.lat, point.lon, point.name),
        openstreetmap: osmUrl(point.lat, point.lon),
      },
    });
  });

  app.get('/api/v1/export', (c) => {
    const q = c.req.query();
    const format = (q['format'] ?? 'geojson').toLowerCase();
    const lat = q['lat'] !== undefined ? Number(q['lat']) : undefined;
    const lon = q['lon'] !== undefined ? Number(q['lon']) : undefined;
    const radiusKm = q['radius_km'] !== undefined ? Number(q['radius_km']) : undefined;
    const bbox = q['bbox'] ? parseBBox(q['bbox']) ?? undefined : undefined;
    const type = q['type'] === 'locker' || q['type'] === 'pudo' ? q['type'] : undefined;

    const matched = filterPoints(store.allPoints, {
      carriers: parseCarrierFilter(q['carrier']),
      type,
      is247: q['is_24_7'] === 'true' || q['is_24_7'] === '1',
      includeRemoved: false,
      q: q['q'],
      city: q['city'],
      lat,
      lon,
      radiusKm,
      bbox,
    });

    const maxExport = Number(q['limit'] ?? 20_000) || 20_000;
    const truncated = matched.length > maxExport;
    const items = matched.slice(0, maxExport).map((m) => m.point);
    const headers: Record<string, string> = {
      'X-PaczkoMapa-Total': String(matched.length),
      'X-PaczkoMapa-Returned': String(items.length),
      'X-PaczkoMapa-Truncated': String(truncated),
    };

    switch (format) {
      case 'geojson':
        return new Response(toGeoJsonString(items, { osmTags: q['osm'] === 'true' }), {
          headers: {
            ...headers,
            'Content-Type': 'application/geo+json; charset=utf-8',
            'Content-Disposition': 'attachment; filename="paczkomapa.geojson"',
          },
        });
      case 'gpx':
        return new Response(toGpx(items), {
          headers: {
            ...headers,
            'Content-Type': 'application/gpx+xml; charset=utf-8',
            'Content-Disposition': 'attachment; filename="paczkomapa.gpx"',
          },
        });
      case 'kml': {
        const subset = items.slice(0, GOOGLE_MY_MAPS_MAX_POINTS);
        return new Response(toKml(subset), {
          headers: {
            ...headers,
            'X-PaczkoMapa-Returned': String(subset.length),
            'X-PaczkoMapa-Truncated': String(matched.length > subset.length),
            'X-PaczkoMapa-Note': 'Google My Maps limits each layer to 2,000 points.',
            'Content-Type': 'application/vnd.google-earth.kml+xml; charset=utf-8',
            'Content-Disposition': 'attachment; filename="paczkomapa.kml"',
          },
        });
      }
      case 'kmz': {
        const subset = items.slice(0, GOOGLE_MY_MAPS_MAX_POINTS);
        const kmz = buildKmz(toKml(subset));
        return new Response(Buffer.from(kmz), {
          headers: {
            ...headers,
            'X-PaczkoMapa-Returned': String(subset.length),
            'X-PaczkoMapa-Truncated': String(matched.length > subset.length),
            'X-PaczkoMapa-Note': 'Google My Maps limits each layer to 2,000 points.',
            'Content-Type': 'application/vnd.google-earth.kmz',
            'Content-Disposition': 'attachment; filename="paczkomapa.kmz"',
          },
        });
      }
      case 'osm':
        return new Response(toOsmXml(items), {
          headers: {
            ...headers,
            'Content-Type': 'application/xml; charset=utf-8',
            'Content-Disposition': 'attachment; filename="paczkomapa.osm"',
          },
        });
      case 'csv':
        return new Response(toCsv(items, { bom: true }), {
          headers: {
            ...headers,
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="paczkomapa.csv"',
          },
        });
      case 'vcf': {
        const subset = items.slice(0, 200);
        return new Response(toAppleVCard(subset), {
          headers: {
            ...headers,
            'X-PaczkoMapa-Returned': String(subset.length),
            'X-PaczkoMapa-Truncated': String(matched.length > subset.length),
            'Content-Type': 'text/vcard; charset=utf-8',
            'Content-Disposition': 'attachment; filename="paczkomapa.vcf"',
          },
        });
      }
      default:
        return c.json(
          { error: `Unsupported format "${format}". Allowed: geojson, gpx, kml, kmz, osm, csv, vcf.` },
          400,
        );
    }
  });

  // Serve prebuilt exports, static API/indexes & static web app if available
  app.get('*', (c) => {
    const reqPath = c.req.path;
    const isDataAsset =
      reqPath.startsWith('/api/') ||
      reqPath.startsWith('/data/') ||
      reqPath.startsWith('/exports/');

    if (options.exportsDir && reqPath.startsWith('/exports/')) {
      const file = safeStaticFile(options.exportsDir, reqPath.slice('/exports/'.length));
      if (file) {
        const mime = MIME_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
        return new Response(readFileSync(file), { headers: { 'Content-Type': mime } });
      }
    }

    if (isDataAsset && options.staticDataDir) {
      const file = safeStaticFile(options.staticDataDir, reqPath);
      if (file) {
        const mime = MIME_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
        return new Response(readFileSync(file), { headers: { 'Content-Type': mime } });
      }
    }

    if (options.webDistDir) {
      const candidate = reqPath === '/' ? 'index.html' : reqPath;
      const directFile = safeStaticFile(options.webDistDir, candidate);
      if (directFile) {
        const mime = MIME_TYPES[extname(directFile).toLowerCase()] ?? 'application/octet-stream';
        return new Response(readFileSync(directFile), { headers: { 'Content-Type': mime } });
      }
      if (!isDataAsset) {
        const indexFile = safeStaticFile(options.webDistDir, 'index.html');
        if (indexFile) {
          return new Response(readFileSync(indexFile), {
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        }
      }
    }

    return c.json({ error: 'Not found', path: reqPath }, 404);
  });

  return {
    app,
    reload() {
      store = loadPointStore(options.dataDir);
    },
    getStore() {
      return store;
    },
  };
}
