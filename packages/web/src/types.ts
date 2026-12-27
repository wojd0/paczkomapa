export type CarrierId = 'inpost' | 'orlen' | 'poczta_polska' | 'dpd' | 'gls' | 'dhl';

export const CARRIER_ORDER: CarrierId[] = [
  'inpost',
  'orlen',
  'poczta_polska',
  'dpd',
  'gls',
  'dhl',
];

export const CARRIER_META: Record<
  CarrierId,
  { name: string; short: string; color: string; homepage: string }
> = {
  inpost: { name: 'InPost', short: 'InPost', color: '#ca8a04', homepage: 'https://inpost.pl' },
  orlen: { name: 'ORLEN Paczka', short: 'ORLEN', color: '#dc2626', homepage: 'https://www.orlenpaczka.pl' },
  poczta_polska: {
    name: 'Poczta Polska / Pocztex',
    short: 'Pocztex',
    color: '#b91c1c',
    homepage: 'https://odbiorwpunkcie.poczta-polska.pl',
  },
  dpd: { name: 'DPD Pickup', short: 'DPD', color: '#881337', homepage: 'https://www.dpd.com/pl/pl/dpd-pickup/' },
  gls: { name: 'GLS Poland', short: 'GLS', color: '#1d4ed8', homepage: 'https://mapa.gls-poland.com' },
  dhl: { name: 'DHL eCommerce', short: 'DHL', color: '#d97706', homepage: 'https://parcelshop.dhl.pl/mapa' },
};

/** `[external_id, lat_e5, lon_e5, type_num (0=locker,1=pudo), name, city_idx, postal, is_24_7, hours_idx]` */
export type CompactPointRow = [string, number, number, 0 | 1, string, number, string, 0 | 1, number];

export interface CompactCarrierIndex {
  carrier: CarrierId;
  last_scanned_at: string | null;
  cities: string[];
  hours: string[];
  rows: CompactPointRow[];
}

export interface PointRecord {
  carrier: CarrierId;
  external_id: string;
  id: string;
  lat: number;
  lon: number;
  type: 'locker' | 'pudo';
  name: string;
  city: string;
  postal: string;
  is247: boolean;
  hours?: string;
}

export interface ApiParcelPoint {
  id: string;
  carrier: CarrierId;
  external_id: string;
  type: 'locker' | 'pudo';
  status: 'active' | 'inactive' | 'removed';
  name: string;
  lat: number;
  lon: number;
  address: {
    street?: string;
    building?: string;
    city?: string;
    postal_code?: string;
    voivodeship?: string;
  };
  location_description?: string;
  opening_hours?: string;
  is_24_7?: boolean;
  partner?: string;
  payment_available?: boolean;
  wheelchair_accessible?: boolean;
  functions?: string[];
  image_url?: string;
  details_enriched: boolean;
  created_at: string;
  updated_at: string;
  removed_at: string | null;
  last_scanned_at: string | null;
  osm?: { id: string; fields: string[] };
}

export interface CarrierScanMeta {
  carrier: CarrierId;
  display_name: string;
  source_url: string;
  last_scan_started_at: string | null;
  last_scan_finished_at: string | null;
  last_success_at: string | null;
  last_status: 'ok' | 'error' | 'never';
  last_error: string | null;
  duration_ms: number;
  total_active: number;
  total_inactive: number;
  total_removed: number;
  lockers_active: number;
  pudo_active: number;
  enriched_count: number;
  last_diff: {
    added: number;
    modified: number;
    removed: number;
    restored: number;
    unchanged: number;
    enriched_this_run: number;
  };
}

export interface GlobalMeta {
  schema_version: 1;
  generated_at: string;
  last_scan_at: string | null;
  total_active: number;
  total_lockers_active: number;
  total_pudo_active: number;
  total_removed: number;
  carriers: Record<CarrierId, CarrierScanMeta>;
}

export interface ExportsManifest {
  generated_at: string;
  last_scan_at: string | null;
  license: string;
  carriers: {
    carrier: CarrierId;
    display_name: string;
    active_count: number;
    lockers_count: number;
    pudo_count: number;
    files: {
      gpx_lockers?: { path: string; bytes: number; count: number };
      geojson_osm_lockers?: { path: string; bytes: number; count: number };
      csv_all: { path: string; bytes: number; count: number };
      google_mymaps_kmz: { filename: string; group: string; part: number; count: number; bytes: number }[];
    };
  }[];
}
