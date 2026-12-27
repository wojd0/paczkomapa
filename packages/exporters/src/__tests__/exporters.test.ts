import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  mergeCarrierPoints,
  shardBucketForId,
  writeCarrierMeta,
  writeCarrierPoints,
  readCarrierMeta,
  type ApiParcelPoint,
} from '@paczkomapa/core';
import { unzipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildKmz,
  buildStaticBundle,
  exportGoogleMyMapsPacks,
  toAppleVCard,
  toCsv,
  toGeoJson,
  toGpx,
  toKml,
  toOsmXml,
  type CompactCarrierIndex,
} from '../index.js';

function makePoint(i: number, overrides: Partial<ApiParcelPoint> = {}): ApiParcelPoint {
  return {
    id: `inpost:WAW${i}`,
    carrier: 'inpost',
    external_id: `WAW${i}`,
    type: 'locker',
    status: 'active',
    name: `Paczkomat <WAW${i}> & "Żółć"`,
    lat: 52.2297 + i * 0.0001,
    lon: 21.0122 + i * 0.0001,
    address: {
      street: 'Marszałkowska',
      building: String(i),
      city: 'Warszawa',
      postal_code: '00-001',
      voivodeship: 'mazowieckie',
    },
    location_description: 'Obok sklepu\u0007',
    opening_hours: '24/7',
    is_24_7: true,
    wheelchair_accessible: true,
    details_enriched: true,
    content_hash: '0123456789abcdef',
    created_at: '2026-12-20T10:00:00.000Z',
    updated_at: '2026-12-20T12:00:00.000Z',
    removed_at: null,
    last_scanned_at: '2026-12-20T15:00:00.000Z',
    ...overrides,
  };
}

