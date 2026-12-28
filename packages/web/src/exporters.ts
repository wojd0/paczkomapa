import { zipSync } from 'fflate';
import { t } from './i18n';
import { CARRIER_META, type PointRecord } from './types';

function escXml(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escVCard(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildViewportGeoJson(points: readonly PointRecord[]): string {
  const features = points.map((p) => ({
    type: 'Feature',
    id: p.id,
    geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
    properties: {
      id: p.id,
      carrier: p.carrier,
      carrier_name: CARRIER_META[p.carrier].name,
      external_id: p.external_id,
      type: p.type,
      name: p.name,
      city: p.city || null,
      postal_code: p.postal || null,
      is_24_7: p.is247,
      amenity: p.type === 'locker' ? 'parcel_locker' : undefined,
      source: 'PaczkoMapa (ODbL-1.0)',
    },
  }));
  return JSON.stringify({
    type: 'FeatureCollection',
    name: t().fileView,
    features,
  });
}

export function exportViewportGeoJson(points: PointRecord[]): void {
  downloadBlob(
    new Blob([buildViewportGeoJson(points)], { type: 'application/geo+json;charset=utf-8' }),
    'paczkomapa-widok.geojson',
  );
}

export function buildViewportGpx(points: readonly PointRecord[]): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="PaczkoMapa" xmlns="http://www.topografix.com/GPX/1/1" xmlns:osmand="https://osmand.net">',
    `  <metadata><name>${t().fileMapView}</name></metadata>`,
  ];
  for (const p of points) {
    const meta = CARRIER_META[p.carrier];
    const label = `${meta.short} (${p.type === 'locker' ? t().locker : t().filePoint})`;
    lines.push(`  <wpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}">`);
    lines.push(`    <name>${escXml(p.name)}</name>`);
    lines.push(`    <desc>${escXml(`${label} · ${p.external_id}${p.city ? ` · ${p.postal} ${p.city}` : ''}`)}</desc>`);
    lines.push(`    <type>${escXml(label)}</type>`);
    lines.push(`    <extensions><osmand:color>${meta.color}</osmand:color></extensions>`);
    lines.push('  </wpt>');
  }
  lines.push('</gpx>');
  return lines.join('\n');
}

export function exportViewportGpx(points: PointRecord[]): void {
  downloadBlob(
    new Blob([buildViewportGpx(points)], { type: 'application/gpx+xml;charset=utf-8' }),
    'paczkomapa-widok.gpx',
  );
}

export function buildViewportKml(points: readonly PointRecord[]): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    `  <Document><name>${t().fileMapView}</name>`,
  ];
  for (const p of points) {
    const meta = CARRIER_META[p.carrier];
    const cityLine = p.city ? `<br/>${escHtml(`${p.postal} ${p.city}`.trim())}` : '';
    const desc = `${escHtml(meta.name)} (${p.type === 'locker' ? t().locker : t().filePoint})<br/>${t().codeLabel} ${escHtml(p.external_id)}${cityLine}<br/>${t().fileData}: PaczkoMapa (ODbL-1.0)`;
    lines.push('    <Placemark>');
    lines.push(`      <name>${escXml(p.name)}</name>`);
    lines.push(`      <description><![CDATA[${desc.replace(/\]\]>/g, ']]]]><![CDATA[>')}]]></description>`);
    lines.push(`      <Point><coordinates>${p.lon.toFixed(6)},${p.lat.toFixed(6)},0</coordinates></Point>`);
    lines.push('    </Placemark>');
  }
  lines.push('  </Document></kml>');
  return lines.join('\n');
}

export function exportViewportKmz(points: PointRecord[]): { exported: number; truncated: boolean } {
  const limit = 2000;
  const subset = points.slice(0, limit);
  const kmzBytes = zipSync({ 'doc.kml': new TextEncoder().encode(buildViewportKml(subset)) }, { level: 6 });
  downloadBlob(
    new Blob([kmzBytes as BlobPart], { type: 'application/vnd.google-earth.kmz' }),
    'paczkomapa-google-mymaps.kmz',
  );
  return { exported: subset.length, truncated: points.length > limit };
}

export function buildViewportCsv(points: readonly PointRecord[]): string {
  const esc = (v: string | number | boolean): string => {
    let s = String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) {
      s = `'${s}`;
    }
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = ['carrier,external_id,type,name,lat,lon,postal_code,city,is_24_7'];
  for (const p of points) {
    rows.push(
      [p.carrier, p.external_id, p.type, p.name, p.lat.toFixed(6), p.lon.toFixed(6), p.postal, p.city, p.is247]
        .map(esc)
        .join(','),
    );
  }
  return `\uFEFF${rows.join('\r\n')}\r\n`;
}

export function exportViewportCsv(points: PointRecord[]): void {
  downloadBlob(new Blob([buildViewportCsv(points)], { type: 'text/csv;charset=utf-8' }), 'paczkomapa-widok.csv');
}

export function buildViewportVcf(points: readonly PointRecord[]): { text: string; exported: number; truncated: boolean } {
  const limit = 200;
  const subset = points.slice(0, limit);
  const cards = subset.map((p) => {
    const meta = CARRIER_META[p.carrier];
    return [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `FN:${escVCard(p.name)}`,
      `ORG:${escVCard(meta.name)}`,
      `ADR;TYPE=WORK:;;;${escVCard(p.city)};;${escVCard(p.postal)};${t().country}`,
      `GEO:${p.lat.toFixed(6)};${p.lon.toFixed(6)}`,
      `URL:https://maps.apple.com/?ll=${p.lat},${p.lon}&q=${encodeURIComponent(p.name)}`,
      `NOTE:${escVCard(`${meta.name} (${p.external_id})`)}`,
      'END:VCARD',
    ].join('\r\n');
  });
  return {
    text: `${cards.join('\r\n')}\r\n`,
    exported: subset.length,
    truncated: points.length > limit,
  };
}

export function exportViewportVcf(points: PointRecord[]): { exported: number; truncated: boolean } {
  const { text, exported, truncated } = buildViewportVcf(points);
  downloadBlob(new Blob([text], { type: 'text/vcard;charset=utf-8' }), 'paczkomapa-apple.vcf');
  return { exported, truncated };
}
