import { z } from 'zod';
import { CARRIER_IDS } from './types.js';

export const POLAND_BOUNDS = {
  minLat: 48.8,
  maxLat: 55.2,
  minLon: 13.9,
  maxLon: 24.5,
} as const;

export const carrierIdSchema = z.enum(CARRIER_IDS);
export const pointTypeSchema = z.enum(['locker', 'pudo']);
export const pointStatusSchema = z.enum(['active', 'inactive', 'removed']);

export const pointAddressSchema = z.object({
  street: z.string().min(1).optional(),
  building: z.string().min(1).optional(),
  city: z.string().min(1).optional(),
  postal_code: z.string().min(1).optional(),
  voivodeship: z.string().min(1).optional(),
});

export const rawScrapedPointSchema = z.object({
  carrier: carrierIdSchema,
  external_id: z.string().trim().min(1).max(128),
  type: pointTypeSchema,
  status: z.enum(['active', 'inactive']),
  name: z.string().trim().min(1).max(256),
  lat: z.number().finite().min(POLAND_BOUNDS.minLat).max(POLAND_BOUNDS.maxLat),
  lon: z.number().finite().min(POLAND_BOUNDS.minLon).max(POLAND_BOUNDS.maxLon),
  address: pointAddressSchema,
  location_description: z.string().min(1).max(1000).optional(),
  opening_hours: z.string().min(1).max(1500).optional(),
  is_24_7: z.boolean().optional(),
  partner: z.string().min(1).max(128).optional(),
  payment_available: z.boolean().optional(),
  wheelchair_accessible: z.boolean().optional(),
  functions: z.array(z.string().min(1)).optional(),
  image_url: z.string().url().optional(),
  details_enriched: z.boolean(),
});

export const parcelPointSchema = rawScrapedPointSchema.extend({
  id: z.string().min(3),
  status: pointStatusSchema,
  content_hash: z.string().length(16),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
  removed_at: z.string().datetime().nullable(),
});

export const carrierDiffStatsSchema = z.object({
  added: z.number().int().nonnegative(),
  modified: z.number().int().nonnegative(),
  removed: z.number().int().nonnegative(),
  restored: z.number().int().nonnegative(),
  unchanged: z.number().int().nonnegative(),
  enriched_this_run: z.number().int().nonnegative(),
});

export const carrierScanMetaSchema = z.object({
  carrier: carrierIdSchema,
  display_name: z.string(),
  source_url: z.string(),
  last_scan_started_at: z.string().datetime().nullable(),
  last_scan_finished_at: z.string().datetime().nullable(),
  last_success_at: z.string().datetime().nullable(),
  last_status: z.enum(['ok', 'error', 'never']),
  last_error: z.string().nullable(),
  duration_ms: z.number().nonnegative(),
  total_active: z.number().int().nonnegative(),
  total_inactive: z.number().int().nonnegative(),
  total_removed: z.number().int().nonnegative(),
  lockers_active: z.number().int().nonnegative(),
  pudo_active: z.number().int().nonnegative(),
  enriched_count: z.number().int().nonnegative(),
  last_diff: carrierDiffStatsSchema,
});

export const globalMetaSchema = z.object({
  schema_version: z.literal(1),
  project: z.literal('paczkomapa'),
  license_code: z.literal('AGPL-3.0-or-later'),
  license_data: z.literal('ODbL-1.0'),
  generated_at: z.string().datetime(),
  last_scan_at: z.string().datetime().nullable(),
  total_active: z.number().int().nonnegative(),
  total_lockers_active: z.number().int().nonnegative(),
  total_pudo_active: z.number().int().nonnegative(),
  total_removed: z.number().int().nonnegative(),
  carriers: z.record(carrierIdSchema, carrierScanMetaSchema),
});
