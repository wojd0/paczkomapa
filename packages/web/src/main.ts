import {
  exportViewportCsv,
  exportViewportGeoJson,
  exportViewportGpx,
  exportViewportKmz,
  exportViewportVcf,
} from './exporters';
import { ParcelMapController } from './map';
import { shardBucketForId } from './shard';
import './styles.css';
import {
  CARRIER_META,
  CARRIER_ORDER,
  type ApiParcelPoint,
  type CarrierId,
  type CompactCarrierIndex,
  type ExportsManifest,
  type GlobalMeta,
  type PointRecord,
} from './types';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'brak danych';
  const diffMs = Date.now() - new Date(iso).getTime();
  const min = Math.max(0, Math.round(diffMs / 60_000));
  if (min < 1) return 'przed chwilą';
  if (min < 60) return `${min} min temu`;
  const hrs = Math.round(min / 60);
  if (hrs < 48) return `${hrs} godz. temu`;
  const days = Math.round(hrs / 24);
  return `${days} dni temu`;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('pl-PL', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso));
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

class PaczkoMapaApp {
  private map: ParcelMapController;
  private globalMeta: GlobalMeta | null = null;
  private manifest: ExportsManifest | null = null;
  private allRecords: PointRecord[] = [];
  private activeCarriers = new Set<CarrierId>(CARRIER_ORDER);
  private typeFilter: 'all' | 'locker' | 'pudo' = 'all';
  private only247 = false;
  private shardCache = new Map<string, Record<string, ApiParcelPoint>>();

  constructor() {
    this.map = new ParcelMapController({
      containerId: 'map',
      onSelectPoint: (rec) => void this.openPointCard(rec),
      onViewportChange: (count) => {
        const el = document.getElementById('visible-count');
        if (el) el.textContent = count.toLocaleString('pl-PL');
      },
    });
    this.bindEvents();
    void this.bootstrap();
  }

  private async bootstrap(): Promise<void> {
    const overlay = document.getElementById('loading-overlay');
    try {
      const metaRes = await fetch('/api/v1/meta.json');
      if (!metaRes.ok) throw new Error(`HTTP ${metaRes.status} for /api/v1/meta.json`);
      this.globalMeta = (await metaRes.json()) as GlobalMeta;
      this.updateFreshnessBar();
      this.renderCarrierList();

      const indexPromises = CARRIER_ORDER.map(async (carrier) => {
        const res = await fetch(`/data/index/${carrier}.compact.json`);
        if (!res.ok) return [] as PointRecord[];
        const idx = (await res.json()) as CompactCarrierIndex;
        const out: PointRecord[] = new Array(idx.rows.length);
        for (let i = 0; i < idx.rows.length; i++) {
          const row = idx.rows[i]!;
          const city = row[5] >= 0 ? (idx.cities[row[5]] ?? '') : '';
          out[i] = {
            carrier,
            external_id: row[0],
            id: `${carrier}:${row[0]}`,
            lat: row[1] / 100_000,
            lon: row[2] / 100_000,
            type: row[3] === 0 ? 'locker' : 'pudo',
            name: row[4],
            city,
            postal: row[6],
            is247: row[7] === 1,
          };
        }
        return out;
      });

      const groups = await Promise.all(indexPromises);
      this.allRecords = groups.flat();
      this.applyFilters();

      fetch('/exports/manifest.json')
        .then((r) => (r.ok ? r.json() : null))
        .then((m: ExportsManifest | null) => {
          this.manifest = m;
        })
        .catch(() => {});

      overlay?.classList.add('hidden');
    } catch (err) {
      if (overlay) {
        overlay.textContent = `Nie udało się wczytać danych (${err instanceof Error ? err.message : String(err)}). Uruchom pnpm build-web-data.`;
      }
      const statusText = document.getElementById('status-text');
      const statusDot = document.getElementById('status-dot');
      if (statusText) statusText.textContent = 'Brak danych lokalnych';
      if (statusDot) statusDot.className = 'dot dot-err';
    }
  }

