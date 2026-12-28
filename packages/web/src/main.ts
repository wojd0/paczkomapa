import {
  exportViewportCsv,
  exportViewportGeoJson,
  exportViewportGpx,
  exportViewportKmz,
  exportViewportVcf,
} from './exporters';
import {
  escapeHtml,
  formatBytes,
  formatDateShort,
  formatDateTime,
  formatInt,
  formatMapHash,
  formatRelativeTime,
  parseMapHash,
} from './format';
import { applyStaticTranslations, getLang, loadLang, setLang, storeLang, t } from './i18n';
import { summarizeOpeningHours } from './hours';
import { ICON_CITY, ICON_COPY, ICON_NAV, ICON_PIN, renderCarrierBadgeSvg } from './icons';
import { ParcelMapController, type LocateState } from './map';
import {
  buildCityIndex,
  buildSearchableIndex,
  normalizeSearchText,
  parseNominatimResult,
  resolveEnterAction,
  searchCities,
  searchPoints,
  type CityIndexEntry,
  type GeocodedPlace,
  type SearchablePoint,
} from './search';
import { shardBucketForId } from './shard';
import '@fontsource-variable/roboto';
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

const VIEWPORT_EXPORT_LIMIT = 50_000;
const NOMINATIM_MIN_INTERVAL_MS = 1_050;
const NOMINATIM_TIMEOUT_MS = 8_000;

const copyTimers = new WeakMap<HTMLElement, number>();

const newTabNote = () => `<span class="sr-only"> ${t().opensInNewTab}</span>`;
const ROW_HEADER_STYLE = 'font-size:inherit;text-transform:none;letter-spacing:normal;color:inherit;font-weight:400';

const pendingAnnouncements: string[] = [];
let announceTimer: number | undefined;

function announce(message: string): void {
  const region = document.getElementById('sr-announcer');
  if (!region || !message) return;
  if (!pendingAnnouncements.includes(message)) pendingAnnouncements.push(message);
  region.textContent = '';
  clearTimeout(announceTimer);
  announceTimer = window.setTimeout(() => {
    region.textContent = pendingAnnouncements.join(' ');
    pendingAnnouncements.length = 0;
  }, 120);
}

function copyText(text: string, el: HTMLElement, successLabel: string, fallbackLabel: string): void {
  const prevTimer = copyTimers.get(el);
  if (prevTimer) clearTimeout(prevTimer);

  const scheduleReset = (ms: number) => {
    const id = window.setTimeout(() => {
      el.textContent = fallbackLabel;
      copyTimers.delete(el);
    }, ms);
    copyTimers.set(el, id);
  };

  if (!navigator.clipboard?.writeText) {
    el.textContent = t().noClipboard;
    announce(t().noClipboard);
    scheduleReset(1800);
    return;
  }
  navigator.clipboard
    .writeText(text)
    .then(() => {
      el.textContent = successLabel;
      announce(successLabel);
      scheduleReset(1600);
    })
    .catch(() => {
      el.textContent = t().copyFailed;
      announce(t().copyFailed);
      scheduleReset(1800);
    });
}

class PaczkoMapaApp {
  private map: ParcelMapController;
  private globalMeta: GlobalMeta | null = null;
  private manifest: ExportsManifest | null = null;
  private allRecords: PointRecord[] = [];
  private searchIndex: SearchablePoint[] = [];
  private cityIndex: CityIndexEntry[] = [];
  private activeCarriers = new Set<CarrierId>(CARRIER_ORDER);
  private typeFilter: 'all' | 'locker' | 'pudo' = 'all';
  private only247 = false;
  private onlyOpenNow = false;
  private openByHours = new Map<string, boolean>();
  private selectedPointRecord: PointRecord | null = null;
  private shardCache = new Map<string, Record<string, ApiParcelPoint>>();
  private geocodeCache = new Map<string, GeocodedPlace | null>();
  private geocodeAbort: AbortController | null = null;
  private lastNominatimRequestAt = 0;
  private searchTimer: number | undefined;
  private toastTimer: number | undefined;
  private hashTimer: number | undefined;
  private activePointRequestId = 0;
  private activeResultIndex = -1;
  private lastRenderedQuery = '';
  private lastFilterKey = '';
  private dataLoaded = false;
  private lastDrawerOpener: HTMLElement | null = null;
  private cardOpener: HTMLElement | null = null;
  private dialogOpener: HTMLElement | null = null;
  private mobileQuery = window.matchMedia('(max-width: 820px)');

