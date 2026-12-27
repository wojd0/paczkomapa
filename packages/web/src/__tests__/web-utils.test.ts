import { describe, expect, it } from 'vitest';
import {
  CARRIER_BIT,
  carriersFromMask,
  clusterVisualSpec,
  formatClusterCount,
  singleCarrierFromMask,
  spreadColocatedPoints,
} from '../clustering';
import {
  escapeHtml,
  formatBytes,
  formatInt,
  formatMapHash,
  formatRelativeTime,
  parseMapHash,
  pluralizePl,
} from '../format';
import { summarizeOpeningHours } from '../hours';
import {
  LOGO_SVG,
  renderCarrierBadgeSvg,
  renderClusterSvg,
  renderPointPinSvg,
  renderSearchPinSvg,
  renderTypeLegendIconSvg,
} from '../icons';
import {
  buildCityIndex,
  buildSearchableIndex,
  looksLikeAddressQuery,
  normalizeSearchText,
  parseNominatimResult,
  resolveEnterAction,
  searchCities,
  searchPoints,
} from '../search';
import { CARRIER_ORDER, type PointRecord } from '../types';

function makePoint(overrides: Partial<PointRecord>): PointRecord {
  return {
    carrier: 'inpost',
    external_id: 'WAW01A',
    id: 'inpost:WAW01A',
    lat: 52.2297,
    lon: 21.0122,
    type: 'locker',
    name: 'InPost Paczkomat WAW01A',
    city: 'Warszawa',
    postal: '00-001',
    is247: true,
    ...overrides,
  };
}

describe('format helpers', () => {
  it('escapes HTML special characters including single quotes', () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
      '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
    );
  });

  it('formats Polish relative time, pluralization, and integers', () => {
    const now = Date.UTC(2026, 11, 27, 12, 0, 0);
    expect(formatRelativeTime(null, now)).toBe('brak danych');
    expect(formatRelativeTime('not-a-date', now)).toBe('brak danych');
    expect(formatRelativeTime(new Date(now - 20_000).toISOString(), now)).toBe('przed chwilą');
    expect(formatRelativeTime(new Date(now - 5 * 60_000).toISOString(), now)).toBe('5 min temu');
    expect(formatRelativeTime(new Date(now - 3 * 3_600_000).toISOString(), now)).toBe('3 godz. temu');
    expect(formatRelativeTime(new Date(now - 26 * 3_600_000).toISOString(), now)).toBe('1 dzień temu');
    expect(formatRelativeTime(new Date(now - 7 * 86_400_000).toISOString(), now)).toBe('7 dni temu');

    expect(formatInt(2000)).toBe('2000');
    expect(formatInt(158633)).toBe('158\u00A0633');

    expect(pluralizePl(0, 'punkt', 'punkty', 'punktów')).toBe('punktów');
    expect(pluralizePl(1, 'punkt', 'punkty', 'punktów')).toBe('punkt');
    expect(pluralizePl(2, 'punkt', 'punkty', 'punktów')).toBe('punkty');
    expect(pluralizePl(5, 'punkt', 'punkty', 'punktów')).toBe('punktów');
    expect(pluralizePl(12, 'plik', 'pliki', 'plików')).toBe('plików');
    expect(pluralizePl(22, 'plik', 'pliki', 'plików')).toBe('pliki');
  });

  it('formats byte boundaries cleanly', () => {
    expect(formatBytes(1023)).toBe('1023 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB');
  });

  it('roundtrips integer and fractional map hashes and clamps bounds', () => {
    const hash = formatMapHash(52.22971, 21.01223, 14.2);
    expect(hash).toBe('#map=14/52.2297/21.0122');
    expect(parseMapHash(hash)).toEqual({ zoom: 14, lat: 52.2297, lon: 21.0122 });

    const frac = formatMapHash(51.925, 19.125, 5.5);
    expect(frac).toBe('#map=5.5/51.9250/19.1250');
    expect(parseMapHash(frac)).toEqual({ zoom: 5.5, lat: 51.925, lon: 19.125 });

    expect(formatMapHash(99, -200, 25)).toBe('#map=19/85.0000/-180.0000');
    expect(formatMapHash(-99, 200, 2)).toBe('#map=5/-85.0000/180.0000');

    expect(parseMapHash('#map=3/52/21')).toBeNull();
    expect(parseMapHash('#map=12/95/21')).toBeNull();
    expect(parseMapHash('#other=12/52/21')).toBeNull();
  });
});

