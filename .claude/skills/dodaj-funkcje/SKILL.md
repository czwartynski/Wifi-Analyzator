---
name: dodaj-funkcje
description: Prowadzi przez dodanie lub zmianę funkcji w WiFi Analizatorze tak, żeby działała na Windows, macOS i Androidzie. Użyj, gdy pada prośba o nową funkcję, zakładkę, alert, dane systemowe albo poprawkę w kodzie aplikacji.
---
## Gdzie co jest

| Zmiana | Plik |
|---|---|
| Obliczenia i decyzje (bez interfejsu, testowalne w Node) | `src/ui/core.js` dane nadajnika, `guard.js` podróbki, `shield.js` połączenie, router i ocena, `watch.js` ping, urządzenia i kopia, `report.js` raport |
| Interfejs | `index.html`, `style.css`, `app.js` lista, kanały i okno raportu, `map.js` mapy, `tools.js` urządzenia, test, alerty, szukanie |
| Dane systemowe na komputerze | `src/native/windows.js`, `macos.js`, `lan.js` |
| Dane systemowe na Androidzie | `android/src/pl/wifianalizator/` |

## O czym łatwo zapomnieć

- Nowa funkcja `window.wifi` wymaga zmian w pięciu miejscach: `src/preload.js`, `src/main.js`, `src/native/demo.js`, `android/bridge.js` i kod Java. Czego Android nie umie, to interfejs ma jasno powiedzieć.
- Nowy plik w `src/ui/` dopisz do `index.html` i do listy w `scripts/build-android.sh`.
- Nowy test dopisz do `test` lub `test:ui` w `package.json`, bo pliki są tam wymienione z nazwy.
- Testy interfejsu z własnym `window.wifi` (`ui-map`, `ui-states`) mogą potrzebować atrapy nowej funkcji.
- Dane z zewnątrz (SSID, nazwy urządzeń, pliki) zawsze przez `esc()`. `prompt()` nie działa w Electronie, użyj `ask()`.
- Dane zapisane przez starsze wersje muszą się dalej wczytywać.

## Zasady

- Aplikacja sama niczego nie wysyła do internetu. Ruch w sieci lokalnej tylko po kliknięciu albo po włączeniu przez użytkownika.
- Alarm to podejrzenie z powodem i radą, nie dowód. Nieudany odczyt nigdy nie jest alarmem.
- Teksty po polsku, proste, bez żargonu. Maców z Intelem i iPhone'a nie wspieramy.

## Kolejność

1. Logika z testem, potem dane systemowe, potem interfejs.
2. `npm test` i `npm run test:ui` (na Linuksie `xvfb-run -a npm run test:ui`). Obejrzyj zrzuty z `build/shots/`, także wąskie okno 390 px.
3. Dopisz funkcję i jej ograniczenia do README.
4. Przy większej zmianie użyj skilla `testuj-aplikacje`.
