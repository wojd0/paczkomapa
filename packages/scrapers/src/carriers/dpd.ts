import { cleanText, detectIs247, normalizePostalCode, type RawScrapedPoint } from '@paczkomapa/core';
import { chunkArray, fetchWithRetry, isValidPolandCoord, mapWithConcurrency } from '../http.js';
import type { CarrierScraper, ScrapeContext } from '../types.js';

const DPD_LIST_URL = 'https://pudofinder.dpd.com.pl/ajax/search?lang=pl';
const DPD_DETAILS_URL = 'https://pudofinder.dpd.com.pl/ajax/points/details?lang=pl';
const BATCH_SIZE = 200;

export interface DpdHourSlot {
  day?: string;
  hours?: string;
}

export interface DpdPointDetails {
  point_name?: string | null;
  disabled_friendly?: boolean | null;
  address?: string | null;
  city?: string | null;
  post_code?: string | null;
  services?: { service?: string }[] | null;
  opening_hours_1?: DpdHourSlot[] | null;
  opening_hours_2?: DpdHourSlot[] | null;
}

export interface DpdListItem {
  id?: string;
  name?: string;
  lat?: number;
  lng?: number;
  enabled?: boolean;
  pudoType?: string;
  isSwipBox?: boolean;
  isSwipBoxInfinity?: boolean;
  isZabkaPoint?: boolean;
  partner?: string | null;
  details?: DpdPointDetails | null;
}

function formatDpdHours(details: DpdPointDetails | null | undefined): string | undefined {
  if (!details) return undefined;
  const slots = [...(details.opening_hours_1 ?? []), ...(details.opening_hours_2 ?? [])];
  if (slots.length === 0) return undefined;
  const formatted = slots
    .filter((s) => s.day && s.hours)
    .map((s) => `${s.day}: ${s.hours}`)
    .join(', ');
  return cleanText(formatted);
}

export function parseDpdItem(item: DpdListItem, detailOverride?: DpdPointDetails | null): RawScrapedPoint | null {
  if (!item.id) return null;
  const lat = Number(item.lat);
  const lon = Number(item.lng);
  if (!isValidPolandCoord(lat, lon)) return null;

  const details = detailOverride ?? item.details ?? null;
  const isLocker =
    Boolean(item.isSwipBox) ||
    Boolean(item.isSwipBoxInfinity) ||
    item.pudoType === '400402' ||
    item.pudoType === '400401';

  const hours = formatDpdHours(details);
  const partner = cleanText(item.partner) ?? (item.isZabkaPoint ? 'Żabka' : undefined);
  const functions = (details?.services ?? [])
    .map((s) => cleanText(s.service))
    .filter((v): v is string => Boolean(v));

  return {
    carrier: 'dpd',
    external_id: item.id.trim(),
    type: isLocker ? 'locker' : 'pudo',
    status: item.enabled === false ? 'inactive' : 'active',
    name:
      cleanText(details?.point_name) ??
      cleanText(item.name) ??
      (isLocker ? `Automat DPD Pickup ${item.id}` : `DPD Pickup ${item.id}`),
    lat,
    lon,
    address: {
      street: cleanText(details?.address),
      city: cleanText(details?.city),
      postal_code: normalizePostalCode(details?.post_code),
    },
    opening_hours: hours,
    is_24_7: hours ? detectIs247(hours) : isLocker ? true : undefined,
    partner,
    wheelchair_accessible:
      typeof details?.disabled_friendly === 'boolean' ? details.disabled_friendly : undefined,
    functions: functions.length > 0 ? functions : undefined,
    details_enriched: Boolean(details),
  };
}

export const dpdScraper: CarrierScraper = {
  carrier: 'dpd',
  async scrape(ctx: ScrapeContext): Promise<RawScrapedPoint[]> {
    ctx.log('[dpd] fetching full pickup list...');
    const listRes = await fetchWithRetry(DPD_LIST_URL, {}, { fetchImpl: ctx.fetchImpl, timeoutMs: 45_000 });
    const items = (await listRes.json()) as DpdListItem[];
    ctx.log(`[dpd] fetched ${items.length} list items`);

    const toEnrich: string[] = [];
    for (const item of items) {
      if (!item.id) continue;
      if (item.details) continue;
      const existing = ctx.existingByExternalId.get(item.id);
      if (!existing?.details_enriched) {
        toEnrich.push(item.id);
      }
    }

    const budgetedIds = toEnrich.slice(0, Math.max(0, ctx.enrichBudget));
    const detailMap = new Map<string, DpdPointDetails>();

    if (budgetedIds.length > 0) {
      const batches = chunkArray(budgetedIds, BATCH_SIZE);
      ctx.log(`[dpd] enriching ${budgetedIds.length} points in ${batches.length} batches...`);
      await mapWithConcurrency(batches, 4, 80, async (batch, idx) => {
        const body = batch.map((id) => `points[]=${encodeURIComponent(id)}`).join('&');
        const res = await fetchWithRetry(
          DPD_DETAILS_URL,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
            body,
          },
          { fetchImpl: ctx.fetchImpl, timeoutMs: 30_000 },
        );
        const enriched = (await res.json()) as DpdListItem[];
        for (const entry of enriched) {
          if (entry.id && entry.details) {
            detailMap.set(entry.id, entry.details);
          }
        }
        if ((idx + 1) % 25 === 0 || idx + 1 === batches.length) {
          ctx.log(`[dpd] enriched batch ${idx + 1}/${batches.length}`);
        }
      });
    }

    const points: RawScrapedPoint[] = [];
    for (const item of items) {
      const parsed = parseDpdItem(item, item.id ? detailMap.get(item.id) : undefined);
      if (parsed) points.push(parsed);
    }
    return points;
  },
};