  private updateFreshnessBar(): void {
    const statusText = document.getElementById('status-text');
    const statusDot = document.getElementById('status-dot');
    if (!this.globalMeta || !statusText || !statusDot) return;

    const last = this.globalMeta.last_scan_at;
    statusText.textContent = last
      ? `Ostatni skan: ${formatRelativeTime(last)}`
      : 'Brak wykonanych skanów';

    if (!last) {
      statusDot.className = 'dot dot-warn';
      return;
    }
    const ageHours = (Date.now() - new Date(last).getTime()) / 3_600_000;
    const anyError = CARRIER_ORDER.some((c) => this.globalMeta?.carriers[c].last_status === 'error');
    if (ageHours > 72 || anyError) statusDot.className = 'dot dot-warn';
    else statusDot.className = 'dot dot-ok';
  }

  private renderCarrierList(): void {
    const container = document.getElementById('carrier-list');
    if (!container) return;
    container.innerHTML = CARRIER_ORDER.map((id) => {
      const meta = CARRIER_META[id];
      const count = this.globalMeta?.carriers[id].total_active ?? 0;
      const checked = this.activeCarriers.has(id);
      return `
        <label class="carrier-item ${checked ? 'active' : ''}">
          <input type="checkbox" data-carrier="${id}" ${checked ? 'checked' : ''} />
          <span class="swatch" style="background:${meta.color}"></span>
          <span class="carrier-name">${escapeHtml(meta.name)}</span>
          <span class="carrier-count">${count.toLocaleString('pl-PL')}</span>
        </label>
      `;
    }).join('');

    container.querySelectorAll<HTMLInputElement>('input[data-carrier]').forEach((input) => {
      input.addEventListener('change', () => {
        const id = input.dataset['carrier'] as CarrierId;
        if (input.checked) this.activeCarriers.add(id);
        else this.activeCarriers.delete(id);
        input.closest('.carrier-item')?.classList.toggle('active', input.checked);
        this.applyFilters();
      });
    });
  }

  private getFilteredRecords(): PointRecord[] {
    return this.allRecords.filter((r) => {
      if (!this.activeCarriers.has(r.carrier)) return false;
      if (this.typeFilter !== 'all' && r.type !== this.typeFilter) return false;
      if (this.only247 && !r.is247) return false;
      return true;
    });
  }

  private applyFilters(): void {
    const filtered = this.getFilteredRecords();
    const el = document.getElementById('filtered-total');
    if (el) el.textContent = filtered.length.toLocaleString('pl-PL');
    this.map.setPoints(filtered);
  }

  private async fetchDetail(rec: PointRecord): Promise<ApiParcelPoint | null> {
    const bucket = shardBucketForId(rec.id);
    const cacheKey = `${rec.carrier}/${bucket}`;
    let shard = this.shardCache.get(cacheKey);
    if (!shard) {
      try {
        const res = await fetch(`/api/v1/shards/${rec.carrier}/${bucket}.json`);
        if (!res.ok) return null;
        shard = (await res.json()) as Record<string, ApiParcelPoint>;
        this.shardCache.set(cacheKey, shard);
      } catch {
        return null;
      }
    }
    return shard[rec.external_id] ?? null;
  }

