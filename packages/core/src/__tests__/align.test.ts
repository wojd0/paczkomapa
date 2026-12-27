import { describe, expect, it } from 'vitest';
import { alignPointsToAddress } from '../align.js';
import type { CarrierId, ParcelPoint } from '../types.js';

function point(carrier: CarrierId, lat: number, lon: number, street = 'WIELICKA 259'): ParcelPoint {
  return {
    id: `${carrier}:1`,
    carrier,
    external_id: '1',
    type: 'pudo',
    status: 'active',
    name: carrier,
    lat,
    lon,
    address: { street, postal_code: '30-663' },
    details_enriched: true,
    content_hash: '',
    created_at: '',
    updated_at: '',
    removed_at: null,
  };
}

describe('alignPointsToAddress', () => {
  const gls = point('gls', 50.01475, 19.99331);

  it('moves an outlier to the location that other carriers agree on', () => {
    const [aligned] = alignPointsToAddress([
      gls,
      point('dpd', 50.01431, 19.99506, 'ul. Wielicka 259'),
      point('orlen', 50.014224, 19.994858, 'Wielicka 259'),
    ]);
    expect(aligned?.lat).toBe(50.014267);
    expect(aligned?.lon).toBe(19.994959);
  });

  it('keeps the point when only one other carrier is at the address', () => {
    const [aligned] = alignPointsToAddress([gls, point('dpd', 50.01431, 19.99506)]);
    expect(aligned).toBe(gls);
  });

  it('keeps the point when other carriers disagree', () => {
    const [aligned] = alignPointsToAddress([
      gls,
      point('dpd', 50.01431, 19.99506),
      point('orlen', 50.02, 20.01),
    ]);
    expect(aligned).toBe(gls);
  });

  it('keeps the carrier position that OSM confirms', () => {
    const [aligned] = alignPointsToAddress(
      [gls, point('dpd', 50.01431, 19.99506), point('orlen', 50.014224, 19.994858)],
      { osm: { [gls.id]: [50.0148, 19.99331] } },
    );
    expect(aligned).toBe(gls);
  });

  it('takes the OSM position of a ref match without a threshold', () => {
    const [aligned] = alignPointsToAddress([gls], { osmRef: { [gls.id]: [50.01476, 19.99332] } });
    expect(aligned?.lat).toBe(50.01476);
  });

  it('uses a manual override before every other source', () => {
    const [aligned] = alignPointsToAddress([gls], {
      overrides: { [gls.id]: [50.1, 20] },
      osm: { [gls.id]: [50.01475, 19.99331] },
    });
    expect(aligned?.lat).toBe(50.1);
  });

  it('moves a point over 2 km only when two sources agree', () => {
    const far: [number, number] = [50.1, 20];
    expect(alignPointsToAddress([gls], { osm: { [gls.id]: far } })[0]).toBe(gls);
    const located = { ...gls, address: { ...gls.address, city: 'Krakow' } };
    const [aligned] = alignPointsToAddress([located], {
      osm: { [gls.id]: far },
      geocodes: { '30-663|krakow|wielicka 259': [...far] },
    });
    expect(aligned?.lat).toBe(50.1);
  });

  const south = [50.044, 19.948] as const;
  const north = [50.054, 19.955] as const;

  it('never swaps points between two places', () => {
    const points = [
      point('inpost', ...south),
      point('dpd', 50.04401, 19.94803),
      point('poczta_polska', ...north),
      point('gls', ...north),
    ];
    const aligned = alignPointsToAddress(points);
    expect(aligned[0]).toBe(points[0]);
    expect(aligned[1]).toBe(points[1]);
    expect(aligned[2]?.lat).toBeCloseTo(50.044, 4);
  });

  it('moves nothing when two places have equal support', () => {
    const points = [
      point('orlen', ...south),
      point('dpd', 50.04401, 19.94803),
      point('poczta_polska', ...north),
      point('gls', 50.05401, 19.95503),
    ];
    expect(alignPointsToAddress(points)).toEqual(points);
  });

  it('counts identical coordinates as one source', () => {
    const points = [gls, point('orlen', 50.0143, 19.995), point('dpd', 50.0143, 19.995)];
    expect(alignPointsToAddress(points)[0]).toBe(gls);
  });

  it('does not move an InPost locker by consensus', () => {
    const locker = { ...point('inpost', 50.01475, 19.99331), type: 'locker' as const };
    const points = [locker, point('dpd', 50.01431, 19.99506), point('orlen', 50.014224, 19.994858)];
    expect(alignPointsToAddress(points)[0]).toBe(locker);
  });

  it('keeps a shop that OSM shows at its carrier position', () => {
    const points = [gls, point('dpd', 50.01431, 19.99506), point('orlen', 50.014224, 19.994858)];
    const [aligned] = alignPointsToAddress(points, { names: { [gls.id]: [[50.0148, 19.99331]] } });
    expect(aligned).toBe(gls);
  });
});
