# Jak pomagać (Contributing)

Dziękujemy za zainteresowanie projektem **PaczkoMapa**!

## Licencja wkładu

- Wszelki kod źródłowy dodawany do repozytorium jest objęty licencją **GNU AGPL-3.0-or-later** ([LICENSE](./LICENSE)).
- Dane i poprawki w katalogu `data/` są objęte licencją **ODbL-1.0** ([DATA-LICENSE](./DATA-LICENSE)).

## Zasady dotyczące źródeł danych

1. **Tylko publiczne, legalnie dostępne endpointy** niewymagające logowania ani prywatnych kluczy API.
2. **Żadnego omijania zabezpieczeń antybotowych, CAPTCHA ani limitów zapytań.** Jeśli przewoźnik wprowadzi bramkę typu DataDome/Cloudflare Challenge, nie próbujemy jej obchodzić.
3. Używaj uprzejmej współbieżności i opóźnień (`mapWithConcurrency` w `packages/scrapers/src/http.ts`) oraz identyfikacyjnego `User-Agent`.

## Jak dodać nowego przewoźnika

1. Dodaj identyfikator i metadane przewoźnika w `packages/core/src/types.ts` (`CARRIER_IDS`, `CARRIER_INFO`).
2. Utwórz adapter w `packages/scrapers/src/carriers/<id>.ts` z czystą funkcją `parse*` (oddzieloną od HTTP).
3. Zarejestruj scraper w `packages/scrapers/src/runner.ts`.
4. Dodaj metadane koloru i nazwy w `packages/web/src/types.ts`.
5. Napisz testy jednostkowe dla parsera w `packages/scrapers/src/__tests__/scrapers.test.ts`.
6. Uruchom weryfikację:
   ```bash
   pnpm typecheck
   pnpm test
   pnpm build
   ```
