# Licencjonowanie / Licensing — PaczkoMapa

Projekt **PaczkoMapa** korzysta z **podwójnej licencji copyleft** (kod osobno, baza danych osobno), zgodnej ze standardami Open Source / Open Data:

| Zasób | Licencja | Plik z pełnym tekstem |
| :--- | :--- | :--- |
| Kod źródłowy (scrapery, eksportery, CLI, API, aplikacja WWW, skrypty) | **GNU AGPL-3.0-or-later** | [LICENSE](./LICENSE) |
| Zbiór danych (`data/`, eksportowane paczki GeoJSON/GPX/KML/KMZ/OSM/CSV/VCF) | **ODbL-1.0** (Open Database License) | [DATA-LICENSE](./DATA-LICENSE) |

---

## Dlaczego AGPL-3.0-or-later + ODbL-1.0? (PL)

1. **Ochrona przed zamkniętymi wrapperami „AI slop" i komercyjnym pasożytnictwem.**
   W odróżnieniu od MIT czy Apache-2.0, licencja **GNU AGPL-3.0** zawiera tzw. klauzulę sieciową (Sekcja 13). Oznacza to, że każdy, kto uruchomi zmodyfikowaną wersję PaczkoMapy (lub wbuduje jej kod w aplikację internetową, usługę SaaS, API lub generator „AI"), **musi udostępnić cały kod źródłowy swojego serwisu na tej samej licencji AGPL-3.0**. Nie można po cichu zabrać kodu, dokleić abonamentu i zamknąć źródeł.
2. **Spójność danych z OpenStreetMap.**
   Dane lokalizacyjne w `data/` są publikowane na **ODbL-1.0** — dokładnie tej samej licencji, z której korzysta projekt **OpenStreetMap**. Każdy może je przeglądać, pobierać, eksportować do OsmAnd/Organic Maps/Google My Maps i współtworzyć, ale:
   - musi podać źródło (*atrybucja*: „PaczkoMapa — paczkomapa.wojciech-duda.com, ODbL-1.0"),
   - musi opublikować każdą zmodyfikowaną lub rozszerzoną bazę danych na tej samej licencji **ODbL-1.0** (*Share-Alike*),
   - nie może ukrywać pochodnej bazy za zamkniętym API ani stosować DRM uniemożliwiającego odtworzenie danych.
3. **Prawdziwe Open Source i świadomy wybór granic.**
   Zarówno **AGPL-3.0**, jak i **ODbL-1.0** są prawdziwymi otwartymi licencjami (uznanymi odpowiednio przez OSI/FSF i Open Knowledge Foundation). Nie zakazują same w sobie użycia komercyjnego ani AI — **zmuszają jednak do pełnej otwartości (copyleft)**, co w praktyce odstrasza zamknięte klony nastawione na szybki zysk bez wkładu w społeczność.
   - *Alternatywa do rozważenia później:* Jeśli w przyszłości zechcesz całkowicie zakazać komercyjnego użycia zbioru danych (kosztem utraty kompatybilności z OpenStreetMap i ścisłą definicją Open Data), rozważ zmianę licencji danych z ODbL-1.0 na **CC BY-NC-SA 4.0**. Dla kodu nie istnieje licencja „open source non-commercial" uznawana przez OSI (tzw. *Source-Available*, np. PolyForm Noncommercial, nie jest już Open Source).

### Znaki towarowe i zastrzeżenie dotyczące danych przewoźników

Nazwy i znaki towarowe takie jak **InPost**, **Paczkomat**, **ORLEN Paczka**, **Poczta Polska**, **Pocztex**, **DPD**, **GLS**, **DHL**, **Żabka** oraz pozostałe marki partnerów należą do ich odpowiednich właścicieli i są używane w projekcie wyłącznie w celach informacyjnych i identyfikacyjnych.

Dane są pozyskiwane wyłącznie z publicznie dostępnych, niewymagających uwierzytelniania źródeł informacyjnych. Projekt nie jest powiązany z żadnym z wymienionych przewoźników ani przez nich autoryzowany.

---

## English Summary

- **Source code:** Licensed under **GNU Affero General Public License v3.0 or later (`AGPL-3.0-or-later`)** — see [LICENSE](./LICENSE). Any modified version operated as a network service/SaaS/API must make its complete corresponding source code available under AGPL-3.0.
- **Database (`data/`):** Licensed under **Open Database License (`ODbL-1.0`)** — see [DATA-LICENSE](./DATA-LICENSE), matching OpenStreetMap's licensing family (Attribution + Share-Alike, no closed derivative databases).
- **Trademarks:** Carrier names and logos remain the property of their respective owners and are used purely for identification. PaczkoMapa is an independent, unofficial open-source project.
- **Note on non-commercial alternatives:** Both AGPL-3.0 and ODbL-1.0 remain genuine Open Source / Open Data licenses. If non-commercial restriction on the dataset is ever desired over OSM compatibility, `CC BY-NC-SA 4.0` is the standard trade-off.
