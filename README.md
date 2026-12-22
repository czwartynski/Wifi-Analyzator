# WiFi Analizator

Pokazuje nadajniki Wi-Fi w okolicy: nazwę (SSID), adres MAC, producenta, moc w dBm i w procentach, częstotliwość, kanał i zabezpieczenia. Nadajniki o tej samej nazwie są rozdzielone po adresie MAC. Zakładka „Ruch" mierzy pobieranie i wysyłanie na tym urządzeniu. Aplikacja nie podsłuchuje treści ani ruchu innych osób i nie wysyła żadnych danych.

## Instalacja

| System | Plik z `dist/` | Pierwsze uruchomienie |
|---|---|---|
| Windows 10/11 (x64) | `WiFi-Analizator-Windows.zip` | Rozpakuj i uruchom `WiFi Analizator.exe`. Przy ostrzeżeniu SmartScreen: „Więcej informacji" → „Uruchom mimo to". |
| Mac M1 i nowsze, macOS 13+ | `WiFi-Analizator-Mac-Apple-Silicon.zip` | Rozpakuj, przenieś do Aplikacji i otwórz. Po blokadzie: Ustawienia systemowe → Prywatność i ochrona → „Otwórz mimo to". |
| Mac Intel, macOS 13+ | `WiFi-Analizator-Mac-Intel.zip` | jak wyżej |
| Android 7+ | `WiFi-Analizator-Android.apk` | Otwórz plik na telefonie i zezwól na instalację z tego źródła. |

Zezwól na **lokalizację**. Windows 11, macOS i Android bez tej zgody ukrywają listę sieci.

**iPhone/iPad:** Apple nie udostępnia aplikacjom listy okolicznych sieci Wi-Fi, więc takiej wersji nie da się zrobić.

## Praca z kodem

    npm ci && npm run prepare-natives
    npm start              # na Windows lub macOS
    npm run demo           # zmyślone sieci, działa wszędzie
    npm test               # logika i kod macOS na atrapie
    npm run test:ui        # interfejs (na Linuksie przez xvfb-run)
    scripts/test-windows.sh node.exe   # kod Windows pod Wine

- `src/ui/`: interfejs i obliczenia, wspólne dla wszystkich systemów
- `src/native/`: odczyt sieci w Windows (wlanapi) i macOS (CoreWLAN)
- `android/`: aplikacja na Androida z tym samym interfejsem
- `.claude/`: agenci testujący i skille `testuj-aplikacje`, `buduj-paczki`
