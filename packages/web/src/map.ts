import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import Supercluster from 'supercluster';
import {
  CARRIER_BIT,
  CLUSTER_CONFIG,
  clusterVisualSpec,
  singleCarrierFromMask,
  spreadColocatedPoints,
} from './clustering';
import { getLocale, t } from './i18n';
import { escapeHtml } from './format';
import { CARRIER_PIN_THEME, ICON_LOCATE, renderClusterSvg, renderPointPinSvg, renderSearchPinSvg } from './icons';
import type { GeocodedPlace } from './search';
import { CARRIER_META, type CarrierId, type PointRecord } from './types';

interface PointProps {
  recordIndex: number;
  carrier: CarrierId;
  type: 'locker' | 'pudo';
}

interface ClusterAccumProps {
  carrierMask: number;
}

export type LocateState = 'idle' | 'locating' | 'found' | 'error';

export interface VisiblePointsResult {
  points: PointRecord[];
  total: number;
  truncated: boolean;
}

export interface MapControllerOptions {
  containerId: string;
  onSelectPoint: (record: PointRecord) => void;
  onMapClick?: () => void;
  onMoveEnd?: (view: { lat: number; lon: number; zoom: number }) => void;
  onLocateStateChange?: (state: LocateState, message?: string) => void;
}

export const POLAND_BOUNDS: L.LatLngBoundsExpression = [
  [49.0, 14.1],
  [54.85, 24.15],
];

const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

