import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import {
  CARRIER_IDS,
  CARRIER_INFO,
  detectIs247,
  readCarrierMeta,
  readApiPoints,
  rebuildGlobalMeta,
  shardBucketForId,
  type ApiParcelPoint,
  type CarrierId,
  type GlobalMeta,
} from '@paczkomapa/core';
import { toCsv } from './csv.js';
import { toGeoJsonString } from './geojson.js';
import { toGpx } from './gpx.js';
import { exportGoogleMyMapsPacks, type KmzPackFile } from './kml.js';

/**
 * Compact tuple per active point for fast browser loading & Supercluster indexing:
 * `[external_id, lat_e5, lon_e5, type_num (0=locker,1=pudo), name_or_empty, city_idx (-1 if none), postal_or_empty, is_24_7 (0|1), hours_idx (-1 if none or 24/7)]`
 */
export type CompactPointRow = [string, number, number, 0 | 1, string, number, string, 0 | 1, number];

export interface CompactCarrierIndex {
  carrier: CarrierId;
  last_scanned_at: string | null;
  cities: string[];
  hours: string[];
  rows: CompactPointRow[];
}

export interface ExportManifestEntry {
  carrier: CarrierId;
  display_name: string;
  active_count: number;
  lockers_count: number;
  pudo_count: number;
  files: {
    gpx_lockers?: { path: string; bytes: number; count: number };
    geojson_osm_lockers?: { path: string; bytes: number; count: number };
    csv_all: { path: string; bytes: number; count: number };
    google_mymaps_kmz: KmzPackFile[];
  };
}

export interface ExportsManifest {
  generated_at: string;
  last_scan_at: string | null;
  license: 'ODbL-1.0';
  carriers: ExportManifestEntry[];
}

export function buildCompactIndex(
  carrier: CarrierId,
  points: readonly ApiParcelPoint[],
  lastScannedAt: string | null,
): CompactCarrierIndex {
  const cities: string[] = [];
  const cityToIdx = new Map<string, number>();
  const hours: string[] = [];
  const hoursToIdx = new Map<string, number>();
  const rows: CompactPointRow[] = [];

  for (const p of points) {
    if (p.status !== 'active') continue;
    let cityIdx = -1;
    const city = p.address.city;
    if (city) {
      const existing = cityToIdx.get(city);
      if (existing !== undefined) {
        cityIdx = existing;
      } else {
        cityIdx = cities.length;
        cityToIdx.set(city, cityIdx);
        cities.push(city);
      }
    }
    const latE5 = Math.round(p.lat * 100_000);
    const lonE5 = Math.round(p.lon * 100_000);
    const typeNum: 0 | 1 = p.type === 'locker' ? 0 : 1;
    const is247: 0 | 1 = (p.opening_hours ? detectIs247(p.opening_hours) : Boolean(p.is_24_7)) ? 1 : 0;
    let hoursIdx = -1;
    const openingHours = p.opening_hours?.trim();
    if (openingHours && !is247) {
      const existing = hoursToIdx.get(openingHours);
      if (existing !== undefined) {
        hoursIdx = existing;
      } else {
        hoursIdx = hours.length;
        hoursToIdx.set(openingHours, hoursIdx);
        hours.push(openingHours);
      }
    }
    rows.push([
      p.external_id,
      latE5,
      lonE5,
      typeNum,
      p.name,
      cityIdx,
      p.address.postal_code ?? '',
      is247,
      hoursIdx,
    ]);
  }

  return {
    carrier,
    last_scanned_at: lastScannedAt,
    cities,
    hours,
    rows,
  };
}

export interface BuildStaticBundleResult {
  globalMeta: GlobalMeta;
  manifest: ExportsManifest;
  totalShards: number;
}

/**
 * Static export files larger than this threshold are automatically packaged as `.zip`
 * so every asset stays well below Cloudflare Pages' 25 MiB per-file limit.
 */
export const MAX_UNCOMPRESSED_EXPORT_BYTES = 15 * 1024 * 1024;

function writeExportFile(
  dir: string,
  filename: string,
  publicDirPath: string,
  content: string,
  maxUncompressedBytes: number,
): { path: string; bytes: number } {
  const raw = strToU8(content);
  if (raw.byteLength > maxUncompressedBytes) {
    const zipName = `${filename}.zip`;
    const zipped = zipSync({ [filename]: raw }, { level: 6 });
    writeFileSync(join(dir, zipName), zipped);
    return {
      path: `${publicDirPath}/${zipName}`,
      bytes: zipped.byteLength,
    };
  }
  writeFileSync(join(dir, filename), raw);
  return {
    path: `${publicDirPath}/${filename}`,
    bytes: raw.byteLength,
  };
}

