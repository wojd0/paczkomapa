import { cleanText, detectIs247, type RawScrapedPoint } from '@paczkomapa/core';
import { XMLParser } from 'fast-xml-parser';
import { fetchWithRetry, isValidPolandCoord } from '../http.js';
import type { CarrierScraper, ScrapeContext } from '../types.js';

const ORLEN_SOAP_URL = 'https://api.orlenpaczka.pl/WebServicePwRProd/WebServicePwR.asmx';
const ORLEN_SOAP_ACTION =
  '"https://91.242.220.103/WebServicePwR/GiveMeAllLocationWithAllDataWithZipCode"';
const ORLEN_SOAP_BODY =
  '<?xml version="1.0" encoding="utf-8"?>' +
  '<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
  'xmlns:xsd="http://www.w3.org/2001/XMLSchema" ' +
  'xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
  '<soap:Body>' +
  '<GiveMeAllLocationWithAllDataWithZipCode xmlns="https://91.242.220.103/WebServicePwR" />' +
  '</soap:Body></soap:Envelope>';

interface OrlenXmlEntry {
  DestinationCode?: string;
  StreetName?: string;
  BuildingNumber?: string;
  City?: string;
  Zipcode?: string;
  Longitude?: string;
  Latitude?: string;
  Province?: string;
  CashOnDelivery?: string;
  OpeningHours?: string;
  Location?: string;
  Available?: string;
  PointType?: string;
}

const ORLEN_TYPE_LABELS: Record<string, { type: 'locker' | 'pudo'; label: string; partner?: string }> = {
  APM: { type: 'locker', label: 'Automat ORLEN Paczka' },
  PKN: { type: 'pudo', label: 'Stacja ORLEN', partner: 'ORLEN' },
  PPP: { type: 'pudo', label: 'Punkt partnerski ORLEN Paczka' },
  PPK: { type: 'pudo', label: 'Kiosk / Punkt ORLEN Paczka', partner: 'RUCH / Partner' },
};

export function parseOrlenXml(xmlText: string): RawScrapedPoint[] {
  const parser = new XMLParser({
    ignoreAttributes: true,
    parseTagValue: false,
    trimValues: true,
  });
  const doc = parser.parse(xmlText) as Record<string, unknown>;
  const entries: OrlenXmlEntry[] = [];

  const collect = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) collect(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    if ('LocationWithAllData2' in obj) {
      const target = obj.LocationWithAllData2;
      if (Array.isArray(target)) {
        for (const t of target) entries.push(t as OrlenXmlEntry);
      } else if (target && typeof target === 'object') {
        entries.push(target as OrlenXmlEntry);
      }
      return;
    }
    for (const val of Object.values(obj)) {
      collect(val);
    }
  };

  collect(doc);

  const points: RawScrapedPoint[] = [];
  for (const entry of entries) {
    const code = cleanText(entry.DestinationCode);
    if (!code) continue;
    const lat = Number(String(entry.Latitude ?? '').replace(',', '.'));
    const lon = Number(String(entry.Longitude ?? '').replace(',', '.'));
    if (!isValidPolandCoord(lat, lon)) continue;

    const pointTypeKey = (entry.PointType ?? 'PPP').trim().toUpperCase();
    const mapped = ORLEN_TYPE_LABELS[pointTypeKey] ?? {
      type: 'pudo' as const,
      label: 'ORLEN Paczka',
    };
    const hours = cleanText(entry.OpeningHours);
    const is247 = mapped.type === 'locker' ? (hours ? detectIs247(hours) : true) : detectIs247(hours);
    const location = cleanText(entry.Location);
    const available = String(entry.Available ?? '').trim().toUpperCase();
    const cod = String(entry.CashOnDelivery ?? '').trim().toLowerCase();

    points.push({
      carrier: 'orlen',
      external_id: code,
      type: mapped.type,
      status: available === 'T' || available === '1' || available === 'TRUE' ? 'active' : 'inactive',
      name: mapped.type === 'locker' ? `${mapped.label} ${code}` : location ? `${mapped.label} — ${location.slice(0, 80)}` : `${mapped.label} ${code}`,
      lat,
      lon,
      address: {
        street: cleanText(entry.StreetName),
        building: cleanText(entry.BuildingNumber),
        city: cleanText(entry.City),
        postal_code: cleanText(entry.Zipcode),
        voivodeship: cleanText(entry.Province),
      },
      location_description: location,
      opening_hours: hours,
      is_24_7: is247,
      partner: mapped.partner,
      payment_available: cod === 'true' ? true : cod === 'false' ? false : undefined,
      details_enriched: true,
    });
  }

  return points;
}

export const orlenScraper: CarrierScraper = {
  carrier: 'orlen',
  async scrape(ctx: ScrapeContext): Promise<RawScrapedPoint[]> {
    ctx.log('[orlen] fetching SOAP GiveMeAllLocationWithAllDataWithZipCode...');
    const res = await fetchWithRetry(
      ORLEN_SOAP_URL,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'text/xml; charset=utf-8',
          SOAPAction: ORLEN_SOAP_ACTION,
        },
        body: ORLEN_SOAP_BODY,
      },
      { fetchImpl: ctx.fetchImpl, timeoutMs: 60_000 },
    );
    const xml = await res.text();
    const points = parseOrlenXml(xml);
    ctx.log(`[orlen] parsed ${points.length} valid points`);
    return points;
  },
};
