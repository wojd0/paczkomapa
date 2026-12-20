# PaczkoMapa

Otwartoźródłowy agregator lokalizacji paczkomatów i punktów odbioru w Polsce — z codzienną aktualizacją, przejrzystym śledzeniem świeżości danych, gotowym eksportem do popularnych aplikacji mapowych (**Google My Maps**, **OsmAnd**, **Organic Maps**, **OpenStreetMap / JOSM**, **Apple Maps / Kontakty**) oraz lekką stroną WWW na bazie **Leaflet + OpenStreetMap** (`paczkomapa.wojciechduda.com`).

> **Projekt jest obecnie przygotowany lokalnie.** Nic nie zostało jeszcze opublikowane na GitHubie ani wdrożone na domenie.

---

## Licencje (dlaczego AGPL-3.0 + ODbL-1.0?)

| Zasób | Licencja | Plik |
| :--- | :--- | :--- |
| Kod źródłowy | **GNU AGPL-3.0-or-later** | [LICENSE](./LICENSE) |
| Zbiór danych (`data/`, eksporty) | **ODbL-1.0** | [DATA-LICENSE](./DATA-LICENSE) |

Szczegółowe uzasadnienie (w tym dlaczego AGPL-3.0 + ODbL-1.0 utrudniają tworzenie zamkniętych aplikacji typu „AI slop", zachowując prawdziwe Open Source / Open Data) znajduje się w pliku [LICENSING.md](./LICENSING.md).

---

## Obsługiwani przewoźnicy

Wszystkie dane pochodzą wyłącznie z publicznych, niewymagających logowania źródeł informacyjnych. **Projekt nie obchodzi zabezpieczeń antybotowych ani CAPTCHA.**

| ID | Przewoźnik | Źródło | Szczegóły |
| :--- | :--- | :--- | :--- |
| `inpost` | InPost | `api-pl-points.easypack24.net/v1/points` | Pełne dane (adres, godziny, 24/7, opis, dostępność, funkcje, zdjęcie) |
| `orlen` | ORLEN Paczka | `api.orlenpaczka.pl/WebServicePwRProd/WebServicePwR.asmx` | Pełne dane w 1 zapytaniu SOAP |
| `poczta_polska` | Poczta Polska / Pocztex | `odbiorwpunkcie.poczta-polska.pl/pliki-owp.php?t=csvK48S` | Oficjalny ZIP CSV (`cp1250`), pełne dane w 1 pobraniu |
| `dpd` | DPD Pickup | `pudofinder.dpd.com.pl/ajax/search?lang=pl` + `/ajax/points/details` | Lista + przyrostowe wzbogacanie szczegółów (batch 200) |
| `gls` | GLS Poland | `mapa.gls-poland.com/data/v4.0/country/parcels_PL.json` + batch API | Lista + przyrostowe wzbogacanie szczegółów (batch 50) |
| `dhl` | DHL eCommerce | `parcelshop.dhl.pl/mapa/points` + `/mapa/point?id=` | Lista + uprzejme przyrostowe wzbogacanie (priorytet: `ecobox`) |

**Czego celowo nie ma:**
- **Allegro One Box** — publiczny endpoint mapowy jest chroniony bramką antybotową **DataDome (HTTP 403)**. Nie obchodzimy tych zabezpieczeń.

Aktualne liczby punktów, daty ostatniego skanu i różnice (`+dodane / ~zmienione / -usunięte`) znajdują się w `data/meta.json` oraz pod komendą `pnpm status`.

---

## Szybki start

Wymagania: **Node.js >= 22**, **pnpm**.

```bash
pnpm install
pnpm typecheck
pnpm test

# Pobierz aktualne dane od wszystkich przewoźników (zapis do data/)
pnpm scrape

# Sprawdź stan i świeżość danych
pnpm status

# Wygeneruj statyczne API v1, kompaktowe indeksy mapy i paczki eksportowe
pnpm build-site

# Uruchom lokalny serwer HTTP API + stronę WWW (domyślnie http://127.0.0.1:3000)
pnpm serve
```

### Komendy CLI (`pnpm paczkomapa …`)

- `scrape [--carrier inpost,orlen] [--enrich-budget 5000] [--dhl-enrich-budget 250] [--force]`
- `export [--out exports-out] [--format all|geojson|gpx|kml|kmz|osm|csv|vcf] [--carrier …] [--type locker|pudo] [--city Warszawa] [--lat 52.23 --lon 21.01 --radius-km 5]`
- `build-web-data [--out packages/web/public] [--no-exports]`
- `serve [--port 3000] [--host 127.0.0.1]`
- `daemon [--at 22:30] [--tz Europe/Warsaw] [--interval-hours N] [--serve] [--port 3000] [--run-now]`
- `status`

---

## Śledzenie świeżości bez zaśmiecania gita

Każdy punkt w `data/carriers/<carrier>.jsonl` przechowuje:
- `created_at` — kiedy punkt został po raz pierwszy wykryty,
- `updated_at` — kiedy faktycznie zmieniły się jego dane lub status (`content_hash` — 16 znaków SHA-256),
- `removed_at` — kiedy zniknął z listy przewoźnika (`null` dla aktywnych).

Aby **nie modyfikować codziennie 160 000 linii w gicie**, pole `last_scanned_at` **nie jest zapisywane w pojedynczych wierszach JSONL**. Zamiast tego daty skanu (`last_success_at`, `last_scan_finished_at`, `last_diff`) trafiają do `data/carriers/<carrier>.meta.json` i `data/meta.json` i są **automatycznie wstrzykiwane** jako `last_scanned_at` w API HTTP, statycznych shardach `/api/v1/shards/...`, eksportach oraz karcie punktu na stronie WWW.

---

## Integracje mapowe

Zobacz pełny poradnik: [docs/INTEGRATIONS.md](./docs/INTEGRATIONS.md).
- **Google My Maps:** paczki `.kmz` dzielone automatycznie pod limit **≤ 2 000 punktów i < 5 MB** na warstwę.
- **OsmAnd / Organic Maps / CoMaps / Garmin:** pliki `.gpx` z ikonami i kolorami OsmAnd.
- **OpenStreetMap / JOSM / QGIS:** `.geojson` (z tagami `amenity=parcel_locker`) i `.osm` (tymczasowe ujemne ID, bez `action="modify"`).
- **Apple Maps:** brak natywnego masowego importu KML/GPX do Przewodników — obsługujemy linki `maps.apple.com`, karty kontaktów `.vcf` (do 200 pkt) oraz zalecamy Organic Maps / OsmAnd na iOS.

---

## Dokumentacja

- [docs/API.md](./docs/API.md) — statyczne i dynamiczne REST API v1
- [docs/INTEGRATIONS.md](./docs/INTEGRATIONS.md) — instrukcje dodawania punktów do map i nawigacji
- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — architektura monorepo, format danych i zabezpieczenia
- [CONTRIBUTING.md](./CONTRIBUTING.md) — jak dodać nowego przewoźnika lub zgłosić poprawkę
- [LICENSING.md](./LICENSING.md) — polityka licencyjna AGPL-3.0 + ODbL-1.0

---

## English Overview

**PaczkoMapa** is an open-source aggregator of Polish parcel lockers and PUDO pickup points (InPost, ORLEN Paczka, Poczta Polska / Pocztex, DPD, GLS, DHL eCommerce) with daily background updates, explicit freshness timestamps (`created_at`, `updated_at`, `last_scanned_at`), zero-server static API v1 + optional Hono HTTP API, export packs for Google My Maps (auto-chunked ≤ 2,000 points KMZ), OsmAnd/Organic Maps (GPX), OSM/JOSM (`.geojson`/`.osm`), and Apple Maps (`.vcf`/deep links), plus a fast Leaflet + Supercluster web map.
Code: **GNU AGPL-3.0-or-later**. Dataset: **ODbL-1.0**.
