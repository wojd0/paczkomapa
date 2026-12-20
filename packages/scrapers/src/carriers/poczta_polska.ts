import { cleanText, detectIs247, type RawScrapedPoint } from '@paczkomapa/core';
import { parse as parseCsv } from 'csv-parse/sync';
import { unzipSync } from 'fflate';
import iconv from 'iconv-lite';
import { fetchWithRetry, isValidPolandCoord } from '../http.js';
import type { CarrierScraper, ScrapeContext } from '../types.js';

const POCZTA_CSV_ZIP_URL = 'https://odbiorwpunkcie.poczta-polska.pl/pliki-owp.php?t=csvK48S';

function detectPartner(rawType: string, name: string): string | undefined {
  const hay = `${rawType} ${name}`.toUpperCase();
  if (hay.includes('ZABKA') || hay.includes('ŻABKA')) return 'Żabka';
  if (hay.includes('LEWIATAN')) return 'Lewiatan';
  if (hay.includes('DELIKATESY') || hay.includes('CENTRUM')) return 'Delikatesy Centrum';
  if (hay.includes('DUZY_BEN') || hay.includes('DUŻY BEN')) return 'Duży Ben';
  if (hay.includes('GROSZEK')) return 'Groszek';
  if (hay.includes('ARHELAN')) return 'Arhelan';
  if (hay.includes('BIEDRONKA')) return 'Biedronka';
  if (hay.includes('ABC')) return 'ABC';
  if (hay.includes('ORLEN')) return 'ORLEN';
  if (hay.includes('EURO')) return 'Euro Sklep';
  if (hay.includes('RUCH')) return 'RUCH';
  if (hay.includes('POCZTA') || hay.includes('PLACÓWKA POCZTOWA')) return 'Poczta Polska';
  return undefined;
}

export function parsePocztaCsvBuffer(csvBytes: Uint8Array): RawScrapedPoint[] {
  const decoded = iconv.decode(Buffer.from(csvBytes), 'win1250');
  const records = parseCsv(decoded, {
    columns: true,
    delimiter: ';',
    skip_empty_lines: true,
    relax_column_count: true,
    trim: true,
  }) as Record<string, string>[];

  const points: RawScrapedPoint[] = [];
  for (const row of records) {
    const pni = cleanText(row['PNI']);
    if (!pni) continue;
    const lat = Number(String(row['y'] ?? '').replace(',', '.'));
    const lon = Number(String(row['x'] ?? '').replace(',', '.'));
    if (!isValidPolandCoord(lat, lon)) continue;

    const typ = (row['typ'] ?? '').toUpperCase();
    const typGlowny = (row['typGlowny'] ?? '').toUpperCase();
    const isLocker = typ.includes('AUTOMAT') || typGlowny.includes('AUTOMAT');
    const rawName = cleanText(row['nazwa placówki']) ?? (isLocker ? `Automat Pocztex ${pni}` : `Punkt Pocztex ${pni}`);
    const hoursRaw = row['godziny pracy - opis']?.replace(/#/g, '; ');
    const hours = cleanText(hoursRaw);
    const stan = (row['stan placówki'] ?? '').trim().toLowerCase();
    const inactive = stan.includes('nieczynn') || stan.includes('zlikwidow') || stan === '0' || stan === 'n';
    const funkcja = cleanText(row['funkcja']);
    const pobranie = (row['pobranie'] ?? '').trim().toLowerCase();
    const card = (row['platnKarta'] ?? '').trim().toLowerCase();
    const blik = (row['platnBlik'] ?? '').trim().toLowerCase();

    const functions: string[] = [];
    if (funkcja) functions.push(funkcja);
    if (card === 't' || card === 'tak' || card === '1') functions.push('card_payment');
    if (blik === 't' || blik === 'tak' || blik === '1') functions.push('blik');
    if (pobranie === 't' || pobranie === 'tak' || pobranie === '1') functions.push('cash_on_delivery');

    points.push({
      carrier: 'poczta_polska',
      external_id: pni,
      type: isLocker ? 'locker' : 'pudo',
      status: inactive ? 'inactive' : 'active',
      name: rawName,
      lat,
      lon,
      address: {
        street: cleanText(row['ulica']),
        city: cleanText(row['miejscowość']),
        postal_code: cleanText(row['kod pocztowy']),
        voivodeship: cleanText(row['województwo']),
      },
      location_description: cleanText(row['opis2']),
      opening_hours: hours,
      is_24_7: detectIs247(hours),
      partner: detectPartner(typ, rawName),
      payment_available:
        card === 't' || card === 'tak' || card === '1' || blik === 't' || blik === 'tak' || blik === '1'
          ? true
          : undefined,
      functions: functions.length > 0 ? functions : undefined,
      details_enriched: true,
    });
  }

  return points;
}

export function parsePocztaZip(zipBytes: Uint8Array): RawScrapedPoint[] {
  const files = unzipSync(zipBytes);
  const csvName = Object.keys(files).find((k) => k.toLowerCase().endsWith('.csv'));
  if (!csvName || !files[csvName]) {
    throw new Error('Poczta Polska ZIP archive does not contain a CSV file');
  }
  return parsePocztaCsvBuffer(files[csvName]);
}

export const pocztaPolskaScraper: CarrierScraper = {
  carrier: 'poczta_polska',
  async scrape(ctx: ScrapeContext): Promise<RawScrapedPoint[]> {
    ctx.log('[poczta_polska] downloading Odbior_w_punkcie CSV ZIP...');
    const res = await fetchWithRetry(POCZTA_CSV_ZIP_URL, {}, { fetchImpl: ctx.fetchImpl, timeoutMs: 60_000 });
    const bytes = new Uint8Array(await res.arrayBuffer());
    const points = parsePocztaZip(bytes);
    ctx.log(`[poczta_polska] parsed ${points.length} valid points`);
    return points;
  },
};
