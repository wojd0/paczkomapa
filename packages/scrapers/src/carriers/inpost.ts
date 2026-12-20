import { cleanText, detectIs247, type RawScrapedPoint } from '@paczkomapa/core';
import { fetchWithRetry, isValidPolandCoord, mapWithConcurrency } from '../http.js';
import type { CarrierScraper, ScrapeContext } from '../types.js';

const INPOST_BASE = 'https://api-pl-points.easypack24.net/v1/points';
const PER_PAGE = 500;

export interface InPostItem {
  name?: string;
  display_name?: string;
  type?: string[];
  status?: string;
  virtual?: string;
  location?: { latitude?: number; longitude?: number };
  location_description?: string | null;
  opening_hours?: string | null;
  location_247?: boolean | null;
  easy_access_zone?: boolean | null;
  payment_available?: boolean | null;
  functions?: string[] | null;
  image_url?: string | null;
  address_details?: {
    city?: string | null;
    province?: string | null;
    post_code?: string | null;
    street?: string | null;
    building_number?: string | null;
    flat_number?: string | null;
  };
}

export interface InPostPageResponse {
  count?: number;
  page?: number;
  per_page?: number;
  total_pages?: number;
  items?: InPostItem[];
}

export function parseInPostItem(item: InPostItem): RawScrapedPoint | null {
  if (!item.name || item.virtual === '1') return null;
  const lat = Number(item.location?.latitude);
  const lon = Number(item.location?.longitude);
  if (!isValidPolandCoord(lat, lon)) return null;

  const types = item.type ?? [];
  const isLocker = types.some((t) => t.startsWith('parcel_locker'));
  const hours = cleanText(item.opening_hours);
  const is247 = typeof item.location_247 === 'boolean' ? item.location_247 : detectIs247(hours);
  const building = [item.address_details?.building_number, item.address_details?.flat_number]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join('/');

  const raw: RawScrapedPoint = {
    carrier: 'inpost',
    external_id: item.name.trim(),
    type: isLocker ? 'locker' : 'pudo',
    status: item.status === 'Operating' ? 'active' : 'inactive',
    name: cleanText(item.display_name) ?? (isLocker ? `InPost Paczkomat ${item.name}` : `InPost Punkt ${item.name}`),
    lat,
    lon,
    address: {
      street: cleanText(item.address_details?.street),
      building: cleanText(building),
      city: cleanText(item.address_details?.city),
      postal_code: cleanText(item.address_details?.post_code),
      voivodeship: cleanText(item.address_details?.province),
    },
    location_description: cleanText(item.location_description),
    opening_hours: hours,
    is_24_7: is247,
    partner: isLocker ? undefined : 'InPost POP',
    payment_available: typeof item.payment_available === 'boolean' ? item.payment_available : undefined,
    wheelchair_accessible: typeof item.easy_access_zone === 'boolean' ? item.easy_access_zone : undefined,
    functions: item.functions ?? undefined,
    image_url: cleanText(item.image_url),
    details_enriched: true,
  };
  return raw;
}

export const inpostScraper: CarrierScraper = {
  carrier: 'inpost',
  async scrape(ctx: ScrapeContext): Promise<RawScrapedPoint[]> {
    const firstUrl = `${INPOST_BASE}?per_page=${PER_PAGE}&page=1`;
    const firstRes = await fetchWithRetry(firstUrl, {}, { fetchImpl: ctx.fetchImpl });
    const firstPage = (await firstRes.json()) as InPostPageResponse;
    const totalPages = Math.max(1, Number(firstPage.total_pages ?? 1));
    ctx.log(`[inpost] page 1/${totalPages} (count=${firstPage.count ?? '?'})`);

    const points: RawScrapedPoint[] = [];
    for (const item of firstPage.items ?? []) {
      const parsed = parseInPostItem(item);
      if (parsed) points.push(parsed);
    }

    const remainingPages = Array.from({ length: totalPages - 1 }, (_, i) => i + 2);
    const pagesData = await mapWithConcurrency(remainingPages, 4, 50, async (page) => {
      const url = `${INPOST_BASE}?per_page=${PER_PAGE}&page=${page}`;
      const res = await fetchWithRetry(url, {}, { fetchImpl: ctx.fetchImpl });
      const data = (await res.json()) as InPostPageResponse;
      if (page % 15 === 0 || page === totalPages) {
        ctx.log(`[inpost] fetched page ${page}/${totalPages}`);
      }
      return data.items ?? [];
    });

    for (const items of pagesData) {
      for (const item of items) {
        const parsed = parseInPostItem(item);
        if (parsed) points.push(parsed);
      }
    }

    return points;
  },
};
