# Architektura — PaczkoMapa

## Struktura monorepo (`pnpm workspaces`)

```
paczkomapa/
├── data/                        # Śledzony w gicie zbiór danych (ODbL-1.0)
│   ├── meta.json                # Globalne statystyki i timestamp ostatniego skanu
│   └── carriers/
│       ├── <carrier>.jsonl      # Kanoniczne punkty (1 linia = 1 punkt, posortowane po id)
│       └── <carrier>.meta.json  # Metadane i diff ostatniego skanu przewoźnika
├── packages/
│   ├── core/                    # Typy, Zod, normalizacja, SHA-256, merge, storage, geo/shard
│   ├── scrapers/                # Uprzejmy klient HTTP + 6 adapterów + runner
│   ├── exporters/               # GeoJSON/OSM, GPX, KML/KMZ, OSM XML, CSV, VCF, static API
│   ├── cli/                     # CLI (commander), serwer HTTP (Hono), harmonogram daemon
│   └── web/                     # Statyczna aplikacja WWW (Vite + Leaflet + Supercluster)
├── deploy/                      # Jednostki systemd
├── wrangler.toml                # Konfiguracja Cloudflare Workers (Static Assets)
├── .github/workflows/           # CI oraz codzienny scrape danych
└── docs/                        # Dokumentacja API, integracji i architektury
```

## Przepływ danych

1. **Pobieranie (`packages/scrapers`):** Każdy scraper pobiera listę punktów z publicznego endpointu przewoźnika. Dla przewoźników dwuetapowych (DPD, GLS, DHL) pobiera szczegóły przyrostowo z limitem (`--enrich-budget` / `--dhl-enrich-budget`) dla punktów, które nie mają jeszcze `details_enriched: true`.
2. **Scalanie (`packages/core/src/merge.ts`):**
   - Czysta, idempotentna funkcja `mergeCarrierPoints`.
   - Zachowuje wcześniej wzbogacone szczegóły (`carryForwardEnrichment`), jeśli dzisiejszy skan odświeżył tylko rekord podstawowy.
   - Zabezpieczenie przed awarią źródła (`OutageGuardError`): jeśli przewoźnik miał wcześniej `> 100` aktywnych punktów, a nowy skan zwrócił `< 50%`, merge zostaje przerwany bez utraty istniejącej bazy (do nadpisania tylko przez `--force`).
   - Liczy `content_hash` (16 znaków SHA-256 po polach semantycznych) — `updated_at` zmienia się wyłącznie przy faktycznej zmianie danych lub statusu.
   - Zapisuje pliki atomowo (`tmp` + `rename`) i deterministycznie sortuje wiersze po `id`.
3. **Budowanie paczki statycznej (`packages/exporters/src/static-api.ts`):**
   - Tworzy kompaktowe indeksy mapowe (`/data/index/<carrier>.compact.json`), gdzie miasta i godziny otwarcia są słownikowane, a współrzędne kodowane jako liczby całkowite `lat * 100_000`.
   - Dzieli pełne obiekty `ApiParcelPoint` (z wstrzykniętym `last_scanned_at`) na 64 shardy FNV-1a (`/api/v1/shards/<carrier>/<00..3f>.json`).
   - Generuje gotowe pliki do pobrania w `/exports/` (GPX, GeoJSON OSM, CSV, Google My Maps KMZ ≤ 2 000 pkt).
4. **Frontend (`packages/web`):**
   - Indeksuje wszystkie aktywne punkty (~160 000+) po stronie przeglądarki w **Supercluster** i renderuje wyłącznie widoczne klastry/markery SVG.
   - Szczegóły punktu dociąga na żądanie z odpowiedniego shardu JSON i cache'uje w pamięci.
   - Pozwala na eksport bieżącego widoku mapy całkowicie lokalnie w przeglądarce (bez obciążania serwera).
5. **Automatyzacja aktualizacji:**
   - GitHub Actions (`scrape-daily.yml` — codzienne uruchomienie o 21:00 UTC + commit zmian `data/` na `main`) + automatyczny build i deploy w Cloudflare Workers przy każdym pushu na `main`, albo
   - Własny VPS — `paczkomapa daemon` (Docker / Docker Compose) lub `systemd` timer (`deploy/systemd/*`).

## Uzupełnianie danych z OpenStreetMap

- Źródło: zapytanie Overpass o paczkomaty i punkty partnerskie w Polsce, zapisane w `data/osm/pois.jsonl`.
- Nakładka powstaje przy odczycie (`readApiPoints`). Pliki `data/carriers/*.jsonl` zawierają wyłącznie dane przewoźników.
- Dopasowanie: ten sam przewoźnik i ten sam kod punktu (`ref`) w promieniu 300 m. Bez kodu: ten sam typ punktu w promieniu 30 m, tylko gdy para jest jednoznaczna.
- Pole z danymi przewoźnika nigdy nie jest nadpisywane przez uzupełnienia.
- Współrzędne koryguje `alignPointsToAddress` (pilotaż: Małopolska), w kolejności: `data/overrides.json`, automat z OSM o tym samym kodzie, współrzędne przewoźnika. Te ostatnie zastępuje tylko zgodność innych przewoźników, obiekt OSM o tym samym adresie (`data/osm/addresses.json`) albo adres PRG (`data/geocodes.json`).
- Godziny z OSM są pomijane, gdy format jest złożony lub gdy przeczą całodobowości podanej przez przewoźnika.
- Nieudane pobranie z OSM zostawia poprzedni plik i nie przerywa skanu.
