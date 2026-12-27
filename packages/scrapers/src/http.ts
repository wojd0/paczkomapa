import type { FetchLike } from './types.js';

export const USER_AGENT =
  'PaczkoMapa/1.0 (+https://paczkomapa.wojciech-duda.com; open-source parcel point aggregator)';

export interface FetchRetryOptions {
  timeoutMs?: number;
  retries?: number;
  retryBaseDelayMs?: number;
  fetchImpl?: FetchLike;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  options: FetchRetryOptions = {},
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const retries = options.retries ?? 3;
  const retryBaseDelayMs = options.retryBaseDelayMs ?? 600;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  const headers = new Headers(init.headers);
  if (!headers.has('User-Agent')) {
    headers.set('User-Agent', USER_AGENT);
  }

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, {
        ...init,
        headers,
        signal: controller.signal,
      });
      if (response.ok) {
        return response;
      }
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt === retries) {
        throw new Error(`HTTP ${response.status} ${response.statusText} for ${url}`);
      }
      lastError = new Error(`HTTP ${response.status} for ${url}`);
    } catch (err) {
      lastError = err;
      if (attempt === retries) throw err;
    } finally {
      clearTimeout(timer);
    }

    const delay = retryBaseDelayMs * Math.pow(2, attempt) + Math.floor(Math.random() * 150);
    await sleep(delay);
  }

  throw lastError instanceof Error ? lastError : new Error(`Failed to fetch ${url}`);
}

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  delayMs: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      const item = items[current];
      if (item === undefined) break;
      results[current] = await worker(item, current);
      if (delayMs > 0 && nextIndex < items.length) {
        await sleep(delayMs);
      }
    }
  }

  const workerCount = Math.max(1, Math.min(concurrency, items.length));
  const workers = Array.from({ length: workerCount }, () => runWorker());
  await Promise.all(workers);
  return results;
}

export function chunkArray<T>(items: readonly T[], size: number): T[][] {
  if (size <= 0) throw new Error('Chunk size must be positive');
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

export function isValidPolandCoord(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= 48.8 &&
    lat <= 55.2 &&
    lon >= 13.9 &&
    lon <= 24.5
  );
}