describe('opening hours parser', () => {
  const monMorning = new Date(2026, 11, 28, 9, 0);
  const monOpenEdge = new Date(2026, 11, 28, 8, 0);
  const monCloseEdge = new Date(2026, 11, 28, 17, 0);
  const monEvening = new Date(2026, 11, 28, 18, 0);
  const sunNoon = new Date(2026, 11, 27, 12, 0);

  it('recognizes true 24/7 and ORLEN 00:00-24:00 schedules', () => {
    expect(summarizeOpeningHours('24/7', true, sunNoon)).toMatchObject({
      todaySummary: 'Czynne 24/7',
      status: 'open',
    });
    expect(
      summarizeOpeningHours('Pn-Pt:00:00-24:00, So:00:00-24:00, Nd:00:00-24:00', false, sunNoon),
    ).toMatchObject({ todaySummary: 'Czynne 24/7', status: 'open' });
  });

  it('parses schedule before falling back to stale is247 flag (Poczta Żabka 336940)', () => {
    const wedNight = new Date(2026, 11, 30, 3, 0);
    const res = summarizeOpeningHours(
      'dni robocze: Pon.: 06:00-23:00 Wt.: 06:00-23:00 Śr.: 06:00-23:00 Czw.: 06:00-23:00 Pt.: 06:00-23:00; soboty: 06:00-23:00; niedziele i święta: 24h;',
      true,
      wedNight,
    );
    expect(res?.todaySummary).toBe('Dziś: 06:00–23:00');
    expect(res?.status).toBe('closed');
  });

  it('enforces exact open/closed minute boundaries', () => {
    const raw = 'Pon: 08:00-17:00, Wt: 08:00-17:00, Śr: 08:00-17:00, Czw: 08:00-17:00, Pt: 08:00-17:00';
    expect(summarizeOpeningHours(raw, false, monOpenEdge)?.status).toBe('open');
    expect(summarizeOpeningHours(raw, false, monCloseEdge)?.status).toBe('closed');
    expect(summarizeOpeningHours(raw, false, monEvening)?.status).toBe('closed');
    expect(summarizeOpeningHours(raw, false, sunNoon)).toMatchObject({
      todaySummary: 'Dziś: nieczynne',
      status: 'closed',
    });
  });

  it('handles Poczta past and same-day holiday notices', () => {
    const res = summarizeOpeningHours(
      'dni robocze: Pon.: 08:00-10:30, 11:00-20:00 Wt.: 08:30-14:30 Śr.: 08:30-14:30 Czw.: 08:30-14:30 Pt.: 08:30-14:30; soboty: placówka nieczynna; niedziele i święta: placówka nieczynna; W dniu 2026-12-24 placówka będzie nieczynna; W dniu 2026-12-28 placówka będzie nieczynna; W dniu 2027-01-01 placówka będzie nieczynna;',
      false,
      monMorning,
    );
    expect(res?.todaySummary).toBe('Dziś: nieczynne (święto)');
    expect(res?.status).toBe('closed');
    expect(res?.notices).toEqual([
      'W dniu 2026-12-28 placówka będzie nieczynna',
      'W dniu 2027-01-01 placówka będzie nieczynna',
    ]);
    expect(res?.lines[0]).toBe('Pon: 08:00–10:30, 11:00–20:00');
    expect(res?.lines[6]).toBe('Nd: nieczynne');
  });

  it('supports InPost compact PN-SB 07-22, midnight close, overnight ranges, and ignores dash placeholders', () => {
    const inpost = summarizeOpeningHours('PN-SB 07-22', false, monMorning);
    expect(inpost?.todaySummary).toBe('Dziś: 07:00–22:00');
    expect(inpost?.status).toBe('open');
    expect(summarizeOpeningHours('PN-SB 07-22', false, sunNoon)).toMatchObject({
      todaySummary: 'Dziś: nieczynne',
      status: 'closed',
    });

    const midnight = summarizeOpeningHours('Pon: 10:00-00:00', false, new Date(2026, 11, 28, 23, 30));
    expect(midnight?.status).toBe('open');

    const overnight = summarizeOpeningHours('Pon: 22:00-02:00', false, new Date(2026, 11, 28, 1, 0));
    expect(overnight?.status).toBe('open');

    expect(summarizeOpeningHours('-', false, monMorning)).toBeNull();
    expect(summarizeOpeningHours('Wg harmonogramu galerii', false, sunNoon)).toMatchObject({
      status: 'unknown',
      fallbackRaw: 'Wg harmonogramu galerii',
    });
  });
});

