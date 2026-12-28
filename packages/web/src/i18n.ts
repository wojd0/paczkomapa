export type Lang = 'pl' | 'en';

const LOCALES: Record<Lang, string> = { pl: 'pl-PL', en: 'en-GB' };
const STORAGE_KEY = 'pm-lang';

let current: Lang = 'pl';

export function pluralizePl(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.trunc(n));
  if (abs === 1) return one;
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  return mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? few : many;
}

export function formatInt(n: number): string {
  return n.toLocaleString(LOCALES[current]).replace(/\s+/g, '\u00A0');
}

const plCount = (n: number, one: string, few: string, many: string) =>
  `${formatInt(n)} ${pluralizePl(n, one, few, many)}`;
const enCount = (n: number, one: string, many = `${one}s`) => `${formatInt(n)} ${n === 1 ? one : many}`;

const pl = {
  docTitle: 'PaczkoMapa — wszystkie paczkomaty i punkty odbioru w Polsce',
  docDescription:
    'Otwartoźródłowa mapa paczkomatów i punktów odbioru w Polsce (InPost, ORLEN Paczka, Pocztex, DPD, GLS, DHL) z codzienną aktualizacją i eksportem do Google My Maps, OsmAnd, Organic Maps i Apple Maps.',
  switchLanguage: 'English',
  skipToSearch: 'Przejdź do wyszukiwarki',
  skipToMap: 'Przejdź do mapy',
  heading: 'PaczkoMapa — mapa paczkomatów i punktów odbioru w Polsce',
  sidebarLabel: 'Wyszukiwanie i filtry',
  brandTitle: 'Resetuj widok mapy, wyszukiwanie i filtry',
  brandNote: '— resetuj widok mapy, wyszukiwanie i filtry',
  searchLabel: 'Wyszukaj',
  searchPlaceholder: 'Kod, miasto, ulica, adres…',
  searchClear: 'Wyczyść wyszukiwanie',
  searchClearTitle: 'Wyczyść',
  searchResultsLabel: 'Wyniki wyszukiwania',
  pointType: 'Typ punktu',
  typeAll: 'Wszystkie',
  typeLockers: 'Automaty',
  typePoints: 'Punkty',
  only247: 'Czynne 24/7',
  onlyOpenNow: 'Czynne teraz',
  carriers: 'Przewoźnicy',
  resetFilters: 'Resetuj filtry',
  freshnessHeading: 'Aktualność danych i eksport',
  freshnessTitle: 'Szczegóły aktualności danych',
  loadingData: 'Wczytywanie danych…',
  exportTitle: 'Eksportuj punkty lub dodaj do map',
  exportLabel: 'Eksport punktów',
  export: 'Eksport',
  footerCode: 'Kod:',
  footerData: 'Dane:',
  footerSources:
    'Dane pochodzą z publicznych źródeł przewoźników, a brakujące szczegóły i korekty lokalizacji z OpenStreetMap i PRG (GUGiK). Mapa © OpenStreetMap contributors.',
  opensInNewTab: '(otwiera się w nowej karcie)',
  mapSection: 'Mapa',
  mapLabel: 'Mapa punktów odbioru. Strzałki przesuwają mapę, plus i minus zmieniają przybliżenie.',
  searchAndFilters: 'Szukaj i filtry',
  loadingPoints: 'Wczytywanie punktów…',
  noPointsForFilters: 'Brak punktów dla wybranych filtrów',
  closeCard: 'Zamknij szczegóły punktu',
  close: 'Zamknij',
  statusTitle: 'Status źródeł i świeżość danych',
  exportsTitle: 'Dodaj punkty do swoich map i nawigacji',

  noClipboard: 'Brak dostępu do schowka',
  copyFailed: 'Nie udało się skopiować',
  copied: 'Skopiowano!',
  copy: 'Kopiuj',
  copyGps: 'Kopiuj GPS',
  copyCodeNote: (code: string) => `kod punktu ${code}`,
  copyAddressNote: 'adres punktu',
  noCarrierIndex: 'Nie udało się wczytać żadnego indeksu przewoźnika',
  carriersFailed: (names: string) => `Nie wczytano danych: ${names}.`,
  loadFailed: 'Nie udało się wczytać danych. Odśwież stronę.',
  noLocalData: 'Brak danych lokalnych',
  locating: 'Ustalanie lokalizacji…',
  located: 'Pokazano Twoją lokalizację na mapie.',
  activeFilters: (n: number) => plCount(n, 'aktywny filtr', 'aktywne filtry', 'aktywnych filtrów'),
  backToMap: 'Powrót do mapy',
  points: (n: number) => plCount(n, 'punkt', 'punkty', 'punktów'),
  pointsWord: (n: number) => pluralizePl(n, 'punkt', 'punkty', 'punktów'),
  lockers: (n: number) => plCount(n, 'automat', 'automaty', 'automatów'),
  activeCount: (n: number) => plCount(n, 'aktywny', 'aktywne', 'aktywnych'),
  results: (n: number) =>
    `${plCount(n, 'wynik', 'wyniki', 'wyników')} wyszukiwania. Użyj strzałek w górę i w dół.`,
  filtersMatch: (n: number) => `${plCount(n, 'punkt pasuje', 'punkty pasują', 'punktów pasuje')} do filtrów.`,
  noPointsAnnounce: 'Brak punktów dla wybranych filtrów.',
  lastUpdate: (when: string) => `Ostatnia aktualizacja: ${when}`,
  noScans: 'Brak wykonanych skanów',
  total: 'Razem',
  totalNote: ', wszyscy przewoźnicy',

  noData: 'brak danych',
  justNow: 'przed chwilą',
  minutesAgo: (n: number) => `${n} min temu`,
  hoursAgo: (n: number) => `${n} godz. temu`,
  daysAgo: (n: number) => `${plCount(n, 'dzień', 'dni', 'dni')} temu`,

  dayNames: ['Nd', 'Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob'],
  closedDay: 'nieczynne',
  alwaysOpen: 'Czynne 24/7',
  today: (value: string) => `Dziś: ${value}`,
  closedHoliday: 'nieczynne (święto)',
  openPill: 'Otwarte',
  closedPill: 'Nieczynne',

  typeLabel: 'Typ:',
  locker: 'Automat',
  pickupPoint: 'Punkt odbioru',
  wheelchair: 'Dostępny dla wózków',
  codeLabel: 'Kod:',
  addressLabel: 'Adres:',
  partnerLabel: 'Partner:',
  locationLabel: 'Lokalizacja:',
  loadingDetails: 'Wczytywanie szczegółów…',
  detailsFailed: 'Nie udało się pobrać pełnych szczegółów punktu.',
  osmFilled: 'Uzupełnione z',
  osmAddress: 'adres',
  osmDescription: 'opis miejsca',
  osmHours: 'godziny otwarcia',
  osmAccessibility: 'dostępność',
  navigate: 'Nawiguj',
  history: 'Historia zmian',
  added: 'Dodano:',
  changed: 'Ostatnia zmiana:',
  scanned: 'Ostatni skan:',

  restoredType: 'typ punktu',
  restoredOpenNow: 'czynne teraz',
  filtersAdjusted: (reasons: string) => `Dostosowano filtry (${reasons}), aby pokazać punkt.`,
  mapShows: (place: string) => `Mapa pokazuje: ${place}.`,
  showInCity: (n: number) => `Pokaż ${plCount(n, 'punkt', 'punkty', 'punktów')} w mieście`,
  hiddenByFilter: 'ukryty filtr',
  searchAddress: (query: string) => `Szukaj adresu „${query}” na mapie`,
  noSuchName: 'Brak punktów o tej nazwie · naciśnij Enter lub kliknij',
  noMatches: 'Brak dopasowań wśród punktów. Wpisz pełniejszy kod, miasto lub adres.',
  noNameAnnounce: 'Brak punktów o tej nazwie. Dostępne wyszukanie adresu.',
  addressZoomed: 'Przybliżono adres na mapie · kliknij, aby wycentrować',
  addressFound: (name: string) => `Znaleziono adres: ${name}.`,
  loadingIndex: 'Wczytywanie bazy punktów…',
  minChars: 'Wpisz co najmniej 3 znaki, aby wyszukać adres.',
  addressNotFound: (query: string) => `Nie znaleziono adresu „${query}” w Polsce.`,
  waitBeforeSearch: 'Odczekaj chwilę przed kolejnym wyszukaniem adresu.',
  searchingAddress: (query: string) => `Szukam adresu „${query}” na mapie…`,
  geocodeRateLimit: 'Zbyt wiele zapytań do Nominatim. Spróbuj za chwilę.',
  geocodeError: 'Usługa wyszukiwania adresów zwróciła błąd.',
  geocodeBadResponse: 'Nieprawidłowa odpowiedź usługi adresów.',
  geocodeTimeout: 'Przekroczono czas oczekiwania na usługę adresów.',
  geocodeOffline: 'Nie udało się połączyć z usługą adresów (OSM Nominatim).',

  statusError: 'Błąd',
  statusNever: 'Nigdy',
  lastGlobalScan: 'Ostatni globalny skan:',
  activeTotal: 'Aktywne punkty łącznie:',
  statusTableLabel: 'Tabela statusu źródeł',
  statusCaption: 'Status skanowania i liczba punktów według przewoźnika',
  carrier: 'Przewoźnik',
  status: 'Status',
  active: 'Aktywne',
  lastSuccess: 'Ostatni udany skan',
  allegroNote:
    'Uwaga: <strong>Allegro One Box</strong> nie jest obecnie pobierany ze względu na bramkę antybotową DataDome (HTTP 403). PaczkoMapa nie obchodzi zabezpieczeń antybotowych ani CAPTCHA.',

  linkGpxLockers: 'GPX automaty',
  linkCsvAll: 'CSV całość',
  kmzSummary: (files: number) =>
    `${plCount(files, 'plik', 'pliki', 'plików')} KMZ, do 2\u00A0000 punktów każdy`,
  exportNote:
    'Przybliż mapę na swoją okolicę i ustaw filtry przewoźników, a następnie pobierz plik bezpośrednio w przeglądarce.',
  exportEmpty:
    'Brak punktów w bieżącym widoku mapy. Oddal mapę lub zmień filtry, aby włączyć eksport widoku.',
  exportOverLimit: (total: number, limit: number) =>
    `Liczba punktów w widoku: ${formatInt(total)}. Limit eksportu GPX/GeoJSON/CSV w przeglądarce: ${formatInt(limit)}. Przybliż mapę albo użyj gotowych paczek poniżej. Pliki KMZ i VCF wyeksportują punkty najbliższe środka mapy.`,
  myMapsWarning:
    '<strong>Uwaga Google My Maps:</strong> w widoku jest ponad 2\u00A0000 punktów — plik KMZ zapisze 2\u00A0000 najbliższych środka mapy.',
  viewExportHeading: (n: number) => `1. Eksport bieżącego widoku mapy (${plCount(n, 'punkt', 'punkty', 'punktów')})`,
  nearest2000: '2\u00A0000 najbliższych',
  contacts: 'Apple Kontakty',
  contactsOver: '200 najbliższych',
  contactsMax: 'do 200 punktów',
  guideMyMaps: (newTab: string) => `
            <li>Wejdź na <a href="https://www.google.com/maps/d/" target="_blank" rel="noopener">google.com/maps/d${newTab}</a> → <em>Utwórz nową mapę</em>.</li>
            <li>Kliknij <em>Importuj</em> na warstwie i wgraj pobrany plik <code>.kmz</code> (limit: 2\u00A0000 punktów na warstwę, 10 warstw na mapę).</li>
            <li>Lista pojawi się również w aplikacji Google Maps w zakładce <em>Zapisane → Mapy</em>.</li>`,
  guideOsm: `
            <li>Pobierz plik <code>.gpx</code> (zawiera kolory i kategorie dla OsmAnd).</li>
            <li>Otwórz go na telefonie w aplikacji <strong>Organic Maps</strong>, <strong>CoMaps</strong> lub <strong>OsmAnd</strong>.</li>
            <li>Wszystkie punkty zapiszą się jako osobna warstwa zakładek offline.</li>`,
  guideApple: `Apple Maps nie obsługuje natywnego importu plików KML/GPX do Przewodników. Możesz:
            (a) otworzyć dowolny punkt przez przycisk <em>Apple Maps</em>,
            (b) zaimportować <code>.vcf</code> do Kontaktów (do 200 punktów) albo
            (c) użyć darmowej aplikacji <strong>Organic Maps</strong> / <strong>OsmAnd</strong> z plikiem <code>.gpx</code>.`,
  packsHeading: '2. Gotowe paczki ogólnopolskie',
  packsTableLabel: 'Tabela paczek do pobrania',
  packsCaption: 'Gotowe paczki ogólnopolskie według przewoźnika',
  download: 'Pobierz',
  staticApi: 'Statyczne API JSON:',
  exportedKmzPartial: (n: number, total: number) =>
    `Wyeksportowano ${formatInt(n)} z ${formatInt(total)} punktów najbliższych środka mapy (limit warstwy Google My Maps).`,
  exportedVcfPartial: (n: number, total: number) =>
    `Wyeksportowano ${formatInt(n)} z ${formatInt(total)} punktów najbliższych środka mapy (limit pliku .vcf).`,
  downloaded: (format: string, n: number) => `Pobrano ${format} (${plCount(n, 'punkt', 'punkty', 'punktów')}).`,

  myLocation: 'Moja lokalizacja',
  zoomIn: 'Przybliż',
  zoomOut: 'Oddal',
  locationDenied: 'Brak zgody na udostępnienie lokalizacji.',
  locationFailed: 'Nie udało się ustalić Twojej lokalizacji.',
  searchedAddress: (name: string) => `Wyszukany adres: ${name}`,
  zoomCluster: 'przybliż',

  fileView: 'PaczkoMapa — widok',
  fileMapView: 'PaczkoMapa — widok mapy',
  filePoint: 'Punkt',
  fileData: 'Dane',
  country: 'Polska',
};

