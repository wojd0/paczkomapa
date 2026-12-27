import type { ParcelPoint } from '@paczkomapa/core';
import { describe, expect, it } from 'vitest';
import { matchOsmAddresses } from '../osm.js';

const point = (patch: Partial<ParcelPoint>): ParcelPoint => ({
  id: 'inpost:KRA01',
  carrier: 'inpost',
  external_id: 'KRA01',
  type: 'locker',
  status: 'active',
  name: 'KRA01',
  lat: 50,
  lon: 20,
  address: { street: 'Wielicka 259', city: 'Kraków' },
  details_enriched: true,
  content_hash: '',
  created_at: '',
  updated_at: '',
  removed_at: null,
  ...patch,
});

describe('OSM address matching', () => {
  it('matches a pickup shop by address and name', () => {
    const shop = point({ id: 'gls:1', carrier: 'gls', type: 'pudo', name: 'KSIEGARNIA BONITO 616' });
    const tags = { shop: 'books', name: 'Bonito', 'addr:city': 'Kraków', 'addr:street': 'Wielicka', 'addr:housenumber': '259' };
    expect(matchOsmAddresses([shop], [{ lat: 50.2, lon: 20, tags }])).toEqual({ 'gls:1': [50.2, 20] });
  });
});
