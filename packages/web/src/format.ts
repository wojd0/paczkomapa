export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatRelativeTime(iso: string | null, nowMs: number = Date.now()): string {
  if (!iso) return 'brak danych';
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return 'brak danych';
  const diffMs = Math.max(0, nowMs - ts);
  const min = Math.round(diffMs / 60_000);
  if (min < 1) return 'przed chwilą';
  if (min < 60) return `${min} min temu`;
  const hrs = Math.round(min / 60);
  if (hrs < 24) return `${hrs} godz. temu`;
  const days = Math.round(hrs / 24);
  if (days === 1) return '1 dzień temu';
  return `${days} dni temu`;
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '—';
  return new Intl.DateTimeFormat('pl-PL', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function formatDateShort(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '—';
  return new Intl.DateTimeFormat('pl-PL', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatInt(n: number): string {
  return n.toLocaleString('pl-PL').replace(/\s+/g, '\u00A0');
}

export function pluralizePl(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.trunc(n));
  if (abs === 1) return one;
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  return mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? few : many;
}

export interface MapHashState {
  lat: number;
  lon: number;
  zoom: number;
}

const HASH_RE = /^#?map=(\d{1,2}(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)$/;

export function parseMapHash(hash: string): MapHashState | null {
  const match = HASH_RE.exec(hash.trim());
  if (!match) return null;
  const zoom = Number(match[1]);
  const lat = Number(match[2]);
  const lon = Number(match[3]);
  if (!Number.isFinite(zoom) || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (zoom < 5 || zoom > 19) return null;
  if (lat < -85 || lat > 85) return null;
  if (lon < -180 || lon > 180) return null;
  return { lat, lon, zoom: Math.round(zoom * 2) / 2 };
}

export function formatMapHash(lat: number, lon: number, zoom: number): string {
  const clampedZoom = Math.min(19, Math.max(5, Math.round(zoom * 2) / 2));
  const zoomStr = Number.isInteger(clampedZoom) ? String(clampedZoom) : clampedZoom.toFixed(1);
  const clampedLat = Math.min(85, Math.max(-85, lat));
  const clampedLon = Math.min(180, Math.max(-180, lon));
  return `#map=${zoomStr}/${clampedLat.toFixed(4)}/${clampedLon.toFixed(4)}`;
}
