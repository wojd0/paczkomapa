import {
  CARRIER_IDS,
  geocodeKey,
  haversineKm,
  readCarrierPoints,
  readPositions,
  roundCoord,
  writePositions,
  type Positions,
} from '@paczkomapa/core';
import { unzipSync } from 'fflate';
import { fetchWithRetry } from './http.js';
import type { FetchLike } from './types.js';

export const PRG_VOIVODESHIPS = ['12'];

const PRG_URL = 'https://opendata.geoportal.gov.pl/prg/adresy/PunktyAdresowe';
const SAME_PLACE_KM = 0.1;

export interface PrgAddress {
  postalCode: string;
  city: string;
  street: string;
  number: string;
  lat: number;
  lon: number;
}

export function cs92ToWgs84(x: number, y: number): { lat: number; lon: number } {
  const a = 6378137;
  const f = 1 / 298.257222101;
  const k0 = 0.9993;
  const n = f / (2 - f);
  const radius = (a / (1 + n)) * (1 + n ** 2 / 4 + n ** 4 / 64);
  const xi = (y + 5_300_000) / (k0 * radius);
  const eta = (x - 500_000) / (k0 * radius);
  const beta = [
    n / 2 - (2 * n ** 2) / 3 + (37 * n ** 3) / 96,
    n ** 2 / 48 + n ** 3 / 15,
    (17 * n ** 3) / 480,
  ];
  const delta = [2 * n - (2 * n ** 2) / 3 - 2 * n ** 3, (7 * n ** 2) / 3 - (8 * n ** 3) / 5, (56 * n ** 3) / 15];
  let xiPrime = xi;
  let etaPrime = eta;
  beta.forEach((b, i) => {
    const j = 2 * (i + 1);
    xiPrime -= b * Math.sin(j * xi) * Math.cosh(j * eta);
    etaPrime -= b * Math.cos(j * xi) * Math.sinh(j * eta);
  });
  const chi = Math.asin(Math.sin(xiPrime) / Math.cosh(etaPrime));
  const phi = delta.reduce((sum, d, i) => sum + d * Math.sin(2 * (i + 1) * chi), chi);
  const lambda = Math.atan2(Math.sinh(etaPrime), Math.cos(xiPrime));
  return { lat: roundCoord((phi * 180) / Math.PI), lon: roundCoord(19 + (lambda * 180) / Math.PI) };
}

export function* readPrgAddresses(dbf: Uint8Array, shp: Uint8Array): Generator<PrgAddress> {
  const dbfView = new DataView(dbf.buffer, dbf.byteOffset, dbf.byteLength);
  const shpView = new DataView(shp.buffer, shp.byteOffset, shp.byteLength);
  const count = dbfView.getUint32(4, true);
  const headerLength = dbfView.getUint16(8, true);
  const recordLength = dbfView.getUint16(10, true);
  const decoder = new TextDecoder();
  const fields = new Map<string, { offset: number; length: number }>();
  for (let pos = 32, offset = 1; dbf[pos] !== 0x0d; pos += 32) {
    const name = decoder.decode(dbf.subarray(pos, pos + 11)).replace(/\0.*$/, '');
    const length = dbf[pos + 16]!;
    fields.set(name, { offset, length });
    offset += length;
  }

  let shpPos = 100;
  for (let i = 0; i < count; i++) {
    const start = headerLength + i * recordLength;
    const read = (name: string): string => {
      const field = fields.get(name);
      if (!field) throw new Error(`PRG: missing field ${name}`);
      return decoder.decode(dbf.subarray(start + field.offset, start + field.offset + field.length)).trim();
    };
    const contentBytes = shpView.getUint32(shpPos + 4) * 2;
    const content = shpPos + 8;
    shpPos = content + contentBytes;
    if (shpView.getInt32(content, true) !== 1) continue;
    yield {
      postalCode: read('KOD_POCZT'),
      city: read('NAZWA_MSC'),
      street: read('NAZWA_ULC') || read('NAZWA_MSC'),
      number: read('NUMER_PORZ'),
      ...cs92ToWgs84(shpView.getFloat64(content + 4, true), shpView.getFloat64(content + 12, true)),
    };
  }
}

