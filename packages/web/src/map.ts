import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import Supercluster from 'supercluster';
import { CARRIER_META, type CarrierId, type PointRecord } from './types';

interface ClusterProps {
  recordIndex: number;
  carrier: CarrierId;
  type: 'locker' | 'pudo';
}

export interface MapControllerOptions {
  containerId: string;
  onSelectPoint: (record: PointRecord) => void;
  onViewportChange: (visibleCount: number) => void;
}

const TILE_LAYERS = {
  osm: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  },
  positron: {
    url: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/">CARTO</a>',
  },
} as const;

export class ParcelMapController {
  private map: L.Map;
  private tileLayer: L.TileLayer;
  private markerLayer = L.layerGroup();
  private clusterIndex = new Supercluster<ClusterProps>({
    radius: 52,
    maxZoom: 17,
    minPoints: 2,
  });
  private currentRecords: PointRecord[] = [];
  private onSelectPoint: (record: PointRecord) => void;
  private onViewportChange: (visibleCount: number) => void;

  constructor(options: MapControllerOptions) {
    this.onSelectPoint = options.onSelectPoint;
    this.onViewportChange = options.onViewportChange;

    this.map = L.map(options.containerId, {
      center: [52.069, 19.48],
      zoom: 6,
      minZoom: 5,
      maxZoom: 19,
      preferCanvas: true,
    });

    this.tileLayer = L.tileLayer(TILE_LAYERS.osm.url, {
      attribution: TILE_LAYERS.osm.attribution,
      maxZoom: 19,
    }).addTo(this.map);

    this.markerLayer.addTo(this.map);

    this.map.on('moveend zoomend', () => this.renderViewport());
  }

  public setBasemap(kind: 'osm' | 'positron'): void {
    this.tileLayer.remove();
    const cfg = TILE_LAYERS[kind];
    this.tileLayer = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: 19,
    }).addTo(this.map);
  }

  public setPoints(records: PointRecord[]): void {
    this.currentRecords = records;
    const features: Supercluster.PointFeature<ClusterProps>[] = records.map((rec, idx) => ({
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

  public getVisiblePoints(limit = 50_000): PointRecord[] {
    const b = this.map.getBounds();
    const minLon = b.getWest();
    const maxLon = b.getEast();
    const minLat = b.getSouth();
    const maxLat = b.getNorth();
    const out: PointRecord[] = [];
    for (const r of this.currentRecords) {
      if (r.lat >= minLat && r.lat <= maxLat && r.lon >= minLon && r.lon <= maxLon) {
        out.push(r);
        if (out.length >= limit) break;
      }
    }
    return out;
  }

  public flyToPoint(lat: number, lon: number, zoom = 16): void {
    this.map.setView([lat, lon], zoom, { animate: true });
  }

  public locateUser(): void {
    this.map.locate({ setView: true, maxZoom: 15 });
  }

  public invalidateSize(): void {
    this.map.invalidateSize();
  }

  private renderViewport(): void {
    this.markerLayer.clearLayers();
    if (this.currentRecords.length === 0) {
      this.onViewportChange(0);
      return;
    }

    const bounds = this.map.getBounds();
    const zoom = Math.round(this.map.getZoom());
    const bbox: [number, number, number, number] = [
      Math.max(-180, bounds.getWest()),
      Math.max(-85, bounds.getSouth()),
      Math.min(180, bounds.getEast()),
      Math.min(85, bounds.getNorth()),
    ];

    const clusters = this.clusterIndex.getClusters(bbox, zoom);
    let visiblePoints = 0;

    for (const feature of clusters) {
      const [lon, lat] = feature.geometry.coordinates as [number, number];
      const props = feature.properties as
        | { cluster: true; cluster_id: number; point_count: number; point_count_abbreviated: string }
        | (ClusterProps & { cluster?: false });

      if (props.cluster) {
        visiblePoints += props.point_count;
        const count = props.point_count;
        const sizeClass = count >= 1000 ? 'cluster-lg' : count >= 100 ? 'cluster-md' : 'cluster-sm';
        const icon = L.divIcon({
          html: `<div class="cluster-marker ${sizeClass}"><span>${props.point_count_abbreviated}</span></div>`,
          className: 'pm-div-icon',
          iconSize: count >= 1000 ? [48, 48] : count >= 100 ? [40, 40] : [32, 32],
        });
        const marker = L.marker([lat, lon], { icon });
        marker.on('click', () => {
          const nextZoom = Math.min(this.clusterIndex.getClusterExpansionZoom(props.cluster_id), 18);
          this.map.setView([lat, lon], nextZoom, { animate: true });
        });
        marker.addTo(this.markerLayer);
      } else {
        visiblePoints += 1;
        const rec = this.currentRecords[props.recordIndex];
        if (!rec) continue;
        const meta = CARRIER_META[rec.carrier];
        const shape = rec.type === 'locker' ? 'rect' : 'circle';
        const svg =
          shape === 'rect'
            ? `<svg width="24" height="24" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="5" fill="${meta.color}" stroke="#ffffff" stroke-width="2"/><path d="M8 9h8M8 13h8M12 9v8" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round"/></svg>`
            : `<svg width="22" height="22" viewBox="0 0 22 22"><circle cx="11" cy="11" r="8.5" fill="${meta.color}" stroke="#ffffff" stroke-width="2"/><circle cx="11" cy="11" r="3" fill="#ffffff"/></svg>`;
        const icon = L.divIcon({
          html: svg,
          className: 'pm-div-icon',
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        });
        const marker = L.marker([lat, lon], { icon, title: rec.name });
        marker.on('click', () => this.onSelectPoint(rec));
        marker.addTo(this.markerLayer);
      }
    }

    this.onViewportChange(visiblePoints);
  }
}