  private async openPointCard(rec: PointRecord): Promise<void> {
    const card = document.getElementById('point-card');
    const body = document.getElementById('point-card-content');
    if (!card || !body) return;
    card.classList.remove('hidden');

    const meta = CARRIER_META[rec.carrier];
    body.innerHTML = `
      <div class="point-head">
        <span class="carrier-badge" style="background:${meta.color}">${escapeHtml(meta.short)}</span>
        <span class="type-badge">${rec.type === 'locker' ? 'Automat' : 'Punkt odbioru'}</span>
        ${rec.is247 ? '<span class="type-badge badge-247">24/7</span>' : ''}
      </div>
      <h3>${escapeHtml(rec.name)}</h3>
      <div class="muted small">Ładowanie szczegółów…</div>
    `;

    const detail = await this.fetchDetail(rec);
    const street = detail
      ? [detail.address.street, detail.address.building].filter(Boolean).join(' ')
      : '';
    const cityLine = detail
      ? [detail.address.postal_code, detail.address.city].filter(Boolean).join(' ')
      : [rec.postal, rec.city].filter(Boolean).join(' ');
    const fullAddr = [street, cityLine].filter(Boolean).join(', ');
    const gUrl = `https://www.google.com/maps/search/?api=1&query=${rec.lat},${rec.lon}`;
    const aUrl = `https://maps.apple.com/?ll=${rec.lat},${rec.lon}&q=${encodeURIComponent(rec.name)}`;
    const oUrl = `https://www.openstreetmap.org/?mlat=${rec.lat}&mlon=${rec.lon}#map=18/${rec.lat}/${rec.lon}`;

    body.innerHTML = `
      <div class="point-head">
        <span class="carrier-badge" style="background:${meta.color}">${escapeHtml(meta.name)}</span>
        <span class="type-badge">${rec.type === 'locker' ? 'Automat' : 'Punkt odbioru'}</span>
        ${detail?.is_24_7 || rec.is247 ? '<span class="type-badge badge-247">24/7</span>' : ''}
      </div>
      <h3>${escapeHtml(detail?.name ?? rec.name)}</h3>
      <div class="point-code">Kod: <code>${escapeHtml(rec.external_id)}</code></div>
      ${fullAddr ? `<div class="point-row"><strong>Adres:</strong> ${escapeHtml(fullAddr)}</div>` : ''}
      ${detail?.partner ? `<div class="point-row"><strong>Partner:</strong> ${escapeHtml(detail.partner)}</div>` : ''}
      ${detail?.location_description ? `<div class="point-row"><strong>Lokalizacja:</strong> ${escapeHtml(detail.location_description)}</div>` : ''}
      ${detail?.opening_hours ? `<div class="point-row"><strong>Godziny:</strong> ${escapeHtml(detail.opening_hours)}</div>` : ''}

      <div class="freshness-box">
        <div class="freshness-title">Aktualność danych</div>
        <div><span>Dodano:</span> <strong>${formatDateTime(detail?.created_at ?? null)}</strong></div>
        <div><span>Ostatnia zmiana:</span> <strong>${formatDateTime(detail?.updated_at ?? null)}</strong></div>
        <div><span>Ostatni skan:</span> <strong>${formatDateTime(detail?.last_scanned_at ?? null)}</strong></div>
      </div>

      <div class="point-links">
        <a class="btn btn-sm btn-primary" href="${gUrl}" target="_blank" rel="noopener">Google Maps</a>
        <a class="btn btn-sm btn-outline" href="${aUrl}" target="_blank" rel="noopener">Apple Maps</a>
        <a class="btn btn-sm btn-outline" href="${oUrl}" target="_blank" rel="noopener">OpenStreetMap</a>
        <button id="btn-copy-coords" class="btn btn-sm btn-ghost" type="button">Kopiuj współrzędne</button>
      </div>
    `;

    document.getElementById('btn-copy-coords')?.addEventListener('click', (e) => {
      void navigator.clipboard?.writeText(`${rec.lat.toFixed(6)}, ${rec.lon.toFixed(6)}`);
      const btn = e.currentTarget as HTMLButtonElement;
      btn.textContent = 'Skopiowano!';
      setTimeout(() => {
        btn.textContent = 'Kopiuj współrzędne';
      }, 1500);
    });
  }

  private openStatusModal(): void {
    const modal = document.getElementById('modal-status');
    const body = document.getElementById('status-modal-body');
    if (!modal || !body || !this.globalMeta) return;

    const rows = CARRIER_ORDER.map((id) => {
      const m = this.globalMeta!.carriers[id];
      const meta = CARRIER_META[id];
      const statusBadge =
        m.last_status === 'ok'
          ? '<span class="pill-ok">OK</span>'
          : m.last_status === 'error'
            ? '<span class="pill-err">Błąd</span>'
            : '<span class="pill-warn">Nigdy</span>';
      return `
        <tr>
          <td><span class="swatch" style="background:${meta.color}"></span> <strong>${escapeHtml(meta.name)}</strong></td>
          <td>${statusBadge}</td>
          <td class="num">${m.total_active.toLocaleString('pl-PL')}</td>
          <td class="num">${m.lockers_active.toLocaleString('pl-PL')}</td>
          <td class="num">${m.pudo_active.toLocaleString('pl-PL')}</td>
          <td class="num">+${m.last_diff.added} / ~${m.last_diff.modified} / -${m.last_diff.removed}</td>
          <td>${formatDateTime(m.last_success_at)}</td>
        </tr>
      `;
    }).join('');

    body.innerHTML = `
      <p class="muted">
        Ostatni globalny skan: <strong>${formatDateTime(this.globalMeta.last_scan_at)}</strong> (${formatRelativeTime(this.globalMeta.last_scan_at)}).
        Łącznie aktywnych punktów: <strong>${this.globalMeta.total_active.toLocaleString('pl-PL')}</strong>
        (${this.globalMeta.total_lockers_active.toLocaleString('pl-PL')} automatów, ${this.globalMeta.total_pudo_active.toLocaleString('pl-PL')} punktów odbioru).
      </p>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Przewoźnik</th>
              <th>Status</th>
              <th class="num">Aktywne</th>
              <th class="num">Automaty</th>
              <th class="num">Punkty</th>
              <th class="num">Ostatnia zmiana</th>
              <th>Ostatni udany skan</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <p class="muted small">
        Uwaga: <strong>Allegro One Box</strong> nie jest obecnie pobierany ze względu na bramkę antybotową DataDome (HTTP 403). PaczkoMapa nie obchodzi zabezpieczeń antybotowych ani CAPTCHA.
      </p>
    `;
    modal.classList.remove('hidden');
  }

