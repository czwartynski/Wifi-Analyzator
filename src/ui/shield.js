/* Ochrona połączenia: zmiana routera lub DNS, słabsza sieć, ocena usług routera. Wynik to podejrzenie, nie dowód. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WifiShield = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DNS = {
    '1.1.1.1': 'Cloudflare', '1.0.0.1': 'Cloudflare', '1.1.1.2': 'Cloudflare', '1.0.0.2': 'Cloudflare', '1.1.1.3': 'Cloudflare', '1.0.0.3': 'Cloudflare',
    '8.8.8.8': 'Google', '8.8.4.4': 'Google', '9.9.9.9': 'Quad9', '149.112.112.112': 'Quad9',
    '208.67.222.222': 'OpenDNS', '208.67.220.220': 'OpenDNS', '94.140.14.14': 'AdGuard', '94.140.15.15': 'AdGuard',
  };
  const isPrivate = (ip) => /^(10|127|192\.168|169\.254|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(ip);
  const dnsName = (ip, gw) => (ip === gw ? 'router' : DNS[ip] || (isPrivate(ip) ? 'serwer w sieci lokalnej lub VPN' : 'nieznany serwer w internecie, często dostawcy'));

  const empty = () => ({ ssids: {}, nets: {} });
  const oui = (mac) => mac.slice(3, 8); // bez pierwszego bajtu, bo routery zmieniają go w kolejnych sieciach
  /* 0 = bez hasła, 1 = złamane lub przestarzałe, 2 = dobre, null = nie wiadomo */
  const grade = (rank) => (rank == null ? null : rank === 0 ? 0 : rank < 4 ? 1 : 2);

  /* ap: { ssid, bssid, security, rank, suspicious }. Dobre obserwacje zapamiętuje, podejrzane zwraca. */
  function checkLink(mem, ap) {
    const out = [], g = grade(ap && ap.rank);
    if (!ap || !ap.ssid || g === null) return out;
    const id = (k) => k + '|' + ap.ssid + '|' + ap.bssid + '|' + ap.security;
    const known = mem.ssids[ap.ssid], q = `„${ap.ssid}”`;
    const open = /^Otwarta/.test(ap.security);
    const okWeak = known && known.okWeak;
    if (known && known.best === 2 && g < 2) {
      out.push({ id: id('weaker'), level: 'high', title: 'Sieć ma słabsze zabezpieczenia niż zwykle', text: `${q} była zabezpieczona co najmniej WPA2, a teraz łączysz się przez: ${ap.security}. Może to być podróbka.`, fix: 'Rozłącz się i sprawdź router, zanim podasz jakiekolwiek hasło.' });
    } else if (open && !okWeak) {
      out.push({ id: id('open'), level: 'medium', title: 'Sieć bez hasła', text: `Masz połączenie z ${q}. Każdy w pobliżu może podglądać ruch, który nie jest szyfrowany.`, fix: 'Nie loguj się do banku ani poczty bez VPN lub danych komórkowych.' });
    } else if (g === 1 && !okWeak) {
      out.push({ id: id('old'), level: 'medium', title: 'Przestarzałe zabezpieczenie sieci', text: `${q} używa: ${ap.security}. Takie szyfrowanie można złamać lub osłabić.`, fix: 'Ustaw w routerze WPA2 lub WPA3.' });
    }
    if (known && !known.aps[ap.bssid] && !out.length) {
      // Kolejny nadajnik tego samego producenta i równie dobry to zwykle ten sam zestaw (mesh, drugie pasmo).
      const family = Object.keys(known.aps).some((m) => oui(m) === oui(ap.bssid));
      if (!family || g < known.best) out.push({ id: id('new'), level: 'medium', title: 'Nieznany nadajnik znanej sieci', text: `Sieć ${q} jest znana, ale nadajnik ${ap.bssid} widzę pierwszy raz i różni się od dotychczasowych.`, fix: 'Jeśli to nowy router, wzmacniacz albo inne miejsce z tą samą siecią, zapamiętaj go. W przeciwnym razie się rozłącz.' });
    }
    if (!out.length && !ap.suspicious) learnLink(mem, ap);
    return out;
  }
  function learnLink(mem, ap) {
    const g = grade(ap.rank);
    if (!ap.ssid || g === null) return;
    const k = mem.ssids[ap.ssid] = mem.ssids[ap.ssid] || { best: g, aps: {} };
    k.best = Math.max(k.best, g);
    k.aps[ap.bssid] = ap.security;
    if (g < 2) k.okWeak = true;
  }
  /* Po zgodzie użytkownika słabsza sieć staje się nowym punktem odniesienia. */
  function acceptLink(mem, ap) {
    learnLink(mem, ap);
    if (mem.ssids[ap.ssid]) mem.ssids[ap.ssid].best = grade(ap.rank);
  }

  /* info: { gateway, gatewayMac, same: [ip], dns: [ip] }. Porównujemy tylko w obrębie tego samego nadajnika i adresu routera. */
  const netKey = (bssid, info) => (bssid && info && info.gateway ? bssid + '|' + info.gateway : null);
  function checkNet(mem, bssid, info, nameOf = () => null) {
    const key = netKey(bssid, info), out = [];
    if (!key) return out;
    const old = mem.nets[key], who = (info.same || []).map((ip) => (nameOf(ip) ? `${ip} (${nameOf(ip)})` : ip)).join(', ');
    if (!old) { mem.nets[key] = { mac: info.gatewayMac || null, dns: info.dns || [], same: !!who }; }
    const base = mem.nets[key];
    if (info.gatewayMac && !base.mac) { base.mac = info.gatewayMac; base.same = !!who; }
    if (info.gatewayMac && base.mac !== info.gatewayMac) {
      out.push({ id: 'router|' + key + '|' + info.gatewayMac, level: 'high', title: 'Router ma inny adres niż dotąd',
        text: `Adres ${info.gateway} należał do ${base.mac}, a teraz odpowiada ${info.gatewayMac}${who ? `, czyli to samo urządzenie co ${who}` : ''}. Ktoś w sieci może przechwytywać Twój ruch.`,
        fix: 'Rozłącz się i nie loguj nigdzie. Jeśli router właśnie wymieniono, zapamiętaj zmianę.' });
    } else if (who && (!base.same || !old)) {
      out.push({ id: 'same|' + key + '|' + who, level: 'medium', title: 'Router dzieli adres MAC z innym urządzeniem',
        text: `Ten sam adres MAC (${info.gatewayMac}) ma router i ${who}. Zdarza się to przy wzmacniaczach i routerach z kilkoma adresami, ale tak wygląda też podsłuch.`,
        fix: 'Sprawdź to urządzenie na liście w zakładce Urządzenia.' });
    }
    if (who && !old) base.same = false; // zapamiętane dopiero po zgodzie
    if (!base.dns.length && (info.dns || []).length) base.dns = info.dns;
    const fresh = (info.dns || []).filter((ip) => !base.dns.includes(ip));
    if (fresh.length) {
      out.push({ id: 'dns|' + key + '|' + fresh.join(), level: 'medium', title: 'Zmienił się serwer DNS',
        text: `Nowy serwer: ${fresh.map((ip) => `${ip} (${dnsName(ip, info.gateway)})`).join(', ')}. Dotąd: ${base.dns.join(', ')}. Podmieniony DNS może kierować na fałszywe strony.`,
        fix: 'To normalne po włączeniu VPN albo zmianie ustawień. Jeśli nic nie zmieniano, sprawdź DNS w routerze i w systemie.' });
    }
    return out;
  }
  /* Zatwierdza tylko jedną rzecz ('dns' albo 'router'), żeby zgoda na DNS nie ukryła podmiany routera. */
  function acceptNet(mem, bssid, info, what) {
    const key = netKey(bssid, info);
    if (!key) return;
    const base = mem.nets[key] = mem.nets[key] || { mac: null, dns: [], same: false };
    if (what === 'dns') base.dns = [...new Set([...base.dns, ...(info.dns || [])])].slice(-20);
    else { base.mac = info.gatewayMac || base.mac; base.same = !!(info.same || []).length; }
  }

  /* r: { ports: { nr: 'open' | 'closed' | 'silent' }, http: 'plain' | 'redirect' | null, upnp }; ap: nadajnik, z którym jest połączenie */
  function routerReport(r, ap) {
    const bad = [], ok = [], on = (p) => r.ports[p] === 'open';
    const add = (cost, level, title, fix) => bad.push({ cost, level, title, fix });
    const answered = Object.values(r.ports).some((s) => s !== 'silent') || r.upnp;
    if (!answered) return { answered, bad, ok };
    const pass = (cond, text) => { if (cond) ok.push(text); };
    if (on(23)) add(30, 'high', 'Telnet jest włączony', 'Wyłącz Telnet w ustawieniach routera. Przesyła hasło otwartym tekstem i jest częstym celem ataków.'); else pass(true, 'Telnet nie odpowiada');
    if (r.http === 'plain') add(10, 'medium', 'Panel routera działa bez szyfrowania (HTTP)', on(443) || on(8443) ? 'Loguj się przez https:// i włącz w routerze wymuszanie HTTPS, jeśli ma taką opcję.' : 'Włącz HTTPS w routerze, jeśli ma taką opcję. Loguj się do panelu tylko z zaufanego urządzenia.');
    else pass(true, r.http === 'redirect' ? 'Panel przekierowuje na HTTPS' : 'Brak panelu bez szyfrowania');
    if (r.upnp) add(10, 'medium', 'UPnP jest włączone', 'Wyłącz UPnP, jeśli nie potrzebują go gry lub konsola. Pozwala każdemu urządzeniu w sieci otworzyć dostęp z internetu.'); else pass(true, 'UPnP nie odpowiada');
    if (on(21)) add(10, 'medium', 'Serwer plików FTP jest włączony', 'Wyłącz FTP albo udostępnianie dysku USB, jeśli z niego nie korzystasz. Hasło idzie otwartym tekstem.');
    if (on(445) || on(139)) add(5, 'low', 'Router udostępnia pliki w sieci', 'Sprawdź, czy udostępniony dysk ma hasło, albo wyłącz udostępnianie.');
    if (on(22)) add(5, 'low', 'SSH jest włączone', 'Wyłącz SSH, jeśli z niego nie korzystasz, albo ustaw mocne hasło.');
    if (on(7547)) add(5, 'low', 'Zdalne zarządzanie dostawcy (TR-069) odpowiada', 'To zwykle usługa dostawcy internetu. Zapytaj go, czy jest potrzebna i czy nie jest dostępna z internetu.');
    if (ap) {
      const g = grade(ap.rank);
      if (g === 0 && /^Otwarta/.test(ap.security)) add(100, 'high', 'Sieć Wi-Fi nie ma hasła', 'Włącz WPA2 lub WPA3.');
      else if (g === 1) add(55, 'high', 'Zabezpieczenie Wi-Fi jest przestarzałe: ' + ap.security, 'Ustaw WPA2 lub WPA3.');
      else pass(g === 2, 'Zabezpieczenie Wi-Fi: ' + ap.security);
      if (ap.wps) add(15, 'medium', 'WPS jest włączone', 'Wyłącz WPS, jeśli z niego nie korzystasz, bo ułatwia ataki na hasło.');
    }
    const order = { high: 0, medium: 1, low: 2 };
    bad.sort((a, b) => order[a.level] - order[b.level]);
    return { answered, bad, ok };
  }

  const letter = (score) => (score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 50 ? 'C' : score >= 30 ? 'D' : score >= 15 ? 'E' : 'F');
  /* Ocena jednej sieci od A do F.
     list: nadajniki tej nazwy (z polami rank, alert, wps). Pozostałe dane są tylko dla sieci, z którą jest połączenie:
     findings z checkLink/checkNet (null = nie sprawdzono), router z routerReport, unknown = liczba nierozpoznanych urządzeń. */
  function assess({ list, findings = null, router = null, unknown = null }) {
    const issues = [], ok = [], missing = [];
    const add = (kind, cost, level, title, fix) => issues.push({ kind, cost, level, title, fix });
    // Podróbka nie może zaniżyć oceny szyfrowania prawdziwej sieci; liczy się osobno.
    const fake = list.filter((a) => a.alert && a.alert.level === 'high'), odd = list.filter((a) => a.alert && a.alert.level !== 'high');
    const real = list.length > fake.length ? list.filter((a) => !fake.includes(a)) : list;
    const rated = real.filter((a) => a.rank != null), worst = rated.length ? rated.reduce((x, a) => (a.rank < x.rank ? a : x)) : null;
    if (!worst) missing.push('szyfrowanie Wi-Fi');
    else if (/^Otwarta/.test(worst.security)) add('wifi', 100, 'high', 'Sieć nie ma hasła', 'Włącz WPA2 lub WPA3.');
    else if (/^WEP/.test(worst.security)) add('wifi', 100, 'high', 'Szyfrowanie WEP można złamać w kilka minut', 'Ustaw WPA2 lub WPA3.');
    else if (worst.rank === 0) add('wifi', 25, 'medium', 'Do sieci może dołączyć każdy, bo nie ma hasła', 'Jeśli to nie jest sieć dla gości, włącz WPA3 z hasłem.');
    else if (worst.rank < 4) add('wifi', 55, 'high', 'Przestarzałe szyfrowanie: ' + worst.security, 'Ustaw WPA2 lub WPA3.');
    else {
      ok.push('szyfrowanie ' + worst.security);
      if (worst.security === 'WPA2') add('wifi', 5, 'low', 'WPA2 zamiast nowszego WPA3', 'Włącz WPA3 lub tryb WPA2/WPA3, jeśli router i urządzenia go obsługują.');
    }
    if (real.some((a) => a.wps)) add('wifi', 15, 'medium', 'WPS jest włączone', 'Wyłącz WPS, bo ułatwia ataki na hasło.');
    if (fake.length) add('wifi', 55, 'high', 'W pobliżu jest możliwa podróbka tej sieci', 'Sprawdź nadajnik ' + fake.map((a) => a.bssid).join(', ') + '. Jeśli to Twój sprzęt, oznacz go jako zaufany.');
    else if (odd.length) add('wifi', 10, 'medium', 'Nadajnik do sprawdzenia', 'Sprawdź ' + odd.map((a) => a.bssid).join(', ') + '.');
    else ok.push('brak podejrzanych nadajników');

    if (!findings) missing.push('podsłuch i zmiana DNS');
    else {
      const extra = findings.filter((f) => !/^(open|old)\|/.test(f.id));
      for (const f of extra) add('link', f.level === 'high' ? 60 : 10, f.level, f.title, f.fix);
      if (!extra.length) ok.push('brak podejrzanych zmian w połączeniu');
    }
    if (!router || !router.answered) missing.push('usługi routera');
    else {
      for (const b of router.bad) add('router', b.cost, b.level, b.title, b.fix);
      if (!router.bad.length) ok.push('brak ryzykownych usług routera');
    }
    if (unknown == null) missing.push('nieznane urządzenia');
    else if (unknown) add('devices', Math.min(15, unknown * 5), 'medium', 'Nierozpoznane urządzenia w sieci: ' + unknown, 'Rozpoznaj je w zakładce Urządzenia. Jeśli są obce, zmień hasło Wi-Fi.');
    else ok.push('brak nierozpoznanych urządzeń');

    issues.sort((a, b) => b.cost - a.cost);
    const score = Math.max(0, 100 - issues.reduce((n, i) => n + i.cost, 0));
    let left = 100 - issues.reduce((n, i) => n + i.cost, 0), fixes = 0;
    while (left < 90) left += issues[fixes++].cost;
    // Bez danych o szyfrowaniu litera nic by nie znaczyła.
    return { letter: worst ? letter(score) : null, score, partial: missing.length > 0, issues, ok, missing, fixes };
  }

  return { assess, letter, empty, checkLink, acceptLink, checkNet, acceptNet, routerReport, dnsName, isPrivate };
});
