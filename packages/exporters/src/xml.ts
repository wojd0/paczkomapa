// XML 1.0 illegal control chars
const XML_CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;

export function sanitizeXmlText(raw: string | null | undefined): string {
  if (raw == null) return '';
  return raw.replace(XML_CONTROL_CHARS, '');
}

export function escapeXml(raw: string | null | undefined): string {
  return sanitizeXmlText(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function escapeHtml(raw: string | null | undefined): string {
  return sanitizeXmlText(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function cdataSafe(raw: string): string {
  return sanitizeXmlText(raw).replace(/\]\]>/g, ']]]]><![CDATA[>');
}

export function googleMapsUrl(lat: number, lon: number, label?: string): string {
  const q = label ? `${lat},${lon}` : `${lat},${lon}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

export function appleMapsUrl(lat: number, lon: number, label?: string): string {
  const params = new URLSearchParams({ ll: `${lat},${lon}` });
  if (label) params.set('q', label);
  return `https://maps.apple.com/?${params.toString()}`;
}

export function osmUrl(lat: number, lon: number): string {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=18/${lat}/${lon}`;
}

export function hexToKmlColor(hex: string, alpha = 'ff'): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `${alpha}3366ff`;
  const r = clean.slice(0, 2);
  const g = clean.slice(2, 4);
  const b = clean.slice(4, 6);
  // KML uses AABBGGRR byte order
  return `${alpha}${b}${g}${r}`.toLowerCase();
}

export function slugifyAscii(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
