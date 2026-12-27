import { describe, expect, it } from 'vitest';
import { cs92ToWgs84, matchGeocodes, type PrgAddress } from '../prg.js';

const address = (street: string, number: string, lat = 50, lon = 20): PrgAddress => ({
  postalCode: '30-663',
  city: 'Kraków',
  street,
  number,
  lat,
  lon,
});

describe('PRG geocoding', () => {
  it('converts PUWG 1992 to WGS84', () => {
    const { lat, lon } = cs92ToWgs84(500_000, 197_000);
    expect(lon).toBe(19);
    expect(lat).toBeGreaterThan(49);
    expect(lat).toBeLessThan(50.5);
  });

  it('matches exact, unit and partial street names', () => {
    const result = matchGeocodes(
      ['30-663|krakow|wielicka 259', '30-663|krakow|wielicka 259/12', '30-663|krakow|matejki 6'],
      [address('Wielicka', '259'), address('Jana Matejki', '6', 50.1)],
    );
    expect(result).toEqual({
      '30-663|krakow|wielicka 259': [50, 20],
      '30-663|krakow|wielicka 259/12': [50, 20],
      '30-663|krakow|matejki 6': [50.1, 20],
    });
  });

  it('does not match another village or another street', () => {
    const result = matchGeocodes(
      ['30-663|krempachy|dluga 15', '30-663|krakow|1 maja 3'],
      [address('Długa', '15'), address('3 Maja', '3')],
    );
    expect(result).toEqual({});
  });

  it('skips ambiguous addresses', () => {
    const result = matchGeocodes(
      ['30-663|krakow|polna 1'],
      [address('Polna', '1'), address('Polna', '1', 50.1)],
    );
    expect(result).toEqual({});
  });
});