  private openExportsModal(): void {
    const modal = document.getElementById('modal-exports');
    const body = document.getElementById('exports-modal-body');
    if (!modal || !body) return;

    const visible = this.map.getVisiblePoints(50_000);
    const overMyMaps = visible.length > 2000;

    const prebuiltRows = (this.manifest?.carriers ?? [])
      .map((entry) => {
        const meta = CARRIER_META[entry.carrier];
        const links: string[] = [];
        if (entry.files.gpx_lockers) {
          links.push(
            `<a href="${entry.files.gpx_lockers.path}" download>GPX automaty (${formatBytes(entry.files.gpx_lockers.bytes)})</a>`,
          );
        }
        if (entry.files.geojson_osm_lockers) {
          links.push(
            `<a href="${entry.files.geojson_osm_lockers.path}" download>GeoJSON OSM (${formatBytes(entry.files.geojson_osm_lockers.bytes)})</a>`,
          );
        }
        links.push(
          `<a href="${entry.files.csv_all.path}" download>CSV całość (${formatBytes(entry.files.csv_all.bytes)})</a>`,
        );
        const kmzCount = entry.files.google_mymaps_kmz.length;
        const kmzNote =
          kmzCount > 0
            ? `<details class="kmz-details"><summary>${kmzCount} plik(ów) KMZ ≤ 2 000 pkt</summary><ul class="kmz-list">${entry.files.google_mymaps_kmz
                .map((f) => {
                  const label = f.filename.split('/').pop() ?? f.filename;
                  return `<li><a href="${escapeHtml(f.filename)}" download>${escapeHtml(label)}</a> <span class="muted">(${f.count.toLocaleString('pl-PL')} pkt, ${formatBytes(f.bytes)})</span></li>`;
                })
                .join('')}</ul></details>`
            : '—';
        return `
          <tr>
            <td><span class="swatch" style="background:${meta.color}"></span> <strong>${escapeHtml(meta.name)}</strong></td>
            <td class="num">${entry.lockers_count.toLocaleString('pl-PL')}</td>
            <td>${links.join(' · ')}</td>
            <td class="small muted">${kmzNote}</td>
          </tr>
        `;
      })
      .join('');

    body.innerHTML = `
      <div class="export-card">
        <h3>1. Eksport bieżącego widoku mapy (${visible.length.toLocaleString('pl-PL')} pkt)</h3>
        <p class="muted small">
          Przybliż mapę na swoją okolicę i ustaw filtry przewoźników, a następnie pobierz plik bezpośrednio w przeglądarce.
          ${overMyMaps ? '<br/><strong>Uwaga Google My Maps:</strong> w widoku jest ponad 2 000 punktów — plik KMZ zostanie automatycznie przycięty do pierwszych 2 000.' : ''}
        </p>
        <div class="export-buttons">
          <button id="exp-kmz" class="btn btn-primary" type="button">Google My Maps (.kmz)</button>
          <button id="exp-gpx" class="btn btn-outline" type="button">OsmAnd / Organic Maps (.gpx)</button>
          <button id="exp-geojson" class="btn btn-outline" type="button">GeoJSON (.geojson)</button>
          <button id="exp-csv" class="btn btn-outline" type="button">CSV (.csv)</button>
          <button id="exp-vcf" class="btn btn-outline" type="button">Apple Kontakty (.vcf, max 200)</button>
        </div>
        <div id="export-feedback" class="small muted"></div>
      </div>

      <div class="guide-grid">
        <div>
          <h4>Google My Maps</h4>
          <ol class="small">
            <li>Wejdź na <a href="https://www.google.com/maps/d/" target="_blank" rel="noopener">google.com/maps/d</a> → <em>Utwórz nową mapę</em>.</li>
            <li>Kliknij <em>Importuj</em> na warstwie i wgraj pobrany plik <code>.kmz</code> (limit: 2 000 pkt / warstwę, 10 warstw / mapę).</li>
            <li>Lista pojawi się również w aplikacji Google Maps w zakładce <em>Zapisane → Mapy</em>.</li>
          </ol>
        </div>
        <div>
          <h4>OsmAnd / Organic Maps (OSM)</h4>
          <ol class="small">
            <li>Pobierz plik <code>.gpx</code> (zawiera kolory i kategorie dla OsmAnd).</li>
            <li>Otwórz go na telefonie w aplikacji <strong>Organic Maps</strong>, <strong>CoMaps</strong> lub <strong>OsmAnd</strong>.</li>
            <li>Wszystkie punkty zapiszą się jako osobna warstwa zakładek offline.</li>
          </ol>
        </div>
        <div>
          <h4>Apple Maps (iOS / macOS)</h4>
          <p class="small">
            Apple Maps nie obsługuje natywnego importu plików KML/GPX do Przewodników. Możesz:
            (a) otworzyć dowolny punkt przez przycisk <em>Apple Maps</em>,
            (b) zaimportować <code>.vcf</code> do Kontaktów (do 200 punktów) albo
            (c) użyć darmowej aplikacji <strong>Organic Maps</strong> / <strong>OsmAnd</strong> z plikiem <code>.gpx</code>.
          </p>
        </div>
      </div>

      ${
        prebuiltRows
          ? `
        <h3>2. Gotowe paczki ogólnopolskie</h3>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr><th>Przewoźnik</th><th class="num">Automaty</th><th>Pobierz</th><th>Google My Maps</th></tr>
            </thead>
            <tbody>${prebuiltRows}</tbody>
          </table>
        </div>
      `
          : ''
      }
      <p class="small muted">
        Statyczne API JSON: <code>/api/v1/meta.json</code>, <code>/api/v1/carriers.json</code>, <code>/data/index/&lt;carrier&gt;.compact.json</code>, <code>/api/v1/shards/&lt;carrier&gt;/&lt;00..3f&gt;.json</code>.
      </p>
    `;

    const fb = document.getElementById('export-feedback');
    document.getElementById('exp-kmz')?.addEventListener('click', () => {
      const r = exportViewportKmz(visible);
      if (fb) fb.textContent = r.truncated ? `Wyeksportowano ${r.exported} z ${visible.length} punktów (limit warstwy Google My Maps).` : `Pobrano KMZ (${r.exported} pkt).`;
    });
    document.getElementById('exp-gpx')?.addEventListener('click', () => {
      exportViewportGpx(visible);
      if (fb) fb.textContent = `Pobrano GPX (${visible.length} pkt).`;
    });
    document.getElementById('exp-geojson')?.addEventListener('click', () => {
      exportViewportGeoJson(visible);
      if (fb) fb.textContent = `Pobrano GeoJSON (${visible.length} pkt).`;
    });
    document.getElementById('exp-csv')?.addEventListener('click', () => {
      exportViewportCsv(visible);
      if (fb) fb.textContent = `Pobrano CSV (${visible.length} pkt).`;
    });
    document.getElementById('exp-vcf')?.addEventListener('click', () => {
      const r = exportViewportVcf(visible);
      if (fb) fb.textContent = r.truncated ? `Wyeksportowano ${r.exported} z ${visible.length} punktów (limit pliku .vcf).` : `Pobrano vCard (${r.exported} pkt).`;
    });

    modal.classList.remove('hidden');
  }

