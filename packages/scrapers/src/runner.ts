import {
  CARRIER_IDS,
  CARRIER_INFO,
  mergeCarrierPoints,
  readCarrierMeta,
  readCarrierPoints,
  rebuildGlobalMeta,
  writeCarrierMeta,
  writeCarrierPoints,
  type CarrierId,
  type CarrierScanMeta,
  type GlobalMeta,
  type ParcelPoint,
} from '@paczkomapa/core';
import { dhlScraper } from './carriers/dhl.js';
import { dpdScraper } from './carriers/dpd.js';
import { glsScraper } from './carriers/gls.js';
import { inpostScraper } from './carriers/inpost.js';
import { orlenScraper } from './carriers/orlen.js';
import { pocztaPolskaScraper } from './carriers/poczta_polska.js';
import { refreshOsmAddresses, refreshOsmPois } from './osm.js';
import type { CarrierScraper, FetchLike } from './types.js';

export const SCRAPERS: Record<CarrierId, CarrierScraper> = {
  inpost: inpostScraper,
  orlen: orlenScraper,
  poczta_polska: pocztaPolskaScraper,
  dpd: dpdScraper,
  gls: glsScraper,
  dhl: dhlScraper,
};

export interface RunScrapersOptions {
  dataDir: string;
  carriers?: readonly CarrierId[];
  enrichBudget?: number;
  dhlEnrichBudget?: number;
  force?: boolean;
  refreshOsm?: boolean;
  log?: (msg: string) => void;
  fetchImpl?: FetchLike;
  now?: () => Date;
}

export interface RunScrapersResult {
  carriers: CarrierScanMeta[];
  globalMeta: GlobalMeta;
  errors: { carrier: CarrierId; error: string }[];
}

export async function runScrapers(options: RunScrapersOptions): Promise<RunScrapersResult> {
  const selected = options.carriers && options.carriers.length > 0 ? options.carriers : CARRIER_IDS;
  const enrichBudget = options.enrichBudget ?? 5_000;
  const dhlEnrichBudget = options.dhlEnrichBudget ?? 250;
  const log = options.log ?? ((m: string) => console.log(m));
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const nowFn = options.now ?? (() => new Date());

  const results: CarrierScanMeta[] = [];
  const errors: { carrier: CarrierId; error: string }[] = [];

  for (const carrier of selected) {
    const scraper = SCRAPERS[carrier];
    const startedDate = nowFn();
    const startedIso = startedDate.toISOString();
    const prevMeta = readCarrierMeta(options.dataDir, carrier);
    const existing = readCarrierPoints(options.dataDir, carrier);
    const existingByExternalId = new Map<string, ParcelPoint>();
    for (const p of existing) {
      existingByExternalId.set(p.external_id, p);
    }

    log(`=== Scanning ${CARRIER_INFO[carrier].display_name} (${carrier}) ===`);
    try {
      const incoming = await scraper.scrape({
        existingByExternalId,
        enrichBudget,
        dhlEnrichBudget,
        log,
        fetchImpl,
      });

      const finishedDate = nowFn();
      const finishedIso = finishedDate.toISOString();
      const durationMs = Math.max(0, finishedDate.getTime() - startedDate.getTime());

      const merged = mergeCarrierPoints(existing, incoming, finishedIso, {
        force: options.force,
      });

      writeCarrierPoints(options.dataDir, carrier, merged.points);

      const meta: CarrierScanMeta = {
        carrier,
        display_name: CARRIER_INFO[carrier].display_name,
        source_url: CARRIER_INFO[carrier].source_url,
        last_scan_started_at: startedIso,
        last_scan_finished_at: finishedIso,
        last_success_at: finishedIso,
        last_status: 'ok',
        last_error: null,
        duration_ms: durationMs,
        total_active: merged.counts.total_active,
        total_inactive: merged.counts.total_inactive,
        total_removed: merged.counts.total_removed,
        lockers_active: merged.counts.lockers_active,
        pudo_active: merged.counts.pudo_active,
        enriched_count: merged.counts.enriched_count,
        last_diff: merged.diff,
      };
      writeCarrierMeta(options.dataDir, meta);
      results.push(meta);

      log(
        `[${carrier}] OK in ${(durationMs / 1000).toFixed(1)}s: active=${meta.total_active} (lockers=${meta.lockers_active}, pudo=${meta.pudo_active}, enriched=${meta.enriched_count}) | +${merged.diff.added} ~${merged.diff.modified} -${merged.diff.removed} ↺${merged.diff.restored}`,
      );
    } catch (err) {
      const finishedDate = nowFn();
      const finishedIso = finishedDate.toISOString();
      const durationMs = Math.max(0, finishedDate.getTime() - startedDate.getTime());
      const message = err instanceof Error ? err.message : String(err);

      const failedMeta: CarrierScanMeta = {
        ...prevMeta,
        carrier,
        display_name: CARRIER_INFO[carrier].display_name,
        source_url: CARRIER_INFO[carrier].source_url,
        last_scan_started_at: startedIso,
        last_scan_finished_at: finishedIso,
        last_status: 'error',
        last_error: message,
        duration_ms: durationMs,
      };
      writeCarrierMeta(options.dataDir, failedMeta);
      results.push(failedMeta);
      errors.push({ carrier, error: message });
      log(`[${carrier}] ERROR: ${message}`);
    }
  }

  if (options.refreshOsm) {
    try {
      const count = await refreshOsmPois({ dataDir: options.dataDir, fetchImpl, force: options.force });
      log(`[osm] OK: ${count} fallback places`);
    } catch (err) {
      log(`[osm] ERROR (keeping previous data): ${err instanceof Error ? err.message : String(err)}`);
    }
    try {
      const count = await refreshOsmAddresses({ dataDir: options.dataDir, fetchImpl });
      log(`[osm] OK: ${count} pickup points matched by address`);
    } catch (err) {
      log(`[osm] ERROR (keeping previous data): ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const globalMeta = rebuildGlobalMeta(options.dataDir, nowFn().toISOString());
  return { carriers: results, globalMeta, errors };
}
