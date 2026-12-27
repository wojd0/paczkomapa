import { describe, expect, it } from 'vitest';
import {
  buildViewportCsv,
  buildViewportGeoJson,
  buildViewportGpx,
  buildViewportKml,
  buildViewportVcf,
} from '../exporters';
import type { PointRecord } from '../types';

function makePoint(i: number, overrides: Partial<PointRecord> = {}): PointRecord {
  return {
    carrier: 'inpost',
    external_id: `WAW${i}`,
    id: `inpost:WAW${i}`,
    lat: 52.23 + i * 0.0001,
    lon: 21.01 + i * 0.0001,
    type: 'locker',
    name: `Point ${i}`,
    city: 'Warszawa',
    postal: '00-001',
    is247: true,
    ...overrides,
  };
}

describe('web viewport exporters', () => {
  it('guards CSV formula injection while keeping numeric coordinates intact', () => {
    const csv = buildViewportCsv([makePoint(1, { name: '=HYPERLINK("x")', external_id: '+123', city: 'A,B' })]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain(`'+123`);
    expect(csv).toContain(`"A,B"`);
    expect(csv).toContain(',52.230100,21.010100,');
  });

  it('escapes HTML inside KML descriptions and XML in GPX', () => {
    const pt = makePoint(1, { name: '<Script>&"X"', external_id: '<ID>' });
    const kml = buildViewportKml([pt]);
    expect(kml).toContain('&lt;Script&gt;&amp;&quot;X&quot;');
    expect(kml).toContain('Kod: &lt;ID&gt;');
    expect(kml).not.toContain('Kod: <ID>');

    const gpx = buildViewportGpx([pt]);
    expect(gpx).toContain('<name>&lt;Script&gt;&amp;&quot;X&quot;</name>');
  });

  it('builds valid GeoJSON FeatureCollection', () => {
    const parsed = JSON.parse(buildViewportGeoJson([makePoint(1)])) as {
      type: string;
      features: Array<{ geometry: { coordinates: number[] }; properties: { amenity?: string } }>;
    };
    expect(parsed.type).toBe('FeatureCollection');
    expect(parsed.features[0]?.geometry.coordinates).toEqual([21.0101, 52.2301]);
    expect(parsed.features[0]?.properties.amenity).toBe('parcel_locker');
  });

  it('escapes vCard special characters and enforces the 200-card cap', () => {
    const pts = Array.from({ length: 205 }, (_, i) =>
      makePoint(i, i === 0 ? { name: 'Shop; A, B\\C\nLine2' } : {}),
    );
    const vcf = buildViewportVcf(pts);
    expect(vcf.exported).toBe(200);
    expect(vcf.truncated).toBe(true);
    expect(vcf.text).toContain('FN:Shop\\; A\\, B\\\\C\\nLine2');
  });
});
