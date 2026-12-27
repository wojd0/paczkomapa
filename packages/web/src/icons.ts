import { carriersFromMask, type ClusterTier } from './clustering';
import { type CarrierId } from './types';

export const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36" fill="none" aria-hidden="true">
  <defs>
    <linearGradient id="pm-logo-pin" x1="6" y1="2" x2="30" y2="33" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#F59E5B"/>
      <stop offset="1" stop-color="#E4722F"/>
    </linearGradient>
  </defs>
  <path d="M18 2.2C10.5 2.2 4.4 8.2 4.4 15.6C4.4 24.4 15.1 32.6 17.1 34.1C17.6 34.5 18.4 34.5 18.9 34.1C20.9 32.6 31.6 24.4 31.6 15.6C31.6 8.2 25.5 2.2 18 2.2Z" fill="url(#pm-logo-pin)" stroke="#2B1D14" stroke-width="1.8" stroke-linejoin="round"/>
  <path d="M18 8.3L25.6 12.2V19.9L18 23.8L10.4 19.9V12.2L18 8.3Z" fill="#2B1D14"/>
  <path d="M18 8.3L25.6 12.2L18 16.1L10.4 12.2L18 8.3Z" fill="#3A2A1F"/>
  <path d="M10.4 12.2L18 16.1V23.8L10.4 19.9V12.2Z" fill="#2B1D14"/>
  <path d="M25.6 12.2L18 16.1V23.8L25.6 19.9V12.2Z" fill="#52392A"/>
  <path d="M14.2 10.25L21.8 14.15V17.1" stroke="#FFF8EF" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M18 16.1V23.8" stroke="#F59E5B" stroke-width="1.15" stroke-linecap="round"/>
</svg>`;

export const ICON_LOCATE = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="12" cy="12" r="7"/>
  <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/>
  <line x1="12" y1="2" x2="12" y2="5"/>
  <line x1="12" y1="19" x2="12" y2="22"/>
  <line x1="2" y1="12" x2="5" y2="12"/>
  <line x1="19" y1="12" x2="22" y2="12"/>
</svg>`;

export const ICON_PIN = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M12 21s7-5.7 7-11a7 7 0 1 0-14 0c0 5.3 7 11 7 11Z"/>
  <circle cx="12" cy="10" r="2.4"/>
</svg>`;

export const ICON_CITY = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M3 21h18"/>
  <path d="M5 21V7l6-3v17"/>
  <path d="M11 21V11h8v10"/>
  <path d="M8 9h.01M8 13h.01M14 15h.01M16 15h.01"/>
</svg>`;

export const ICON_COPY = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <rect x="9" y="9" width="12" height="12" rx="2"/>
  <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>
</svg>`;

export const ICON_NAV = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <polygon points="3 11 22 2 13 21 11 13 3 11"/>
</svg>`;

export interface CarrierPinTheme {
  bg: string;
  fg: string;
  ring: string;
  ringWidth: number;
  accentBar?: string;
  monogram: string;
  italic?: boolean;
  lockerFontSize: number;
  pudoFontSize: number;
  clusterColor: string;
}

export const CARRIER_PIN_THEME: Record<CarrierId, CarrierPinTheme> = {
  inpost: {
    bg: '#FFCC00',
    fg: '#18181B',
    ring: '#18181B',
    ringWidth: 1.7,
    monogram: 'InP',
    lockerFontSize: 9.8,
    pudoFontSize: 9.1,
    clusterColor: '#FACC15',
  },
  orlen: {
    bg: '#E30613',
    fg: '#FFFFFF',
    ring: '#991B1B',
    ringWidth: 1.6,
    monogram: 'ORL',
    lockerFontSize: 9.0,
    pudoFontSize: 8.5,
    clusterColor: '#E30613',
  },
  poczta_polska: {
    bg: '#FFFFFF',
    fg: '#B91C1C',
    ring: '#C8102E',
    ringWidth: 2.1,
    accentBar: '#F59E0B',
    monogram: 'PP',
    lockerFontSize: 10.6,
    pudoFontSize: 10.0,
    clusterColor: '#C8102E',
  },
  dpd: {
    bg: '#27272A',
    fg: '#FFFFFF',
    ring: '#DC0032',
    ringWidth: 2.1,
    monogram: 'DPD',
    lockerFontSize: 8.9,
    pudoFontSize: 8.4,
    clusterColor: '#09090B',
  },
  gls: {
    bg: '#1D4ED8',
    fg: '#FFFFFF',
    ring: '#FACC15',
    ringWidth: 2.0,
    monogram: 'GLS',
    lockerFontSize: 9.1,
    pudoFontSize: 8.5,
    clusterColor: '#1D4ED8',
  },
  dhl: {
    bg: '#FFCC00',
    fg: '#991B1B',
    ring: '#B91C1C',
    ringWidth: 2.0,
    monogram: 'DHL',
    italic: true,
    lockerFontSize: 9.0,
    pudoFontSize: 8.4,
    clusterColor: '#F97316',
  },
};

