import { describe, expect, it } from 'vitest';
import { applyOsmFallback, convertOsmOpeningHours, matchOsmPois, parseOsmElement } from '../osm.js';
import type { ApiParcelPoint, OsmPoi } from '../types.js';

const point = (over: Partial<ApiParcelPoint> = {}): ApiParcelPoint => ({
  id: 'dhl:1',
  carrier: 'dhl',
  external_id: '1',
  type: 'pudo',
  status: 'active',
  name: 'DHL POP #1',
  lat: 52.2,
  lon: 21,
  address: {},
  details_enriched: false,
  content_hash: '0000000000000000',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  removed_at: null,
  last_scanned_at: null,
  ...over,
});

const poi = (over: Partial<OsmPoi> = {}): OsmPoi => ({
  id: 'node/1',
  lat: 52.2001,
  lon: 21,
  type: 'pudo',
  carriers: { dhl: null },
  opening_hours: 'Pn-So 06:00-23:00',
  address: { street: 'Polna', building: '2' },
  ...over,
});

describe('applyOsmFallback', () => {
  it('fills only the empty fields', () => {
    const out = applyOsmFallback(point({ address: { street: 'Leśna' } }), poi());
    expect(out.address).toEqual({ street: 'Leśna' });
    expect(out.opening_hours).toBe('Pn-So 06:00-23:00');
    expect(out.osm).toEqual({ id: 'node/1', fields: ['opening_hours'] });
  });

  it('keeps carrier hours', () => {
    const out = applyOsmFallback(point({ opening_hours: '24/7', address: { street: 'A', city: 'B' } }), poi());
    expect(out.opening_hours).toBe('24/7');
    expect(out.osm).toBeUndefined();
  });

  it('does not contradict a carrier 24/7 flag', () => {
    expect(applyOsmFallback(point({ is_24_7: true }), poi()).opening_hours).toBeUndefined();
  });
});

describe('matchOsmPois', () => {
  it('matches by ref before proximity', () => {
    const matches = matchOsmPois(
      'dpd',
      [point({ id: 'dpd:PL1', carrier: 'dpd', external_id: 'PL1' })],
      [poi({ lat: 52.2015, carriers: { dpd: 'PL1' } })],
    );
    expect(matches.get('dpd:PL1')?.id).toBe('node/1');
  });

  it('rejects ambiguous proximity and a different type', () => {
    const two = [point(), point({ id: 'dhl:2', external_id: '2' })];
    expect(matchOsmPois('dhl', two, [poi()]).size).toBe(0);
    expect(matchOsmPois('dhl', [point()], [poi({ type: 'locker' })]).size).toBe(0);
    expect(matchOsmPois('dhl', [point()], [poi()]).size).toBe(1);
  });
});

describe('OSM parsing', () => {
  it('converts simple opening hours and rejects complex ones', () => {
    expect(convertOsmOpeningHours('Mo-Sa 06:00-23:00; Su,PH 11:00-20:00')).toBe('Pn-So 06:00-23:00; Nd 11:00-20:00');
    expect(convertOsmOpeningHours('Mo-Fr 09:00-17:00; Su,PH off')).toBe('Pn-Pt 09:00-17:00; Nd nieczynne');
    expect(convertOsmOpeningHours('Apr-Sep: 09:00-17:00')).toBeUndefined();
    expect(convertOsmOpeningHours('PH off')).toBeUndefined();
  });

  it('reads carrier refs of a partner shop', () => {
    const parsed = parseOsmElement({
      type: 'node',
      id: 5,
      lat: 52,
      lon: 21,
      tags: {
        'post_office:service_provider': 'DHL;DPD',
        'ref:DPD': 'PL60619',
        opening_hours: '24/7',
      },
    });
    expect(parsed?.carriers).toEqual({ dpd: 'PL60619', dhl: null });
  });
});
