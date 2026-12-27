import { createHash } from 'node:crypto';
import type { PointAddress, RawScrapedPoint } from './types.js';

// XML 1.0 disallowed control chars: U+0000..U+0008, U+000B, U+000C, U+000E..U+001F
const XML_CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;

const VOIVODESHIP_MAP: Record<string, string> = {
  dolnoslaskie: 'dolnośląskie',
  'dolnośląskie': 'dolnośląskie',
  'kujawsko-pomorskie': 'kujawsko-pomorskie',
  lubelskie: 'lubelskie',
  lubuskie: 'lubuskie',
  lodzkie: 'łódzkie',
  'łódzkie': 'łódzkie',
  malopolskie: 'małopolskie',
  'małopolskie': 'małopolskie',
  mazowieckie: 'mazowieckie',
  opolskie: 'opolskie',
  podkarpackie: 'podkarpackie',
  podlaskie: 'podlaskie',
  pomorskie: 'pomorskie',
  slaskie: 'śląskie',
  'śląskie': 'śląskie',
  swietokrzyskie: 'świętokrzyskie',
  'świętokrzyskie': 'świętokrzyskie',
  'warminsko-mazurskie': 'warmińsko-mazurskie',
  'warmińsko-mazurskie': 'warmińsko-mazurskie',
  wielkopolskie: 'wielkopolskie',
  zachodniopomorskie: 'zachodniopomorskie',
};

export function roundCoord(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function cleanText(raw: string | null | undefined): string | undefined {
  if (raw == null) return undefined;
  const cleaned = raw.replace(XML_CONTROL_CHARS, '').replace(/\s+/g, ' ').trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

export function stripHtmlToText(raw: string | null | undefined): string | undefined {
  if (raw == null) return undefined;
  const withSeparators = raw
    .replace(/<br\s*\/?>/gi, ', ')
    .replace(/<\/(p|div|li|tr)>/gi, ', ')
    .replace(/<[^>]+>/g, '');
  const decoded = withSeparators
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
  const cleaned = cleanText(decoded);
  if (!cleaned) return undefined;
  return cleaned.replace(/,\s*,+/g, ',').replace(/^,\s*|,\s*$/g, '').trim() || undefined;
}

export function normalizePostalCode(raw: string | null | undefined): string | undefined {
  const cleaned = cleanText(raw);
  if (!cleaned) return undefined;
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 5) {
    return `${digits.slice(0, 2)}-${digits.slice(2)}`;
  }
  return cleaned;
}

export function normalizeVoivodeship(raw: string | null | undefined): string | undefined {
  const cleaned = cleanText(raw);
  if (!cleaned) return undefined;
  const lower = cleaned.toLowerCase().replace(/^woj\.\s*/, '').trim();
  if (VOIVODESHIP_MAP[lower]) {
    return VOIVODESHIP_MAP[lower];
  }
  const ascii = lower
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l');
  return VOIVODESHIP_MAP[ascii] ?? lower;
}

export function normalizeAddress(address: PointAddress): PointAddress {
  const out: PointAddress = {};
  const street = cleanText(address.street);
  const building = cleanText(address.building);
  const city = cleanText(address.city);
  const postal = normalizePostalCode(address.postal_code);
  const voivodeship = normalizeVoivodeship(address.voivodeship);
  if (street) out.street = street;
  if (building) out.building = building;
  if (city) out.city = city;
  if (postal) out.postal_code = postal;
  if (voivodeship) out.voivodeship = voivodeship;
  return out;
}

export function normalizeRawPoint(point: RawScrapedPoint): RawScrapedPoint {
  const out: RawScrapedPoint = {
    carrier: point.carrier,
    external_id: point.external_id.trim(),
    type: point.type,
    status: point.status,
    name: cleanText(point.name) ?? point.external_id.trim(),
    lat: roundCoord(point.lat),
    lon: roundCoord(point.lon),
    address: normalizeAddress(point.address),
    details_enriched: point.details_enriched,
  };

  const locDesc = cleanText(point.location_description);
  if (locDesc) out.location_description = locDesc;

  const hours = cleanText(point.opening_hours);
  if (hours) out.opening_hours = hours;

  if (typeof point.is_24_7 === 'boolean') out.is_24_7 = point.is_24_7;

  const partner = cleanText(point.partner);
  if (partner) out.partner = partner;

  if (typeof point.payment_available === 'boolean') out.payment_available = point.payment_available;
  if (typeof point.wheelchair_accessible === 'boolean') {
    out.wheelchair_accessible = point.wheelchair_accessible;
  }

  if (point.functions && point.functions.length > 0) {
    const normalized = Array.from(
      new Set(point.functions.map((f) => cleanText(f)).filter((f): f is string => Boolean(f))),
    ).sort();
    if (normalized.length > 0) out.functions = normalized;
  }

  const imageUrl = cleanText(point.image_url);
  if (imageUrl) out.image_url = imageUrl;

  return out;
}

/**
 * Computes a deterministic 16-char SHA-256 hex digest over all semantic point fields
 * (excluding lifecycle timestamps and hash itself).
 */
export function computeContentHash(point: RawScrapedPoint): string {
  const canonical = {
    carrier: point.carrier,
    external_id: point.external_id,
    type: point.type,
    status: point.status,
    name: point.name,
    lat: roundCoord(point.lat),
    lon: roundCoord(point.lon),
    address: {
      building: point.address.building ?? null,
      city: point.address.city ?? null,
      postal_code: point.address.postal_code ?? null,
      street: point.address.street ?? null,
      voivodeship: point.address.voivodeship ?? null,
    },
    details_enriched: point.details_enriched,
    functions: point.functions ? [...point.functions].sort() : null,
    image_url: point.image_url ?? null,
    is_24_7: point.is_24_7 ?? null,
    location_description: point.location_description ?? null,
    opening_hours: point.opening_hours ?? null,
    partner: point.partner ?? null,
    payment_available: point.payment_available ?? null,
    wheelchair_accessible: point.wheelchair_accessible ?? null,
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex').slice(0, 16);
}

export function detectIs247(hours: string | null | undefined): boolean {
  if (!hours) return false;
  const lower = hours.toLowerCase();
  if (/nieczynn|zamkni/.test(lower)) return false;

  const fullRangeRe = /(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/g;
  let match: RegExpExecArray | null;
  while ((match = fullRangeRe.exec(lower)) !== null) {
    const start = match[1]!.padStart(5, '0');
    const end = match[2]!.padStart(5, '0');
    if (start !== '00:00' || (end !== '23:59' && end !== '24:00' && end !== '00:00')) {
      return false;
    }
  }

  const shortRangeRe = /(?<![:\d-])(\d{1,2})\s*[-–]\s*(\d{1,2})(?![:\d-])/g;
  while ((match = shortRangeRe.exec(lower)) !== null) {
    const start = Number(match[1]);
    const end = Number(match[2]);
    if (start === 24 && end === 7) continue;
    if (start !== 0 || (end !== 24 && end !== 23 && end !== 0)) {
      return false;
    }
  }

  return (
    lower.includes('24/7') ||
    lower.includes('24h') ||
    lower.includes('24 h') ||
    lower.includes('całodob') ||
    lower.includes('calodob') ||
    /00:00\s*[-–]\s*(?:23:59|24:00|00:00)/.test(lower)
  );
}
