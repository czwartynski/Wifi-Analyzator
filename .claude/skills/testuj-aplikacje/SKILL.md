---
name: testuj-aplikacje
description: Pełne sprawdzenie WiFi Analizatora agentami testującymi. Użyj, gdy pada prośba o przetestowanie aplikacji, po większej zmianie albo przed wydaniem nowej wersji.
---
1. Uruchom `npm test` i `npm run test:ui` (na Linuksie przez `xvfb-run -a`). Jeśli coś nie przechodzi, najpierw to napraw.
2. Uruchom równolegle agentów, których dotyczy zmiana, a przed wydaniem wszystkich:
   - `tester-skanowania`: dane o nadajnikach;
   - `tester-ochrony`: podróbki, alarmy, router, ocena, urządzenia;
   - `tester-interfejsu`: wygląd i obsługa;
   - `tester-prywatnosci`: bezpieczeństwo samej aplikacji i repozytorium;
   - `tester-paczek`: tylko gdy w `dist/` są aktualne paczki.
3. Każde zgłoszenie potwierdź samodzielnie w kodzie. Potwierdzone napraw i dopisz test, który bez poprawki nie przechodzi.
4. Powtórz testy. Jeśli zmienił się kod aplikacji, zbuduj paczki od nowa (skill `buduj-paczki`).
5. Napisz użytkownikowi po polsku, co naprawiono i czego nie da się potwierdzić bez prawdziwego urządzenia.
