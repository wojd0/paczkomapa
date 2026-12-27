# PaczkoMapa

Agregator lokalizacji paczkomatów i punktów odbioru w Polsce z automatyczną aktualizacją, eksportem do aplikacji mapowych, API (statycznym i HTTP) oraz mapą WWW (`paczkomapa.wojciech-duda.com`).

## Obsługiwani przewoźnicy

| ID | Przewoźnik | Źródło danych |
| :--- | :--- | :--- |
| `inpost` | InPost | `api-pl-points.easypack24.net/v1/points` |
| `orlen` | ORLEN Paczka | `api.orlenpaczka.pl/WebServicePwRProd/WebServicePwR.asmx` |
| `poczta_polska` | Poczta Polska / Pocztex | `odbiorwpunkcie.poczta-polska.pl/pliki-owp.php?t=csvK48S` |
| `dpd` | DPD Pickup | `pudofinder.dpd.com.pl` |
| `gls` | GLS Poland | `mapa.gls-poland.com` |
| `dhl` | DHL eCommerce | `parcelshop.dhl.pl` |

## Działanie projektu

- **Pobieranie i przechowywanie danych:** dane każdego przewoźnika trafiają do pliku `data/carriers/<carrier>.jsonl` z polami `created_at`, `updated_at` (na podstawie skrótu `content_hash`) i `removed_at`. Daty ostatnich skanów i statystyki zmian zapisywane są w `data/meta.json` oraz `data/carriers/<carrier>.meta.json` i dołączane jako `last_scanned_at` w API oraz eksportach.
- **Uzupełnianie z OpenStreetMap:** `scrape` pobiera też punkty z OSM (Overpass) do `data/osm/pois.jsonl` (opcja `--no-osm` to wyłącza). OSM wypełnia tylko puste pola (adres, opis miejsca, godziny, dostępność), a pliki `data/carriers/` pozostają bez zmian. Korekty współrzędnych opisuje sekcja CLI. Uzupełnione pola są oznaczone w polu `osm` (`id`, `fields`).
- **API i strona WWW:** polecenie `build-site` generuje statyczne API v1 (shardy i indeksy), paczki eksportowe oraz aplikację webową (Leaflet + OpenStreetMap). Serwer `serve` udostępnia dodatkowo dynamiczne REST API (Hono).
- **Eksporty mapowe:**
  - `.kmz` — podzielone na warstwy ≤ 2 000 punktów i < 5 MB (Google My Maps)
  - `.gpx` — z ikonami i kolorami punktów (OsmAnd, Organic Maps, Garmin)
  - `.geojson`, `.osm` — z tagami `amenity=parcel_locker` (OpenStreetMap, JOSM, QGIS)
  - `.csv`, `.vcf` — eksport tabelaryczny i wizytówki kontaktowe (m.in. Apple Maps)

## Uruchomienie

Wymagania: **Node.js >= 22**, **pnpm**.

```bash
pnpm install
pnpm scrape      # pobranie danych od przewoźników do data/
pnpm status      # podgląd liczby punktów i dat ostatnich skanów
pnpm build-site  # budowa statycznego API, eksportów i strony WWW
pnpm serve       # lokalny serwer HTTP API i WWW (http://127.0.0.1:3000)
```

Dodatkowe komendy CLI (`pnpm paczkomapa …`):

- `scrape [--carrier inpost,orlen] [--enrich-budget 5000] [--dhl-enrich-budget 250] [--force] [--no-osm] [--no-geocode]`
  - Po skanie dla województwa małopolskiego pobierane są punkty adresowe PRG (GUGiK) do `data/geocodes.json`, a sklepy i poczty z OSM dopasowywane po adresie do `data/osm/addresses.json`.
  - Kolejność źródeł lokalizacji w API i eksportach:
    1. Ręczna poprawka (`data/overrides.json`, `{"<carrier>:<id>": [lat, lon]}`).
    2. Automat w OSM z tą samą marką i kodem.
    3. Współrzędne przewoźnika. Zastępuje je tylko zgodność innych przewoźników, obiekt OSM o tym samym adresie i nazwie albo adres PRG (w tej kolejności). Obiekt OSM w promieniu 50 m potwierdza pozycję przewoźnika.
  - Zgodność przewoźników wymaga co najmniej 2 niezależnych źródeł (identyczne współrzędne to jedno źródło). Przy dwóch równorzędnych miejscach punkty zostają.
  - Automaty InPost koryguje tylko ręczna poprawka albo kod z OSM.
  - Punkt odbioru zostaje, jeśli OSM pokazuje sklep o tej nazwie przy pozycji przewoźnika (`data/osm/names.json`).
  - Przesunięcie o ponad 2 km wymaga dwóch zgodnych źródeł.
- `export [--out exports-out] [--format all|geojson|gpx|kml|kmz|osm|csv|vcf] [--carrier …] [--type locker|pudo] [--city Warszawa] [--lat 52.23 --lon 21.01 --radius-km 5]`
- `build-web-data [--out packages/web/public] [--no-exports]`
- `serve [--port 3000] [--host 127.0.0.1]`
- `daemon [--at 22:30] [--tz Europe/Warsaw] [--interval-hours N] [--serve] [--port 3000] [--run-now]`
- `status`

Testy i sprawdzanie typów: `pnpm typecheck`, `pnpm test`.

## Dokumentacja

- [docs/API.md](./docs/API.md) — statyczne i dynamiczne REST API v1
- [docs/INTEGRATIONS.md](./docs/INTEGRATIONS.md) — import eksportów do aplikacji mapowych
- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — architektura monorepo i format danych
- [CONTRIBUTING.md](./CONTRIBUTING.md) — dodawanie przewoźników i zgłaszanie zmian
- [LICENSING.md](./LICENSING.md) — szczegóły licencji

## Licencje

- Kod źródłowy: **GNU AGPL-3.0-or-later** ([LICENSE](./LICENSE))
- Zbiór danych (`data/`, eksporty): **ODbL-1.0** ([DATA-LICENSE](./DATA-LICENSE))
