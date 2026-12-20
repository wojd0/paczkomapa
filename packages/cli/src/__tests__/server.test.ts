import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  mergeCarrierPoints,
  readCarrierMeta,
  writeCarrierMeta,
  writeCarrierPoints,
} from '@paczkomapa/core';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../server.js';

describe('HTTP API server', () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  function setupFixtureDir(): string {
    const dir = mkdtempSync(join(tmpdir(), 'paczkomapa-api-'));
    dirs.push(dir);
    const t1 = '2026-12-20T15:00:00.000Z';
    const merged = mergeCarrierPoints(
      [],
      [
        {
          carrier: 'inpost',
          external_id: 'WAW01',
          type: 'locker',
          status: 'active',
          name: 'InPost Paczkomat WAW01',
          lat: 52.2297,
          lon: 21.0122,
          address: { street: 'Marszałkowska', building: '100', city: 'Warszawa', postal_code: '00-001' },
          is_24_7: true,
          details_enriched: true,
        },
        {
          carrier: 'inpost',
          external_id: 'KRA01',
          type: 'pudo',
          status: 'active',
          name: 'InPost Punkt KRA01',
          lat: 50.0647,
          lon: 19.945,
          address: { city: 'Kraków', postal_code: '30-001' },
          is_24_7: false,
          details_enriched: true,
        },
      ],
      t1,
    );
    writeCarrierPoints(dir, 'inpost', merged.points);
    const meta = readCarrierMeta(dir, 'inpost');
    meta.last_status = 'ok';
    meta.last_success_at = t1;
    meta.last_scan_finished_at = t1;
    meta.total_active = 2;
    meta.lockers_active = 1;
    meta.pudo_active = 1;
    writeCarrierMeta(dir, meta);
    return dir;
  }

  it('serves health, meta, spatial radius search, point detail and exports', async () => {
    const dataDir = setupFixtureDir();
    const { app } = createApp({ dataDir });

    const healthRes = await app.request('/health');
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { status: string; total_active: number };
    expect(health.status).toBe('ok');
    expect(health.total_active).toBe(2);

    const metaRes = await app.request('/api/v1/meta');
    expect(metaRes.status).toBe(200);
    const meta = (await metaRes.json()) as { license_code: string; license_data: string };
    expect(meta.license_code).toBe('AGPL-3.0-or-later');
    expect(meta.license_data).toBe('ODbL-1.0');

    const radiusRes = await app.request('/api/v1/points?lat=52.23&lon=21.01&radius_km=2&type=locker');
    expect(radiusRes.status).toBe(200);
    const radiusBody = (await radiusRes.json()) as { meta: { total: number }; items: { id: string; last_scanned_at: string }[] };
    expect(radiusBody.meta.total).toBe(1);
    expect(radiusBody.items[0]?.id).toBe('inpost:WAW01');
    expect(radiusBody.items[0]?.last_scanned_at).toBe('2026-12-20T15:00:00.000Z');

    const detailRes = await app.request('/api/v1/points/inpost%3AWAW01');
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as {
      created_at: string;
      updated_at: string;
      last_scanned_at: string;
      links: { google_maps: string; apple_maps: string; openstreetmap: string };
    };
    expect(detail.created_at).toBe('2026-12-20T15:00:00.000Z');
    expect(detail.updated_at).toBe('2026-12-20T15:00:00.000Z');
    expect(detail.last_scanned_at).toBe('2026-12-20T15:00:00.000Z');
    expect(detail.links.google_maps).toContain('google.com/maps');
    expect(detail.links.apple_maps).toContain('maps.apple.com');

    const gpxRes = await app.request('/api/v1/export?format=gpx&q=Warszawa');
    expect(gpxRes.status).toBe(200);
    const gpx = await gpxRes.text();
    expect(gpx).toContain('<wpt lat="52.229700"');

    const kmzRes = await app.request('/api/v1/export?format=kmz&carrier=inpost');
    expect(kmzRes.status).toBe(200);
    expect(kmzRes.headers.get('content-type')).toContain('kmz');
    expect((await kmzRes.arrayBuffer()).byteLength).toBeGreaterThan(100);

    const missingShardRes = await app.request('/api/v1/shards/inpost/ff.json');
    expect(missingShardRes.status).toBe(404);
    expect(missingShardRes.headers.get('content-type')).toContain('application/json');
  });
});
