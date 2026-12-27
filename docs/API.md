# API v1 — PaczkoMapa

PaczkoMapa udostępnia **dwa spójne tryby API** korzystające z tego samego modelu danych i metadanych świeżości:

1. **Statyczne API JSON** (idealne pod Cloudflare Workers / CDN / `paczkomapa.wojciech-duda.com`, zero kosztów serwera).
2. **Dynamiczne HTTP API** (`pnpm serve` — serwer Hono z wyszukiwaniem po promieniu, bbox, tekście i eksporcie w locie).

---

## Wspólny model punktu (`ApiParcelPoint`)

```json
{
  "id": "inpost:WAW01A",
  "carrier": "inpost",
  "external_id": "WAW01A",
  "type": "locker",
  "status": "active",
  "name": "InPost Paczkomat WAW01A",
  "lat": 52.2297,
  "lon": 21.0122,
  "address": {
    "street": "Marszałkowska",
    "building": "100",
    "city": "Warszawa",
    "postal_code": "00-001",
    "voivodeship": "mazowieckie"
  },
  "location_description": "Przy sklepie",
  "opening_hours": "24/7",
  "is_24_7": true,
  "details_enriched": true,
  "content_hash": "0123456789abcdef",
  "created_at": "2026-12-20T16:15:00.000Z",
  "updated_at": "2026-12-20T16:15:00.000Z",
  "removed_at": null,
  "last_scanned_at": "2026-12-20T16:15:00.000Z"
}
```

Znaczenie pól czasowych:
- `created_at` — pierwsze pojawienie się punktu w bazie PaczkoMapy.
- `updated_at` — ostatnia faktyczna zmiana danych lub statusu (`content_hash`).
- `removed_at` — kiedy punkt zniknął z danych przewoźnika (`null`, gdy aktywny/nieaktywny).
- `last_scanned_at` — kiedy ostatnio poprawnie przeskanowano danego przewoźnika (niezależnie od tego, czy ten konkretny punkt uległ zmianie).

---

## 1. Statyczne API (Cloudflare / CDN)

Generowane przez `pnpm build-web-data` (zawierają wyłącznie punkty ze statusem `active`):

- `GET /api/v1/meta.json` — globalny status, liczba aktywnych punktów, `last_scan_at`, statystyki przewoźników.
- `GET /api/v1/carriers.json` — lista przewoźników z kolorami, statusem, URL-ami indeksów i shardów.
- `GET /data/index/<carrier>.compact.json` — kompaktowy indeks mapowy (słowniki miast i godzin otwarcia + tablica krotek `[external_id, lat_e5, lon_e5, type_num, name, city_idx, postal, is_24_7, hours_idx]`).
- `GET /api/v1/shards/<carrier>/<00..3f>.json` — 64 deterministyczne shardy FNV-1a zawierające pełne obiekty `ApiParcelPoint` (kluczowane przez `external_id`).
- `GET /exports/manifest.json` — lista gotowych plików GPX, GeoJSON OSM, CSV oraz paczek Google My Maps KMZ.

Algorytm wyboru shardu (FNV-1a 32-bit na pełnym `id`, np. `inpost:WAW01A`):

```ts
function shardBucketForId(id: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return ((hash >>> 0) & 0x3f).toString(16).padStart(2, '0');
}
```

---

## 2. Dynamiczne HTTP API (`pnpm serve`)

- `GET /health` — stan serwera, czas załadowania danych, `last_scan_at`, `total_active`.
- `GET /api/v1/meta` — globalne metadane.
- `GET /api/v1/carriers` — lista i status przewoźników.
- `GET /api/v1/points` — wyszukiwanie przestrzenne i tekstowe:
  - `lat`, `lon`, `radius_km` (domyślnie `5`, max `50`) — sortowane po odległości (`distance_km`)
  - `bbox=minLon,minLat,maxLon,maxLat`
  - `q=<fraza>` (kod, nazwa, miasto, ulica, kod pocztowy, partner)
  - `city=<miasto>`
  - `carrier=inpost,orlen`
  - `type=locker|pudo`
  - `is_24_7=true`
  - `include_removed=true`
  - `limit` (domyślnie `50`, max `500`), `offset`
- `GET /api/v1/points/:id` — pełne dane punktu (URL-encoded ID, np. `/api/v1/points/inpost%3AWAW01A`) wraz z linkami `google_maps`, `apple_maps`, `openstreetmap`.
- `GET /api/v1/export?format=geojson|gpx|kml|kmz|osm|csv|vcf&...` — eksport filtrowanego wyniku w locie (limity: KML/KMZ max 2 000 pkt, VCF max 200 pkt).

---

## Licencja danych

Dane zwracane przez API podlegają licencji **ODbL-1.0** — wymagana jest atrybucja („PaczkoMapa, ODbL-1.0") oraz publikowanie pochodnych baz danych na tej samej licencji.
