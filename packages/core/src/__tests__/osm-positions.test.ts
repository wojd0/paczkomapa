import { describe, expect, it } from 'vitest';
import { matchOsmLockerPositions } from '../osm.js';
import type { CarrierId, OsmPoi, ParcelPoint } from '../types.js';

const point = (carrier: CarrierId, externalId: string): ParcelPoint => ({
  id: `${carrier}:${externalId}`,
  carrier,
  external_id: externalId,
  type: 'locker',
  status: 'active',
  name: externalId,
  lat: 50,
  lon: 20,
  address: {},
  details_enriched: true,
  content_hash: '',
  created_at: '',
  updated_at: '',
  removed_at: null,
});

const locker = (lat: number, carriers: OsmPoi['carriers']): OsmPoi => ({
  id: `node/${lat}`,
  lat,
  lon: 20,
  type: 'locker',
  carriers,
});

describe('OSM locker positions', () => {
  it('matches a locker by ref', () => {
    const result = matchOsmLockerPositions([point('inpost', 'KRA01')], [locker(50.1, { inpost: 'KRA01' })]);
    expect(result.osmRef).toEqual({ 'inpost:KRA01': [50.1, 20] });
  });

  it('matches a nearby locker of the same carrier only', () => {
    const orlen = [point('orlen', '1')];
    expect(matchOsmLockerPositions(orlen, [locker(50.0005, { orlen: null })]).osmNearby).toEqual({
      'orlen:1': [50.0005, 20],
    });
    expect(matchOsmLockerPositions(orlen, [locker(50.0005, { dhl: null })]).osmNearby).toEqual({});
  });
});
