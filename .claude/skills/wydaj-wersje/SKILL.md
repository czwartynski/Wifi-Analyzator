---
name: wydaj-wersje
description: Przygotowuje nową wersję WiFi Analizatora do wydania - testy, paczki, opis zmian, wysłanie kodu na GitHuba i wydanie (Release). Użyj, gdy pada prośba o wydanie wersji, wrzucenie na GitHuba lub opublikowanie paczek.
---
1. Sprawdź `git status` i `git log origin/main..`. Nie wydawaj z niezapisanymi zmianami.
2. Użyj skilla `testuj-aplikacje`, a potem `buduj-paczki` (podnosi numer wersji).
3. Sprawdź, że do gita nie trafia nic z `dist/`, `build/` ani `*.keystore`. Repozytorium jest publiczne.
4. Zapisz zmiany i wyślij je na GitHuba, jeśli użytkownik o to prosi. Nigdy nie nadpisuj historii na `main`.
5. Napisz opis wydania po polsku:
   - co nowego, z punktu widzenia użytkownika;
   - tabela: system, plik, pierwsze uruchomienie (z README);
   - co sprawdzono na prawdziwym sprzęcie, a co tylko na danych przykładowych;
   - sumy: `sha256sum dist/*.zip dist/*.apk`.
6. Wydanie ze znacznikiem `vX.Y.Z` publikuj tylko za wyraźną zgodą użytkownika. Dołącz paczki na Maca, Windows i Androida. Nigdy nie dołączaj `release.keystore`.
7. Jeśli sesja nie ma prawa tworzyć wydań (błąd 403), nie obchodź tego. Daj użytkownikowi opis, paczki i odnośnik `https://github.com/czwartynski/Wifi-Analyzator/releases/new?tag=vX.Y.Z&target=main`.