export type Messages = typeof pl;

const en: Messages = {
  docTitle: 'PaczkoMapa — every parcel locker and pickup point in Poland',
  docDescription:
    'Open-source map of parcel lockers and pickup points in Poland (InPost, ORLEN Paczka, Pocztex, DPD, GLS, DHL), updated daily, with export to Google My Maps, OsmAnd, Organic Maps and Apple Maps.',
  switchLanguage: 'Polski',
  skipToSearch: 'Skip to search',
  skipToMap: 'Skip to map',
  heading: 'PaczkoMapa — map of parcel lockers and pickup points in Poland',
  sidebarLabel: 'Search and filters',
  brandTitle: 'Reset map view, search and filters',
  brandNote: '— reset map view, search and filters',
  searchLabel: 'Search',
  searchPlaceholder: 'Code, city, street, address…',
  searchClear: 'Clear search',
  searchClearTitle: 'Clear',
  searchResultsLabel: 'Search results',
  pointType: 'Point type',
  typeAll: 'All',
  typeLockers: 'Lockers',
  typePoints: 'Points',
  only247: 'Open 24/7',
  onlyOpenNow: 'Open now',
  carriers: 'Carriers',
  resetFilters: 'Reset filters',
  freshnessHeading: 'Data freshness and export',
  freshnessTitle: 'Data freshness details',
  loadingData: 'Loading data…',
  exportTitle: 'Export points or add them to your maps',
  exportLabel: 'Export points',
  export: 'Export',
  footerCode: 'Code:',
  footerData: 'Data:',
  footerSources:
    'Data comes from public carrier sources; missing details and location corrections come from OpenStreetMap and PRG (GUGiK). Map © OpenStreetMap contributors.',
  opensInNewTab: '(opens in a new tab)',
  mapSection: 'Map',
  mapLabel: 'Map of pickup points. Arrow keys move the map, plus and minus zoom.',
  searchAndFilters: 'Search and filters',
  loadingPoints: 'Loading points…',
  noPointsForFilters: 'No points match the selected filters',
  closeCard: 'Close point details',
  close: 'Close',
  statusTitle: 'Source status and data freshness',
  exportsTitle: 'Add points to your maps and navigation',

  noClipboard: 'Clipboard unavailable',
  copyFailed: 'Could not copy',
  copied: 'Copied!',
  copy: 'Copy',
  copyGps: 'Copy GPS',
  copyCodeNote: (code) => `point code ${code}`,
  copyAddressNote: 'point address',
  noCarrierIndex: 'Could not load any carrier index',
  carriersFailed: (names) => `Data not loaded: ${names}.`,
  loadFailed: 'Could not load data. Refresh the page.',
  noLocalData: 'No local data',
  locating: 'Finding your location…',
  located: 'Your location is shown on the map.',
  activeFilters: (n) => enCount(n, 'active filter'),
  backToMap: 'Back to map',
  points: (n) => enCount(n, 'point'),
  pointsWord: (n) => (n === 1 ? 'point' : 'points'),
  lockers: (n) => enCount(n, 'locker'),
  activeCount: (n) => `${formatInt(n)} active`,
  results: (n) => `${enCount(n, 'search result')}. Use the up and down arrow keys.`,
  filtersMatch: (n) => `${enCount(n, 'point matches', 'points match')} the filters.`,
  noPointsAnnounce: 'No points match the selected filters.',
  lastUpdate: (when) => `Last update: ${when}`,
  noScans: 'No scans yet',
  total: 'Total',
  totalNote: ', all carriers',

  noData: 'no data',
  justNow: 'just now',
  minutesAgo: (n) => `${n} min ago`,
  hoursAgo: (n) => `${n} h ago`,
  daysAgo: (n) => `${enCount(n, 'day')} ago`,

  dayNames: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  closedDay: 'closed',
  alwaysOpen: 'Open 24/7',
  today: (value) => `Today: ${value}`,
  closedHoliday: 'closed (holiday)',
  openPill: 'Open',
  closedPill: 'Closed',

  typeLabel: 'Type:',
  locker: 'Locker',
  pickupPoint: 'Pickup point',
  wheelchair: 'Wheelchair accessible',
  codeLabel: 'Code:',
  addressLabel: 'Address:',
  partnerLabel: 'Partner:',
  locationLabel: 'Location:',
  loadingDetails: 'Loading details…',
  detailsFailed: 'Could not load the full point details.',
  osmFilled: 'Filled in from',
  osmAddress: 'address',
  osmDescription: 'location description',
  osmHours: 'opening hours',
  osmAccessibility: 'accessibility',
  navigate: 'Navigate',
  history: 'Change history',
  added: 'Added:',
  changed: 'Last change:',
  scanned: 'Last scan:',

  restoredType: 'point type',
  restoredOpenNow: 'open now',
  filtersAdjusted: (reasons) => `Filters adjusted (${reasons}) to show the point.`,
  mapShows: (place) => `The map shows: ${place}.`,
  showInCity: (n) => `Show ${enCount(n, 'point')} in this city`,
  hiddenByFilter: 'hidden by filter',
  searchAddress: (query) => `Search for the address “${query}” on the map`,
  noSuchName: 'No points with this name · press Enter or click',
  noMatches: 'No matching points. Enter a fuller code, city or address.',
  noNameAnnounce: 'No points with this name. Address search is available.',
  addressZoomed: 'Address shown on the map · click to centre',
  addressFound: (name) => `Address found: ${name}.`,
  loadingIndex: 'Loading the point database…',
  minChars: 'Enter at least 3 characters to search for an address.',
  addressNotFound: (query) => `Address “${query}” not found in Poland.`,
  waitBeforeSearch: 'Wait a moment before the next address search.',
  searchingAddress: (query) => `Searching for “${query}” on the map…`,
  geocodeRateLimit: 'Too many requests to Nominatim. Try again shortly.',
  geocodeError: 'The address search service returned an error.',
  geocodeBadResponse: 'Invalid response from the address service.',
  geocodeTimeout: 'The address service timed out.',
  geocodeOffline: 'Could not reach the address service (OSM Nominatim).',

  statusError: 'Error',
  statusNever: 'Never',
  lastGlobalScan: 'Last global scan:',
  activeTotal: 'Active points in total:',
  statusTableLabel: 'Source status table',
  statusCaption: 'Scan status and point count by carrier',
  carrier: 'Carrier',
  status: 'Status',
  active: 'Active',
  lastSuccess: 'Last successful scan',
  allegroNote:
    'Note: <strong>Allegro One Box</strong> is not fetched at the moment because of the DataDome anti-bot gate (HTTP 403). PaczkoMapa does not bypass anti-bot protection or CAPTCHA.',

  linkGpxLockers: 'GPX lockers',
  linkCsvAll: 'CSV all',
  kmzSummary: (files) => `${enCount(files, 'KMZ file')}, up to 2,000 points each`,
  exportNote: 'Zoom the map to your area and set the carrier filters, then download a file right in the browser.',
  exportEmpty: 'No points in the current map view. Zoom out or change the filters to enable view export.',
  exportOverLimit: (total, limit) =>
    `Points in view: ${formatInt(total)}. Browser export limit for GPX/GeoJSON/CSV: ${formatInt(limit)}. Zoom in or use the ready-made packs below. KMZ and VCF files export the points nearest the map centre.`,
  myMapsWarning:
    '<strong>Google My Maps note:</strong> the view has more than 2,000 points — the KMZ file saves the 2,000 nearest the map centre.',
  viewExportHeading: (n) => `1. Export the current map view (${enCount(n, 'point')})`,
  nearest2000: '2,000 nearest',
  contacts: 'Apple Contacts',
  contactsOver: '200 nearest',
  contactsMax: 'up to 200 points',
  guideMyMaps: (newTab) => `
            <li>Go to <a href="https://www.google.com/maps/d/" target="_blank" rel="noopener">google.com/maps/d${newTab}</a> → <em>Create a new map</em>.</li>
            <li>Click <em>Import</em> on a layer and upload the <code>.kmz</code> file (limit: 2,000 points per layer, 10 layers per map).</li>
            <li>The list also appears in the Google Maps app under <em>Saved → Maps</em>.</li>`,
  guideOsm: `
            <li>Download the <code>.gpx</code> file (it has colours and categories for OsmAnd).</li>
            <li>Open it on your phone in <strong>Organic Maps</strong>, <strong>CoMaps</strong> or <strong>OsmAnd</strong>.</li>
            <li>All points are saved as a separate offline bookmark layer.</li>`,
  guideApple: `Apple Maps cannot import KML/GPX files into Guides. You can:
            (a) open any point with the <em>Apple Maps</em> button,
            (b) import a <code>.vcf</code> into Contacts (up to 200 points), or
            (c) use the free <strong>Organic Maps</strong> / <strong>OsmAnd</strong> app with a <code>.gpx</code> file.`,
  packsHeading: '2. Ready-made nationwide packs',
  packsTableLabel: 'Download packs table',
  packsCaption: 'Ready-made nationwide packs by carrier',
  download: 'Download',
  staticApi: 'Static JSON API:',
  exportedKmzPartial: (n, total) =>
    `Exported ${formatInt(n)} of ${formatInt(total)} points nearest the map centre (Google My Maps layer limit).`,
  exportedVcfPartial: (n, total) =>
    `Exported ${formatInt(n)} of ${formatInt(total)} points nearest the map centre (.vcf file limit).`,
  downloaded: (format, n) => `Downloaded ${format} (${enCount(n, 'point')}).`,

  myLocation: 'My location',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  locationDenied: 'Location access was denied.',
  locationFailed: 'Could not find your location.',
  searchedAddress: (name) => `Searched address: ${name}`,
  zoomCluster: 'zoom in',

  fileView: 'PaczkoMapa — view',
  fileMapView: 'PaczkoMapa — map view',
  filePoint: 'Point',
  fileData: 'Data',
  country: 'Poland',
};

