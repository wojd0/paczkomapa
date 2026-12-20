import {
  cleanText,
  detectIs247,
  normalizePostalCode,
  stripHtmlToText,
  type RawScrapedPoint,
} from '@paczkomapa/core';
import { fetchWithRetry, isValidPolandCoord, mapWithConcurrency } from '../http.js';
import type { CarrierScraper, ScrapeContext } from '../types.js';

const DHL_LIST_URL = 'https://parcelshop.dhl.pl/mapa/points';
const DHL_DETAIL_URL = 'https://parcelshop.dhl.pl/mapa/point?id=';

const DHL_PARTNERS: Record<string, string> = {
  zabka: 'Żabka',
  lewiatan: 'Lewiatan',
  abc: 'ABC',
  groszek: 'Groszek',
  eurosklep: 'Euro Sklep',
  kolporter: 'Kolporter',
  apimarket: 'Api Market',
  moya: 'MOYA',
  point: 'DHL POP',
};

export interface DhlListEntry {
  ID?: string;
  P_TYPE?: string;
  SZ_GEOGRAFICZNA?: string;
  DL_GEOGRAFICZNA?: string;
}

export interface DhlDetailResponse {
  status?: string;
  data?: {
    id?: number | string;
    idSap?: string;
    name?: string;
    street?: string;
    streetNo?: string;
    houseNo?: string;
    zip?: string;
    city?: string;
    hours?: string;
  };
}

export function parseDhlEntry(
  entry: DhlListEntry,
  detail?: DhlDetailResponse['data'],
): RawScrapedPoint | null {
  const id = cleanText(entry.ID);
  if (!id) return null;
  const lat = Number(entry.SZ_GEOGRAFICZNA);
  const lon = Number(entry.DL_GEOGRAFICZNA);
  if (!isValidPolandCoord(lat, lon)) return null;

  const pType = (entry.P_TYPE ?? 'point').toLowerCase();
  const isLocker = pType === 'ecobox';
  const partner = isLocker ? undefined : (DHL_PARTNERS[pType] ?? 'DHL POP');
  const hours = stripHtmlToText(detail?.hours);
  const building = [cleanText(detail?.streetNo), cleanText(detail?.houseNo)]
    .filter(Boolean)
    .join('/');

  return {
    carrier: 'dhl',
    external_id: id,
    type: isLocker ? 'locker' : 'pudo',
    status: 'active',
    name:
      cleanText(detail?.name) ??
      (isLocker ? `Automat DHL BOX 24/7 #${id}` : `DHL POP ${partner ?? ''} #${id}`.replace(/\s+/g, ' ')),
    lat,
    lon,
    address: {
      street: cleanText(detail?.street),
      building: cleanText(building),
      city: cleanText(detail?.city),
      postal_code: normalizePostalCode(detail?.zip),
    },
    opening_hours: hours,
    is_24_7: hours ? detectIs247(hours) : isLocker ? true : undefined,
    partner,
    details_enriched: Boolean(detail),
  };
}

export const dhlScraper: CarrierScraper = {
  carrier: 'dhl',
  async scrape(ctx: ScrapeContext): Promise<RawScrapedPoint[]> {
    ctx.log('[dhl] fetching /mapa/points...');
    const listRes = await fetchWithRetry(DHL_LIST_URL, {}, { fetchImpl: ctx.fetchImpl, timeoutMs: 45_000 });
    const list = (await listRes.json()) as DhlListEntry[];
    ctx.log(`[dhl] fetched ${list.length} list items`);

    // Prioritize ecobox parcel lockers first when enriching within polite budget.
    const unenriched = list.filter((e) => {
      if (!e.ID) return false;
      return !ctx.existingByExternalId.get(e.ID)?.details_enriched;
    });
    unenriched.sort((a, b) => {
      const aLocker = a.P_TYPE === 'ecobox' ? 0 : 1;
      const bLocker = b.P_TYPE === 'ecobox' ? 0 : 1;
      return aLocker - bLocker;
    });

    const budgeted = unenriched.slice(0, Math.max(0, ctx.dhlEnrichBudget));
    const detailMap = new Map<string, DhlDetailResponse['data']>();

    if (budgeted.length > 0) {
      ctx.log(`[dhl] politely enriching ${budgeted.length} points (ecobox first)...`);
      await mapWithConcurrency(budgeted, 4, 60, async (entry, idx) => {
        if (!entry.ID) return;
        try {
          const res = await fetchWithRetry(
            `${DHL_DETAIL_URL}${encodeURIComponent(entry.ID)}`,
            {},
            { fetchImpl: ctx.fetchImpl, timeoutMs: 15_000, retries: 1 },
          );
          const json = (await res.json()) as DhlDetailResponse;
          if (json.status === 'ok' && json.data) {
            detailMap.set(entry.ID, json.data);
          }
        } catch (err) {
          ctx.log(`[dhl] detail skipped for ${entry.ID}: ${err instanceof Error ? err.message : String(err)}`);
        }
        if ((idx + 1) % 50 === 0 || idx + 1 === budgeted.length) {
          ctx.log(`[dhl] enriched ${idx + 1}/${budgeted.length}`);
        }
      });
    }

    const points: RawScrapedPoint[] = [];
    for (const entry of list) {
      const parsed = parseDhlEntry(entry, entry.ID ? detailMap.get(entry.ID) : undefined);
      if (parsed) points.push(parsed);
    }
    return points;
  },
};