export function renderPointPinSvg(
  carrier: CarrierId,
  type: 'locker' | 'pudo',
  selected = false,
): string {
  const t = CARRIER_PIN_THEME[carrier];
  const italicAttr = t.italic ? ' font-style="italic"' : '';
  const haloColor = selected ? '#A8431A' : '#FFFFFF';
  const ringExtra = selected ? 0.5 : 0;

  if (type === 'locker') {
    const accent = t.accentBar
      ? `<path d="M6 6.2H26" stroke="${t.accentBar}" stroke-width="2" stroke-linecap="round"/>`
      : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="38" viewBox="0 0 32 38" class="pm-pin-svg ${selected ? 'pm-pin-selected' : ''}" aria-hidden="true">
      <path d="M7.2 1.8H24.8C27.9 1.8 30.4 4.3 30.4 7.4V23.4C30.4 26.5 27.9 29 24.8 29H20.3L16 36.6L11.7 29H7.2C4.1 29 1.6 26.5 1.6 23.4V7.4C1.6 4.3 4.1 1.8 7.2 1.8Z" fill="${haloColor}"/>
      <path d="M7.6 3.5H24.4C26.7 3.5 28.6 5.4 28.6 7.7V23.1C28.6 25.4 26.7 27.3 24.4 27.3H19.4L16 33.4L12.6 27.3H7.6C5.3 27.3 3.4 25.4 3.4 23.1V7.7C3.4 5.4 5.3 3.5 7.6 3.5Z" fill="${t.bg}" stroke="${t.ring}" stroke-width="${(t.ringWidth + ringExtra).toFixed(1)}" stroke-linejoin="round"/>
      ${accent}
      <text x="16" y="${t.accentBar ? '19.8' : '18.9'}" text-anchor="middle" fill="${t.fg}" font-family="Roboto Variable, Roboto, system-ui, sans-serif" font-size="${t.lockerFontSize}" font-weight="900" letter-spacing="-0.03em"${italicAttr}>${t.monogram}</text>
      <rect x="8.5" y="22.3" width="15" height="2.2" rx="1" fill="${t.fg}" opacity="0.25"/>
      <line x1="13.5" y1="22.3" x2="13.5" y2="24.5" stroke="${t.bg}" stroke-width="0.9"/>
      <line x1="18.5" y1="22.3" x2="18.5" y2="24.5" stroke="${t.bg}" stroke-width="0.9"/>
    </svg>`;
  }

  // Full-bleed circular teardrop pin — no cramped inner disc, zero text overflow
  const accent = t.accentBar
    ? `<path d="M9.5 6.8A9 9 0 0 1 20.5 6.8" fill="none" stroke="${t.accentBar}" stroke-width="2" stroke-linecap="round"/>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="36" viewBox="0 0 30 36" class="pm-pin-svg ${selected ? 'pm-pin-selected' : ''}" aria-hidden="true">
    <path d="M15 1.2C7.8 1.2 2 6.9 2 14C2 22.6 12.6 32.8 15 35C17.4 32.8 28 22.6 28 14C28 6.9 22.2 1.2 15 1.2Z" fill="${haloColor}"/>
    <path d="M15 2.9C8.8 2.9 3.8 7.8 3.8 14C3.8 21.3 12.5 30.1 15 32.4C17.5 30.1 26.2 21.3 26.2 14C26.2 7.8 21.2 2.9 15 2.9Z" fill="${t.bg}" stroke="${t.ring}" stroke-width="${(t.ringWidth + ringExtra).toFixed(1)}" stroke-linejoin="round"/>
    ${accent}
    <text x="15" y="${t.accentBar ? '18.2' : '17.4'}" text-anchor="middle" fill="${t.fg}" font-family="Roboto Variable, Roboto, system-ui, sans-serif" font-size="${t.pudoFontSize}" font-weight="900" letter-spacing="-0.04em"${italicAttr}>${t.monogram}</text>
  </svg>`;
}

export function renderCarrierBadgeSvg(carrier: CarrierId): string {
  const t = CARRIER_PIN_THEME[carrier];
  const italicAttr = t.italic ? ' font-style="italic"' : '';
  const fontSize = t.monogram.length === 2 ? 9.5 : 8.1;
  const accent = t.accentBar
    ? `<rect x="4" y="1.7" width="20" height="1.8" rx="0.9" fill="${t.accentBar}"/>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="18" viewBox="0 0 28 18" class="carrier-badge-svg" aria-hidden="true">
    <rect x="0.9" y="0.9" width="26.2" height="16.2" rx="4.5" fill="${t.bg}" stroke="${t.ring}" stroke-width="1.4"/>
    ${accent}
    <text x="14" y="${t.accentBar ? '13.2' : '12.1'}" text-anchor="middle" fill="${t.fg}" font-family="Roboto Variable, Roboto, system-ui, sans-serif" font-size="${fontSize}" font-weight="900" letter-spacing="-0.03em"${italicAttr}>${t.monogram}</text>
  </svg>`;
}

export function renderTypeLegendIconSvg(type: 'locker' | 'pudo'): string {
  if (type === 'locker') {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" class="seg-icon-svg" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="3"/>
      <line x1="3" y1="10" x2="21" y2="10"/>
      <line x1="3" y1="15.5" x2="21" y2="15.5"/>
      <line x1="12" y1="3" x2="12" y2="21"/>
    </svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" class="seg-icon-svg" aria-hidden="true">
    <path d="M12 21.5s6.5-5.5 6.5-11a6.5 6.5 0 1 0-13 0c0 5.5 6.5 11 6.5 11Z"/>
    <circle cx="12" cy="10.2" r="2.2"/>
  </svg>`;
}

export function renderSearchPinSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="38" viewBox="0 0 30 38" class="pm-search-pin-svg" aria-hidden="true">
    <path d="M15 1.2C7.8 1.2 2 7 2 14.2C2 23.2 12.6 33.8 15 36.4C17.4 33.8 28 23.2 28 14.2C28 7 22.2 1.2 15 1.2Z" fill="#FFFFFF"/>
    <path d="M15 3C8.8 3 3.8 8 3.8 14.2C3.8 21.8 12.6 30.9 15 33.6C17.4 30.9 26.2 21.8 26.2 14.2C26.2 8 21.2 3 15 3Z" fill="#A8431A" stroke="#7A2F11" stroke-width="1.4"/>
    <circle cx="15" cy="14.2" r="5.5" fill="#FFFFFF"/>
    <circle cx="15" cy="14.2" r="2.2" fill="#7A2F11"/>
  </svg>`;
}

const CLUSTER_FILL_BY_TIER: Record<ClusterTier, string> = {
  xs: '#6B4A36',
  sm: '#52392A',
  md: '#3A2A1F',
  lg: '#2B1D14',
  xl: '#1C120C',
};

/**
 * Neutral graduated cluster bubble. Avoids false brand colors on large mixed clusters,
 * while showing a crisp segmented carrier ring for single-carrier or small (`<= 12`) clusters.
 */
export function renderClusterSvg(
  size: number,
  label: string,
  tier: ClusterTier,
  carrierMask: number,
  pointCount: number,
): string {
  const cx = size / 2;
  const cy = size / 2;
  const strokeW = size >= 44 ? 3.2 : 2.8;
  const r = cx - strokeW / 2 - 1;
  const fill = CLUSTER_FILL_BY_TIER[tier];
  const carriers = carriersFromMask(carrierMask);
  const fontSize = size >= 48 ? 13 : size >= 40 ? 12 : 11;

  let ringSvg = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="#FFF8EF" stroke-width="2" stroke-opacity="0.95"/>`;

  if (carriers.length === 1) {
    const color = CARRIER_PIN_THEME[carriers[0]!].clusterColor;
    ringSvg = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="#FFFFFF" stroke-width="${strokeW + 1.2}"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="${strokeW}"/>`;
  } else if (carriers.length >= 2 && pointCount <= 12) {
    const circ = 2 * Math.PI * r;
    const segLen = circ / carriers.length;
    const arcs = carriers
      .map((id, idx) => {
        const color = CARRIER_PIN_THEME[id].clusterColor;
        const dashOffset = -(idx * segLen);
        return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="${strokeW}" stroke-dasharray="${(segLen - 1.5).toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="${dashOffset.toFixed(2)}" transform="rotate(-90 ${cx} ${cy})"/>`;
      })
      .join('');
    ringSvg = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="#FFF8EF" stroke-width="${strokeW + 1.2}"/>${arcs}`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" class="cluster-svg" aria-hidden="true">
    ${ringSvg}
    <text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central" fill="#FFF8EF" font-family="Roboto Variable, Roboto, system-ui, sans-serif" font-size="${fontSize}" font-weight="700" style="font-variant-numeric:tabular-nums">${label}</text>
  </svg>`;
}