function shouldAnimate(): boolean {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

class LocateControl extends L.Control {
  private btn: HTMLButtonElement | null = null;
  private onTrigger: () => void;

  constructor(onTrigger: () => void) {
    super({ position: 'topleft' });
    this.onTrigger = onTrigger;
  }

  public override onAdd(): HTMLElement {
    const container = L.DomUtil.create('div', 'leaflet-bar leaflet-control leaflet-control-locate');
    const btn = L.DomUtil.create('button', 'leaflet-locate-btn', container) as HTMLButtonElement;
    btn.type = 'button';
    btn.title = t().myLocation;
    btn.setAttribute('aria-label', t().myLocation);
    btn.innerHTML = ICON_LOCATE;
    L.DomEvent.disableClickPropagation(container);
    L.DomEvent.disableScrollPropagation(container);
    L.DomEvent.on(btn, 'click', (e) => {
      L.DomEvent.preventDefault(e);
      this.onTrigger();
    });
    this.btn = btn;
    return container;
  }

  public setState(state: LocateState): void {
    if (!this.btn) return;
    this.btn.classList.toggle('is-locating', state === 'locating');
    this.btn.classList.toggle('is-active', state === 'found');
  }
}

export class ParcelMapController {
  private map: L.Map;
  private markerLayer = L.layerGroup();
  private userLocationLayer = L.layerGroup();
  private searchPinLayer = L.layerGroup();
  private locateControl: LocateControl;
  private pinIconCache = new Map<string, L.DivIcon>();
  private searchPinIcon: L.DivIcon;
  private clusterIndex = new Supercluster<PointProps, ClusterAccumProps>({
    extent: CLUSTER_CONFIG.extent,
    radius: CLUSTER_CONFIG.radius,
    maxZoom: CLUSTER_CONFIG.maxZoom,
    minPoints: CLUSTER_CONFIG.minPoints,
    map: (props) => ({ carrierMask: CARRIER_BIT[props.carrier] }),
    reduce: (acc, props) => {
      acc.carrierMask |= props.carrierMask;
    },
  });
  private currentRecords: PointRecord[] = [];
  private selectedPointId: string | null = null;
  private onSelectPoint: (record: PointRecord) => void;
  private onMapClick?: () => void;
  private onMoveEnd?: (view: { lat: number; lon: number; zoom: number }) => void;
  private onLocateStateChange?: (state: LocateState, message?: string) => void;

  constructor(options: MapControllerOptions) {
    this.onSelectPoint = options.onSelectPoint;
    this.onMapClick = options.onMapClick;
    this.onMoveEnd = options.onMoveEnd;
    this.onLocateStateChange = options.onLocateStateChange;

    this.searchPinIcon = L.divIcon({
      html: renderSearchPinSvg(),
      className: 'pm-div-icon pm-search-icon',
      iconSize: [30, 38],
      iconAnchor: [15, 37],
      tooltipAnchor: [0, -34],
    });

    this.map = L.map(options.containerId, {
      minZoom: 5,
      maxZoom: 19,
      zoomSnap: 0.5,
      zoomDelta: 1,
      preferCanvas: true,
      zoomControl: false,
    });
    L.control.zoom({ zoomInTitle: t().zoomIn, zoomOutTitle: t().zoomOut }).addTo(this.map);

    this.map.fitBounds(POLAND_BOUNDS, { padding: [8, 8], animate: false });

    L.tileLayer(OSM_TILE_URL, {
      attribution: OSM_ATTRIBUTION,
      maxZoom: 19,
    }).addTo(this.map);

    this.locateControl = new LocateControl(() => this.locateUser());
    this.locateControl.addTo(this.map);

    this.userLocationLayer.addTo(this.map);
    this.markerLayer.addTo(this.map);
    this.searchPinLayer.addTo(this.map);

    this.map.on('moveend', () => {
      this.renderViewport();
      const center = this.map.getCenter();
      this.onMoveEnd?.({
        lat: center.lat,
        lon: center.lng,
        zoom: this.map.getZoom(),
      });
    });

    this.map.on('dragstart', () => {
      this.locateControl.setState('idle');
      this.onLocateStateChange?.('idle');
    });

    this.map.on('click', () => {
      this.onMapClick?.();
    });

    this.map.on('locationfound', (e: L.LocationEvent) => {
      this.locateControl.setState('found');
      this.userLocationLayer.clearLayers();
      const radius = Math.min(e.accuracy, 5000);
      L.circle(e.latlng, {
        radius,
        color: '#A8431A',
        weight: 1.5,
        fillColor: '#A8431A',
        fillOpacity: 0.14,
        interactive: false,
      }).addTo(this.userLocationLayer);
      L.marker(e.latlng, {
        icon: L.divIcon({
          html: '<div class="user-location-dot"></div>',
          className: 'pm-div-icon',
          iconSize: [18, 18],
          iconAnchor: [9, 9],
        }),
        interactive: false,
        keyboard: false,
      }).addTo(this.userLocationLayer);
      this.onLocateStateChange?.('found');
    });

    this.map.on('locationerror', (e: L.ErrorEvent) => {
      this.locateControl.setState('error');
      const message =
        e.code === 1
          ? t().locationDenied
          : t().locationFailed;
      this.onLocateStateChange?.('error', message);
    });
  }

  public setPoints(records: PointRecord[]): void {
    this.currentRecords = records;
    const features: Supercluster.PointFeature<PointProps>[] = records.map((rec, idx) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [rec.lon, rec.lat] },
      properties: {
        recordIndex: idx,
        carrier: rec.carrier,
        type: rec.type,
      },
    }));
    this.clusterIndex.load(features);
    this.renderViewport();
  }

  public setSelectedPoint(id: string | null): void {
    if (this.selectedPointId === id) return;
    this.selectedPointId = id;
    this.renderViewport();
  }

  public getVisiblePointsResult(limit = 50_000): VisiblePointsResult {
    const b = this.map.getBounds();
    const minLon = b.getWest();
    const maxLon = b.getEast();
    const minLat = b.getSouth();
    const maxLat = b.getNorth();
    const inView: PointRecord[] = [];
    for (const r of this.currentRecords) {
      if (r.lat >= minLat && r.lat <= maxLat && r.lon >= minLon && r.lon <= maxLon) {
        inView.push(r);
      }
    }
    const total = inView.length;
    if (total <= limit) {
      return { points: inView, total, truncated: false };
    }
    // Keep the points nearest the current map center instead of arbitrary carrier order.
    const center = this.map.getCenter();
    const cLat = center.lat;
    const cLon = center.lng;
    const cosLat = Math.max(0.2, Math.cos((cLat * Math.PI) / 180));
    inView.sort((a, bPt) => {
      const da = (a.lat - cLat) ** 2 + ((a.lon - cLon) * cosLat) ** 2;
      const db = (bPt.lat - cLat) ** 2 + ((bPt.lon - cLon) * cosLat) ** 2;
      return da - db;
    });
    return { points: inView.slice(0, limit), total, truncated: true };
  }

  public getViewState(): { lat: number; lon: number; zoom: number } {
    const center = this.map.getCenter();
    return { lat: center.lat, lon: center.lng, zoom: this.map.getZoom() };
  }

  public setViewImmediate(lat: number, lon: number, zoom: number): void {
    this.map.setView([lat, lon], zoom, { animate: false });
  }

  public flyToPoint(lat: number, lon: number, zoom = 17): void {
    this.map.setView([lat, lon], zoom, { animate: shouldAnimate() });
  }

  public ensurePointVisible(
    lat: number,
    lon: number,
    paddingBottomRight: [number, number],
    paddingTopLeft: [number, number] = [56, 60],
  ): void {
    this.map.panInside([lat, lon], {
      paddingTopLeft,
      paddingBottomRight,
      animate: shouldAnimate(),
    });
  }

  public fitBBox(bbox: [[number, number], [number, number]], maxZoom = 15): void {
    this.map.fitBounds(bbox, {
      padding: [36, 36],
      maxZoom,
      animate: shouldAnimate(),
    });
  }

  public syncObscuredMarkers(): void {
    window.requestAnimationFrame(() => {
      const card = document.getElementById('point-card');
      const cover = card && !card.classList.contains('hidden') ? card.getBoundingClientRect() : null;
      this.map
        .getContainer()
        .querySelectorAll<HTMLElement>('.leaflet-marker-icon[data-pm-point-id], .leaflet-control-attribution a')
        .forEach((el) => {
          const r = el.getBoundingClientRect();
          const covered =
            cover !== null &&
            r.left >= cover.left &&
            r.right <= cover.right &&
            r.top >= cover.top &&
            r.bottom <= cover.bottom;
          el.tabIndex = covered ? -1 : 0;
        });
    });
  }

  public showSearchLocation(place: GeocodedPlace): void {
    this.searchPinLayer.clearLayers();
    const marker = L.marker([place.lat, place.lon], {
      icon: this.searchPinIcon,
      keyboard: false,
      interactive: false,
      zIndexOffset: 900,
    });
    const shortLabel = place.displayName.split(',').slice(0, 2).join(', ');
    marker.bindTooltip(escapeHtml(shortLabel), {
      direction: 'top',
      className: 'search-pin-tooltip',
      permanent: true,
      offset: [0, -2],
    });
    marker.addTo(this.searchPinLayer);
    const pinEl = marker.getElement();
    pinEl?.setAttribute('role', 'img');
    pinEl?.setAttribute('aria-label', t().searchedAddress(shortLabel));

    if (place.bbox) {
      this.map.fitBounds(place.bbox, {
        maxZoom: 17,
        padding: [40, 40],
        animate: shouldAnimate(),
      });
    } else {
      this.map.setView([place.lat, place.lon], 17, { animate: shouldAnimate() });
    }
  }

  public clearSearchLocation(): void {
    this.searchPinLayer.clearLayers();
  }

  public resetView(): void {
    this.selectedPointId = null;
    this.searchPinLayer.clearLayers();
    this.userLocationLayer.clearLayers();
    this.locateControl.setState('idle');
    this.onLocateStateChange?.('idle');
    this.map.stopLocate();
    this.map.stop();
    this.map.fitBounds(POLAND_BOUNDS, { padding: [8, 8], animate: shouldAnimate() });
    this.renderViewport();
  }

  public locateUser(): void {
    this.locateControl.setState('locating');
    this.onLocateStateChange?.('locating');
    this.map.locate({
      setView: true,
      maxZoom: 15,
      enableHighAccuracy: false,
      timeout: 10_000,
    });
  }

  public focusPoint(id: string): boolean {
    const markers = this.map.getContainer().querySelectorAll<HTMLElement>('[data-pm-point-id]');
    const el = Array.from(markers).find((node) => node.dataset['pmPointId'] === id);
    el?.focus({ preventScroll: true });
    return Boolean(el);
  }

  public focusMap(): void {
    this.map.getContainer().focus({ preventScroll: true });
  }

  public invalidateSize(): void {
    this.map.invalidateSize();
  }

  private getPointIcon(carrier: CarrierId, type: 'locker' | 'pudo', selected: boolean): L.DivIcon {
    const key = `${carrier}:${type}:${selected ? 1 : 0}`;
    const cached = this.pinIconCache.get(key);
    if (cached) return cached;
    const isLocker = type === 'locker';
    const icon = L.divIcon({
      html: renderPointPinSvg(carrier, type, selected),
      className: 'pm-div-icon',
      iconSize: isLocker ? [32, 38] : [30, 36],
      iconAnchor: isLocker ? [16, 37] : [15, 35],
    });
    this.pinIconCache.set(key, icon);
    return icon;
  }

  private bindMarkerActivateKey(marker: L.Marker, handler: () => void): void {
    const el = marker.getElement();
    if (!el) return;
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        handler();
      }
    });
  }

  private renderViewport(): void {
    const prevFocus = document.activeElement as HTMLElement | null;
    const focusedPointId = prevFocus?.dataset?.['pmPointId'] ?? null;

    const hadMarkerFocus = Boolean(
      prevFocus?.classList.contains('leaflet-marker-icon') && this.map.getContainer().contains(prevFocus),
    );
    let elementToRefocus: HTMLElement | null = null;

    this.markerLayer.clearLayers();
    if (this.currentRecords.length === 0) {
      if (hadMarkerFocus) this.focusMap();
      return;
    }

    const padded = this.map.getBounds().pad(0.15);
    const rawZoom = this.map.getZoom();
    const zoom =
      rawZoom >= 16.25 && rawZoom < 17
        ? 16
        : Math.min(19, Math.max(0, Math.round(rawZoom)));
    const bbox: [number, number, number, number] = [
      Math.max(-180, padded.getWest()),
      Math.max(-85, padded.getSouth()),
      Math.min(180, padded.getEast()),
      Math.min(85, padded.getNorth()),
    ];

    const clusters = this.clusterIndex.getClusters(bbox, zoom);
    const singles: PointRecord[] = [];

    for (const feature of clusters) {
      const [lon, lat] = feature.geometry.coordinates as [number, number];
      const props = feature.properties as
        | {
            cluster: true;
            cluster_id: number;
            point_count: number;
            point_count_abbreviated: string;
            carrierMask?: number;
          }
        | (PointProps & { cluster?: false });

      if (props.cluster) {
        const carrierMask = props.carrierMask ?? 0;
        const singleCarrier = singleCarrierFromMask(carrierMask);
        const spec = clusterVisualSpec(props.point_count, singleCarrier);
        const icon = L.divIcon({
          html: renderClusterSvg(spec.size, spec.label, spec.tier, carrierMask, props.point_count),
          className: 'pm-div-icon pm-cluster-icon',
          iconSize: [spec.size, spec.size],
          iconAnchor: [spec.size / 2, spec.size / 2],
        });
        const count = props.point_count;
        const carrierNote = singleCarrier ? ` ${CARRIER_META[singleCarrier].short}` : '';
        const countLabel = count >= 1000 ? `${spec.label} (${count.toLocaleString(getLocale())})` : count.toLocaleString(getLocale());
        const clusterName = `${countLabel} ${t().pointsWord(count)}${carrierNote} — ${t().zoomCluster}`;
        const marker = L.marker([lat, lon], { icon, title: clusterName });
        const expand = () => {
          const nextZoom = Math.min(
            Math.max(this.clusterIndex.getClusterExpansionZoom(props.cluster_id), zoom + 1),
            18,
          );
          this.map.setView([lat, lon], nextZoom, { animate: shouldAnimate() });
        };
        marker.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          expand();
        });
        marker.addTo(this.markerLayer);
        const clusterEl = marker.getElement();
        if (clusterEl) {
          const key = `cluster:${props.cluster_id}`;
          clusterEl.dataset['pmPointId'] = key;
          clusterEl.setAttribute('aria-label', clusterName);
          if (focusedPointId === key) elementToRefocus = clusterEl;
        }
        this.bindMarkerActivateKey(marker, expand);
      } else {
        const rec = this.currentRecords[props.recordIndex];
        if (rec) singles.push(rec);
      }
    }

    const positioned = spreadColocatedPoints(singles, rawZoom < 17 ? zoom : rawZoom);

    for (const { item: rec, displayLat, displayLon } of positioned) {
      const isSelected = rec.id === this.selectedPointId;
      const icon = this.getPointIcon(rec.carrier, rec.type, isSelected);
      const pointName = `${CARRIER_PIN_THEME[rec.carrier].monogram} ${rec.name}, ${CARRIER_META[rec.carrier].short}, ${(rec.type === 'locker' ? t().locker : t().pickupPoint).toLowerCase()}${rec.is247 ? ', 24/7' : ''}`;
      const marker = L.marker([displayLat, displayLon], {
        icon,
        title: pointName,
        zIndexOffset: isSelected ? 1000 : rec.type === 'locker' ? 10 : 0,
      });
      const activate = () => this.onSelectPoint(rec);
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        activate();
      });
      marker.addTo(this.markerLayer);
      const el = marker.getElement();
      if (el) {
        el.dataset['pmPointId'] = rec.id;
        el.setAttribute('aria-label', pointName);
        if (isSelected) el.setAttribute('aria-current', 'true');
        if (focusedPointId && rec.id === focusedPointId) {
          elementToRefocus = el;
        }
      }
      this.bindMarkerActivateKey(marker, activate);
    }

    if (elementToRefocus) {
      elementToRefocus.focus({ preventScroll: true });
    } else if (hadMarkerFocus) {
      this.focusMap();
    }

    this.syncObscuredMarkers();
  }
}
