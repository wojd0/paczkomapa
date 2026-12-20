import { cleanText, normalizePostalCode, type RawScrapedPoint } from '@paczkomapa/core';
import { chunkArray, fetchWithRetry, isValidPolandCoord, mapWithConcurrency } from '../http.js';
import type { CarrierScraper, ScrapeContext } from '../types.js';

const GLS_LIST_URL = 'https://mapa.gls-poland.com/data/v4.0/country/parcels_PL.json';
const GLS_BATCH_URL = 'https://mapa.gls-poland.com/api/v4.0/get_parcelshops_batch/PL/';
const BATCH_SIZE = 50;

export interface GlsListEntry {
  active?: string;
  id_shop?: string;
  t?: string;
  gps_lati?: string;
  gps_long?: string;
  type?: string;
}

export interface GlsBatchDetail {
  fullname?: string;
  street?: string;
  post?: string;
  city?: string;
}

export function parseGlsEntry(
  id: string,
  entry: GlsListEntry,
  detail?: GlsBatchDetail,
): RawScrapedPoint | null {
  if (entry.active === '0') return null;
  const lat = Number(entry.gps_lati);
  const lon = Number(entry.gps_long);
  if (!isValidPolandCoord(lat, lon)) return null;

  const isLocker = String(entry.t ?? '') === '2';
  const partner =
    entry.type === 'zabka'
      ? 'Żabka'
      : entry.type === 'siec_partnerska'
        ? 'Sieć partnerska GLS'
        : undefined;

  return {
    carrier: 'gls',
    external_id: id.trim(),
    type: isLocker ? 'locker' : 'pudo',
    status: entry.active === '1' ? 'active' : 'inactive',
    name:
      cleanText(detail?.fullname) ??
      (isLocker ? `Automat GLS ${id}` : `GLS ParcelShop ${id}`),
    lat,
    lon,
    address: {
      street: cleanText(detail?.street),
      city: cleanText(detail?.city),
      postal_code: normalizePostalCode(detail?.post),
    },
    is_24_7: isLocker ? true : undefined,
    partner,
    details_enriched: Boolean(detail),
  };
}

export const glsScraper: CarrierScraper = {
  carrier: 'gls',
  async scrape(ctx: ScrapeContext): Promise<RawScrapedPoint[]> {
    ctx.log('[gls] fetching parcels_PL.json...');
    const listRes = await fetchWithRetry(GLS_LIST_URL, {}, { fetchImpl: ctx.fetchImpl, timeoutMs: 45_000 });
    const rawMap = (await listRes.json()) as Record<string, GlsListEntry>;
    const entries = Object.entries(rawMap).filter(([, entry]) => entry.active !== '0');
    ctx.log(`[gls] fetched ${entries.length} active entries`);

    const toEnrich: string[] = [];
    for (const [id] of entries) {
      const existing = ctx.existingByExternalId.get(id);
      if (!existing?.details_enriched) {
        toEnrich.push(id);
      }
    }

    const budgetedIds = toEnrich.slice(0, Math.max(0, ctx.enrichBudget));
    const detailMap = new Map<string, GlsBatchDetail>();

    if (budgetedIds.length > 0) {
      const batches = chunkArray(budgetedIds, BATCH_SIZE);
      ctx.log(`[gls] enriching ${budgetedIds.length} points in ${batches.length} batches...`);
      await mapWithConcurrency(batches, 4, 80, async (batch, idx) => {
        const url = `${GLS_BATCH_URL}${encodeURIComponent(batch.join('|'))}`;
        const res = await fetchWithRetry(url, {}, { fetchImpl: ctx.fetchImpl, timeoutMs: 30_000 });
        const data = (await res.json()) as Record<string, GlsBatchDetail>;
        for (const [id, detail] of Object.entries(data)) {
          detailMap.set(id, detail);
        }
        if ((idx + 1) % 50 === 0 || idx + 1 === batches.length) {
          ctx.log(`[gls] enriched batch ${idx + 1}/${batches.length}`);
        }
      });
    }

    const points: RawScrapedPoint[] = [];
    for (const [id, entry] of entries) {
      const parsed = parseGlsEntry(id, entry, detailMap.get(id));
      if (parsed) points.push(parsed);
    }
    return points;
  },
};
