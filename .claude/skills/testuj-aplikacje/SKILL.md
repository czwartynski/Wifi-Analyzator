---
name: testuj-aplikacje
description: Pełne sprawdzenie WiFi Analizatora trzema agentami. Użyj, gdy pada prośba o przetestowanie aplikacji, po większej zmianie albo przed wydaniem nowej wersji.
---
1. Uruchom `npm test`. Jeśli coś nie przechodzi, najpierw to napraw.
2. Uruchom równolegle agentów `tester-skanowania`, `tester-interfejsu` i, jeśli w `dist/` są aktualne paczki, `tester-paczek`.
3. Każde zgłoszenie potwierdź samodzielnie w kodzie. Potwierdzone napraw i dopisz test, który bez poprawki nie przechodzi.
4. Powtórz testy. Jeśli zmienił się kod aplikacji, zbuduj paczki od nowa (skill `buduj-paczki`).
5. Napisz użytkownikowi po polsku, co naprawiono i czego nie da się potwierdzić bez prawdziwego urządzenia.