export function buildStaticBundle(
  dataDir: string,
  outDir: string,
  options: { generateExports?: boolean; nowIso?: string; maxUncompressedExportBytes?: number } = {},
): BuildStaticBundleResult {
  const nowIso = options.nowIso ?? new Date().toISOString();
  const generateExports = options.generateExports ?? true;
  const maxUncompressedExportBytes =
    options.maxUncompressedExportBytes ?? MAX_UNCOMPRESSED_EXPORT_BYTES;

  const apiDir = join(outDir, 'api', 'v1');
  const shardsRoot = join(apiDir, 'shards');
  const indexDir = join(outDir, 'data', 'index');
  const exportsDir = join(outDir, 'exports');

  rmSync(shardsRoot, { recursive: true, force: true });
  rmSync(indexDir, { recursive: true, force: true });
  mkdirSync(apiDir, { recursive: true });
  mkdirSync(indexDir, { recursive: true });
  if (generateExports) {
    rmSync(exportsDir, { recursive: true, force: true });
    mkdirSync(exportsDir, { recursive: true });
  }

  const globalMeta = rebuildGlobalMeta(dataDir, nowIso);
  writeFileSync(join(apiDir, 'meta.json'), `${JSON.stringify(globalMeta, null, 2)}\n`, 'utf8');

  const carriersSummary = CARRIER_IDS.map((id) => {
    const info = CARRIER_INFO[id];
    const meta = readCarrierMeta(dataDir, id);
    return {
      ...meta,
      color: info.color,
      short_name: info.short_name,
      homepage: info.homepage,
      index_url: `/data/index/${id}.compact.json`,
      shard_base_url: `/api/v1/shards/${id}/`,
    };
  });
  writeFileSync(
    join(apiDir, 'carriers.json'),
    `${JSON.stringify({ generated_at: nowIso, last_scan_at: globalMeta.last_scan_at, carriers: carriersSummary }, null, 2)}\n`,
    'utf8',
  );

  const manifestEntries: ExportManifestEntry[] = [];
  let totalShards = 0;
  const pointsByCarrier = readApiPoints(dataDir);

  for (const carrier of CARRIER_IDS) {
    const meta = readCarrierMeta(dataDir, carrier);
    const apiPoints = pointsByCarrier[carrier];
    const activePoints = apiPoints.filter((p) => p.status === 'active');
    const lockers = activePoints.filter((p) => p.type === 'locker');

    // Compact map index
    const compact = buildCompactIndex(
      carrier,
      activePoints,
      meta.last_success_at ?? meta.last_scan_finished_at,
    );
    writeFileSync(join(indexDir, `${carrier}.compact.json`), JSON.stringify(compact), 'utf8');

    // 64 deterministic detail shards
    const shardDir = join(shardsRoot, carrier);
    mkdirSync(shardDir, { recursive: true });
    const buckets = new Map<string, Record<string, ApiParcelPoint>>();
    for (const p of activePoints) {
      const bucket = shardBucketForId(p.id);
      let mapObj = buckets.get(bucket);
      if (!mapObj) {
        mapObj = {};
        buckets.set(bucket, mapObj);
      }
      mapObj[p.external_id] = p;
    }
    for (const [bucket, obj] of buckets) {
      writeFileSync(join(shardDir, `${bucket}.json`), JSON.stringify(obj), 'utf8');
      totalShards++;
    }

    if (generateExports && activePoints.length > 0) {
      const carrierExportDir = join(exportsDir, carrier);
      const carrierPublicPath = `/exports/${carrier}`;
      mkdirSync(carrierExportDir, { recursive: true });

      const csvFile = writeExportFile(
        carrierExportDir,
        `${carrier}-all.csv`,
        carrierPublicPath,
        toCsv(activePoints, { bom: true }),
        maxUncompressedExportBytes,
      );

      let gpxInfo: ExportManifestEntry['files']['gpx_lockers'];
      let geojsonInfo: ExportManifestEntry['files']['geojson_osm_lockers'];
      if (lockers.length > 0) {
        const gpxFile = writeExportFile(
          carrierExportDir,
          `${carrier}-lockers.gpx`,
          carrierPublicPath,
          toGpx(lockers, {
            name: `${CARRIER_INFO[carrier].display_name} — automaty paczkowe`,
            generatedAt: nowIso,
          }),
          maxUncompressedExportBytes,
        );
        gpxInfo = {
          ...gpxFile,
          count: lockers.length,
        };

        const gjFile = writeExportFile(
          carrierExportDir,
          `${carrier}-lockers-osm.geojson`,
          carrierPublicPath,
          toGeoJsonString(lockers, {
            name: `${CARRIER_INFO[carrier].display_name} — automaty (OSM tags)`,
            osmTags: true,
            generatedAt: nowIso,
          }),
          maxUncompressedExportBytes,
        );
        geojsonInfo = {
          ...gjFile,
          count: lockers.length,
        };
      }

      // Google My Maps KMZ chunks (lockers only if >12k, or all if smaller — actually lockers are ideal for Google My Maps!)
      const kmzTarget = lockers.length > 0 ? lockers : activePoints;
      const kmzDir = join(exportsDir, 'google-mymaps', carrier);
      const kmzFiles = exportGoogleMyMapsPacks(kmzTarget, kmzDir, {
        prefix: lockers.length > 0 ? 'lockers' : 'all',
      }).map((f) => ({
        ...f,
        filename: `/exports/google-mymaps/${carrier}/${f.filename}`,
      }));

      manifestEntries.push({
        carrier,
        display_name: CARRIER_INFO[carrier].display_name,
        active_count: activePoints.length,
        lockers_count: lockers.length,
        pudo_count: activePoints.length - lockers.length,
        files: {
          gpx_lockers: gpxInfo,
          geojson_osm_lockers: geojsonInfo,
          csv_all: {
            ...csvFile,
            count: activePoints.length,
          },
          google_mymaps_kmz: kmzFiles,
        },
      });
    }
  }

  const manifest: ExportsManifest = {
    generated_at: nowIso,
    last_scan_at: globalMeta.last_scan_at,
    license: 'ODbL-1.0',
    carriers: manifestEntries,
  };

  if (generateExports) {
    writeFileSync(join(exportsDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  }

  return { globalMeta, manifest, totalShards };
}