  constructor() {
    this.map = new ParcelMapController({
      containerId: 'map',
      onSelectPoint: (rec) => void this.openPointCard(rec),
      onMapClick: () => {
        this.cancelSearchWork();
        if (!document.getElementById('point-card')?.classList.contains('hidden')) {
          this.closePointCard();
        }
        this.hideSearchResults();
      },
      onMoveEnd: (view) => this.scheduleHashSync(view),
      onLocateStateChange: (state, message) => this.handleLocateState(state, message),
    });

    const initialHash = parseMapHash(window.location.hash);
    if (initialHash) {
      this.map.setViewImmediate(initialHash.lat, initialHash.lon, initialHash.zoom);
    }

    this.syncDrawerResponsiveState();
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
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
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
            hours: idx.hours?.[row[8]],
          };
        }
        return out;
      });

      const settled = await Promise.allSettled(indexPromises);
      const failedCarriers: string[] = [];
      const loadedGroups: PointRecord[][] = [];
      for (let i = 0; i < settled.length; i++) {
        const result = settled[i]!;
        const carrier = CARRIER_ORDER[i]!;
        if (result.status === 'fulfilled') {
          loadedGroups.push(result.value);
        } else {
          failedCarriers.push(CARRIER_META[carrier].short);
        }
      }

      if (loadedGroups.length === 0) {
        throw new Error(t().noCarrierIndex);
      }

      this.allRecords = loadedGroups.flat();
      this.searchIndex = buildSearchableIndex(this.allRecords);
      this.cityIndex = buildCityIndex(this.allRecords);
      this.dataLoaded = true;
      this.applyFilters();

      if (failedCarriers.length > 0) {
        this.showToast(t().carriersFailed(failedCarriers.join(', ')), true);
      }

      const searchInput = document.getElementById('search-input') as HTMLInputElement | null;
      if (searchInput && searchInput.value.trim().length >= 2) {
        this.handleSearch(searchInput.value);
      }

      fetch('/exports/manifest.json')
        .then((r) => (r.ok ? r.json() : null))
        .then((m: ExportsManifest | null) => {
          this.manifest = m;
        })
        .catch(() => {});

      overlay?.classList.add('hidden');
    } catch (err) {
      console.error('Failed to bootstrap PaczkoMapa data:', err);
      if (overlay) {
        overlay.textContent = t().loadFailed;
      }
      const statusText = document.getElementById('status-text');
      if (statusText) statusText.textContent = t().noLocalData;
    }
  }

  private scheduleHashSync(view: { lat: number; lon: number; zoom: number }): void {
    clearTimeout(this.hashTimer);
    this.hashTimer = window.setTimeout(() => {
      const next = formatMapHash(view.lat, view.lon, view.zoom);
      if (window.location.hash !== next) {
        window.history.replaceState(null, '', next);
      }
    }, 280);
  }

  private showToast(message: string, isError = false): void {
    const toast = document.getElementById('map-toast');
    if (!toast) return;
    clearTimeout(this.toastTimer);
    toast.textContent = message;
    toast.classList.toggle('is-error', isError);
    toast.classList.remove('hidden');
    announce(message);
    this.toastTimer = window.setTimeout(() => {
      toast.classList.add('hidden');
    }, 3600);
  }

  private handleLocateState(state: LocateState, message?: string): void {
    if (state === 'locating') announce(t().locating);
    if (state === 'found') announce(t().located);
    if (state === 'found' && this.mobileQuery.matches && this.isDrawerOpen()) {
      this.setSidebarOpen(false, { restoreFocus: false });
      this.map.focusMap();
    }
    if (state === 'error' && message) {
      this.showToast(message, true);
    }
  }

  private isDrawerOpen(): boolean {
    return document.getElementById('sidebar')?.classList.contains('open') ?? false;
  }

  private applyDrawerModality(open: boolean): void {
    const sidebar = document.getElementById('sidebar');
    if (!sidebar) return;
    const mobile = this.mobileQuery.matches;
    const modal = mobile && open;

    sidebar.inert = mobile && !open;
    document.getElementById('sidebar-backdrop')?.classList.toggle('hidden', !modal);
    document.getElementById('btn-mobile-search')?.setAttribute('aria-expanded', modal ? 'true' : 'false');
    document.querySelectorAll<HTMLElement>('.map-stage, .skip-link').forEach((el) => {
      el.inert = modal;
    });
    if (modal) {
      sidebar.setAttribute('role', 'dialog');
      sidebar.setAttribute('aria-modal', 'true');
    } else {
      sidebar.removeAttribute('role');
      sidebar.removeAttribute('aria-modal');
    }
  }

  private syncDrawerResponsiveState(): void {
    const sidebar = document.getElementById('sidebar');
    if (!sidebar) return;

    if (!this.mobileQuery.matches) {
      sidebar.classList.remove('open');
      this.lastDrawerOpener = null;
    }
    const hadFocus = sidebar.contains(document.activeElement);
    const isOpen = sidebar.classList.contains('open');
    this.applyDrawerModality(isOpen);
    if (this.mobileQuery.matches && !isOpen && hadFocus) {
      document.getElementById('btn-mobile-search')?.focus();
    }
  }

  private setSidebarOpen(
    open: boolean,
    options: { opener?: HTMLElement | null; restoreFocus?: boolean } = {},
  ): void {
    const sidebar = document.getElementById('sidebar');
    if (!sidebar) return;
    const wasOpen = this.isDrawerOpen();

    if (!open) {
      this.cancelSearchWork();
      this.hideSearchResults();
    } else if (options.opener) {
      this.lastDrawerOpener = options.opener;
    }

    sidebar.classList.toggle('open', open);
    this.applyDrawerModality(open);

    if (open && this.mobileQuery.matches) {
      window.setTimeout(() => document.getElementById('search-input')?.focus(), 60);
    } else if (!open && wasOpen && this.mobileQuery.matches) {
      if (options.restoreFocus !== false) {
        (this.lastDrawerOpener ?? document.getElementById('btn-mobile-search'))?.focus();
      }
      this.lastDrawerOpener = null;
    }

    window.setTimeout(() => this.map.invalidateSize(), 240);
  }

  private updateFilterIndicators(filteredCount: number): void {
    let activeFilterCount = 0;
    if (this.typeFilter !== 'all') activeFilterCount++;
    if (this.only247) activeFilterCount++;
    if (this.onlyOpenNow) activeFilterCount++;
    if (this.activeCarriers.size < CARRIER_ORDER.length) activeFilterCount++;

    const badge = document.getElementById('filter-badge');
    if (badge) {
      badge.textContent = String(activeFilterCount);
      badge.classList.toggle('hidden', activeFilterCount === 0);
    }
    const searchLabel =
      activeFilterCount === 0
        ? t().searchAndFilters
        : `${t().searchAndFilters}, ${t().activeFilters(activeFilterCount)}`;
    const searchBtn = document.getElementById('btn-mobile-search');
    searchBtn?.setAttribute('aria-label', searchLabel);
    searchBtn?.setAttribute('title', searchLabel);

    document.getElementById('btn-reset-filters')?.classList.toggle('hidden', activeFilterCount === 0);

    const drawerCta = document.getElementById('btn-drawer-apply');
    if (drawerCta) {
      drawerCta.textContent = this.dataLoaded
        ? `${t().backToMap} (${t().points(filteredCount)})`
        : t().backToMap;
    }

    document
      .getElementById('empty-filters-pill')
      ?.classList.toggle('hidden', !this.dataLoaded || filteredCount > 0);
  }

  private updateFreshnessBar(): void {
    const statusText = document.getElementById('status-text');
    if (!this.globalMeta || !statusText) return;

    const last = this.globalMeta.last_scan_at;
    statusText.textContent = last
      ? t().lastUpdate(formatRelativeTime(last))
      : t().noScans;
  }

  private renderCarrierList(): void {
    const container = document.getElementById('carrier-list');
    if (!container) return;
    const total = CARRIER_ORDER.reduce((sum, id) => sum + (this.globalMeta?.carriers[id].total_active ?? 0), 0);
    const allRow = `
      <label class="carrier-item">
        <input type="checkbox" id="toggle-all-carriers" />
        <span class="carrier-name">${t().total}<span class="sr-only">${t().totalNote}</span></span>
        <span class="carrier-count"><span aria-hidden="true">${formatInt(total)}</span><span class="sr-only">${t().points(total)}</span></span>
      </label>
    `;
    const allContainer = document.getElementById('carrier-all');
    if (allContainer) allContainer.innerHTML = allRow;
    container.innerHTML = CARRIER_ORDER.map((id) => {
      const meta = CARRIER_META[id];
      const count = this.globalMeta?.carriers[id].total_active ?? 0;
      const checked = this.activeCarriers.has(id);
      return `
        <label class="carrier-item ${checked ? 'active' : ''}">
          <input type="checkbox" data-carrier="${id}" ${checked ? 'checked' : ''} />
          ${renderCarrierBadgeSvg(id)}
          <span class="carrier-name">${escapeHtml(meta.name)}</span>
          <span class="carrier-count"><span aria-hidden="true">${formatInt(count)}</span><span class="sr-only">${t().points(count)}</span></span>
        </label>
      `;
    }).join('');

    container.querySelectorAll<HTMLInputElement>('input[data-carrier]').forEach((input) => {
      input.addEventListener('change', () => {
        const id = input.dataset['carrier'] as CarrierId;
        if (input.checked) this.activeCarriers.add(id);
        else this.activeCarriers.delete(id);
        input.closest('.carrier-item')?.classList.toggle('active', input.checked);
        this.syncAllCarriersToggle();
        this.applyFilters();
      });
    });

    document.getElementById('toggle-all-carriers')?.addEventListener('change', () => {
      const selectAll = this.activeCarriers.size < CARRIER_ORDER.length;
      this.activeCarriers = new Set(selectAll ? CARRIER_ORDER : []);
      this.renderCarrierList();
      document.getElementById('toggle-all-carriers')?.focus();
      this.applyFilters();
    });
    this.syncAllCarriersToggle();
  }

  private syncAllCarriersToggle(): void {
    const input = document.getElementById('toggle-all-carriers') as HTMLInputElement | null;
    if (!input) return;
    const selected = this.activeCarriers.size;
    input.checked = selected === CARRIER_ORDER.length;
    input.indeterminate = selected > 0 && selected < CARRIER_ORDER.length;
    input.closest('.carrier-item')?.classList.toggle('active', selected > 0);
  }

  private isRecordVisibleUnderFilters(rec: PointRecord): boolean {
    if (!this.activeCarriers.has(rec.carrier)) return false;
    if (this.typeFilter !== 'all' && rec.type !== this.typeFilter) return false;
    if (this.only247 && !rec.is247) return false;
    if (this.onlyOpenNow && !this.isOpenNow(rec)) return false;
    return true;
  }

  private isOpenNow(rec: PointRecord): boolean {
    if (rec.is247) return true;
    if (!rec.hours) return false;
    let open = this.openByHours.get(rec.hours);
    if (open === undefined) {
      open = summarizeOpeningHours(rec.hours, false)?.status === 'open';
      this.openByHours.set(rec.hours, open);
    }
    return open;
  }

  private refreshOpenNow(): void {
    if (!this.onlyOpenNow) return;
    const previous = this.openByHours;
    this.openByHours = new Map();
    let changed = false;
    for (const [hours, wasOpen] of previous) {
      const open = summarizeOpeningHours(hours, false)?.status === 'open';
      this.openByHours.set(hours, open);
      if (open !== wasOpen) changed = true;
    }
    if (!changed) return;
    this.lastFilterKey = '';
    this.applyFilters();
  }

  private getFilteredRecords(): PointRecord[] {
    return this.allRecords.filter((r) => this.isRecordVisibleUnderFilters(r));
  }

  private applyFilters(): void {
    const carrierKey = CARRIER_ORDER.filter((id) => this.activeCarriers.has(id)).join(',');
    const filterKey = `${this.allRecords.length}|${carrierKey}|${this.typeFilter}|${this.only247 ? 1 : 0}|${this.onlyOpenNow ? 1 : 0}`;
    if (filterKey === this.lastFilterKey) return;
    this.lastFilterKey = filterKey;

    const filtered = this.getFilteredRecords();
    this.updateFilterIndicators(filtered.length);
    if (this.dataLoaded) {
      announce(
        filtered.length === 0
          ? t().noPointsAnnounce
          : t().filtersMatch(filtered.length),
      );
    }

    if (this.selectedPointRecord && !this.isRecordVisibleUnderFilters(this.selectedPointRecord)) {
      this.closePointCard();
    }

    this.map.setPoints(filtered);
  }

  private setTypeFilter(next: 'all' | 'locker' | 'pudo'): void {
    this.typeFilter = next;
    document.querySelectorAll<HTMLButtonElement>('[data-type]').forEach((btn) => {
      const isActive = btn.dataset['type'] === next;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
  }

  private resetFiltersOnly(): void {
    this.activeCarriers = new Set(CARRIER_ORDER);
    this.setTypeFilter('all');
    this.only247 = false;
    const toggle247 = document.getElementById('toggle-247') as HTMLInputElement | null;
    if (toggle247) toggle247.checked = false;
    this.onlyOpenNow = false;
    const toggleOpen = document.getElementById('toggle-open-now') as HTMLInputElement | null;
    if (toggleOpen) toggleOpen.checked = false;
    this.renderCarrierList();
    this.applyFilters();
  }

  private resetAll(): void {
    this.cancelSearchWork();
    clearTimeout(this.hashTimer);

    const searchInput = document.getElementById('search-input') as HTMLInputElement | null;
    if (searchInput) searchInput.value = '';
    this.updateSearchClearVisibility('');
    this.hideSearchResults();
    this.setSearchStatus('');
    document.getElementById('btn-nominatim')?.classList.add('hidden');
    this.lastRenderedQuery = '';
    this.activeResultIndex = -1;

    this.closePointCard();
    this.setSidebarOpen(false);
    document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach((d) => d.close());

    this.resetFiltersOnly();
    this.map.resetView();
    window.setTimeout(() => {
      clearTimeout(this.hashTimer);
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }, 320);
  }

  private async fetchDetail(rec: PointRecord): Promise<{ detail: ApiParcelPoint | null; failed: boolean }> {
    const bucket = shardBucketForId(rec.id);
    const cacheKey = `${rec.carrier}/${bucket}`;
    let shard = this.shardCache.get(cacheKey);
    if (!shard) {
      try {
        const res = await fetch(`/api/v1/shards/${rec.carrier}/${bucket}.json`);
        if (!res.ok) return { detail: null, failed: true };
        shard = (await res.json()) as Record<string, ApiParcelPoint>;
        this.shardCache.set(cacheKey, shard);
      } catch {
        return { detail: null, failed: true };
      }
    }
    return { detail: shard[rec.external_id] ?? null, failed: false };
  }

  private closePointCard(): void {
    this.activePointRequestId++;
    const card = document.getElementById('point-card');
    const pointId = this.selectedPointRecord?.id ?? null;
    const restoreFocus = Boolean(card && card.contains(document.activeElement));
    const opener = this.cardOpener;
    this.selectedPointRecord = null;
    this.cardOpener = null;
    card?.classList.add('hidden');
    this.map.setSelectedPoint(null);
    if (!restoreFocus) return;
    if (opener?.isConnected && !opener.closest('[inert], .hidden') && opener !== document.body) {
      opener.focus({ preventScroll: true });
      if (document.activeElement === opener) return;
    }
    if (pointId && this.map.focusPoint(pointId)) return;
    this.map.focusMap();
    this.map.syncObscuredMarkers();
  }

  private keepCardPointVisible(rec: PointRecord): void {
    const card = document.getElementById('point-card');
    if (!card || card.classList.contains('hidden')) return;
    if (this.mobileQuery.matches) {
      this.map.ensurePointVisible(rec.lat, rec.lon, [24, card.offsetHeight + 36], [56, 56]);
    } else {
      this.map.ensurePointVisible(rec.lat, rec.lon, [card.offsetWidth + 32, 48], [56, 56]);
    }
  }

  private async openPointCard(rec: PointRecord): Promise<void> {
    this.cancelSearchWork();
    const card = document.getElementById('point-card');
    const body = document.getElementById('point-card-content');
    if (!card || !body) return;

    const requestId = ++this.activePointRequestId;
    const active = document.activeElement as HTMLElement | null;
    if (active && !card.contains(active)) {
      this.cardOpener = active.classList.contains('leaflet-marker-icon') ? null : active;
    }
    this.selectedPointRecord = rec;
    card.scrollTop = 0;
    card.classList.remove('hidden');
    this.map.setSelectedPoint(rec.id);

    const meta = CARRIER_META[rec.carrier];
    const typeName = rec.type === 'locker' ? t().locker : t().pickupPoint;
    const ghostRow = `<div class="point-row" aria-hidden="true"><span class="ghost ghost-line"></span><span class="ghost ghost-line"></span></div>`;
    body.innerHTML = `
      <div class="point-head">
        ${renderCarrierBadgeSvg(rec.carrier)}
        <span class="carrier-label">${escapeHtml(meta.name)}</span>
      </div>
      <h3 id="point-card-title" aria-level="2">${escapeHtml(rec.name)}</h3>
      <div class="point-row"><strong>${t().typeLabel}</strong> ${typeName} <span class="ghost ghost-inline" style="width:130px;height:18px" aria-hidden="true"></span></div>
      <div class="point-row point-code">
        <strong>${t().codeLabel}</strong>
        <span>${escapeHtml(rec.external_id)}</span>
        <span class="ghost" style="width:80px;height:24px;margin-block:-3px" aria-hidden="true"></span>
      </div>
      <span class="sr-only">${t().loadingDetails}</span>
      ${ghostRow}
      ${ghostRow}
      <div class="ghost ghost-box" aria-hidden="true"></div>
      ${ghostRow}
      <div class="point-actions" aria-hidden="true">
        <span class="ghost" style="height:38px"></span>
        <span class="ghost" style="height:34px"></span>
      </div>
      <div class="ghost ghost-box" aria-hidden="true"></div>
    `;
    body.setAttribute('aria-busy', 'true');
    announce(t().loadingDetails);
    document.getElementById('btn-close-card')?.focus({ preventScroll: true });
    this.keepCardPointVisible(rec);
    this.map.syncObscuredMarkers();

    const { detail, failed } = await this.fetchDetail(rec);
    if (requestId !== this.activePointRequestId) return;

    const street = detail
      ? [detail.address.street, detail.address.building].filter(Boolean).join(' ')
      : '';
    const cityLine = detail
      ? [detail.address.postal_code, detail.address.city].filter(Boolean).join(' ')
      : [rec.postal, rec.city].filter(Boolean).join(' ');
    const fullAddr = [street, cityLine].filter(Boolean).join(', ');
    const navUrl = `https://www.google.com/maps/dir/?api=1&destination=${rec.lat},${rec.lon}`;
    const aUrl = `https://maps.apple.com/?ll=${rec.lat},${rec.lon}&q=${encodeURIComponent(rec.name)}`;
    const oUrl = `https://www.openstreetmap.org/?mlat=${rec.lat}&mlon=${rec.lon}#map=18/${rec.lat}/${rec.lon}`;
    const pointName = detail?.name ?? rec.name;

    const partnerNorm = detail?.partner ? normalizeSearchText(detail.partner) : '';
    const showPartner =
      Boolean(partnerNorm) &&
      partnerNorm !== normalizeSearchText(meta.name) &&
      partnerNorm !== normalizeSearchText(meta.short) &&
      !normalizeSearchText(pointName).includes(partnerNorm);

    const hours = summarizeOpeningHours(detail?.opening_hours, Boolean(detail?.is_24_7 || rec.is247));
    let hoursHtml = '';
    if (hours) {
      const alwaysOpen = hours.todaySummary === t().alwaysOpen;
      const summaryText =
        hours.status === 'closed' ? hours.todaySummary.replace(`: ${t().closedDay}`, '') : hours.todaySummary;
      const statusPill =
        hours.status === 'open' && !alwaysOpen
          ? `<span class="hours-pill hours-open">${t().openPill}</span>`
          : hours.status === 'closed'
            ? `<span class="hours-pill hours-closed">${t().closedPill}</span>`
            : '';
      if (hours.lines.length > 0 || hours.notices.length > 0 || hours.fallbackRaw) {
        const scheduleBody =
          hours.lines.length > 0
            ? `<div class="hours-grid">${hours.lines.map((l) => `<div>${escapeHtml(l)}</div>`).join('')}</div>`
            : hours.fallbackRaw
              ? `<div class="hours-raw" lang="pl">${escapeHtml(hours.fallbackRaw)}</div>`
              : '';
        const noticesHtml =
          hours.notices.length > 0
            ? `<div class="hours-notices">${hours.notices.map((n) => `<div lang="pl">${escapeHtml(n)}</div>`).join('')}</div>`
            : '';
        hoursHtml = `
          <details class="hours-details">
            <summary>
              <span class="hours-summary-text">${escapeHtml(summaryText)}</span>
              ${statusPill}
            </summary>
            <div class="hours-body">${scheduleBody}${noticesHtml}</div>
          </details>
        `;
      } else {
        hoursHtml = `<div class="point-row hours-inline"><span>${escapeHtml(summaryText)}</span>${statusPill}</div>`;
      }
    }

    const osmLabels: Record<string, string> = {
      street: t().osmAddress,
      building: t().osmAddress,
      city: t().osmAddress,
      postal_code: t().osmAddress,
      location_description: t().osmDescription,
      opening_hours: t().osmHours,
      wheelchair_accessible: t().osmAccessibility,
    };
    const osmFields = [...new Set((detail?.osm?.fields ?? []).map((f) => osmLabels[f] ?? f))];
    const osmHtml = detail?.osm
      ? `<div class="muted small point-row">${t().osmFilled} <a href="https://www.openstreetmap.org/${escapeHtml(detail.osm.id)}" target="_blank" rel="noopener">OpenStreetMap${newTabNote()}</a>: ${escapeHtml(osmFields.join(', '))}</div>`
      : '';

    body.innerHTML = `
      <div class="point-head">
        ${renderCarrierBadgeSvg(rec.carrier)}
        <span class="carrier-label">${escapeHtml(meta.name)}</span>
      </div>
      <h3 id="point-card-title" aria-level="2">${escapeHtml(pointName)}</h3>
      <div class="point-row"><strong>${t().typeLabel}</strong> ${typeName}${detail?.wheelchair_accessible ? ` <span class="type-badge">${t().wheelchair}</span>` : ''}</div>
      <div class="point-row point-code">
        <strong>${t().codeLabel}</strong>
        <span>${escapeHtml(rec.external_id)}</span>
        <button id="btn-copy-code" class="code-copy-btn" type="button"><span id="copy-code-label">${t().copy}</span><span class="sr-only"> ${t().copyCodeNote(escapeHtml(rec.external_id))}</span>${ICON_COPY}</button>
      </div>
      ${fullAddr ? `<div class="point-row point-address"><strong>${t().addressLabel}</strong> ${escapeHtml(fullAddr)}<button id="btn-copy-address" class="code-copy-btn" type="button"><span id="copy-address-label">${t().copy}</span><span class="sr-only"> ${t().copyAddressNote}</span>${ICON_COPY}</button></div>` : ''}
      ${showPartner ? `<div class="point-row"><strong>${t().partnerLabel}</strong> ${escapeHtml(detail!.partner!)}</div>` : ''}
      ${detail?.location_description ? `<div class="point-row"><strong>${t().locationLabel}</strong> <span lang="pl">${escapeHtml(detail.location_description)}</span></div>` : ''}
      ${hoursHtml}
      ${osmHtml}
      ${failed ? `<div class="muted small point-row">${t().detailsFailed}</div>` : ''}

      <div class="point-actions">
        <a class="btn btn-primary point-nav-btn" href="${navUrl}" target="_blank" rel="noopener">
          ${ICON_NAV}
          <span>${t().navigate}</span>${newTabNote()}
        </a>
        <div class="point-secondary-links">
          <a class="btn btn-sm btn-outline" href="${aUrl}" target="_blank" rel="noopener">Apple Maps${newTabNote()}</a>
          <a class="btn btn-sm btn-outline" href="${oUrl}" target="_blank" rel="noopener">OSM${newTabNote()}</a>
          <button id="btn-copy-coords" class="btn btn-sm btn-ghost" type="button">${t().copyGps}</button>
        </div>
      </div>

      <details class="freshness-details">
        <summary>
          <span>${t().history}</span>
        </summary>
        <div class="freshness-rows">
          <div><span>${t().added}</span> <strong>${escapeHtml(formatDateTime(detail?.created_at ?? null))}</strong></div>
          <div><span>${t().changed}</span> <strong>${escapeHtml(formatDateTime(detail?.updated_at ?? null))}</strong></div>
          <div><span>${t().scanned}</span> <strong>${escapeHtml(formatDateTime(detail?.last_scanned_at ?? null))}</strong></div>
        </div>
      </details>
    `;
    body.removeAttribute('aria-busy');
    if (failed) announce(t().detailsFailed);

    card.scrollTop = 0;
    this.keepCardPointVisible(rec);
    this.map.syncObscuredMarkers();

    body.querySelectorAll('details').forEach((det) => {
      det.addEventListener('toggle', () => {
        window.requestAnimationFrame(() => {
          if (det.open) det.scrollIntoView({ block: 'nearest' });
          this.keepCardPointVisible(rec);
          this.map.syncObscuredMarkers();
        });
      });
    });

    document.getElementById('btn-copy-code')?.addEventListener('click', () => {
      const labelEl = document.getElementById('copy-code-label');
      if (labelEl) copyText(rec.external_id, labelEl, t().copied, t().copy);
    });

    document.getElementById('btn-copy-address')?.addEventListener('click', () => {
      const labelEl = document.getElementById('copy-address-label');
      if (labelEl) copyText(fullAddr, labelEl, t().copied, t().copy);
    });

    document.getElementById('btn-copy-coords')?.addEventListener('click', (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      copyText(`${rec.lat.toFixed(6)}, ${rec.lon.toFixed(6)}`, btn, t().copied, t().copyGps);
    });
  }

  private openStatusModal(): void {
    const dialog = document.getElementById('modal-status') as HTMLDialogElement | null;
    const body = document.getElementById('status-modal-body');
    if (!dialog || !body || !this.globalMeta) return;

    const tableRows = CARRIER_ORDER.map((id) => {
      const m = this.globalMeta!.carriers[id];
      const meta = CARRIER_META[id];
      const statusBadge =
        m.last_status === 'ok'
          ? '<span class="pill-ok">OK</span>'
          : m.last_status === 'error'
            ? `<span class="pill-err">${t().statusError}</span>`
            : `<span class="pill-warn">${t().statusNever}</span>`;
      return `
        <tr>
          <th scope="row" style="${ROW_HEADER_STYLE}"><span class="table-carrier">${renderCarrierBadgeSvg(id)} <strong>${escapeHtml(meta.name)}</strong></span></th>
          <td>${statusBadge}</td>
          <td class="num">${formatInt(m.total_active)}</td>
          <td class="num">${formatInt(m.lockers_active)}</td>
          <td class="num">${formatInt(m.pudo_active)}</td>
          <td>${escapeHtml(formatDateTime(m.last_success_at))}</td>
        </tr>
      `;
    }).join('');

    const mobileCards = CARRIER_ORDER.map((id) => {
      const m = this.globalMeta!.carriers[id];
      const meta = CARRIER_META[id];
      const statusBadge =
        m.last_status === 'ok'
          ? '<span class="pill-ok">OK</span>'
          : m.last_status === 'error'
            ? `<span class="pill-err">${t().statusError}</span>`
            : `<span class="pill-warn">${t().statusNever}</span>`;
      return `
        <div class="status-card">
          <div class="status-card-top">
            <span class="table-carrier">${renderCarrierBadgeSvg(id)} <strong>${escapeHtml(meta.name)}</strong></span>
            ${statusBadge}
          </div>
          <div class="status-card-meta">
            <span><strong>${t().activeCount(m.total_active)}</strong></span>
            <span class="muted">${t().lockers(m.lockers_active)} · ${t().points(m.pudo_active)}</span>
          </div>
          <div class="muted small">${t().scanned} ${escapeHtml(formatDateShort(m.last_success_at))}</div>
        </div>
      `;
    }).join('');

    body.innerHTML = `
      <p class="muted">
        ${t().lastGlobalScan} <strong>${escapeHtml(formatDateTime(this.globalMeta.last_scan_at))}</strong> (${escapeHtml(formatRelativeTime(this.globalMeta.last_scan_at))}).
        ${t().activeTotal} <strong>${formatInt(this.globalMeta.total_active)}</strong>
        (${t().lockers(this.globalMeta.total_lockers_active)}, ${t().points(this.globalMeta.total_pudo_active)}).
      </p>
      <div class="status-cards-mobile">${mobileCards}</div>
      <div class="table-scroll status-table-desktop" tabindex="0" role="region" aria-label="${t().statusTableLabel}">
        <table class="data-table">
          <caption class="sr-only">${t().statusCaption}</caption>
          <thead>
            <tr>
              <th scope="col">${t().carrier}</th>
              <th scope="col">${t().status}</th>
              <th scope="col" class="num">${t().active}</th>
              <th scope="col" class="num">${t().typeLockers}</th>
              <th scope="col" class="num">${t().typePoints}</th>
              <th scope="col">${t().lastSuccess}</th>
            </tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>
      </div>
      <p class="muted small">
        ${t().allegroNote}
      </p>
    `;
    this.showDialog(dialog);
  }

  private openExportsModal(): void {
    const dialog = document.getElementById('modal-exports') as HTMLDialogElement | null;
    const body = document.getElementById('exports-modal-body');
    if (!dialog || !body) return;

    const visibleResult = this.map.getVisiblePointsResult(VIEWPORT_EXPORT_LIMIT);
    const total = visibleResult.total;
    const isEmpty = total === 0;
    const overBulkLimit = total > VIEWPORT_EXPORT_LIMIT;
    const overMyMaps = total > 2000;
    const overVcf = total > 200;

    const disabledAll = isEmpty ? 'disabled' : '';
    const disabledBulk = isEmpty || overBulkLimit ? 'disabled' : '';

    const prebuiltEntries = this.manifest?.carriers ?? [];
    const buildPrebuiltLinks = (entry: ExportsManifest['carriers'][number]): string[] => {
      const links: string[] = [];
      const formatLink = (label: string, file: { path: string; bytes: number }) => {
        const suffix = file.path.endsWith('.zip') ? ' ZIP' : '';
        return `<a href="${escapeHtml(file.path)}" download>${escapeHtml(label)}${suffix} (${formatBytes(file.bytes)})</a>`;
      };
      if (entry.files.gpx_lockers) links.push(formatLink(t().linkGpxLockers, entry.files.gpx_lockers));
      if (entry.files.geojson_osm_lockers) links.push(formatLink('GeoJSON OSM', entry.files.geojson_osm_lockers));
      links.push(formatLink(t().linkCsvAll, entry.files.csv_all));
      return links;
    };
    const buildKmzNote = (entry: ExportsManifest['carriers'][number]): string => {
      const kmzCount = entry.files.google_mymaps_kmz.length;
      if (kmzCount === 0) return '—';
      return `<details class="kmz-details"><summary>${t().kmzSummary(kmzCount)}</summary><ul class="kmz-list">${entry.files.google_mymaps_kmz
        .map((f) => {
          const label = f.filename.split('/').pop() ?? f.filename;
          return `<li><a href="${escapeHtml(f.filename)}" download>${escapeHtml(label)}</a> <span class="muted">(${t().points(f.count)}, ${formatBytes(f.bytes)})</span></li>`;
        })
        .join('')}</ul></details>`;
    };

    const prebuiltRows = prebuiltEntries
      .map((entry) => {
        const meta = CARRIER_META[entry.carrier];
        return `
          <tr>
            <th scope="row" style="${ROW_HEADER_STYLE}"><span class="table-carrier">${renderCarrierBadgeSvg(entry.carrier)} <strong>${escapeHtml(meta.name)}</strong></span></th>
            <td class="num">${formatInt(entry.lockers_count)}</td>
            <td class="export-links-cell">${buildPrebuiltLinks(entry).join(' · ')}</td>
            <td class="small muted">${buildKmzNote(entry)}</td>
          </tr>
        `;
      })
      .join('');

    const prebuiltCards = prebuiltEntries
      .map((entry) => {
        const meta = CARRIER_META[entry.carrier];
        return `
          <div class="status-card">
            <div class="status-card-top">
              <span class="table-carrier">${renderCarrierBadgeSvg(entry.carrier)} <strong>${escapeHtml(meta.name)}</strong></span>
              <span class="muted small">${t().lockers(entry.lockers_count)}</span>
            </div>
            <div class="export-card-links small">${buildPrebuiltLinks(entry).join(' · ')}</div>
            <div class="small muted">${buildKmzNote(entry)}</div>
          </div>
        `;
      })
      .join('');

    let exportNote = t().exportNote;
    if (isEmpty) {
      exportNote = t().exportEmpty;
    } else if (overBulkLimit) {
      exportNote = t().exportOverLimit(total, VIEWPORT_EXPORT_LIMIT);
    } else if (overMyMaps) {
      exportNote += ` ${t().myMapsWarning}`;
    }

    body.innerHTML = `
      <div class="export-card">
        <h3>${t().viewExportHeading(total)}</h3>
        <p class="muted small">${exportNote}</p>
        <div class="export-buttons">
          <button id="exp-kmz" class="btn btn-primary" type="button" ${disabledAll}>
            Google My Maps (.kmz)${overMyMaps && !isEmpty ? ` · ${t().nearest2000}` : ''}
          </button>
          <button id="exp-gpx" class="btn btn-outline" type="button" ${disabledBulk}>OsmAnd / Organic Maps (.gpx)</button>
          <button id="exp-geojson" class="btn btn-outline" type="button" ${disabledBulk}>GeoJSON (.geojson)</button>
          <button id="exp-csv" class="btn btn-outline" type="button" ${disabledBulk}>CSV (.csv)</button>
          <button id="exp-vcf" class="btn btn-outline" type="button" ${disabledAll}>
            ${t().contacts} (.vcf${overVcf && !isEmpty ? ` · ${t().contactsOver}` : `, ${t().contactsMax}`})
          </button>
        </div>
        <div id="export-feedback" class="small muted" role="status" aria-live="polite"></div>
      </div>

      <div class="guide-grid">
        <div>
          <h4>Google My Maps</h4>
          <ol class="small">${t().guideMyMaps(newTabNote())}
          </ol>
        </div>
        <div>
          <h4>OsmAnd / Organic Maps (OSM)</h4>
          <ol class="small">${t().guideOsm}
          </ol>
        </div>
        <div>
          <h4>Apple Maps (iOS / macOS)</h4>
          <p class="small">
            ${t().guideApple}
          </p>
        </div>
      </div>

      ${
        prebuiltRows
          ? `
        <h3>${t().packsHeading}</h3>
        <div class="exports-cards-mobile">${prebuiltCards}</div>
        <div class="table-scroll exports-table-desktop" tabindex="0" role="region" aria-label="${t().packsTableLabel}">
          <table class="data-table">
            <caption class="sr-only">${t().packsCaption}</caption>
            <thead>
              <tr><th scope="col">${t().carrier}</th><th scope="col" class="num">${t().typeLockers}</th><th scope="col">${t().download}</th><th scope="col">Google My Maps</th></tr>
            </thead>
            <tbody>${prebuiltRows}</tbody>
          </table>
        </div>
      `
          : ''
      }
      <p class="small muted">
        ${t().staticApi} <code>/api/v1/meta.json</code>, <code>/api/v1/carriers.json</code>, <code>/data/index/&lt;carrier&gt;.compact.json</code>, <code>/api/v1/shards/&lt;carrier&gt;/&lt;00..3f&gt;.json</code>.
      </p>
    `;

    if (!isEmpty) {
      const fb = document.getElementById('export-feedback');
      document.getElementById('exp-kmz')?.addEventListener('click', () => {
        const r = exportViewportKmz(visibleResult.points);
        if (fb) {
          fb.textContent =
            r.truncated || visibleResult.truncated
              ? t().exportedKmzPartial(r.exported, total)
              : t().downloaded('KMZ', r.exported);
        }
      });
      document.getElementById('exp-gpx')?.addEventListener('click', () => {
        exportViewportGpx(visibleResult.points);
        if (fb) fb.textContent = t().downloaded('GPX', total);
      });
      document.getElementById('exp-geojson')?.addEventListener('click', () => {
        exportViewportGeoJson(visibleResult.points);
        if (fb) fb.textContent = t().downloaded('GeoJSON', total);
      });
      document.getElementById('exp-csv')?.addEventListener('click', () => {
        exportViewportCsv(visibleResult.points);
        if (fb) fb.textContent = t().downloaded('CSV', total);
      });
      document.getElementById('exp-vcf')?.addEventListener('click', () => {
        const r = exportViewportVcf(visibleResult.points);
        if (fb) {
          fb.textContent =
            r.truncated || visibleResult.truncated
              ? t().exportedVcfPartial(r.exported, total)
              : t().downloaded('vCard', r.exported);
        }
      });
    }

    this.showDialog(dialog);
  }

  private showDialog(dialog: HTMLDialogElement): void {
    if (dialog.open) return;
    const trigger = dialog.id === 'modal-status' ? 'btn-status' : 'btn-exports';
    this.dialogOpener = document.getElementById(trigger);
    dialog.showModal();
  }

  private updateSearchClearVisibility(value: string): void {
    document.getElementById('btn-search-clear')?.classList.toggle('hidden', value.length === 0);
  }

  private setSearchStatus(message: string, isError = false): void {
    const el = document.getElementById('search-status');
    if (!el) return;
    if (!message) {
      el.textContent = '';
      el.classList.add('hidden');
      el.classList.remove('is-error');
      return;
    }
    el.textContent = message;
    el.classList.toggle('is-error', isError);
    el.classList.remove('hidden');
    announce(message);
  }

  private hideSearchResults(): void {
    const resultsEl = document.getElementById('search-results');
    const input = document.getElementById('search-input');
    resultsEl?.classList.add('hidden');
    input?.setAttribute('aria-expanded', 'false');
    input?.removeAttribute('aria-activedescendant');
    this.activeResultIndex = -1;
  }

  private cancelSearchWork(): void {
    clearTimeout(this.searchTimer);
    if (this.geocodeAbort) {
      this.geocodeAbort.abort();
      this.geocodeAbort = null;
    }
  }

  private closeDrawerToMap(): void {
    if (!this.mobileQuery.matches || !this.isDrawerOpen()) return;
    this.setSidebarOpen(false, { restoreFocus: false });
    this.map.focusMap();
  }

  private selectCityFromSearch(city: CityIndexEntry): void {
    this.cancelSearchWork();
    this.hideSearchResults();
    this.setSearchStatus('');
    this.map.fitBBox(city.bbox, 14);
    announce(t().mapShows(city.city));
    this.closeDrawerToMap();
  }

  private selectPointFromSearch(rec: PointRecord): void {
    this.cancelSearchWork();
    const restoredReasons: string[] = [];
    if (!this.activeCarriers.has(rec.carrier)) {
      this.activeCarriers.add(rec.carrier);
      this.renderCarrierList();
      restoredReasons.push(CARRIER_META[rec.carrier].short);
    }
    if (this.typeFilter !== 'all' && this.typeFilter !== rec.type) {
      this.setTypeFilter('all');
      restoredReasons.push(t().restoredType);
    }
    if (this.only247 && !rec.is247) {
      this.only247 = false;
      const toggle = document.getElementById('toggle-247') as HTMLInputElement | null;
      if (toggle) toggle.checked = false;
      restoredReasons.push('24/7');
    }
    if (this.onlyOpenNow && !this.isOpenNow(rec)) {
      this.onlyOpenNow = false;
      const toggle = document.getElementById('toggle-open-now') as HTMLInputElement | null;
      if (toggle) toggle.checked = false;
      restoredReasons.push(t().restoredOpenNow);
    }
    if (restoredReasons.length > 0) {
      this.applyFilters();
      this.showToast(t().filtersAdjusted(restoredReasons.join(', ')));
    }

    this.hideSearchResults();
    this.setSearchStatus('');
    this.map.flyToPoint(rec.lat, rec.lon, 17);
    this.closeDrawerToMap();
    void this.openPointCard(rec);
  }

  private renderSearchOptions(
    query: string,
    cities: CityIndexEntry[],
    hits: PointRecord[],
  ): void {
    const resultsEl = document.getElementById('search-results');
    const input = document.getElementById('search-input');
    if (!resultsEl || !input) return;

    this.lastRenderedQuery = query;
    this.activeResultIndex = -1;

    const parts: string[] = [];
    let optIdx = 0;

    for (const c of cities) {
      parts.push(`
        <button type="button" id="search-opt-${optIdx}" class="search-hit search-hit-city" role="option" aria-selected="false" tabindex="-1" data-city-idx="${optIdx}">
          <span class="city-pin-badge">${ICON_CITY}</span>
          <span class="hit-main">
            <strong>${escapeHtml(c.city)}</strong>
            <span class="muted small">${t().showInCity(c.count)}</span>
          </span>
        </button>
      `);
      optIdx++;
    }

    for (let i = 0; i < hits.length; i++) {
      const r = hits[i]!;
      const sub = [r.external_id, r.postal, r.city].filter(Boolean).join(' · ');
      const inactiveNote = !this.activeCarriers.has(r.carrier) ? ` · ${t().hiddenByFilter}` : '';
      parts.push(`
        <button type="button" id="search-opt-${optIdx}" class="search-hit" role="option" aria-selected="false" tabindex="-1" data-hit="${i}">
          ${renderCarrierBadgeSvg(r.carrier)}
          <span class="hit-main">
            <span class="sr-only">${escapeHtml(CARRIER_META[r.carrier].short)}</span>
            <strong>${escapeHtml(r.name)}</strong>
            <span class="muted small">${escapeHtml(sub + inactiveNote)}</span>
          </span>
        </button>
      `);
      optIdx++;
    }

    if (parts.length === 0) {
      if (query.length >= 3) {
        parts.push(`
          <button type="button" id="search-opt-0" class="search-hit search-hit-address" role="option" aria-selected="false" tabindex="-1" data-geocode-trigger="1">
            <span class="address-pin-badge">${ICON_PIN}</span>
            <span class="hit-main">
              <strong>${t().searchAddress(escapeHtml(query))}</strong>
              <span class="muted small">${t().noSuchName}</span>
            </span>
          </button>
        `);
      } else {
        resultsEl.innerHTML = '';
        this.hideSearchResults();
        this.setSearchStatus(t().noMatches);
        return;
      }
    }

    resultsEl.innerHTML = parts.join('');
    resultsEl.classList.remove('hidden');
    input.setAttribute('aria-expanded', 'true');
    input.removeAttribute('aria-activedescendant');
    const count = cities.length + hits.length;
    announce(
      count === 0
        ? t().noNameAnnounce
        : t().results(count),
    );

    resultsEl.querySelectorAll<HTMLButtonElement>('[data-city-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const city = cities[Number(btn.dataset['cityIdx'])];
        if (city) this.selectCityFromSearch(city);
      });
    });

    resultsEl.querySelectorAll<HTMLButtonElement>('[data-hit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rec = hits[Number(btn.dataset['hit'])];
        if (rec) this.selectPointFromSearch(rec);
      });
    });

    resultsEl.querySelector<HTMLButtonElement>('[data-geocode-trigger]')?.addEventListener('click', () => {
      void this.geocodeAddress(query, { closeDrawerOnSuccess: true });
    });
  }

  private renderGeocodedResult(place: GeocodedPlace): void {
    const resultsEl = document.getElementById('search-results');
    const input = document.getElementById('search-input');
    if (!resultsEl || !input) return;

    this.activeResultIndex = -1;
    resultsEl.innerHTML = `
      <button type="button" id="search-opt-0" class="search-hit search-hit-address" role="option" aria-selected="false" tabindex="-1" data-address-hit="0">
        <span class="address-pin-badge">${ICON_PIN}</span>
        <span class="hit-main">
          <strong>${escapeHtml(place.displayName)}</strong>
          <span class="muted small">${t().addressZoomed}</span>
        </span>
      </button>
    `;
    resultsEl.classList.remove('hidden');
    input.setAttribute('aria-expanded', 'true');
    input.removeAttribute('aria-activedescendant');
    announce(t().addressFound(place.displayName));
    resultsEl.querySelector<HTMLButtonElement>('[data-address-hit]')?.addEventListener('click', () => {
      this.map.showSearchLocation(place);
      this.hideSearchResults();
      this.closeDrawerToMap();
    });
  }

  private handleSearch(query: string): void {
    const nomBtn = document.getElementById('btn-nominatim') as HTMLButtonElement | null;
    if (!nomBtn) return;

    if (this.geocodeAbort) {
      this.geocodeAbort.abort();
      this.geocodeAbort = null;
    }
    this.setSearchStatus('');

    const trimmed = query.trim();
    if (trimmed.length < 2) {
      this.lastRenderedQuery = '';
      this.hideSearchResults();
      nomBtn.classList.add('hidden');
      return;
    }

    if (!this.dataLoaded) {
      this.setSearchStatus(t().loadingIndex);
      nomBtn.classList.add('hidden');
      return;
    }

    const cities = searchCities(this.cityIndex, trimmed, 3);
    const hits = searchPoints(this.searchIndex, trimmed, this.activeCarriers, 12);
    this.renderSearchOptions(trimmed, cities, hits);

    if (cities.length > 0 || hits.length > 0) {
      nomBtn.textContent = t().searchAddress(trimmed);
      nomBtn.classList.remove('hidden');
      nomBtn.onclick = () => void this.geocodeAddress(trimmed, { closeDrawerOnSuccess: true });
    } else {
      nomBtn.classList.add('hidden');
    }
  }

  private async geocodeAddress(
    query: string,
    options: { closeDrawerOnSuccess: boolean; fallbackPoint?: PointRecord },
  ): Promise<void> {
    const trimmed = query.trim();
    const cacheKey = trimmed.toLowerCase();
    if (trimmed.length < 3) {
      this.setSearchStatus(t().minChars);
      return;
    }

    if (this.geocodeAbort) {
      this.geocodeAbort.abort();
      this.geocodeAbort = null;
    }

    const nomBtn = document.getElementById('btn-nominatim') as HTMLButtonElement | null;

    if (this.geocodeCache.has(cacheKey)) {
      const cached = this.geocodeCache.get(cacheKey) ?? null;
      if (cached) {
        this.map.showSearchLocation(cached);
        this.renderGeocodedResult(cached);
        this.setSearchStatus('');
        nomBtn?.classList.add('hidden');
        if (options.closeDrawerOnSuccess) this.closeDrawerToMap();
      } else {
        this.setSearchStatus(t().addressNotFound(trimmed), true);
      }
      return;
    }

    const waitMs = NOMINATIM_MIN_INTERVAL_MS - (Date.now() - this.lastNominatimRequestAt);
    if (waitMs > 0) {
      this.setSearchStatus(t().waitBeforeSearch);
      return;
    }

    const controller = new AbortController();
    this.geocodeAbort = controller;
    const timeoutId = window.setTimeout(() => controller.abort('timeout'), NOMINATIM_TIMEOUT_MS);
    this.lastNominatimRequestAt = Date.now();
    this.setSearchStatus(t().searchingAddress(trimmed));

    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=pl&accept-language=${getLang()}&q=${encodeURIComponent(trimmed)}`;
      const res = await fetch(url, { signal: controller.signal });
      if (res.status === 429) {
        this.setSearchStatus(t().geocodeRateLimit, true);
        return;
      }
      if (!res.ok) {
        this.setSearchStatus(t().geocodeError, true);
        return;
      }
      const json: unknown = await res.json();
      if (controller.signal.aborted) return;

      if (!Array.isArray(json)) {
        this.setSearchStatus(t().geocodeBadResponse, true);
        return;
      }

      const place = parseNominatimResult(json);
      this.geocodeCache.set(cacheKey, place);

      if (place) {
        this.map.showSearchLocation(place);
        this.renderGeocodedResult(place);
        this.setSearchStatus('');
        nomBtn?.classList.add('hidden');
        if (options.closeDrawerOnSuccess) this.closeDrawerToMap();
      } else if (options.fallbackPoint) {
        this.selectPointFromSearch(options.fallbackPoint);
      } else {
        this.setSearchStatus(t().addressNotFound(trimmed), true);
      }
    } catch (err) {
      if (controller.signal.reason === 'timeout') {
        this.setSearchStatus(t().geocodeTimeout, true);
        return;
      }
      if (err instanceof DOMException && err.name === 'AbortError') return;
      this.setSearchStatus(t().geocodeOffline, true);
    } finally {
      clearTimeout(timeoutId);
      if (this.geocodeAbort === controller) {
        this.geocodeAbort = null;
      }
    }
  }

  private moveSearchSelection(delta: 1 | -1): void {
    const resultsEl = document.getElementById('search-results');
    const input = document.getElementById('search-input');
    if (!resultsEl || resultsEl.classList.contains('hidden') || !input) return;

    const items = Array.from(resultsEl.querySelectorAll<HTMLButtonElement>('.search-hit'));
    if (items.length === 0) return;

    if (this.activeResultIndex < 0) {
      this.activeResultIndex = delta > 0 ? 0 : items.length - 1;
    } else {
      this.activeResultIndex = (this.activeResultIndex + delta + items.length) % items.length;
    }

    items.forEach((item, idx) => {
      const selected = idx === this.activeResultIndex;
      item.classList.toggle('is-active', selected);
      item.setAttribute('aria-selected', selected ? 'true' : 'false');
    });
    const active = items[this.activeResultIndex];
    if (active) {
      input.setAttribute('aria-activedescendant', active.id);
      active.scrollIntoView({ block: 'nearest' });
    }
  }

  private bindEvents(): void {
    document.getElementById('btn-brand-reset')?.addEventListener('click', () => this.resetAll());
    document.getElementById('btn-status')?.addEventListener('click', () => this.openStatusModal());
    document.getElementById('btn-exports')?.addEventListener('click', () => this.openExportsModal());
    document.getElementById('btn-close-card')?.addEventListener('click', () => this.closePointCard());
    document.getElementById('btn-reset-filters')?.addEventListener('click', () => this.resetFiltersOnly());
    document.getElementById('btn-empty-reset')?.addEventListener('click', () => this.resetFiltersOnly());
    document.getElementById('btn-drawer-apply')?.addEventListener('click', () => this.setSidebarOpen(false));

    document.getElementById('skip-search')?.addEventListener('click', (e) => {
      e.preventDefault();
      if (this.mobileQuery.matches) {
        this.setSidebarOpen(true, { opener: document.getElementById('btn-mobile-search') });
      } else {
        document.getElementById('search-input')?.focus();
      }
    });
    document.getElementById('skip-map')?.addEventListener('click', (e) => {
      e.preventDefault();
      this.map.focusMap();
    });

    document.getElementById('btn-mobile-search')?.addEventListener('click', (e) => {
      this.setSidebarOpen(true, { opener: e.currentTarget as HTMLElement });
    });
    document.getElementById('btn-lang')?.addEventListener('click', () => {
      if (storeLang(getLang() === 'pl' ? 'en' : 'pl')) window.location.reload();
    });
    document.getElementById('sidebar-backdrop')?.addEventListener('click', () => {
      this.setSidebarOpen(false);
    });

    this.mobileQuery.addEventListener('change', () => this.syncDrawerResponsiveState());

    document.querySelectorAll<HTMLButtonElement>('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset['closeModal'];
        const dialog = id ? (document.getElementById(id) as HTMLDialogElement | null) : null;
        dialog?.close();
      });
    });
    document.querySelectorAll<HTMLDialogElement>('dialog.modal-dialog').forEach((dialog) => {
      dialog.addEventListener('close', () => {
        this.dialogOpener?.focus();
        this.dialogOpener = null;
      });
      dialog.addEventListener('click', (e) => {
        if (e.target === dialog) dialog.close();
      });
    });

    const searchInput = document.getElementById('search-input') as HTMLInputElement | null;
    searchInput?.addEventListener('input', () => {
      const value = searchInput.value;
      this.updateSearchClearVisibility(value);
      this.activeResultIndex = -1;
      searchInput.removeAttribute('aria-activedescendant');
      this.cancelSearchWork();
      this.searchTimer = window.setTimeout(() => this.handleSearch(value), 160);
    });

    document.getElementById('search-section')?.addEventListener('focusout', (e) => {
      const next = e.relatedTarget as Node | null;
      if (next && !(e.currentTarget as HTMLElement).contains(next)) this.hideSearchResults();
    });

    searchInput?.addEventListener('keydown', (e) => {
      const listHidden = document.getElementById('search-results')?.classList.contains('hidden') ?? true;
      if (e.key === 'Escape' && !listHidden) {
        e.preventDefault();
        e.stopPropagation();
        this.cancelSearchWork();
        this.hideSearchResults();
        return;
      }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && listHidden) {
        e.preventDefault();
        this.handleSearch(searchInput.value);
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        this.moveSearchSelection(1);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        this.moveSearchSelection(-1);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        clearTimeout(this.searchTimer);
        const trimmed = searchInput.value.trim();
        if (trimmed.length < 2) return;

        const resultsEl = document.getElementById('search-results');
        const resultsVisible = Boolean(resultsEl && !resultsEl.classList.contains('hidden'));
        if (trimmed !== this.lastRenderedQuery || !resultsVisible) {
          this.handleSearch(trimmed);
        }

        const items = Array.from(resultsEl?.querySelectorAll<HTMLButtonElement>('.search-hit') ?? []);
        const activeBtn = this.activeResultIndex >= 0 ? items[this.activeResultIndex] : undefined;

        const cities = searchCities(this.cityIndex, trimmed, 3);
        const hits = searchPoints(this.searchIndex, trimmed, this.activeCarriers, 12);
        const normTrimmed = normalizeSearchText(trimmed);
        const exactCityHit = cities.find((c) => c.cityNorm === normTrimmed);
        const exactIdHit = hits.find((h) => normalizeSearchText(h.external_id) === normTrimmed);
        const exactNameHit = hits.find((h) => normalizeSearchText(h.name) === normTrimmed);

        const action = resolveEnterAction({
          trimmed,
          hasActiveVisibleOption: Boolean(activeBtn && resultsVisible),
          exactCityHit,
          exactIdHit,
          exactNameHit,
          topPointHit: hits[0],
        });

        switch (action.type) {
          case 'click-active':
            activeBtn?.click();
            break;
          case 'select-city':
            this.selectCityFromSearch(action.city);
            break;
          case 'select-point':
            this.selectPointFromSearch(action.point);
            break;
          case 'geocode':
            void this.geocodeAddress(trimmed, {
              closeDrawerOnSuccess: true,
              fallbackPoint: hits[0],
            });
            break;
          case 'noop':
            break;
        }
      }
    });

    document.getElementById('btn-search-clear')?.addEventListener('click', () => {
      this.cancelSearchWork();
      if (searchInput) {
        searchInput.value = '';
        searchInput.focus();
      }
      this.lastRenderedQuery = '';
      this.updateSearchClearVisibility('');
      this.hideSearchResults();
      this.setSearchStatus('');
      document.getElementById('btn-nominatim')?.classList.add('hidden');
      this.map.clearSearchLocation();
    });

    document.querySelectorAll<HTMLButtonElement>('[data-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = (btn.dataset['type'] as 'all' | 'locker' | 'pudo') ?? 'all';
        this.setTypeFilter(next);
        this.applyFilters();
      });
    });

    document.getElementById('toggle-open-now')?.addEventListener('change', (e) => {
      this.onlyOpenNow = (e.target as HTMLInputElement).checked;
      this.openByHours.clear();
      this.applyFilters();
    });
    window.setInterval(() => this.refreshOpenNow(), 60_000);

    document.getElementById('toggle-247')?.addEventListener('change', (e) => {
      this.only247 = (e.target as HTMLInputElement).checked;
      this.applyFilters();
    });


    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('dialog[open]')) return;
      if (this.mobileQuery.matches && this.isDrawerOpen()) {
        this.setSidebarOpen(false);
        return;
      }
      const pointCard = document.getElementById('point-card');
      if (pointCard && !pointCard.classList.contains('hidden')) {
        this.closePointCard();
        return;
      }
      const searchResults = document.getElementById('search-results');
      if (searchResults && !searchResults.classList.contains('hidden')) {
        this.cancelSearchWork();
        this.hideSearchResults();
      }
    });

    window.addEventListener('hashchange', () => {
      const parsed = parseMapHash(window.location.hash);
      if (parsed) {
        this.map.setViewImmediate(parsed.lat, parsed.lon, parsed.zoom);
      }
    });
  }
}

setLang(loadLang());
applyStaticTranslations(document);
new PaczkoMapaApp();
