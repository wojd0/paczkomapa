import { zipSync } from 'fflate';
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

export function exportViewportGeoJson(points: PointRecord[]): void {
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
  const json = JSON.stringify({
    type: 'FeatureCollection',
    name: 'PaczkoMapa — widok',
    features,
  });
  downloadBlob(new Blob([json], { type: 'application/geo+json;charset=utf-8' }), 'paczkomapa-widok.geojson');
}

export function exportViewportGpx(points: PointRecord[]): void {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="PaczkoMapa" xmlns="http://www.topografix.com/GPX/1/1" xmlns:osmand="https://osmand.net">',
    '  <metadata><name>PaczkoMapa — widok mapy</name></metadata>',
  ];
  for (const p of points) {
    const meta = CARRIER_META[p.carrier];
    const label = `${meta.short} (${p.type === 'locker' ? 'Automat' : 'Punkt'})`;
    lines.push(`  <wpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}">`);
    lines.push(`    <name>${escXml(p.name)}</name>`);
    lines.push(`    <desc>${escXml(`${label} · ${p.external_id}${p.city ? ` · ${p.postal} ${p.city}` : ''}`)}</desc>`);
    lines.push(`    <type>${escXml(label)}</type>`);
    lines.push(`    <extensions><osmand:color>${meta.color}</osmand:color></extensions>`);
    lines.push('  </wpt>');
  }
  lines.push('</gpx>');
  downloadBlob(new Blob([lines.join('\n')], { type: 'application/gpx+xml;charset=utf-8' }), 'paczkomapa-widok.gpx');
}

function buildKml(points: PointRecord[]): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    '  <Document><name>PaczkoMapa — widok mapy</name>',
  ];
  for (const p of points) {
    const meta = CARRIER_META[p.carrier];
    const desc = `${meta.name} (${p.type === 'locker' ? 'Automat' : 'Punkt'})<br/>Kod: ${p.external_id}${p.city ? `<br/>${p.postal} ${p.city}` : ''}<br/>Dane: PaczkoMapa (ODbL-1.0)`;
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
  const kmzBytes = zipSync({ 'doc.kml': new TextEncoder().encode(buildKml(subset)) }, { level: 6 });
  downloadBlob(
    new Blob([kmzBytes as BlobPart], { type: 'application/vnd.google-earth.kmz' }),
    'paczkomapa-google-mymaps.kmz',
  );
  return { exported: subset.length, truncated: points.length > limit };
}

export function exportViewportCsv(points: PointRecord[]): void {
  const esc = (v: string | number | boolean): string => {
    const s = String(v);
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
  downloadBlob(new Blob([`\uFEFF${rows.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' }), 'paczkomapa-widok.csv');
}

export function exportViewportVcf(points: PointRecord[]): { exported: number; truncated: boolean } {
  const limit = 200;
  const subset = points.slice(0, limit);
  const cards = subset.map((p) => {
    const meta = CARRIER_META[p.carrier];
    return [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `FN:${p.name}`,
      `ORG:${meta.name}`,
      `ADR;TYPE=WORK:;;;${p.city};;${p.postal};Polska`,
      `GEO:${p.lat.toFixed(6)};${p.lon.toFixed(6)}`,
      `URL:https://maps.apple.com/?ll=${p.lat},${p.lon}&q=${encodeURIComponent(p.name)}`,
      `NOTE:${meta.name} (${p.external_id})`,
      'END:VCARD',
    ].join('\r\n');
  });
  downloadBlob(
    new Blob([`${cards.join('\r\n')}\r\n`], { type: 'text/vcard;charset=utf-8' }),
    'paczkomapa-apple.vcf',
  );
  return { exported: subset.length, truncated: points.length > limit };
}
