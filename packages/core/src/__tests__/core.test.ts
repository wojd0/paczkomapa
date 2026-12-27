import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  OutageGuardError,
  cleanText,
  computeContentHash,
  detectIs247,
  haversineKm,
  inBBox,
  mergeCarrierPoints,
  normalizePostalCode,
  normalizeVoivodeship,
  rawScrapedPointSchema,
  readCarrierMeta,
  readCarrierPoints,
  readGlobalMeta,
  rebuildGlobalMeta,
  shardBucketForId,
  stripHtmlToText,
  withLastScannedAt,
  writeCarrierMeta,
  writeCarrierPoints,
  type RawScrapedPoint,
} from '../index.js';

function makeRaw(overrides: Partial<RawScrapedPoint> = {}): RawScrapedPoint {
  return {
    carrier: 'inpost',
    external_id: 'WAW01A',
    type: 'locker',
    status: 'active',
    name: 'InPost Paczkomat WAW01A',
    lat: 52.2297,
    lon: 21.0122,
    address: {
      street: 'Marszałkowska',
      building: '100',
      city: 'Warszawa',
      postal_code: '00-001',
      voivodeship: 'mazowieckie',
    },
    opening_hours: '24/7',
    is_24_7: true,
    details_enriched: true,
    ...overrides,
  };
}

describe('normalize utilities', () => {
  it('normalizes postal codes, voivodeships, HTML and control chars', () => {
    expect(normalizePostalCode('90560')).toBe('90-560');
    expect(normalizePostalCode(' 00-001 ')).toBe('00-001');
    expect(normalizeVoivodeship('DOLNOŚLĄSKIE')).toBe('dolnośląskie');
    expect(normalizeVoivodeship('woj. lodzkie')).toBe('łódzkie');
    expect(normalizeVoivodeship('warmińsko-mazurskie')).toBe('warmińsko-mazurskie');
    expect(cleanText('hello\u0007   world\n\t!')).toBe('hello world !');
    expect(stripHtmlToText('pon-sob: 06:00-23:00<br />niedz: 11:00-18:00<br />')).toBe(
      'pon-sob: 06:00-23:00, niedz: 11:00-18:00',
    );
    expect(detectIs247('24/7')).toBe(true);
    expect(detectIs247('całodobowy')).toBe(true);
    expect(detectIs247('pon-pt 09:00-17:00')).toBe(false);
    expect(
      detectIs247('dni robocze: Pon.: 06:00-23:00 Wt.: 06:00-23:00; soboty: 06:00-23:00; niedziele i święta: 24h;'),
    ).toBe(false);
    expect(detectIs247('PN-SB 07-22')).toBe(false);
    expect(detectIs247('Pn-Pt:00:00-24:00, So:00:00-24:00, Nd:00:00-24:00')).toBe(true);
    expect(detectIs247('dni robocze: Pon.: 24h Wt.: 24h; soboty: 24h; niedziele i święta: 24h;')).toBe(true);
  });

  it('produces identical content hashes independent of key order', () => {
    const a = makeRaw({ functions: ['parcel_send', 'parcel_collect'] });
    const b = makeRaw({ functions: ['parcel_collect', 'parcel_send'] });
    expect(computeContentHash(a)).toBe(computeContentHash(b));
    expect(computeContentHash(a)).toHaveLength(16);
  });

  it('validates Poland geographic bounds in schema', () => {
    expect(rawScrapedPointSchema.safeParse(makeRaw()).success).toBe(true);
    expect(rawScrapedPointSchema.safeParse(makeRaw({ lat: 40.0, lon: 21.0 })).success).toBe(false);
    expect(rawScrapedPointSchema.safeParse(makeRaw({ lat: 52.0, lon: 10.0 })).success).toBe(false);
  });
});