describe('exporters', () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  it('produces GeoJSON with OSM parcel_locker tags', () => {
    const gj = toGeoJson([makePoint(1)], { osmTags: true, generatedAt: '2026-12-20T15:00:00.000Z' });
    expect(gj.type).toBe('FeatureCollection');
    expect(gj.metadata.license).toBe('ODbL-1.0');
    const feat = gj.features[0]!;
    expect(feat.geometry.coordinates).toEqual([21.0123, 52.2298]);
    expect(feat.properties['amenity']).toBe('parcel_locker');
    expect(feat.properties['brand']).toBe('InPost');
    expect(feat.properties['opening_hours']).toBe('24/7');
    expect(feat.properties['check_date']).toBe('2026-12-20');
    expect(feat.properties['paczkomapa:last_scanned_at']).toBe('2026-12-20T15:00:00.000Z');
  });

  it('escapes XML special characters and strips control chars in GPX, KML, and OSM', () => {
    const pt = makePoint(1);
    const gpx = toGpx([pt]);
    expect(gpx).toContain('&lt;WAW1&gt; &amp; &quot;Żółć&quot;');
    expect(gpx).not.toContain('\u0007');
    expect(gpx).toContain('<osmand:color>#eab308</osmand:color>');

    const kml = toKml([pt]);
    expect(kml).toContain('<Placemark>');
    expect(kml).toContain('&lt;WAW1&gt; &amp; &quot;Żółć&quot;');
    expect(kml).not.toContain('\u0007');
    expect(kml).toContain('last_scanned_at');
    const kmz = buildKmz(kml);
    const unzipped = unzipSync(kmz);
    expect(Object.keys(unzipped)).toEqual(['doc.kml']);

    const osm = toOsmXml([pt]);
    expect(osm).toContain('<node id="-1"');
    expect(osm).toContain('k="amenity" v="parcel_locker"');
    expect(osm).not.toContain('action="modify"');
  });

  it('chunks Google My Maps KMZ at most 2,000 points per file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'paczkomapa-kmz-'));
    dirs.push(dir);
    const pts = Array.from({ length: 4_500 }, (_, i) => makePoint(i));
    const files = exportGoogleMyMapsPacks(pts, dir);
    expect(files).toHaveLength(3);
    expect(files.map((f) => f.count)).toEqual([2000, 2000, 500]);
    for (const f of files) {
      expect(f.count).toBeLessThanOrEqual(2000);
      expect(f.bytes).toBeLessThan(5 * 1024 * 1024);
      expect(existsSync(join(dir, f.filename))).toBe(true);
    }
  });

  it('exports RFC-4180 CSV and Apple vCard 3.0', () => {
    const pt = makePoint(2);
    const csv = toCsv([pt], { bom: true });
    expect(csv.startsWith('\uFEFFid,carrier,')).toBe(true);
    expect(csv).toContain('""Żółć""');
    expect(csv).toContain('2026-12-20T15:00:00.000Z');

    const vcf = toAppleVCard([pt]);
    expect(vcf).toContain('BEGIN:VCARD');
    expect(vcf).toContain('GEO:52.229900;21.012400');
    expect(vcf).toContain('https://maps.apple.com/?ll=');
  });

  it('builds static API bundle with compact index and 64-shard detail lookup', () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'paczkomapa-data-'));
    const outDir = mkdtempSync(join(tmpdir(), 'paczkomapa-out-'));
    dirs.push(dataDir, outDir);

    const t1 = '2026-12-20T18:00:00.000Z';
    const merged = mergeCarrierPoints(
      [],
      [
        {
          carrier: 'inpost',
          external_id: 'KRA01',
          type: 'locker',
          status: 'active',
          name: 'InPost KRA01',
          lat: 50.0647,
          lon: 19.945,
          address: { city: 'Kraków', postal_code: '30-001', voivodeship: 'małopolskie' },
          is_24_7: true,
          details_enriched: true,
        },
      ],
      t1,
    );
    writeCarrierPoints(dataDir, 'inpost', merged.points);
    const meta = readCarrierMeta(dataDir, 'inpost');
    meta.last_status = 'ok';
    meta.last_success_at = t1;
    meta.last_scan_finished_at = t1;
    meta.total_active = 1;
    meta.lockers_active = 1;
    writeCarrierMeta(dataDir, meta);

    const result = buildStaticBundle(dataDir, outDir, { nowIso: t1, generateExports: true });
    expect(result.globalMeta.total_active).toBe(1);
    expect(result.manifest.carriers).toHaveLength(1);

    const compact = JSON.parse(
      readFileSync(join(outDir, 'data', 'index', 'inpost.compact.json'), 'utf8'),
    ) as CompactCarrierIndex;
    expect(compact.cities).toEqual(['Kraków']);
    expect(compact.rows).toHaveLength(1);
    expect(compact.rows[0]?.[0]).toBe('KRA01');

    const bucket = shardBucketForId('inpost:KRA01');
    const shard = JSON.parse(
      readFileSync(join(outDir, 'api', 'v1', 'shards', 'inpost', `${bucket}.json`), 'utf8'),
    ) as Record<string, ApiParcelPoint>;
    expect(shard['KRA01']?.last_scanned_at).toBe(t1);
    expect(shard['KRA01']?.created_at).toBe(t1);
    expect(existsSync(join(outDir, 'exports', 'manifest.json'))).toBe(true);
  });

  it('automatically zips static export files exceeding maxUncompressedExportBytes', () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'paczkomapa-data-zip-'));
    const outDir = mkdtempSync(join(tmpdir(), 'paczkomapa-out-zip-'));
    dirs.push(dataDir, outDir);

    const t1 = '2026-12-20T18:00:00.000Z';
    const merged = mergeCarrierPoints(
      [],
      [
        {
          carrier: 'inpost',
          external_id: 'WAW01',
          type: 'locker',
          status: 'active',
          name: 'InPost WAW01',
          lat: 52.2297,
          lon: 21.0122,
          address: { city: 'Warszawa', postal_code: '00-001', voivodeship: 'mazowieckie' },
          is_24_7: true,
          details_enriched: true,
        },
      ],
      t1,
    );
    writeCarrierPoints(dataDir, 'inpost', merged.points);
    const meta = readCarrierMeta(dataDir, 'inpost');
    meta.last_status = 'ok';
    meta.last_success_at = t1;
    meta.last_scan_finished_at = t1;
    meta.total_active = 1;
    meta.lockers_active = 1;
    writeCarrierMeta(dataDir, meta);

    const result = buildStaticBundle(dataDir, outDir, {
      nowIso: t1,
      generateExports: true,
      maxUncompressedExportBytes: 100,
    });
    const files = result.manifest.carriers[0]!.files;
    expect(files.geojson_osm_lockers?.path).toBe('/exports/inpost/inpost-lockers-osm.geojson.zip');
    expect(files.gpx_lockers?.path).toBe('/exports/inpost/inpost-lockers.gpx.zip');
    expect(files.csv_all.path).toBe('/exports/inpost/inpost-all.csv.zip');

    const unzippedGj = unzipSync(
      new Uint8Array(readFileSync(join(outDir, 'exports', 'inpost', 'inpost-lockers-osm.geojson.zip'))),
    );
    expect(Object.keys(unzippedGj)).toEqual(['inpost-lockers-osm.geojson']);
  });

  it('excludes inactive points from compact index, shards, and manifest counts', () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'paczkomapa-data-inactive-'));
    const outDir = mkdtempSync(join(tmpdir(), 'paczkomapa-out-inactive-'));
    dirs.push(dataDir, outDir);

    const t1 = '2026-12-20T18:00:00.000Z';
    const merged = mergeCarrierPoints(
      [],
      [
        {
          carrier: 'inpost',
          external_id: 'WAW01',
          type: 'locker',
          status: 'active',
          name: 'InPost WAW01',
          lat: 52.2297,
          lon: 21.0122,
          address: { city: 'Warszawa', postal_code: '00-001' },
          is_24_7: true,
          details_enriched: true,
        },
        {
          carrier: 'inpost',
          external_id: 'XXX01I',
          type: 'locker',
          status: 'inactive',
          name: 'InPost Test Inactive',
          lat: 49.0274,
          lon: 14.07452,
          address: { city: 'Skawina', postal_code: '32-050' },
          is_24_7: false,
          details_enriched: true,
        },
      ],
      t1,
    );
    writeCarrierPoints(dataDir, 'inpost', merged.points);
    const meta = readCarrierMeta(dataDir, 'inpost');
    meta.last_status = 'ok';
    meta.last_success_at = t1;
    meta.last_scan_finished_at = t1;
    meta.total_active = merged.counts.total_active;
    meta.total_inactive = merged.counts.total_inactive;
    meta.lockers_active = merged.counts.lockers_active;
    writeCarrierMeta(dataDir, meta);

    const result = buildStaticBundle(dataDir, outDir, { nowIso: t1, generateExports: true });
    expect(result.globalMeta.total_active).toBe(1);
    expect(result.manifest.carriers[0]?.active_count).toBe(1);

    const compact = JSON.parse(
      readFileSync(join(outDir, 'data', 'index', 'inpost.compact.json'), 'utf8'),
    ) as CompactCarrierIndex;
    expect(compact.rows.map((r) => r[0])).toEqual(['WAW01']);

    const shardDir = join(outDir, 'api', 'v1', 'shards', 'inpost');
    const shardFiles = readdirSync(shardDir).filter((f) => f.endsWith('.json'));
    expect(shardFiles.length).toBeGreaterThanOrEqual(1);
    for (const file of shardFiles) {
      const shard = JSON.parse(readFileSync(join(shardDir, file), 'utf8')) as Record<string, ApiParcelPoint>;
      expect(shard['XXX01I']).toBeUndefined();
    }
  });
});
