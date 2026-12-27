#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { serve } from '@hono/node-server';
import {
  CARRIER_IDS,
  CARRIER_INFO,
  readCarrierMeta,
  rebuildGlobalMeta,
  type CarrierId,
} from '@paczkomapa/core';
import {
  buildKmz,
  buildStaticBundle,
  exportGoogleMyMapsPacks,
  toAppleVCard,
  toCsv,
  toGeoJsonString,
  toGpx,
  toKml,
  toOsmXml,
} from '@paczkomapa/exporters';
import { runScrapers, updateGeocodes, updateOsmNames } from '@paczkomapa/scrapers';
import { Command } from 'commander';
import { runDaemon } from './daemon.js';
import { createApp, filterPoints, loadPointStore } from './server.js';

function parseCarriersOption(raw: string | undefined): CarrierId[] | undefined {
  if (!raw) return undefined;
  const parsed: CarrierId[] = [];
  for (const part of raw.split(',')) {
    const id = part.trim() as CarrierId;
    if (!(CARRIER_IDS as readonly string[]).includes(id)) {
      throw new Error(`Unknown carrier "${id}". Allowed: ${CARRIER_IDS.join(', ')}`);
    }
    parsed.push(id);
  }
  return parsed;
}

const program = new Command();

program
  .name('paczkomapa')
  .description('PaczkoMapa — otwartoźródłowy agregator lokalizacji paczkomatów i punktów odbioru')
  .version('0.1.0');

program
  .command('scrape')
  .description('Pobierz aktualne punkty od przewoźników i zaktualizuj bazę data/')
  .option('--data-dir <path>', 'Katalog danych', 'data')
  .option('--carrier <ids>', 'Lista przewoźników rozdzielona przecinkami')
  .option('--enrich-budget <n>', 'Limit wzbogacania szczegółów dla DPD/GLS na przebieg', '5000')
  .option('--dhl-enrich-budget <n>', 'Limit wzbogacania szczegółów dla DHL na przebieg', '250')
  .option('--no-osm', 'Nie odświeżaj uzupełniających danych z OpenStreetMap')
  .option('--force', 'Pomiń zabezpieczenie przed nagłym spadkiem liczby punktów (<50%)', false)
  .option('--no-geocode', 'Pomiń dopasowanie adresów do punktów adresowych PRG')
  .action(async (opts) => {
    const dataDir = resolve(opts.dataDir);
    const carriers = parseCarriersOption(opts.carrier);
    const res = await runScrapers({
      dataDir,
      carriers,
      enrichBudget: Number(opts.enrichBudget),
      dhlEnrichBudget: Number(opts.dhlEnrichBudget),
      force: Boolean(opts.force),
      refreshOsm: Boolean(opts.osm),
    });
    if (opts.geocode) await updateGeocodes({ dataDir });
    if (opts.osm) await updateOsmNames({ dataDir });
    console.log(
      `\nSummary: active=${res.globalMeta.total_active} (lockers=${res.globalMeta.total_lockers_active}, pudo=${res.globalMeta.total_pudo_active}), errors=${res.errors.length}`,
    );
    if (res.errors.length > 0 && res.errors.length === (carriers?.length ?? CARRIER_IDS.length)) {
      process.exitCode = 1;
    }
  });