describe('search helpers', () => {
  it('folds Polish diacritics and excludes outlier coordinates from city bounding boxes', () => {
    expect(normalizeSearchText('  Łódź — Śródmieście  ')).toBe('lodz — srodmiescie');
    const records: PointRecord[] = [
      makePoint({ id: 'o1', city: 'Olsztyn', lat: 53.77, lon: 20.47 }),
      makePoint({ id: 'o2', city: 'Olsztyn', lat: 53.78, lon: 20.49 }),
      makePoint({ id: 'o3', city: 'Olsztyn', lat: 53.79, lon: 20.51 }),
      makePoint({ id: 'outlier', city: 'Olsztyn', lat: 50.75, lon: 19.27 }),
    ];
    const cities = buildCityIndex(records);
    const olsztyn = searchCities(cities, 'olsztyn');
    expect(olsztyn).toHaveLength(1);
    expect(olsztyn[0]?.count).toBe(4);
    expect(olsztyn[0]?.bbox[0][0]).toBeGreaterThan(53.7);
    expect(olsztyn[0]?.bbox[1][0]).toBeLessThan(53.85);
    expect(searchCities(cities, 'ul. Floriańska 1, Kraków')).toEqual([]);
  });

  it('ranks exact codes and names first, supports diacritic-free multi-token queries', () => {
    const records: PointRecord[] = [
      makePoint({ carrier: 'inpost', external_id: 'LOD01A', name: 'Paczkomat Łódź Centrum', city: 'Łódź', postal: '90-001' }),
      makePoint({ carrier: 'dpd', external_id: 'PL1234', id: 'dpd:PL1234', name: 'DPD Pickup Żabka', city: 'Łódź', postal: '90-002', type: 'pudo', is247: false }),
      makePoint({ carrier: 'dhl', external_id: 'PL1234', id: 'dhl:PL1234', name: 'DHL POP ABC', city: 'Warszawa', postal: '00-010', type: 'pudo', is247: false }),
    ];
    const index = buildSearchableIndex(records);

    const lodzHits = searchPoints(index, 'lodz zabka', new Set(CARRIER_ORDER));
    expect(lodzHits).toHaveLength(1);
    expect(lodzHits[0]?.id).toBe('dpd:PL1234');

    const exactOnlyDhlActive = searchPoints(index, 'pl1234', new Set(['dhl']));
    expect(exactOnlyDhlActive[0]?.id).toBe('dhl:PL1234');

    expect(searchPoints(index, 'a', new Set(CARRIER_ORDER))).toEqual([]);
  });

  it('resolves Enter action accurately across active option, code, exact name, city, top hit, and address', () => {
    const pt = makePoint({ external_id: 'WAW01A', name: 'InPost Paczkomat WAW01A' });
    const city = { city: 'Kraków', cityNorm: 'krakow', count: 500, bbox: [[50, 19.8], [50.1, 20.1]] as [[number, number], [number, number]] };

    expect(
      resolveEnterAction({ trimmed: 'a', hasActiveVisibleOption: false, exactCityHit: undefined, exactIdHit: undefined, topPointHit: undefined }),
    ).toEqual({ type: 'noop' });
    expect(
      resolveEnterAction({ trimmed: 'waw', hasActiveVisibleOption: true, exactCityHit: undefined, exactIdHit: pt, topPointHit: pt }),
    ).toEqual({ type: 'click-active' });
    expect(
      resolveEnterAction({ trimmed: 'WAW01A', hasActiveVisibleOption: false, exactCityHit: city, exactIdHit: pt, topPointHit: pt }),
    ).toEqual({ type: 'select-point', point: pt });
    expect(
      resolveEnterAction({ trimmed: 'InPost Paczkomat WAW01A', hasActiveVisibleOption: false, exactCityHit: undefined, exactIdHit: undefined, exactNameHit: pt, topPointHit: pt }),
    ).toEqual({ type: 'select-point', point: pt });
    expect(
      resolveEnterAction({ trimmed: 'Kraków', hasActiveVisibleOption: false, exactCityHit: city, exactIdHit: undefined, topPointHit: pt }),
    ).toEqual({ type: 'select-city', city });
    expect(
      resolveEnterAction({ trimmed: 'Zabka', hasActiveVisibleOption: false, exactCityHit: undefined, exactIdHit: undefined, topPointHit: pt }),
    ).toEqual({ type: 'select-point', point: pt });
    expect(
      resolveEnterAction({ trimmed: 'Wiejska 4, Warszawa', hasActiveVisibleOption: false, exactCityHit: undefined, exactIdHit: undefined, topPointHit: pt }),
    ).toEqual({ type: 'geocode' });
  });

  it('distinguishes spaced codes from addresses and validates Nominatim payloads strictly', () => {
    expect(looksLikeAddressQuery('ul. Wiejska 4')).toBe(true);
    expect(looksLikeAddressQuery('Marszałkowska 10, Warszawa')).toBe(true);
    expect(looksLikeAddressQuery('pl. Defilad 1')).toBe(true);
    expect(looksLikeAddressQuery('WAW01A')).toBe(false);
    expect(looksLikeAddressQuery('WAW 01A')).toBe(false);
    expect(looksLikeAddressQuery('PL 1234')).toBe(false);
    expect(looksLikeAddressQuery('Kraków')).toBe(false);

    expect(
      parseNominatimResult([
        { lat: '52.2255', lon: '21.0282', display_name: 'Wiejska 4, Warszawa', boundingbox: ['52.224', '52.227', '21.026', '21.030'] },
      ]),
    ).toEqual({
      lat: 52.2255,
      lon: 21.0282,
      displayName: 'Wiejska 4, Warszawa',
      bbox: [[52.224, 21.026], [52.227, 21.03]],
    });
    expect(parseNominatimResult([])).toBeNull();
    expect(parseNominatimResult([{ lat: '', lon: '21', display_name: 'Bad' }])).toBeNull();
    expect(parseNominatimResult([{ lat: null, lon: '21', display_name: 'Bad' }])).toBeNull();
    expect(parseNominatimResult([{ lat: '52.2', lon: '21.0', display_name: '   ' }])).toBeNull();
    expect(
      parseNominatimResult([{ lat: '52.2', lon: '21.0', display_name: 'NoBox', boundingbox: ['53', '52', '21', '22'] }]),
    ).toEqual({ lat: 52.2, lon: 21.0, displayName: 'NoBox' });
    expect(
      parseNominatimResult([{ lat: '52.2', lon: '21.0', display_name: 'ShortBox', boundingbox: ['52', '53'] }]),
    ).toEqual({ lat: 52.2, lon: 21.0, displayName: 'ShortBox' });
  });
});