describe('mergeCarrierPoints', () => {
  it('handles initial insert, idempotent repeat, modification, removal and restoration', () => {
    const t1 = '2026-12-20T20:00:00.000Z';
    const t2 = '2026-12-21T20:00:00.000Z';
    const t3 = '2026-12-22T20:00:00.000Z';
    const t4 = '2026-12-23T20:00:00.000Z';

    // Initial insert
    const r1 = mergeCarrierPoints([], [makeRaw({ external_id: 'B' }), makeRaw({ external_id: 'A' })], t1);
    expect(r1.diff).toMatchObject({ added: 2, modified: 0, removed: 0, restored: 0, unchanged: 0 });
    expect(r1.points.map((p) => p.id)).toEqual(['inpost:A', 'inpost:B']);

    // Idempotent repeat -> zero diffs, timestamps preserved
    const r2 = mergeCarrierPoints(r1.points, [makeRaw({ external_id: 'A' }), makeRaw({ external_id: 'B' })], t2);
    expect(r2.diff).toMatchObject({ added: 0, modified: 0, removed: 0, restored: 0, unchanged: 2 });
    expect(r2.points[0]?.created_at).toBe(t1);
    expect(r2.points[0]?.updated_at).toBe(t1);

    // Modification + removal
    const r3 = mergeCarrierPoints(
      r2.points,
      [makeRaw({ external_id: 'A', opening_hours: '08:00-20:00', is_24_7: false })],
      t3,
    );
    expect(r3.diff).toMatchObject({ added: 0, modified: 1, removed: 1, restored: 0, unchanged: 0 });
    const pointA = r3.points.find((p) => p.external_id === 'A')!;
    const pointB = r3.points.find((p) => p.external_id === 'B')!;
    expect(pointA.created_at).toBe(t1);
    expect(pointA.updated_at).toBe(t3);
    expect(pointB.status).toBe('removed');
    expect(pointB.removed_at).toBe(t3);

    // Restoration
    const r4 = mergeCarrierPoints(
      r3.points,
      [
        makeRaw({ external_id: 'A', opening_hours: '08:00-20:00', is_24_7: false }),
        makeRaw({ external_id: 'B' }),
      ],
      t4,
    );
    expect(r4.diff).toMatchObject({ added: 0, modified: 0, removed: 0, restored: 1, unchanged: 1 });
    const restoredB = r4.points.find((p) => p.external_id === 'B')!;
    expect(restoredB.status).toBe('active');
    expect(restoredB.removed_at).toBeNull();
    expect(restoredB.created_at).toBe(t1);
    expect(restoredB.updated_at).toBe(t4);
  });

  it('carries forward enriched details when fresh scan only returns basic row', () => {
    const t1 = '2026-12-20T20:00:00.000Z';
    const t2 = '2026-12-21T20:00:00.000Z';
    const r1 = mergeCarrierPoints(
      [],
      [
        makeRaw({
          carrier: 'dpd',
          external_id: 'PL100',
          name: 'DPD Pickup Lidl',
          address: { street: 'Karolewska 53', city: 'Łódź', postal_code: '90-560' },
          opening_hours: 'Pn-Sb: 06:00-22:00',
          details_enriched: true,
        }),
      ],
      t1,
    );

    const r2 = mergeCarrierPoints(
      r1.points,
      [
        makeRaw({
          carrier: 'dpd',
          external_id: 'PL100',
          name: 'DPD Pickup',
          address: {},
          opening_hours: undefined,
          lat: 51.75832,
          details_enriched: false,
        }),
      ],
      t2,
    );

    expect(r2.points[0]?.details_enriched).toBe(true);
    expect(r2.points[0]?.name).toBe('DPD Pickup Lidl');
    expect(r2.points[0]?.address.city).toBe('Łódź');
    expect(r2.points[0]?.opening_hours).toBe('Pn-Sb: 06:00-22:00');
    expect(r2.points[0]?.lat).toBe(51.75832);
    expect(r2.diff.modified).toBe(1);
  });

  it('blocks destructive outage drops unless force is set', () => {
    const t1 = '2026-12-20T20:00:00.000Z';
    const existingRaw = Array.from({ length: 120 }, (_, i) =>
      makeRaw({ external_id: `P${i}` }),
    );
    const initial = mergeCarrierPoints([], existingRaw, t1);
    const shrunk = existingRaw.slice(0, 10);

    expect(() => mergeCarrierPoints(initial.points, shrunk, t1)).toThrow(OutageGuardError);
    const forced = mergeCarrierPoints(initial.points, shrunk, t1, { force: true });
    expect(forced.diff.removed).toBe(110);
  });
});

describe('storage and geo helpers', () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length) {
      rmSync(dirs.pop()!, { recursive: true, force: true });
    }
  });

  it('round-trips JSONL, carrier meta, and global meta atomically', () => {
    const dir = mkdtempSync(join(tmpdir(), 'paczkomapa-core-'));
    dirs.push(dir);
    const t1 = '2026-12-20T20:00:00.000Z';
    const merged = mergeCarrierPoints([], [makeRaw({ external_id: 'KRA01' })], t1);
    writeCarrierPoints(dir, 'inpost', merged.points);

    const readBack = readCarrierPoints(dir, 'inpost');
    expect(readBack).toEqual(merged.points);

    const meta = readCarrierMeta(dir, 'inpost');
    meta.last_status = 'ok';
    meta.last_scan_started_at = t1;
    meta.last_scan_finished_at = t1;
    meta.last_success_at = t1;
    meta.total_active = 1;
    meta.lockers_active = 1;
    writeCarrierMeta(dir, meta);

    const global = rebuildGlobalMeta(dir, t1);
    expect(global.total_active).toBe(1);
    expect(global.last_scan_at).toBe(t1);
    expect(readGlobalMeta(dir)).toEqual(global);

    const apiPoint = withLastScannedAt(readBack[0]!, meta);
    expect(apiPoint.last_scanned_at).toBe(t1);
    expect(apiPoint.created_at).toBe(t1);
    expect(apiPoint.updated_at).toBe(t1);
  });

  it('computes accurate haversine distance, bbox, and deterministic 64-bucket shards', () => {
    // Warsaw center to Kraków center ~252 km
    const dist = haversineKm(52.2297, 21.0122, 50.0647, 19.945);
    expect(dist).toBeGreaterThan(245);
    expect(dist).toBeLessThan(260);

    expect(inBBox(52.2, 21.0, { minLon: 20, minLat: 51, maxLon: 22, maxLat: 53 })).toBe(true);
    expect(inBBox(50.0, 21.0, { minLon: 20, minLat: 51, maxLon: 22, maxLat: 53 })).toBe(false);

    const bucket = shardBucketForId('inpost:WAW01A');
    expect(bucket).toMatch(/^[0-3][0-9a-f]$/);
    expect(shardBucketForId('inpost:WAW01A')).toBe(bucket);
  });
});
