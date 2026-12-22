---
name: buduj-paczki
description: Buduje paczki WiFi Analizatora do pobrania dla Windows, macOS i Androida. Użyj, gdy pada prośba o zbudowanie, wydanie lub wysłanie aplikacji.
---
1. `npm ci && npm run prepare-natives && npm run icons` (za pierwszym razem). `icons` wymaga pakietu playwright z przeglądarką Chromium.
2. Podnieś `version` w package.json oraz `versionCode` i `versionName` w android/AndroidManifest.xml. Bez wyższego versionCode Android nie zainstaluje aktualizacji.
3. `npm run build:desktop`. Poza Makiem potrzebny jest `rcodesign` (zmienna RCODESIGN), bo Mac z Apple Silicon nie uruchomi niepodpisanej aplikacji.
4. `npm run build:android`. Klucz `android/release.keystore` musi być ten sam co poprzednio, inaczej telefon odrzuci aktualizację. Nie dodawaj go do gita.
5. Sprawdź wynik agentem `tester-paczek`. Paczki są w `dist/`.