describe('clustering helpers', () => {
  it('identifies single-carrier masks and lists all carriers in a mask', () => {
    expect(singleCarrierFromMask(CARRIER_BIT.inpost)).toBe('inpost');
    expect(singleCarrierFromMask(CARRIER_BIT.inpost | CARRIER_BIT.dpd)).toBeNull();
    expect(singleCarrierFromMask(0)).toBeNull();
    expect(carriersFromMask(CARRIER_BIT.inpost | CARRIER_BIT.gls)).toEqual(['inpost', 'gls']);
  });

  it('formats cluster counts and 5 progressive neutral tiers', () => {
    expect(formatClusterCount(42)).toBe('42');
    expect(formatClusterCount(1240)).toBe('1.2k');
    expect(formatClusterCount(17200)).toBe('17k');
    expect(clusterVisualSpec(20, 'inpost')).toMatchObject({ size: 30, tier: 'xs', singleCarrier: 'inpost' });
    expect(clusterVisualSpec(250, null)).toMatchObject({ size: 36, tier: 'sm', label: '250' });
    expect(clusterVisualSpec(1200, null)).toMatchObject({ size: 42, tier: 'md', label: '1.2k' });
    expect(clusterVisualSpec(9500, null)).toMatchObject({ size: 48, tier: 'lg', label: '9.5k' });
    expect(clusterVisualSpec(45000, null)).toMatchObject({ size: 54, tier: 'xl', label: '45k' });
  });

  it('fans out 5 co-located points with >= 32px separation without mutating originals', () => {
    const pts = Array.from({ length: 5 }, (_, i) => makePoint({ id: `p${i}`, lat: 52.23, lon: 21.01 }));
    const far = makePoint({ id: 'far', lat: 52.24, lon: 21.02 });

    const zoomedOut = spreadColocatedPoints([...pts, far], 15);
    expect(zoomedOut[0]?.displayLat).toBe(52.23);

    const street = spreadColocatedPoints([...pts, far], 17);
    const worldPx = 256 * Math.pow(2, 17);
    const cosLat = Math.cos((52.23 * Math.PI) / 180);
    const p0 = street[0]!;
    const p1 = street[1]!;
    const dx = ((p1.displayLon - p0.displayLon) / 360) * worldPx;
    const dy = ((p1.displayLat - p0.displayLat) / 360 / cosLat) * worldPx;
    expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(32);
    expect(street[5]?.displayLat).toBe(52.24);
    expect(pts[0]?.lat).toBe(52.23);
  });

  it('never overlaps pins that sit farther apart than 15 m and ignores input order', () => {
    const pts = [
      makePoint({ id: 'a', lat: 50.01, lon: 20.0 }),
      makePoint({ id: 'b', lat: 50.01, lon: 20.00025 }),
      makePoint({ id: 'c', lat: 50.01, lon: 20.0001 }),
      makePoint({ id: 'd', lat: 50.01012, lon: 20.00012 }),
    ];
    for (const zoom of [17, 17.5, 18, 19]) {
      const worldPx = 256 * Math.pow(2, zoom);
      const cosLat = Math.cos((50.01 * Math.PI) / 180);
      const result = spreadColocatedPoints(pts, zoom);
      for (const a of result) {
        for (const b of result) {
          if (a === b) continue;
          const dx = Math.abs(((a.displayLon - b.displayLon) / 360) * worldPx);
          const dy = Math.abs(((a.displayLat - b.displayLat) / 360 / cosLat) * worldPx);
          expect(dx >= 32 || dy >= 38).toBe(true);
        }
      }
      const reversed = spreadColocatedPoints([...pts].reverse(), zoom).reverse();
      expect(reversed).toEqual(result);
    }
  });
});

