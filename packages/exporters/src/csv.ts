import { CARRIER_INFO, type ApiParcelPoint } from '@paczkomapa/core';

const CSV_HEADERS = [
  'id',
  'carrier',
  'carrier_name',
  'external_id',
  'type',
  'status',
  'name',
  'lat',
  'lon',
  'street',
  'building',
  'postal_code',
  'city',
  'voivodeship',
  'location_description',
  'opening_hours',
  'is_24_7',
  'partner',
  'created_at',
  'updated_at',
  'removed_at',
  'last_scanned_at',
] as const;

function csvCell(value: string | number | boolean | null | undefined): string {
  if (value == null) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function toCsv(
  points: readonly ApiParcelPoint[],
  options: { bom?: boolean } = {},
): string {
  const rows: string[] = [CSV_HEADERS.join(',')];
  for (const p of points) {
    const info = CARRIER_INFO[p.carrier];
    rows.push(
      [
        p.id,
        p.carrier,
        info.display_name,
        p.external_id,
        p.type,
        p.status,
        p.name,
        p.lat.toFixed(6),
        p.lon.toFixed(6),
        p.address.street,
        p.address.building,
        p.address.postal_code,
        p.address.city,
        p.address.voivodeship,
        p.location_description,
        p.opening_hours,
        p.is_24_7,
        p.partner,
        p.created_at,
        p.updated_at,
        p.removed_at,
        p.last_scanned_at,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  const body = `${rows.join('\r\n')}\r\n`;
  return options.bom ? `\uFEFF${body}` : body;
}
