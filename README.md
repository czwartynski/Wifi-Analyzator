# WiFi Analizator

Pokazuje nadajniki Wi-Fi w okolicy: nazwę (SSID), adres MAC, producenta, moc w dBm i w procentach, częstotliwość, kanał i zabezpieczenia. Nadajniki o tej samej nazwie są rozdzielone po adresie MAC. Zakładka „Ruch" mierzy pobieranie i wysyłanie na tym urządzeniu. Aplikacja nie podsłuchuje treści ani ruchu innych osób i nie wysyła Twoich danych. Z internetem łączy się tylko test połączenia, po kliknięciu.

## Mapa zasięgu

W zakładce „Mapa" wczytaj plan mieszkania (PNG lub JPG) albo użyj pustej siatki. Stań w wybranym miejscu, kliknij je na planie i poczekaj na pomiar. Każdy punkt zapisuje wszystkie słyszalne nadajniki, więc sieć na mapie można zmieniać bez ponownego chodzenia. Możesz mieć wiele map, np. osobno dom i firmę, oraz nazywać punkty. Mapy zostają zapisane na tym urządzeniu. Android pozwala na 4 skany w ciągu 2 minut, dlatego na laptopie idzie to szybciej.

## Urządzenia, połączenie i alerty

- **Urządzenia:** lista sprzętu w sieci, z którą masz połączenie: IP, MAC, producent i własna nazwa. Android nie udostępnia aplikacjom adresów MAC, więc tam widać tylko IP i nazwę. Urządzenie, które nie odpowiada w sieci, może się nie pojawić.
- **Połączenie:** test opóźnień i strat do routera oraz do internetu (1.1.1.1). Rusza tylko po kliknięciu.
- **Alerty:** podejrzane sieci, zanik pilnowanego nadajnika i nowe urządzenia. Na Windows i Macu działają też w tle, po włączeniu w zakładce Alerty.
- **Szukaj tego nadajnika:** wskaźnik i dźwięk przyspieszający wraz z mocą sygnału (przycisk w szczegółach).
- **Kopia:** zapis i wczytanie wszystkich map oraz nazw urządzeń (zakładka Mapa). Plik zawiera plany pomieszczeń i adresy MAC, więc trzymaj go prywatnie.

## Ochrona połączenia i router

W zakładce Alerty aplikacja pilnuje sieci, z którą masz połączenie. Pierwsze połączenie zapamiętuje jako wzór, więc zmian sprzed instalacji nie wykryje.

- **Podsłuch:** alert, gdy w znanej sieci zmieni się adres MAC lub adres IP routera albo dzieli go inne urządzenie, oraz gdy pojawi się nowy serwer DNS (IPv4). Na Androidzie działa tylko sprawdzanie DNS.
- **Strażnik połączenia:** sieć bez hasła, przestarzałe szyfrowanie, zabezpieczenia słabsze niż wcześniej (spadek poniżej WPA2; zmiany z WPA3 na WPA2 nie zgłasza) i nieznany nadajnik znanej sieci. Dokładnej kopii adresu MAC i zabezpieczeń nie da się w ten sposób rozpoznać.
- **Sprawdź router:** tylko po kliknięciu. Szuka Telnetu, panelu bez szyfrowania, UPnP, FTP, SSH, udostępniania plików i TR-069. Nie próbuje się logować i nie widzi, co router udostępnia do internetu.

## Ocena sieci

„Oceń sieć" w zakładce Alerty daje ocenę od A do F. Zaczyna się od 100 punktów, a każdy problem odejmuje: brak hasła lub WEP 100, przestarzałe szyfrowanie lub możliwa podróbka 55, zmiana routera 60, Telnet 30, WPS 15, UPnP, FTP lub panel bez szyfrowania po 10, inne usługi 5, nierozpoznane urządzenie 5 (razem do 15). A od 90, B od 75, C od 50, D od 30, E od 15. Czego nie sprawdzono, jest wypisane, a ocena nazywa się wtedy wstępną. Obce sieci w raporcie mają zawsze ocenę wstępną. Na Androidzie ocena jest zawsze wstępna.

## Raporty

Przycisk „Raport" w zakładce Nadajniki zapisuje PDF o jednej lub wielu sieciach: nadajniki, moc, kanały, zabezpieczenia, ostrzeżenia i zalecenia. Można dołączyć mapy zasięgu, test połączenia, zajętość kanałów i listę urządzeń. Te same sieci można zapisać też jako CSV. Na Androidzie wybierz w oknie druku „Zapisz jako PDF".

## Podejrzane sieci

Aplikacja ostrzega przed nadajnikami, które mogą podszywać się pod inną sieć: otwartymi o nazwie sieci zabezpieczonej, o łudząco podobnej nazwie („Dom" i „D0m", inne alfabety, niewidoczne znaki), z nagle osłabionym zabezpieczeniem oraz z tym samym MAC i różnymi zabezpieczeniami. Każde ostrzeżenie podaje powód. Własny sprzęt można oznaczyć jako zaufany.

To podejrzenia, nie dowody. Podróbka z tą samą nazwą, MAC i rodzajem zabezpieczeń może pozostać niewykryta.

## Instalacja

| System | Plik z `dist/` | Pierwsze uruchomienie |
|---|---|---|
| Windows 10/11 (x64) | `WiFi-Analizator-Windows.zip` | Rozpakuj i uruchom `WiFi Analizator.exe`. Przy ostrzeżeniu SmartScreen: „Więcej informacji" → „Uruchom mimo to". |
| Mac z Apple Silicon (M1 i nowsze), macOS 13+ | `WiFi-Analizator-Mac-Apple-Silicon.zip` | Rozpakuj, przenieś do Aplikacji i otwórz. Po blokadzie: Ustawienia systemowe → Prywatność i ochrona → „Otwórz mimo to". |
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
- `.claude/agents/`: agenci testujący dla Claude Code: `tester-skanowania`, `tester-ochrony`, `tester-interfejsu`, `tester-prywatnosci`, `tester-paczek`
- `.claude/skills/`: `/dodaj-funkcje`, `/testuj-aplikacje`, `/buduj-paczki`, `/wydaj-wersje`
