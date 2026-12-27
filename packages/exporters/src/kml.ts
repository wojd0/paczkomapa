import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CARRIER_IDS,
  CARRIER_INFO,
  formatAddressLine,
  type ApiParcelPoint,
  type CarrierId,
} from '@paczkomapa/core';
import { zipSync } from 'fflate';
import {
  appleMapsUrl,
  cdataSafe,
  escapeHtml,
  escapeXml,
  googleMapsUrl,
  hexToKmlColor,
  osmUrl,
  slugifyAscii,
} from './xml.js';

export const GOOGLE_MY_MAPS_MAX_POINTS = 2_000;
export const GOOGLE_MY_MAPS_MAX_BYTES = 5 * 1024 * 1024;

export function toKml(
  points: readonly ApiParcelPoint[],
  options: { name?: string; description?: string } = {},
): string {
  const docName = options.name ?? 'PaczkoMapa — punkty odbioru';
  const docDesc =
    options.description ??
    'Dane: PaczkoMapa (paczkomapa.wojciech-duda.com), licencja ODbL-1.0.';

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    '  <Document>',
    `    <name>${escapeXml(docName)}</name>`,
    `    <description><![CDATA[${cdataSafe(docDesc)}]]></description>`,
  ];

  for (const id of CARRIER_IDS) {
    const info = CARRIER_INFO[id];
    const kmlColor = hexToKmlColor(info.color);
    lines.push(`    <Style id="style-${id}">`);
    lines.push('      <IconStyle>');
    lines.push(`        <color>${kmlColor}</color>`);
    lines.push('        <scale>1.0</scale>');
    lines.push('        <Icon><href>https://maps.google.com/mapfiles/kml/paddle/wht-blank.png</href></Icon>');
    lines.push('      </IconStyle>');
    lines.push('    </Style>');
  }

  for (const p of points) {
    const info = CARRIER_INFO[p.carrier];
    const addr = formatAddressLine(p);
    const html = [
      `<b>${escapeHtml(info.display_name)}</b> — ${p.type === 'locker' ? 'Automat paczkowy' : 'Punkt odbioru'}`,
      `Kod: <code>${escapeHtml(p.external_id)}</code>`,
      addr ? `Adres: ${escapeHtml(addr)}` : '',
      p.location_description ? `Lokalizacja: ${escapeHtml(p.location_description)}` : '',
      p.opening_hours ? `Godziny: ${escapeHtml(p.opening_hours)}` : '',
      p.partner ? `Partner: ${escapeHtml(p.partner)}` : '',
      `Dodano: ${escapeHtml(p.created_at.slice(0, 10))} | Zmiana: ${escapeHtml(p.updated_at.slice(0, 10))}`,
      p.last_scanned_at ? `Ostatni skan: ${escapeHtml(p.last_scanned_at)}` : '',
      `<a href="${escapeHtml(googleMapsUrl(p.lat, p.lon, p.name))}">Google Maps</a> · <a href="${escapeHtml(appleMapsUrl(p.lat, p.lon, p.name))}">Apple Maps</a> · <a href="${escapeHtml(osmUrl(p.lat, p.lon))}">OSM</a>`,
    ]
      .filter(Boolean)
      .join('<br/>');

    lines.push('    <Placemark>');
    lines.push(`      <name>${escapeXml(p.name)}</name>`);
    lines.push(`      <styleUrl>#style-${p.carrier}</styleUrl>`);
    lines.push(`      <description><![CDATA[${cdataSafe(html)}]]></description>`);
    lines.push('      <ExtendedData>');
    lines.push(`        <Data name="id"><value>${escapeXml(p.id)}</value></Data>`);
    lines.push(`        <Data name="carrier"><value>${escapeXml(p.carrier)}</value></Data>`);
    lines.push(`        <Data name="type"><value>${escapeXml(p.type)}</value></Data>`);
    lines.push(`        <Data name="created_at"><value>${escapeXml(p.created_at)}</value></Data>`);
    lines.push(`        <Data name="updated_at"><value>${escapeXml(p.updated_at)}</value></Data>`);
    if (p.last_scanned_at) {
      lines.push(`        <Data name="last_scanned_at"><value>${escapeXml(p.last_scanned_at)}</value></Data>`);
    }
    lines.push('      </ExtendedData>');
    lines.push(`      <Point><coordinates>${p.lon.toFixed(6)},${p.lat.toFixed(6)},0</coordinates></Point>`);
    lines.push('    </Placemark>');
  }

  lines.push('  </Document>');
  lines.push('</kml>');
  return `${lines.join('\n')}\n`;
}

