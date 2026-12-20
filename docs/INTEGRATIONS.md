# Integracje mapowe — PaczkoMapa

Ten poradnik opisuje, jak dodać punkty PaczkoMapy do najpopularniejszych map i aplikacji nawigacyjnych.

---

## 1. Google My Maps (lista punktów w Google Maps)

**Ograniczenia Google My Maps:**
- maksymalnie **2 000 punktów na warstwę / plik KML/KMZ**,
- maksymalnie **10 warstw / 10 000 punktów na jedną mapę**,
- maksymalny rozmiar pliku: **5 MB**.

Dlatego PaczkoMapa automatycznie dzieli większe zbiory na pliki **`.kmz` ≤ 2 000 punktów** (w katalogu `exports/google-mymaps/<carrier>/`), a eksport z widoku mapy WWW automatycznie respektuje limit 2 000 punktów.

**Jak zaimportować:**
1. Pobierz plik `.kmz` (ze strony WWW dla swojego obszaru lub z gotowych paczek).
2. Wejdź na [https://www.google.com/maps/d/](https://www.google.com/maps/d/) i kliknij **Utwórz nową mapę**.
3. Na domyślnej warstwie kliknij **Importuj** i wybierz plik `.kmz`.
4. (Opcjonalnie) Dodaj kolejną warstwę dla drugiego przewoźnika lub kolejnej części (`-part2.kmz`).
5. W aplikacji **Google Maps** na telefonie wejdź w **Zapisane → Mapy** i włącz swoją mapę PaczkoMapy.

---

## 2. OsmAnd (Android / iOS)

PaczkoMapa generuje pliki **GPX 1.1** z rozszerzeniami `xmlns:osmand="https://osmand.net"` (kolory marek, ikony `amenity_parcel_locker` i kategorie `<type>`).

**Jak zaimportować:**
1. Pobierz plik `.gpx` (np. `inpost-lockers.gpx` lub eksport z widoku mapy).
2. Otwórz plik na telefonie i wybierz **OsmAnd** (lub umieść go w katalogu `tracks/`).
3. Zaimportuj jako **ulubione punkty / trasa (waypoints)** — punkty pojawią się na mapie offline.

---

## 3. Organic Maps / CoMaps (Android / iOS)

**Jak zaimportować:**
1. Pobierz plik `.gpx` (lub `.kmz`).
2. Wyślij plik na telefon (np. AirDrop, LocalSend, komunikator) lub pobierz bezpośrednio w przeglądarce.
3. Kliknij plik i wybierz **Otwórz w Organic Maps / CoMaps**.
4. Punkty zostaną dodane jako osobna lista zakładek (offline, z wyszukiwaniem i nawigacją).

---

## 4. OpenStreetMap / JOSM / QGIS

PaczkoMapa eksportuje:
- **`.geojson` z tagami OSM** (`amenity=parcel_locker`, `post_office=post_partner`, `brand`, `operator`, `ref`, `addr:*`, `opening_hours`, `wheelchair`, `check_date`, `source=PaczkoMapa (ODbL-1.0)`),
- **`.osm` XML 0.6** z ujemnymi tymczasowymi ID węzłów i bez `action="modify"` (jako bezpieczna warstwa referencyjna).

> **Ważne dla edytorów OpenStreetMap:** Nie wgrywaj całych plików `.osm` automatycznie do głównej bazy OSM! Zgodnie z [OSM Import Guidelines](https://wiki.openstreetmap.org/wiki/Import/Guidelines), każdy masowy import wymaga zgody przewoźnika/właściciela źródła i konsultacji ze społecznością OpenStreetMap Polska. Pliki świetnie sprawdzają się jako lokalna warstwa referencyjna w JOSM lub QGIS oraz do weryfikacji w terenie.

---

## 5. Apple Maps (iOS / macOS)

Apple Maps **nie obsługuje natywnego importu plików KML/GPX/CSV do Przewodników (Guides)** — nie istnieje przycisk „Importuj plik" w aplikacji Apple Maps.

Dostępne opcje w ekosystemie Apple:
1. **Bezpośrednie otwieranie punktu:** każdy punkt na stronie WWW i w API zawiera link `https://maps.apple.com/?ll=lat,lon&q=...`.
2. **Import do Kontaktów Apple (`.vcf`):** możesz wyeksportować do 200 punktów w formacie vCard 3.0 z polem `ADR`, `GEO` i linkiem Apple Maps. Po zaimportowaniu są one wyszukiwalne w Spotlight / Mapach.
3. **Najlepsza alternatywa offline na iOS:** bezpłatne, otwartoźródłowe aplikacje **Organic Maps** lub **OsmAnd**, które natychmiast importują pliki `.gpx` z PaczkoMapy.