program
  .command('export')
  .description('Wyeksportuj punkty do formatów mapowych (GeoJSON, GPX, KML/KMZ, OSM, CSV, VCF)')
  .option('--data-dir <path>', 'Katalog danych', 'data')
  .option('--out <path>', 'Katalog wyjściowy', 'exports-out')
  .option('--format <fmt>', 'Format: all|geojson|gpx|kml|kmz|osm|csv|vcf', 'all')
  .option('--carrier <ids>', 'Filtr przewoźników (przecinki)')
  .option('--type <type>', 'Filtr typu: locker|pudo')
  .option('--city <name>', 'Filtr miasta')
  .option('--lat <n>', 'Szerokość geograficzna (z --lon i --radius-km)')
  .option('--lon <n>', 'Długość geograficzna')
  .option('--radius-km <n>', 'Promień w km', '10')
  .action((opts) => {
    const dataDir = resolve(opts.dataDir);
    const outDir = resolve(opts.out);
    mkdirSync(outDir, { recursive: true });
    const store = loadPointStore(dataDir);
    const carriers = parseCarriersOption(opts.carrier);
    const type = opts.type === 'locker' || opts.type === 'pudo' ? opts.type : undefined;

    const matched = filterPoints(store.allPoints, {
      carriers: carriers ? new Set(carriers) : undefined,
      type,
      city: opts.city,
      lat: opts.lat !== undefined ? Number(opts.lat) : undefined,
      lon: opts.lon !== undefined ? Number(opts.lon) : undefined,
      radiusKm: opts.radiusKm !== undefined ? Number(opts.radiusKm) : undefined,
    }).map((m) => m.point);

    const fmt = String(opts.format).toLowerCase();
    const write = (name: string, content: string | Uint8Array): void => {
      const target = join(outDir, name);
      writeFileSync(target, content);
      console.log(`wrote ${target} (${matched.length} points)`);
    };

    if (fmt === 'all' || fmt === 'geojson') {
      write('paczkomapa.geojson', toGeoJsonString(matched));
      write('paczkomapa-osm.geojson', toGeoJsonString(matched, { osmTags: true }));
    }
    if (fmt === 'all' || fmt === 'gpx') {
      write('paczkomapa.gpx', toGpx(matched));
    }
    if (fmt === 'all' || fmt === 'kml') {
      const slice = matched.slice(0, 2000);
      writeFileSync(join(outDir, 'paczkomapa.kml'), toKml(slice), 'utf8');
      console.log(`wrote ${join(outDir, 'paczkomapa.kml')} (${slice.length}/${matched.length} points, My Maps cap 2000)`);
    }
    if (fmt === 'all' || fmt === 'kmz') {
      const kmzDir = join(outDir, 'google-mymaps');
      const packs = exportGoogleMyMapsPacks(matched, kmzDir);
      console.log(`wrote ${packs.length} Google My Maps KMZ chunks to ${kmzDir}`);
    }
    if (fmt === 'all' || fmt === 'osm') {
      write('paczkomapa.osm', toOsmXml(matched));
    }
    if (fmt === 'all' || fmt === 'csv') {
      write('paczkomapa.csv', toCsv(matched, { bom: true }));
    }
    if (fmt === 'all' || fmt === 'vcf') {
      const slice = matched.slice(0, 200);
      writeFileSync(join(outDir, 'paczkomapa.vcf'), toAppleVCard(slice), 'utf8');
      console.log(`wrote ${join(outDir, 'paczkomapa.vcf')} (${slice.length}/${matched.length} points)`);
    }
    if (fmt === 'kml' && matched.length > 2000) {
      // also build single KMZ preview
      writeFileSync(join(outDir, 'paczkomapa-part1.kmz'), buildKmz(toKml(matched.slice(0, 2000))));
    }
  });

program
  .command('build-web-data')
  .description('Wygeneruj statyczne API v1, indeksy mapy i paczki eksportowe do katalogu public/')
  .option('--data-dir <path>', 'Katalog danych', 'data')
  .option('--out <path>', 'Katalog wyjściowy (domyślnie packages/web/public)', 'packages/web/public')
  .option('--no-exports', 'Pomiń generowanie plików do pobrania w exports/')
  .action((opts) => {
    const dataDir = resolve(opts.dataDir);
    const outDir = resolve(opts.out);
    const res = buildStaticBundle(dataDir, outDir, {
      generateExports: Boolean(opts.exports),
    });
    console.log(
      `Built static web bundle in ${outDir}: active=${res.globalMeta.total_active}, shards=${res.totalShards}, export_carriers=${res.manifest.carriers.length}`,
    );
  });