  private handleSearch(query: string): void {
    const resultsEl = document.getElementById('search-results');
    const nomBtn = document.getElementById('btn-nominatim') as HTMLButtonElement | null;
    if (!resultsEl || !nomBtn) return;

    const q = query.trim().toLowerCase();
    if (q.length < 2) {
      resultsEl.classList.add('hidden');
      nomBtn.classList.add('hidden');
      return;
    }

    const hits: PointRecord[] = [];
    for (const r of this.allRecords) {
      if (
        r.external_id.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.city.toLowerCase().includes(q) ||
        r.postal.toLowerCase().includes(q)
      ) {
        hits.push(r);
        if (hits.length >= 12) break;
      }
    }

    if (hits.length > 0) {
      resultsEl.innerHTML = hits
        .map((r, i) => {
          const meta = CARRIER_META[r.carrier];
          return `
            <button type="button" class="search-hit" data-hit="${i}">
              <span class="swatch" style="background:${meta.color}"></span>
              <span class="hit-main">
                <strong>${escapeHtml(r.name)}</strong>
                <span class="muted small">${escapeHtml([r.external_id, r.postal, r.city].filter(Boolean).join(' · '))}</span>
              </span>
            </button>
          `;
        })
        .join('');
      resultsEl.classList.remove('hidden');
      resultsEl.querySelectorAll<HTMLButtonElement>('[data-hit]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const rec = hits[Number(btn.dataset['hit'])];
          if (!rec) return;
          resultsEl.classList.add('hidden');
          this.map.flyToPoint(rec.lat, rec.lon, 17);
          void this.openPointCard(rec);
        });
      });
    } else {
      resultsEl.innerHTML = '<div class="muted small search-empty">Brak dopasowań w nazwach i kodach.</div>';
      resultsEl.classList.remove('hidden');
    }

    nomBtn.textContent = `Szukaj adresu „${query.trim()}” w OpenStreetMap`;
    nomBtn.classList.remove('hidden');
    nomBtn.onclick = () => void this.geocodeAddress(query.trim());
  }

  private async geocodeAddress(query: string): Promise<void> {
    const nomBtn = document.getElementById('btn-nominatim');
    if (nomBtn) nomBtn.textContent = 'Szukam w OpenStreetMap…';
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=pl&q=${encodeURIComponent(query)}`;
      const res = await fetch(url);
      const data = (await res.json()) as { lat: string; lon: string; display_name: string }[];
      if (data[0]) {
        this.map.flyToPoint(Number(data[0].lat), Number(data[0].lon), 15);
        document.getElementById('search-results')?.classList.add('hidden');
        nomBtn?.classList.add('hidden');
      } else if (nomBtn) {
        nomBtn.textContent = 'Nie znaleziono adresu w OSM.';
      }
    } catch {
      if (nomBtn) nomBtn.textContent = 'Błąd wyszukiwania Nominatim.';
    }
  }

  private bindEvents(): void {
    document.getElementById('btn-status')?.addEventListener('click', () => this.openStatusModal());
    document.getElementById('btn-exports')?.addEventListener('click', () => this.openExportsModal());
    document.getElementById('btn-close-card')?.addEventListener('click', () => {
      document.getElementById('point-card')?.classList.add('hidden');
    });
    document.getElementById('btn-locate')?.addEventListener('click', () => this.map.locateUser());
    document.getElementById('btn-sidebar-toggle')?.addEventListener('click', () => {
      document.getElementById('sidebar')?.classList.toggle('open');
      setTimeout(() => this.map.invalidateSize(), 150);
    });

    document.querySelectorAll<HTMLButtonElement>('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset['closeModal'];
        if (id) document.getElementById(id)?.classList.add('hidden');
      });
    });
    document.querySelectorAll<HTMLElement>('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd) bd.classList.add('hidden');
      });
    });

    let searchTimer: number | undefined;
    document.getElementById('search-input')?.addEventListener('input', (e) => {
      const value = (e.target as HTMLInputElement).value;
      clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => this.handleSearch(value), 160);
    });

    document.querySelectorAll<HTMLButtonElement>('[data-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-type]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.typeFilter = (btn.dataset['type'] as 'all' | 'locker' | 'pudo') ?? 'all';
        this.applyFilters();
      });
    });

    document.querySelectorAll<HTMLButtonElement>('[data-basemap]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-basemap]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.map.setBasemap((btn.dataset['basemap'] as 'osm' | 'positron') ?? 'osm');
      });
    });

    document.getElementById('toggle-247')?.addEventListener('change', (e) => {
      this.only247 = (e.target as HTMLInputElement).checked;
      this.applyFilters();
    });

    document.getElementById('btn-carriers-all')?.addEventListener('click', () => {
      this.activeCarriers = new Set(CARRIER_ORDER);
      this.renderCarrierList();
      this.applyFilters();
    });
    document.getElementById('btn-carriers-none')?.addEventListener('click', () => {
      this.activeCarriers.clear();
      this.renderCarrierList();
      this.applyFilters();
    });
  }
}

new PaczkoMapaApp();