function lookupKeys(key: string): { exact: string[]; loose: string; line: string } {
  const exact = [key];
  const withoutUnit = key.replace(/ (lok|lokal|m) [0-9a-z]+$/, '').replace(/(\d[a-z]?)\/[0-9a-z]+$/, '$1');
  if (withoutUnit !== key) exact.push(withoutUnit);
  const line = withoutUnit.split('|')[2]!.replace(/^([a-z] )+/, '');
  return { exact, loose: toLooseKey(withoutUnit), line };
}

function toLooseKey(key: string): string {
  const [postalCode, city, line = ''] = key.split('|');
  return `${postalCode}|${city}|${line.split(' ').slice(-2).join(' ')}`;
}

function isWordSuffix(a: string, b: string): boolean {
  return a === b || a.endsWith(` ${b}`) || b.endsWith(` ${a}`);
}

export function matchGeocodes(keys: Iterable<string>, addresses: Iterable<PrgAddress>): Positions {
  const wanted = [...new Set(keys)].sort().map((key) => ({ key, ...lookupKeys(key) }));
  const exact = new Map<string, PrgAddress[]>(wanted.flatMap((w) => w.exact.map((k) => [k, []])));
  const loose = new Map<string, { line: string; address: PrgAddress }[]>(wanted.map((w) => [w.loose, []]));

  for (const address of addresses) {
    const key = geocodeKey({
      address: {
        street: address.street,
        building: address.number,
        city: address.city,
        postal_code: address.postalCode,
      },
    });
    if (!key) continue;
    exact.get(key)?.push(address);
    loose.get(toLooseKey(key))?.push({ line: key.split('|')[2]!, address });
  }

  const result: Positions = {};
  for (const w of wanted) {
    const candidates =
      w.exact.map((k) => exact.get(k)!).find((found) => found.length > 0) ??
      loose
        .get(w.loose)!
        .filter((c) => isWordSuffix(c.line, w.line))
        .map((c) => c.address);
    const first = candidates[0];
    if (!first) continue;
    if (candidates.some((c) => haversineKm(first.lat, first.lon, c.lat, c.lon) > SAME_PLACE_KM)) continue;
    result[w.key] = [first.lat, first.lon];
  }
  return result;
}

export interface UpdateGeocodesOptions {
  dataDir: string;
  voivodeships?: readonly string[];
  log?: (msg: string) => void;
  fetchImpl?: FetchLike;
}

export async function updateGeocodes(options: UpdateGeocodesOptions): Promise<void> {
  const log = options.log ?? ((m: string) => console.log(m));
  const keys = CARRIER_IDS.flatMap((carrier) => readCarrierPoints(options.dataDir, carrier))
    .filter((p) => p.status === 'active')
    .map(geocodeKey)
    .filter((key): key is string => key !== null);
  const fresh: Positions = {};
  let failed = false;

  for (const teryt of options.voivodeships ?? PRG_VOIVODESHIPS) {
    try {
      log(`[prg] downloading address points for voivodeship ${teryt}...`);
      const res = await fetchWithRetry(
        `${PRG_URL}/${teryt}/${teryt}.zip`,
        {},
        { fetchImpl: options.fetchImpl ?? globalThis.fetch, timeoutMs: 600_000 },
      );
      const files = unzipSync(new Uint8Array(await res.arrayBuffer()), {
        filter: (file) => /PunktyAdresowe.*\.(dbf|shp)$/.test(file.name),
      });
      const find = (ext: string): Uint8Array => {
        const entry = Object.entries(files).find(([name]) => name.endsWith(ext));
        if (!entry) throw new Error(`PRG: no ${ext} file in archive ${teryt}`);
        return entry[1];
      };
      const matched = matchGeocodes(keys, readPrgAddresses(find('.dbf'), find('.shp')));
      Object.assign(fresh, matched);
      log(`[prg] matched ${Object.keys(matched).length} addresses in voivodeship ${teryt}`);
    } catch (err) {
      failed = true;
      log(`[prg] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const geocodes = failed ? { ...readPositions(options.dataDir, 'geocodes'), ...fresh } : fresh;
  writePositions(options.dataDir, 'geocodes', geocodes);
}
