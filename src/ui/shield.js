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

  // Nazwy sieci są kluczami, a sieć może nazywać się "constructor", więc obiekty nie mają wbudowanych pól.
  const bare = (o) => Object.assign(Object.create(null), o);
  /* Pamięć odczytana z dysku, także zapisana przez starsze wersje. */
  function restore(raw) {
    const m = { ssids: bare(raw && raw.ssids), nets: bare(raw && raw.nets) };
    for (const k of Object.values(m.ssids)) {
      if (k.top === undefined) k.top = [0, 1, 3][k.best] ?? 0;
      delete k.best; delete k.okWeak;
      k.aps = bare(k.aps);
    }
    for (const n of Object.values(m.nets)) { if (!Array.isArray(n.same)) n.same = []; if (!Array.isArray(n.dns)) n.dns = []; }
    return m;
  }
  const empty = () => restore(null);
  const oui = (mac) => mac.slice(3, 8); // bez pierwszego bajtu, bo routery zmieniają go w kolejnych sieciach
  /* 0 = bez hasła, 1 = WEP, 2 = stare WPA, 3 = WPA2 i nowsze, null = nie wiadomo */
  const levelOf = (rank) => (rank == null ? null : rank < 2 ? rank : rank < 4 ? 2 : 3);

  /* ap: { ssid, bssid, security, rank, suspicious }. Dobre obserwacje zapamiętuje, podejrzane zwraca. */
  function checkLink(mem, ap) {
    const out = [], g = levelOf(ap && ap.rank);
    if (!ap || !ap.ssid || g === null) return out;
    const id = (k) => k + '|' + ap.ssid + '|' + ap.bssid + '|' + ap.security;
    const known = mem.ssids[ap.ssid], q = `„${ap.ssid}”`;
    // Zgoda dotyczy tylko tego poziomu, który użytkownik zaakceptował, i lepszych.
    const accepted = !!known && known.low != null && g >= known.low;
    if (known && !accepted && g < 3 && g < known.top) {
      out.push({ id: id('weaker'), level: 'high', title: 'Sieć ma słabsze zabezpieczenia niż zwykle', text: `${q} miała wcześniej lepsze zabezpieczenia, a teraz łączysz się przez: ${ap.security}. Może to być podróbka.`, fix: 'Rozłącz się i sprawdź router, zanim podasz jakiekolwiek hasło.' });
    } else if (/^Otwarta/.test(ap.security) && !accepted) {
      out.push({ id: id('open'), level: 'medium', title: 'Sieć bez hasła', text: `Masz połączenie z ${q}. Każdy w pobliżu może podglądać ruch, który nie jest szyfrowany.`, fix: 'Nie loguj się do banku ani poczty bez VPN lub danych komórkowych.' });
    } else if ((g === 1 || g === 2) && !accepted) {
      out.push({ id: id('old'), level: 'medium', title: 'Przestarzałe zabezpieczenie sieci', text: `${q} używa: ${ap.security}. Takie szyfrowanie można złamać lub osłabić.`, fix: 'Ustaw w routerze WPA2 lub WPA3.' });
    }
    if (known && !known.aps[ap.bssid] && !out.length) {
      // Kolejny nadajnik tego samego producenta i równie dobry to zwykle ten sam zestaw (mesh, drugie pasmo).
      const family = Object.keys(known.aps).some((m) => oui(m) === oui(ap.bssid));
      if (!family || g < known.top) out.push({ id: id('new'), level: 'medium', title: 'Nieznany nadajnik znanej sieci', text: `Sieć ${q} jest znana, ale nadajnik ${ap.bssid} widzę pierwszy raz i różni się od dotychczasowych.`, fix: 'Jeśli to nowy router, wzmacniacz albo inne miejsce z tą samą siecią, zapamiętaj go. W przeciwnym razie się rozłącz.' });
    }
    if (!out.length && !ap.suspicious) learnLink(mem, ap);
    return out;
  }
  function learnLink(mem, ap) {
    const g = levelOf(ap.rank);
    if (!ap.ssid || g === null) return;
    const k = mem.ssids[ap.ssid] = mem.ssids[ap.ssid] || { top: g, low: null, aps: bare() };
    // Sieć dostała hasło: dawna zgoda na jego brak już nie obowiązuje.
    if (g === 3 && k.low != null && k.low < 2) k.low = null;
    k.top = Math.max(k.top, g);
    k.aps[ap.bssid] = ap.security;
  }
  function acceptLink(mem, ap) {
    learnLink(mem, ap);
    const g = levelOf(ap.rank), k = mem.ssids[ap.ssid];
    if (!k) return;
    k.top = g;
    if (g < 3) k.low = k.low == null ? g : Math.min(k.low, g);
  }

  /* info: { gateway, gatewayMac, same: [ip], dns: [ip] }. Wzór jest osobny dla pary nadajnik + adres routera,
     ale nowa para jest porównywana z tym, co wiadomo o tym nadajniku i o tej nazwie sieci. */
  const netKey = (bssid, info) => (bssid && info && info.gateway ? bssid + '|' + info.gateway : null);
  function related(mem, bssid, ssid) {
    const all = Object.entries(mem.nets), own = all.filter(([k]) => k.startsWith(bssid + '|'));
    return { own, group: own.concat(ssid ? all.filter(([k, n]) => n.ssid === ssid && !k.startsWith(bssid + '|')) : []) };
  }
  function checkNet(mem, bssid, info, nameOf = () => null, ssid = '') {
    const key = netKey(bssid, info), out = [];
    if (!key) return out;
    const mac = info.gatewayMac || null, dns = info.dns || [], same = info.same || [];
    const who = (l) => l.map((ip) => (nameOf(ip) ? `${ip} (${nameOf(ip)})` : ip)).join(', ');
    const { own, group } = related(mem, bssid, ssid), base = mem.nets[key] || null;
    const attack = { fix: 'Rozłącz się i nie loguj nigdzie. Jeśli router właśnie wymieniono, zapamiętaj zmianę.' };
    const twin = same.length ? `, czyli to samo urządzenie co ${who(same)}` : '';
    const sameRouter = mac && group.some(([, n]) => n.mac === mac);

    if (base && base.mac && mac && base.mac !== mac) {
      out.push({ ...attack, id: 'router|' + key + '|' + mac, level: 'high', title: 'Router ma inny adres niż dotąd',
        text: `Adres ${info.gateway} należał do ${base.mac}, a teraz odpowiada ${mac}${twin}. Ktoś w sieci może przechwytywać Twój ruch.` });
    } else if (!base && own.length && !sameRouter) {
      out.push({ ...attack, id: 'router|' + key + '|' + mac, level: mac ? 'high' : 'medium', title: 'Ruch idzie przez inny router niż dotąd',
        text: `Ten nadajnik kierował ruch przez ${own.map(([k]) => k.split('|')[1]).join(', ')}, a teraz przez ${info.gateway}${mac ? ` (${mac})` : ''}${twin}. Ktoś w sieci może podstawiać fałszywe ustawienia.` });
    } else if (!base && group.length && mac && !sameRouter && group.some(([, n]) => n.mac)) {
      out.push({ ...attack, id: 'router|' + key + '|' + mac, level: 'medium', title: 'Inny router w sieci o znanej nazwie',
        text: `W sieci „${ssid}” routerem był dotąd inny sprzęt niż ${mac}${twin}.`, fix: 'To normalne, gdy sieć o tej samej nazwie działa w innym miejscu. Jeśli jesteś tam gdzie zwykle, rozłącz się i sprawdź router.' });
    }
    const extra = same.filter((ip) => !(base && base.same.includes(ip)));
    if (!out.length && extra.length) {
      out.push({ id: 'same|' + key + '|' + extra.join(), level: 'medium', title: 'Router dzieli adres MAC z innym urządzeniem',
        text: `Ten sam adres MAC (${mac}) ma router i ${who(extra)}. Zdarza się to przy wzmacniaczach i routerach z kilkoma adresami, ale tak wygląda też podsłuch.`,
        fix: 'Sprawdź to urządzenie na liście w zakładce Urządzenia.' });
    }
    // Router sam bywa serwerem DNS, więc przy tym samym routerze jego nowy adres nie jest zmianą.
    const past = [...new Set((base && base.dns.length ? [[key, base]] : group).flatMap(([, n]) => n.dns))];
    const fresh = past.length ? dns.filter((ip) => !past.includes(ip) && !(ip === info.gateway && (base || sameRouter))) : [];
    if (fresh.length) {
      out.push({ id: 'dns|' + key + '|' + fresh.join(), level: 'medium', title: 'Zmienił się serwer DNS',
        text: `Nowy serwer: ${fresh.map((ip) => `${ip} (${dnsName(ip, info.gateway)})`).join(', ')}. Dotąd: ${past.join(', ')}. Podmieniony DNS może kierować na fałszywe strony.`,
        fix: 'To normalne po włączeniu VPN albo zmianie ustawień. Jeśli nic nie zmieniano, sprawdź DNS w routerze i w systemie.' });
    }
    // Zapamiętujemy tylko to, co nie budzi podejrzeń.
    if (base) {
      if (ssid) base.ssid = ssid;
      if (!out.length) { base.mac = base.mac || mac; if (!base.dns.length) base.dns = dns; }
    } else if (!out.length) mem.nets[key] = { mac, dns, same: [], ssid };
    return out;
  }
  /* Zatwierdza tylko jedną rzecz ('dns' albo 'router'), żeby zgoda na DNS nie ukryła podmiany routera. */
  function acceptNet(mem, bssid, info, what, ssid = '') {
    const key = netKey(bssid, info);
    if (!key) return;
    const { group } = related(mem, bssid, ssid), old = mem.nets[key];
    if (what === 'dns') {
      const add = (n) => { n.dns = [...new Set([...n.dns, ...(info.dns || [])])].slice(-20); };
      // Wpis dla nowego routera powstanie dopiero po osobnej zgodzie na router.
      if (old) add(old); else group.forEach(([, n]) => add(n));
      return;
    }
    const base = mem.nets[key] = old || { mac: null, dns: [...new Set(group.flatMap(([, n]) => n.dns))].slice(-20), same: [], ssid };
    base.mac = info.gatewayMac || base.mac;
    base.same = [...new Set([...base.same, ...(info.same || [])])].slice(-50);
  }

  /* r: { ports: { nr: 'open' | 'closed' | 'silent' }, http: 'plain' | 'redirect' | null, upnp }; ap: nadajnik, z którym jest połączenie */
  function routerReport(r, ap) {
    const bad = [], ok = [], unsure = [], on = (p) => r.ports[p] === 'open';
    const add = (cost, level, title, fix) => bad.push({ cost, level, title, fix });
    const answered = Object.values(r.ports).some((s) => s !== 'silent') || r.upnp;
    if (!answered) return { answered, bad, ok, unsure };
    const pass = (cond, text) => { if (cond) ok.push(text); };
    if (on(23)) add(30, 'high', 'Telnet jest włączony', 'Wyłącz Telnet w ustawieniach routera. Przesyła hasło otwartym tekstem i jest częstym celem ataków.'); else pass(true, 'Telnet nie odpowiada');
    if (r.http === 'plain') add(10, 'medium', 'Panel routera działa bez szyfrowania (HTTP)', on(443) || on(8443) ? 'Loguj się przez https:// i włącz w routerze wymuszanie HTTPS, jeśli ma taką opcję.' : 'Włącz HTTPS w routerze, jeśli ma taką opcję. Loguj się do panelu tylko z zaufanego urządzenia.');
    else if (!r.http && (on(80) || on(8080))) unsure.push('panel routera (port jest otwarty, ale nie odpowiada jak strona)');
    else pass(true, r.http === 'redirect' ? 'Panel przekierowuje na HTTPS' : 'Brak panelu bez szyfrowania');
    if (r.upnp) add(10, 'medium', 'UPnP jest włączone', 'Wyłącz UPnP, jeśli nie potrzebują go gry lub konsola. Pozwala każdemu urządzeniu w sieci otworzyć dostęp z internetu.'); else pass(true, 'UPnP nie odpowiada');
    if (on(21)) add(10, 'medium', 'Serwer plików FTP jest włączony', 'Wyłącz FTP albo udostępnianie dysku USB, jeśli z niego nie korzystasz. Hasło idzie otwartym tekstem.');
    if (on(445) || on(139)) add(5, 'low', 'Router udostępnia pliki w sieci', 'Sprawdź, czy udostępniony dysk ma hasło, albo wyłącz udostępnianie.');
    if (on(22)) add(5, 'low', 'SSH jest włączone', 'Wyłącz SSH, jeśli z niego nie korzystasz, albo ustaw mocne hasło.');
    if (on(7547)) add(5, 'low', 'Zdalne zarządzanie dostawcy (TR-069) odpowiada', 'To zwykle usługa dostawcy internetu. Zapytaj go, czy jest potrzebna i czy nie jest dostępna z internetu.');
    if (ap) {
      const g = levelOf(ap.rank);
      if (g === 0 && /^Otwarta/.test(ap.security)) add(100, 'high', 'Sieć Wi-Fi nie ma hasła', 'Włącz WPA2 lub WPA3.');
      else if (g === 1 || g === 2) add(g === 1 ? 100 : 55, 'high', 'Zabezpieczenie Wi-Fi jest przestarzałe: ' + ap.security, 'Ustaw WPA2 lub WPA3.');
      else pass(g === 3, 'Zabezpieczenie Wi-Fi: ' + ap.security);
      if (ap.wps) add(15, 'medium', 'WPS jest włączone', 'Wyłącz WPS, jeśli z niego nie korzystasz, bo ułatwia ataki na hasło.');
    }
    const order = { high: 0, medium: 1, low: 2 };
    bad.sort((a, b) => order[a.level] - order[b.level]);
    return { answered, bad, ok, unsure };
  }

  const letter = (score) => (score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 50 ? 'C' : score >= 30 ? 'D' : score >= 15 ? 'E' : 'F');
  /* Ocena jednej sieci od A do F.
     list: nadajniki tej nazwy (z polami rank, alert, wps). Pozostałe dane są tylko dla sieci, z którą jest połączenie:
     findings z checkLink/checkNet (null = nie sprawdzono), seen: { mac, dns } co z danych routera było znane,
     linked: MAC nadajnika, z którym jest połączenie, router z routerReport, unknown = liczba nierozpoznanych urządzeń. */
  function assess({ list, findings = null, seen = { mac: true, dns: true }, linked = null, router = null, unknown = null }) {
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

    if (fake.some((a) => a.bssid === linked)) add('wifi', 100, 'high', 'Masz połączenie z możliwą podróbką', 'Rozłącz się teraz i nie podawaj żadnych haseł.');
    if (!findings || (!seen.mac && !seen.dns)) missing.push('podsłuch i zmiana DNS');
    else if (!seen.mac) missing.push('podsłuch');
    else if (!seen.dns) missing.push('zmiana DNS');
    if (findings) {
      const extra = findings.filter((f) => !/^(open|old)\|/.test(f.id));
      for (const f of extra) add('link', f.level === 'high' ? 60 : 10, f.level, f.title, f.fix);
      if (!extra.length && (seen.mac || seen.dns)) ok.push(seen.mac ? 'brak podejrzanych zmian w połączeniu' : 'serwer DNS bez zmian');
    }
    if (!router || !router.answered) missing.push('usługi routera');
    else {
      for (const b of router.bad) add('router', b.cost, b.level, b.title, b.fix);
      missing.push(...(router.unsure || []));
      if (!router.bad.length && !(router.unsure || []).length) ok.push('brak ryzykownych usług routera');
    }
    if (unknown == null) missing.push('nieznane urządzenia');
    else if (unknown) add('devices', Math.min(15, unknown * 5), 'medium', 'Nierozpoznane urządzenia w sieci: ' + unknown, 'Rozpoznaj je w zakładce Urządzenia. Jeśli są obce, zmień hasło Wi-Fi.');
    else ok.push('brak nowych urządzeń od pierwszego sprawdzenia');

    issues.sort((a, b) => b.cost - a.cost);
    const score = Math.max(0, 100 - issues.reduce((n, i) => n + i.cost, 0));
    let left = 100 - issues.reduce((n, i) => n + i.cost, 0), fixes = 0;
    while (left < 90) left += issues[fixes++].cost;
    // Bez danych o szyfrowaniu litera nic by nie znaczyła.
    return { letter: worst ? letter(score) : null, score, partial: missing.length > 0, issues, ok, missing, fixes };
  }

  return { assess, letter, bare, restore, empty, checkLink, acceptLink, checkNet, acceptNet, routerReport, dnsName, isPrivate };
});
