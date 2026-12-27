import { CARRIER_INFO, formatAddressLine, type ApiParcelPoint } from '@paczkomapa/core';
import { escapeXml } from './xml.js';

export function toGpx(
  points: readonly ApiParcelPoint[],
  options: { name?: string; generatedAt?: string } = {},
): string {
  const title = options.name ?? 'PaczkoMapa — paczkomaty i punkty odbioru';
  const generatedAt = options.generatedAt ?? new Date().toISOString();

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="PaczkoMapa (https://paczkomapa.wojciech-duda.com)"',
    '  xmlns="http://www.topografix.com/GPX/1/1"',
    '  xmlns:osmand="https://osmand.net">',
    '  <metadata>',
    `    <name>${escapeXml(title)}</name>`,
    '    <desc>Open data (ODbL-1.0) — PaczkoMapa</desc>',
    `    <time>${escapeXml(generatedAt)}</time>`,
    '  </metadata>',
  ];

  for (const p of points) {
    const info = CARRIER_INFO[p.carrier];
    const addr = formatAddressLine(p);
    const descParts = [
      `Sieć: ${info.display_name} (${p.type === 'locker' ? 'Automat' : 'Punkt odbioru'})`,
      `Kod: ${p.external_id}`,
      addr ? `Adres: ${addr}` : '',
      p.location_description ? `Lokalizacja: ${p.location_description}` : '',
      p.opening_hours ? `Godziny: ${p.opening_hours}` : '',
      p.last_scanned_at ? `Ostatni skan: ${p.last_scanned_at}` : '',
    ].filter(Boolean);
    const typeLabel = `${info.short_name} — ${p.type === 'locker' ? 'Automaty' : 'Punkty'}`;
    const icon = p.type === 'locker' ? 'amenity_parcel_locker' : 'shop_convenience';

    lines.push(`  <wpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}">`);
    lines.push(`    <time>${escapeXml(p.updated_at)}</time>`);
    lines.push(`    <name>${escapeXml(p.name)}</name>`);
    lines.push(`    <desc>${escapeXml(descParts.join('\n'))}</desc>`);
    lines.push(`    <sym>${p.type === 'locker' ? 'Post Office' : 'Convenience Store'}</sym>`);
    lines.push(`    <type>${escapeXml(typeLabel)}</type>`);
    lines.push('    <extensions>');
    lines.push(`      <osmand:color>${escapeXml(info.color)}</osmand:color>`);
    lines.push(`      <osmand:icon>${icon}</osmand:icon>`);
    lines.push('      <osmand:background>circle</osmand:background>');
    lines.push('    </extensions>');
    lines.push('  </wpt>');
  }

  lines.push('</gpx>');
  return `${lines.join('\n')}\n`;
}