export function buildKmz(kmlContent: string): Uint8Array {
  const bytes = new TextEncoder().encode(kmlContent);
  return zipSync({ 'doc.kml': bytes }, { level: 6 });
}

export interface KmzPackFile {
  filename: string;
  carrier: CarrierId;
  group: string;
  part: number;
  count: number;
  bytes: number;
}

export function chunkPointsForGoogleMyMaps(
  points: readonly ApiParcelPoint[],
  maxPoints = GOOGLE_MY_MAPS_MAX_POINTS,
): ApiParcelPoint[][] {
  const out: ApiParcelPoint[][] = [];
  for (let i = 0; i < points.length; i += maxPoints) {
    out.push(points.slice(i, i + maxPoints));
  }
  return out;
}

/**
 * Writes Google My Maps-safe KMZ files (<= 2,000 placemarks and < 5 MB each).
 * Splits by voivodeship when populated, otherwise directly into numbered chunks.
 */
export function exportGoogleMyMapsPacks(
  points: readonly ApiParcelPoint[],
  outDir: string,
  options: { prefix?: string; maxPoints?: number } = {},
): KmzPackFile[] {
  mkdirSync(outDir, { recursive: true });
  const maxPoints = Math.min(options.maxPoints ?? GOOGLE_MY_MAPS_MAX_POINTS, GOOGLE_MY_MAPS_MAX_POINTS);
  const byCarrier = new Map<CarrierId, ApiParcelPoint[]>();

  for (const p of points) {
    if (p.status === 'removed') continue;
    let list = byCarrier.get(p.carrier);
    if (!list) {
      list = [];
      byCarrier.set(p.carrier, list);
    }
    list.push(p);
  }

  const created: KmzPackFile[] = [];

  for (const [carrier, carrierPoints] of byCarrier) {
    const info = CARRIER_INFO[carrier];
    const hasVoivodeship = carrierPoints.some((p) => Boolean(p.address.voivodeship));
    const groups = new Map<string, ApiParcelPoint[]>();

    if (hasVoivodeship) {
      for (const p of carrierPoints) {
        const key = p.address.voivodeship ?? 'inne';
        let g = groups.get(key);
        if (!g) {
          g = [];
          groups.set(key, g);
        }
        g.push(p);
      }
    } else {
      groups.set('all', carrierPoints);
    }

    const sortedGroups = Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
    for (const [group, groupPoints] of sortedGroups) {
      const chunks = chunkPointsForGoogleMyMaps(groupPoints, maxPoints);
      chunks.forEach((chunk, idx) => {
        const part = idx + 1;
        const prefix = options.prefix ? `${slugifyAscii(options.prefix)}-` : '';
        const groupSlug = group === 'all' ? '' : `-${slugifyAscii(group)}`;
        const partSuffix = chunks.length > 1 ? `-part${part}` : '';
        const filename = `${prefix}${carrier}${groupSlug}${partSuffix}.kmz`;
        const docName = `${info.display_name}${group === 'all' ? '' : ` — ${group}`}${chunks.length > 1 ? ` (${part}/${chunks.length})` : ''}`;
        const kml = toKml(chunk, { name: docName });
        const kmz = buildKmz(kml);
        if (kmz.byteLength > GOOGLE_MY_MAPS_MAX_BYTES) {
          throw new Error(`KMZ ${filename} exceeds Google My Maps 5 MB limit (${kmz.byteLength} bytes)`);
        }
        writeFileSync(join(outDir, filename), kmz);
        created.push({
          filename,
          carrier,
          group,
          part,
          count: chunk.length,
          bytes: kmz.byteLength,
        });
      });
    }
  }

  return created;
}
