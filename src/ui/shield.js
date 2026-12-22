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
    const add = (level, title, fix) => bad.push({ level, title, fix });
    const answered = Object.values(r.ports).some((s) => s !== 'silent') || r.upnp;
    if (!answered) return { answered, bad, ok };
    const pass = (cond, text) => { if (cond) ok.push(text); };
    if (on(23)) add('high', 'Telnet jest włączony', 'Wyłącz Telnet w ustawieniach routera. Przesyła hasło otwartym tekstem i jest częstym celem ataków.'); else pass(true, 'Telnet nie odpowiada');
    if (r.http === 'plain') add('medium', 'Panel routera działa bez szyfrowania (HTTP)', on(443) || on(8443) ? 'Loguj się przez https:// i włącz w routerze wymuszanie HTTPS, jeśli ma taką opcję.' : 'Włącz HTTPS w routerze, jeśli ma taką opcję. Loguj się do panelu tylko z zaufanego urządzenia.');
    else pass(true, r.http === 'redirect' ? 'Panel przekierowuje na HTTPS' : 'Brak panelu bez szyfrowania');
    if (r.upnp) add('medium', 'UPnP jest włączone', 'Wyłącz UPnP, jeśli nie potrzebują go gry lub konsola. Pozwala każdemu urządzeniu w sieci otworzyć dostęp z internetu.'); else pass(true, 'UPnP nie odpowiada');
    if (on(21)) add('medium', 'Serwer plików FTP jest włączony', 'Wyłącz FTP albo udostępnianie dysku USB, jeśli z niego nie korzystasz. Hasło idzie otwartym tekstem.');
    if (on(445) || on(139)) add('low', 'Router udostępnia pliki w sieci', 'Sprawdź, czy udostępniony dysk ma hasło, albo wyłącz udostępnianie.');
    if (on(22)) add('low', 'SSH jest włączone', 'Wyłącz SSH, jeśli z niego nie korzystasz, albo ustaw mocne hasło.');
    if (on(7547)) add('low', 'Zdalne zarządzanie dostawcy (TR-069) odpowiada', 'To zwykle usługa dostawcy internetu. Zapytaj go, czy jest potrzebna i czy nie jest dostępna z internetu.');
    if (ap) {
      const g = grade(ap.rank);
      if (g === 0 && /^Otwarta/.test(ap.security)) add('high', 'Sieć Wi-Fi nie ma hasła', 'Włącz WPA2 lub WPA3.');
      else if (g === 1) add('high', 'Zabezpieczenie Wi-Fi jest przestarzałe: ' + ap.security, 'Ustaw WPA2 lub WPA3.');
      else pass(g === 2, 'Zabezpieczenie Wi-Fi: ' + ap.security);
      if (ap.wps) add('medium', 'WPS jest włączone', 'Wyłącz WPS, jeśli z niego nie korzystasz, bo ułatwia ataki na hasło.');
    }
    const order = { high: 0, medium: 1, low: 2 };
    bad.sort((a, b) => order[a.level] - order[b.level]);
    return { answered, bad, ok };
  }

  return { empty, checkLink, acceptLink, checkNet, acceptNet, routerReport, dnsName, isPrivate };
});