describe('icons', () => {
  it('renders distinct recognizable SVGs for every carrier, point type, and cluster ring', () => {
    expect(LOGO_SVG).toContain('<svg');
    expect(renderSearchPinSvg()).toContain('#0D9488');
    expect(renderTypeLegendIconSvg('locker')).not.toBe(renderTypeLegendIconSvg('pudo'));

    for (const carrier of CARRIER_ORDER) {
      const lockerSvg = renderPointPinSvg(carrier, 'locker');
      const pudoSvg = renderPointPinSvg(carrier, 'pudo');
      const badgeSvg = renderCarrierBadgeSvg(carrier);
      expect(lockerSvg).toContain('<svg');
      expect(pudoSvg).toContain('<svg');
      expect(badgeSvg).toContain('<svg');
      expect(lockerSvg).not.toBe(pudoSvg);
    }
    expect(renderPointPinSvg('inpost', 'locker')).toContain('InP');
    expect(renderPointPinSvg('dhl', 'locker')).toContain('DHL');
    expect(renderPointPinSvg('poczta_polska', 'pudo')).toContain('PP');
    expect(renderClusterSvg(36, '5', 'xs', CARRIER_BIT.inpost | CARRIER_BIT.gls, 5)).toContain('stroke-dasharray');
    expect(renderClusterSvg(48, '12k', 'lg', CARRIER_BIT.inpost | CARRIER_BIT.gls, 12000)).not.toContain('stroke-dasharray');
  });
});
