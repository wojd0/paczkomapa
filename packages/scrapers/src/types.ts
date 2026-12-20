import type { CarrierId, ParcelPoint, RawScrapedPoint } from '@paczkomapa/core';

export type FetchLike = typeof globalThis.fetch;

export interface ScrapeContext {
  existingByExternalId: Map<string, ParcelPoint>;
  enrichBudget: number;
  dhlEnrichBudget: number;
  log: (msg: string) => void;
  fetchImpl: FetchLike;
}

export interface CarrierScraper {
  readonly carrier: CarrierId;
  scrape(ctx: ScrapeContext): Promise<RawScrapedPoint[]>;
}
