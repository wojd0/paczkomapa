import { CARRIER_INFO, type ApiParcelPoint } from '@paczkomapa/core';
import { appleMapsUrl } from './xml.js';

function escapeVCard(raw: string | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Generates Apple Maps / iOS Contacts compatible vCard 3.0 entries.
 * Apple Maps does not support bulk KML/GPX import into Guides natively,
 * so .vcf + deep links are the cleanest native Apple ecosystem format.
 */
export function toAppleVCard(points: readonly ApiParcelPoint[]): string {
  const cards: string[] = [];
  for (const p of points) {
    const info = CARRIER_INFO[p.carrier];
    const street = [p.address.street, p.address.building].filter(Boolean).join(' ');
    const noteLines = [
      `${info.display_name} (${p.type === 'locker' ? 'Automat' : 'Punkt odbioru'})`,
      `Kod: ${p.external_id}`,
      p.location_description ? `Lokalizacja: ${p.location_description}` : '',
      p.opening_hours ? `Godziny: ${p.opening_hours}` : '',
      p.last_scanned_at ? `Ostatni skan: ${p.last_scanned_at.slice(0, 10)}` : '',
    ].filter(Boolean);

    const lines = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `UID:paczkomapa-${p.id}`,
      `FN:${escapeVCard(p.name)}`,
      `N:${escapeVCard(p.name)};;;;`,
      `ORG:${escapeVCard(info.display_name)}`,
      `CATEGORIES:PaczkoMapa,${escapeVCard(info.short_name)}`,
      `ADR;TYPE=WORK:;;${escapeVCard(street)};${escapeVCard(p.address.city)};${escapeVCard(p.address.voivodeship)};${escapeVCard(p.address.postal_code)};Polska`,
      `GEO:${p.lat.toFixed(6)};${p.lon.toFixed(6)}`,
      `URL:${appleMapsUrl(p.lat, p.lon, p.name)}`,
      `NOTE:${escapeVCard(noteLines.join('\n'))}`,
      'END:VCARD',
    ];
    cards.push(lines.join('\r\n'));
  }
  return cards.length > 0 ? `${cards.join('\r\n')}\r\n` : '';
}

export interface AppleShortcutsPoint {
  id: string;
  carrier: string;
  name: string;
  lat: number;
  lon: number;
  address: string;
  url: string;
}

export function toAppleShortcutsManifest(points: readonly ApiParcelPoint[]): AppleShortcutsPoint[] {
  return points.map((p) => ({
    id: p.id,
    carrier: p.carrier,
    name: p.name,
    lat: p.lat,
    lon: p.lon,
    address: [
      [p.address.street, p.address.building].filter(Boolean).join(' '),
      [p.address.postal_code, p.address.city].filter(Boolean).join(' '),
    ]
      .filter(Boolean)
      .join(', '),
    url: appleMapsUrl(p.lat, p.lon, p.name),
  }));
}
