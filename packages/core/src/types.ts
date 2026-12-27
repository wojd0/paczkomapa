export const CARRIER_IDS = [
  'inpost',
  'orlen',
  'poczta_polska',
  'dpd',
  'gls',
  'dhl',
] as const;

export type CarrierId = (typeof CARRIER_IDS)[number];

export interface CarrierInfo {
  id: CarrierId;
  display_name: string;
  short_name: string;
  color: string;
  brand: string;
  operator: string;
  homepage: string;
  source_url: string;
  enrichment_supported: boolean;
}

export const CARRIER_INFO: Record<CarrierId, CarrierInfo> = {
  inpost: {
    id: 'inpost',
    display_name: 'InPost',
    short_name: 'InPost',
    color: '#eab308',
    brand: 'InPost',
    operator: 'InPost',
    homepage: 'https://inpost.pl',
    source_url: 'https://api-pl-points.easypack24.net/v1/points',
    enrichment_supported: false,
  },
  orlen: {
    id: 'orlen',
    display_name: 'ORLEN Paczka',
    short_name: 'ORLEN',
    color: '#dc2626',
    brand: 'ORLEN Paczka',
    operator: 'ORLEN Paczka',
    homepage: 'https://www.orlenpaczka.pl',
    source_url: 'https://api.orlenpaczka.pl/WebServicePwRProd/WebServicePwR.asmx',
    enrichment_supported: false,
  },
  poczta_polska: {
    id: 'poczta_polska',
    display_name: 'Poczta Polska / Pocztex',
    short_name: 'Pocztex',
    color: '#b91c1c',
    brand: 'Pocztex',
    operator: 'Poczta Polska',
    homepage: 'https://odbiorwpunkcie.poczta-polska.pl',
    source_url: 'https://odbiorwpunkcie.poczta-polska.pl/pliki-owp.php?t=csvK48S',
    enrichment_supported: false,
  },
  dpd: {
    id: 'dpd',
    display_name: 'DPD Pickup',
    short_name: 'DPD',
    color: '#991b1b',
    brand: 'DPD Pickup',
    operator: 'DPD Polska',
    homepage: 'https://www.dpd.com/pl/pl/dpd-pickup/',
    source_url: 'https://pudofinder.dpd.com.pl/ajax/search?lang=pl',
    enrichment_supported: true,
  },
  gls: {
    id: 'gls',
    display_name: 'GLS Poland',
    short_name: 'GLS',
    color: '#1d4ed8',
    brand: 'GLS',
    operator: 'GLS Poland',
    homepage: 'https://mapa.gls-poland.com',
    source_url: 'https://mapa.gls-poland.com/data/v4.0/country/parcels_PL.json',
    enrichment_supported: true,
  },
  dhl: {
    id: 'dhl',
    display_name: 'DHL eCommerce',
    short_name: 'DHL',
    color: '#d97706',
    brand: 'DHL',
    operator: 'DHL eCommerce Poland',
    homepage: 'https://parcelshop.dhl.pl/mapa',
    source_url: 'https://parcelshop.dhl.pl/mapa/points',
    enrichment_supported: true,
  },
};

export type PointType = 'locker' | 'pudo';
export type PointStatus = 'active' | 'inactive' | 'removed';

export interface PointAddress {
  street?: string;
  building?: string;
  city?: string;
  postal_code?: string;
  voivodeship?: string;
}

export interface RawScrapedPoint {
  carrier: CarrierId;
  external_id: string;
  type: PointType;
  status: Exclude<PointStatus, 'removed'>;
  name: string;
  lat: number;
  lon: number;
  address: PointAddress;
  location_description?: string;
  opening_hours?: string;
  is_24_7?: boolean;
  partner?: string;
  payment_available?: boolean;
  wheelchair_accessible?: boolean;
  functions?: string[];
  image_url?: string;
  details_enriched: boolean;
}

export interface ParcelPoint extends Omit<RawScrapedPoint, 'status'> {
  /** Global stable identifier: `<carrier>:<external_id>` */
  id: string;
  status: PointStatus;
  content_hash: string;
  created_at: string;
  updated_at: string;
  removed_at: string | null;
}

export interface ApiParcelPoint extends ParcelPoint {
  /** Injected from carrier scan metadata at read/export time to prevent daily git churn. */
  last_scanned_at: string | null;
  osm?: { id: string; fields: OsmFillField[] };
}

export type OsmFillField =
  | 'street'
  | 'building'
  | 'city'
  | 'postal_code'
  | 'location_description'
  | 'opening_hours'
  | 'wheelchair_accessible';

export interface OsmPoi {
  id: string;
  lat: number;
  lon: number;
  type: PointType;
  carriers: Partial<Record<CarrierId, string | null>>;
  address?: PointAddress;
  location_description?: string;
  opening_hours?: string;
  wheelchair_accessible?: boolean;
}

export interface CarrierDiffStats {
  added: number;
  modified: number;
  removed: number;
  restored: number;
  unchanged: number;
  enriched_this_run: number;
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
  last_diff: CarrierDiffStats;
}

export interface GlobalMeta {
  schema_version: 1;
  project: 'paczkomapa';
  license_code: 'AGPL-3.0-or-later';
  license_data: 'ODbL-1.0';
  generated_at: string;
  last_scan_at: string | null;
  total_active: number;
  total_lockers_active: number;
  total_pudo_active: number;
  total_removed: number;
  carriers: Record<CarrierId, CarrierScanMeta>;
}

export interface MergeOptions {
  /** Bypass the outage protection check (<50% drop when existing active > 100). */
  force?: boolean;
  /** Threshold fraction below which a scrape is treated as an outage (default: 0.5). */
  minRatio?: number;
  /** Minimum existing active points before outage guard engages (default: 100). */
  minExistingForGuard?: number;
}

export interface MergeResult {
  points: ParcelPoint[];
  diff: CarrierDiffStats;
  counts: {
    total_active: number;
    total_inactive: number;
    total_removed: number;
    lockers_active: number;
    pudo_active: number;
    enriched_count: number;
  };
}
