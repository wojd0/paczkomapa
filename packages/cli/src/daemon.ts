import { serve } from '@hono/node-server';
import type { CarrierId } from '@paczkomapa/core';
import { buildStaticBundle } from '@paczkomapa/exporters';
import { runScrapers, updateGeocodes, updateOsmNames } from '@paczkomapa/scrapers';
import { createApp } from './server.js';

export interface DaemonOptions {
  dataDir: string;
  webPublicDir?: string;
  webDistDir?: string;
  carriers?: readonly CarrierId[];
  enrichBudget?: number;
  dhlEnrichBudget?: number;
  atTime?: string; // HH:MM
  timeZone?: string;
  intervalHours?: number;
  runNow?: boolean;
  serve?: boolean;
  port?: number;
  host?: string;
}

function getZonedClockParts(date: Date, timeZone: string): { hour: number; minute: number; dateKey: string } {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const hour = Number(parts['hour'] ?? 0) % 24;
  const minute = Number(parts['minute'] ?? 0);
  const dateKey = `${parts['year']}-${parts['month']}-${parts['day']}`;
  return { hour, minute, dateKey };
}

export function parseDailyTime(raw: string): { hour: number; minute: number } {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw.trim());
  if (!match) {
    throw new Error(`Invalid --at time "${raw}". Expected HH:MM (24-hour format, e.g. 22:30).`);
  }
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

export async function runDaemon(options: DaemonOptions): Promise<void> {
  const timeZone = options.timeZone ?? 'Europe/Warsaw';
  const target = parseDailyTime(options.atTime ?? '22:30');
  const intervalMs = options.intervalHours ? options.intervalHours * 3_600_000 : null;
  let running = false;
  let stopped = false;
  let lastRunDateKey = '';

  const serverHandle = options.serve
    ? createApp({
        dataDir: options.dataDir,
        staticDataDir: options.webPublicDir,
        webDistDir: options.webDistDir,
        exportsDir: options.webPublicDir ? `${options.webPublicDir}/exports` : undefined,
      })
    : null;

  let httpServer: ReturnType<typeof serve> | null = null;
  if (serverHandle) {
    const port = options.port ?? 3000;
    const host = options.host ?? '127.0.0.1';
    httpServer = serve({ fetch: serverHandle.app.fetch, port, hostname: host }, (info) => {
      console.log(`[daemon] HTTP API listening on http://${host}:${info.port}`);
    });
  }

  async function executeCycle(reason: string): Promise<void> {
    if (running || stopped) return;
    running = true;
    console.log(`[daemon] starting scrape cycle (${reason}) at ${new Date().toISOString()}`);
    try {
      const result = await runScrapers({
        refreshOsm: true,
        dataDir: options.dataDir,
        carriers: options.carriers,
        enrichBudget: options.enrichBudget,
        dhlEnrichBudget: options.dhlEnrichBudget,
      });
      await updateGeocodes({ dataDir: options.dataDir });
      await updateOsmNames({ dataDir: options.dataDir });
      if (options.webPublicDir) {
        buildStaticBundle(options.dataDir, options.webPublicDir, { generateExports: true });
      }
      serverHandle?.reload();
      console.log(
        `[daemon] finished cycle: total_active=${result.globalMeta.total_active}, errors=${result.errors.length}`,
      );
    } catch (err) {
      console.error(`[daemon] cycle error:`, err);
    } finally {
      running = false;
    }
  }

  if (options.runNow) {
    await executeCycle('startup');
  }

  let timer: NodeJS.Timeout;
  if (intervalMs) {
    console.log(`[daemon] scheduled every ${options.intervalHours}h`);
    timer = setInterval(() => {
      void executeCycle(`interval-${options.intervalHours}h`);
    }, intervalMs);
  } else {
    console.log(
      `[daemon] scheduled daily at ${String(target.hour).padStart(2, '0')}:${String(target.minute).padStart(2, '0')} (${timeZone})`,
    );
    timer = setInterval(() => {
      const now = getZonedClockParts(new Date(), timeZone);
      if (
        now.hour === target.hour &&
        now.minute === target.minute &&
        lastRunDateKey !== now.dateKey
      ) {
        lastRunDateKey = now.dateKey;
        void executeCycle(`daily-${now.dateKey}`);
      }
    }, 30_000);
  }

  await new Promise<void>((resolve) => {
    const shutdown = (sig: string): void => {
      console.log(`[daemon] received ${sig}, shutting down cleanly...`);
      stopped = true;
      clearInterval(timer);
      if (httpServer) {
        httpServer.close(() => resolve());
      } else {
        resolve();
      }
    };
    process.once('SIGINT', () => shutdown('SIGINT'));
    process.once('SIGTERM', () => shutdown('SIGTERM'));
  });
}
