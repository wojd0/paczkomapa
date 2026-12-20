import { computeContentHash, normalizeRawPoint } from './normalize.js';
import type {
  CarrierDiffStats,
  MergeOptions,
  MergeResult,
  ParcelPoint,
  RawScrapedPoint,
} from './types.js';

export class OutageGuardError extends Error {
  constructor(
    public readonly carrier: string,
    public readonly existingActive: number,
    public readonly incomingCount: number,
    public readonly minRatio: number,
  ) {
    super(
      `Outage guard triggered for ${carrier}: incoming=${incomingCount} is below ${Math.round(minRatio * 100)}% of existing active=${existingActive}. Pass --force to override.`,
    );
    this.name = 'OutageGuardError';
  }
}

export function makePointId(carrier: string, externalId: string): string {
  return `${carrier}:${externalId}`;
}

function carryForwardEnrichment(
  incoming: RawScrapedPoint,
  previous: ParcelPoint,
): RawScrapedPoint {
  if (incoming.details_enriched || !previous.details_enriched) {
    return incoming;
  }
  const mergedAddress = {
    street: incoming.address.street ?? previous.address.street,
    building: incoming.address.building ?? previous.address.building,
    city: incoming.address.city ?? previous.address.city,
    postal_code: incoming.address.postal_code ?? previous.address.postal_code,
    voivodeship: incoming.address.voivodeship ?? previous.address.voivodeship,
  };
  return normalizeRawPoint({
    ...incoming,
    name: previous.name,
    address: mergedAddress,
    location_description: incoming.location_description ?? previous.location_description,
    opening_hours: incoming.opening_hours ?? previous.opening_hours,
    is_24_7: incoming.is_24_7 ?? previous.is_24_7,
    partner: incoming.partner ?? previous.partner,
    payment_available: incoming.payment_available ?? previous.payment_available,
    wheelchair_accessible: incoming.wheelchair_accessible ?? previous.wheelchair_accessible,
    functions: incoming.functions ?? previous.functions,
    image_url: incoming.image_url ?? previous.image_url,
    details_enriched: true,
  });
}

function countPoints(points: ParcelPoint[]): MergeResult['counts'] {
  let total_active = 0;
  let total_inactive = 0;
  let total_removed = 0;
  let lockers_active = 0;
  let pudo_active = 0;
  let enriched_count = 0;

  for (const p of points) {
    if (p.details_enriched && p.status !== 'removed') {
      enriched_count++;
    }
    if (p.status === 'active') {
      total_active++;
      if (p.type === 'locker') lockers_active++;
      else pudo_active++;
    } else if (p.status === 'inactive') {
      total_inactive++;
    } else {
      total_removed++;
    }
  }

  return {
    total_active,
    total_inactive,
    total_removed,
    lockers_active,
    pudo_active,
    enriched_count,
  };
}

/**
 * Pure, idempotent merge of existing persisted points with a fresh scrape snapshot.
 * Guarantees deterministic output order sorted by `id` and never mutates input arrays.
 */
export function mergeCarrierPoints(
  existing: readonly ParcelPoint[],
  incoming: readonly RawScrapedPoint[],
  nowIso: string,
  options: MergeOptions = {},
): MergeResult {
  const minRatio = options.minRatio ?? 0.5;
  const minExistingForGuard = options.minExistingForGuard ?? 100;

  const existingById = new Map<string, ParcelPoint>();
  let existingActive = 0;
  for (const p of existing) {
    existingById.set(p.id, p);
    if (p.status === 'active') existingActive++;
  }

  // Deduplicate incoming by global ID (last normalized entry wins).
  const incomingById = new Map<string, RawScrapedPoint>();
  for (const raw of incoming) {
    const norm = normalizeRawPoint(raw);
    const id = makePointId(norm.carrier, norm.external_id);
    incomingById.set(id, norm);
  }

  if (
    !options.force &&
    existingActive > minExistingForGuard &&
    incomingById.size < existingActive * minRatio
  ) {
    const sampleCarrier = existing[0]?.carrier ?? incoming[0]?.carrier ?? 'unknown';
    throw new OutageGuardError(sampleCarrier, existingActive, incomingById.size, minRatio);
  }

  const diff: CarrierDiffStats = {
    added: 0,
    modified: 0,
    removed: 0,
    restored: 0,
    unchanged: 0,
    enriched_this_run: 0,
  };

  const merged: ParcelPoint[] = [];
  const seenIds = new Set<string>();

  for (const [id, rawNormalized] of incomingById) {
    seenIds.add(id);
    const prev = existingById.get(id);

    if (!prev) {
      const content_hash = computeContentHash(rawNormalized);
      if (rawNormalized.details_enriched) diff.enriched_this_run++;
      diff.added++;
      merged.push({
        ...rawNormalized,
        id,
        content_hash,
        created_at: nowIso,
        updated_at: nowIso,
        removed_at: null,
      });
      continue;
    }

    if (rawNormalized.details_enriched && !prev.details_enriched) {
      diff.enriched_this_run++;
    }

    const effective = carryForwardEnrichment(rawNormalized, prev);
    const content_hash = computeContentHash(effective);
    const wasRemoved = prev.status === 'removed' || prev.removed_at !== null;

    if (wasRemoved) {
      diff.restored++;
      merged.push({
        ...effective,
        id,
        content_hash,
        created_at: prev.created_at,
        updated_at: nowIso,
        removed_at: null,
      });
    } else if (content_hash !== prev.content_hash) {
      diff.modified++;
      merged.push({
        ...effective,
        id,
        content_hash,
        created_at: prev.created_at,
        updated_at: nowIso,
        removed_at: null,
      });
    } else {
      diff.unchanged++;
      merged.push({ ...prev });
    }
  }

  for (const prev of existing) {
    if (seenIds.has(prev.id)) continue;
    if (prev.status !== 'removed') {
      diff.removed++;
      merged.push({
        ...prev,
        status: 'removed',
        updated_at: nowIso,
        removed_at: nowIso,
      });
    } else {
      merged.push({ ...prev });
    }
  }

  merged.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  return {
    points: merged,
    diff,
    counts: countPoints(merged),
  };
}