const MESSAGES: Record<Lang, Messages> = { pl, en };

export function t(): Messages {
  return MESSAGES[current];
}

export function getLang(): Lang {
  return current;
}

export function getLocale(): string {
  return LOCALES[current];
}

export function setLang(lang: Lang): void {
  current = lang;
}

export function detectLang(stored: string | null, preferred: readonly string[]): Lang {
  if (stored === 'pl' || stored === 'en') return stored;
  for (const tag of preferred) {
    const base = tag.toLowerCase().split('-')[0];
    if (base === 'pl' || base === 'en') return base;
  }
  return preferred.length > 0 ? 'en' : 'pl';
}

export function loadLang(): Lang {
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    stored = null;
  }
  return detectLang(stored, navigator.languages ?? []);
}

export function storeLang(lang: Lang): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
    return true;
  } catch {
    return false;
  }
}

export function applyStaticTranslations(root: Document): void {
  const messages = t() as unknown as Record<string, string>;
  root.documentElement.lang = current;
  root.title = messages['docTitle']!;
  root.getElementById('btn-lang')?.setAttribute('lang', current === 'pl' ? 'en' : 'pl');
  root.querySelector('meta[name="description"]')?.setAttribute('content', messages['docDescription']!);
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    el.textContent = messages[el.dataset['i18n']!]!;
  });
  root.querySelectorAll<HTMLElement>('[data-i18n-attr]').forEach((el) => {
    for (const pair of el.dataset['i18nAttr']!.split(';')) {
      const [attr, key] = pair.split(':');
      el.setAttribute(attr!, messages[key!]!);
    }
  });
}