program
  .command('serve')
  .description('Uruchom lokalne HTTP API v1 i (opcjonalnie) zbudowaną aplikację WWW')
  .option('--data-dir <path>', 'Katalog danych', 'data')
  .option('--web-public-dir <path>', 'Katalog statycznych danych WWW (API/indeksy/eksporty)', 'packages/web/public')
  .option('--web-dir <path>', 'Katalog zbudowanego frontendu', 'packages/web/dist')
  .option('--exports-dir <path>', 'Katalog gotowych eksportów', 'packages/web/public/exports')
  .option('--port <n>', 'Port HTTP', '3000')
  .option('--host <host>', 'Host', '127.0.0.1')
  .action((opts) => {
    const handle = createApp({
      dataDir: resolve(opts.dataDir),
      staticDataDir: resolve(opts.webPublicDir),
      webDistDir: resolve(opts.webDir),
      exportsDir: resolve(opts.exportsDir),
    });
    const port = Number(opts.port);
    serve({ fetch: handle.app.fetch, port, hostname: opts.host }, (info) => {
      console.log(`PaczkoMapa API & web server listening at http://${opts.host}:${info.port}`);
    });
  });

program
  .command('daemon')
  .description('Uruchom harmonogram codziennego skanowania w tle (+ opcjonalnie serwer HTTP)')
  .option('--data-dir <path>', 'Katalog danych', 'data')
  .option('--web-public-dir <path>', 'Katalog statycznych plików WWW do przebudowy', 'packages/web/public')
  .option('--web-dir <path>', 'Katalog zbudowanego frontendu', 'packages/web/dist')
  .option('--carrier <ids>', 'Lista przewoźników')
  .option('--enrich-budget <n>', 'Limit wzbogacania DPD/GLS', '5000')
  .option('--dhl-enrich-budget <n>', 'Limit wzbogacania DHL', '250')
  .option('--at <HH:MM>', 'Godzina codziennego skanowania', '22:30')
  .option('--tz <tz>', 'Strefa czasowa harmonogramu', 'Europe/Warsaw')
  .option('--interval-hours <n>', 'Interwał w godzinach (nadpisuje --at)')
  .option('--run-now', 'Uruchom pierwszy skan od razu po starcie', false)
  .option('--serve', 'Uruchom także serwer HTTP API', false)
  .option('--port <n>', 'Port HTTP', '3000')
  .option('--host <host>', 'Host HTTP', '127.0.0.1')
  .action(async (opts) => {
    await runDaemon({
      dataDir: resolve(opts.dataDir),
      webPublicDir: resolve(opts.webPublicDir),
      webDistDir: resolve(opts.webDir),
      carriers: parseCarriersOption(opts.carrier),
      enrichBudget: Number(opts.enrichBudget),
      dhlEnrichBudget: Number(opts.dhlEnrichBudget),
      atTime: opts.at,
      timeZone: opts.tz,
      intervalHours: opts.intervalHours ? Number(opts.intervalHours) : undefined,
      runNow: Boolean(opts.runNow),
      serve: Boolean(opts.serve),
      port: Number(opts.port),
      host: opts.host,
    });
  });

program
  .command('status')
  .description('Pokaż status i aktualność danych dla wszystkich przewoźników')
  .option('--data-dir <path>', 'Katalog danych', 'data')
  .action((opts) => {
    const dataDir = resolve(opts.dataDir);
    const global = rebuildGlobalMeta(dataDir);
    console.log(`PaczkoMapa status (last_scan_at: ${global.last_scan_at ?? 'never'})`);
    console.log(
      `Total active: ${global.total_active} (lockers: ${global.total_lockers_active}, pudo: ${global.total_pudo_active}, removed: ${global.total_removed})\n`,
    );
    const rows = CARRIER_IDS.map((id) => {
      const m = readCarrierMeta(dataDir, id);
      return {
        carrier: id,
        name: CARRIER_INFO[id].short_name,
        status: m.last_status,
        active: m.total_active,
        lockers: m.lockers_active,
        pudo: m.pudo_active,
        enriched: m.enriched_count,
        diff: `+${m.last_diff.added}/~${m.last_diff.modified}/-${m.last_diff.removed}`,
        last_success_at: m.last_success_at ?? 'never',
      };
    });
    console.table(rows);
  });

program.parseAsync(process.argv).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
