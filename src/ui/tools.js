'use strict';
/* Urządzenia w sieci, test połączenia, alerty, szukanie nadajnika i kopia zapasowa. */
window.initTools = (ctx) => {
  const { core: C, watch: W, bridge, aps, esc, plural, time, patch, ask, nameOf, linked, saveFile, scan, render } = ctx;
  const $ = (s) => document.querySelector(s);
  const load = (key, def) => { try { return { ...def, ...JSON.parse(localStorage.getItem(key + ctx.suffix)) }; } catch (e) { return def; } };
  const store = (key, v) => { try { localStorage.setItem(key + ctx.suffix, JSON.stringify(v)); } catch (e) { /* zadziała do zamknięcia aplikacji */ } };
  const canMonitor = !!bridge.setBackground;
  const when = (t) => { const d = new Date(t); return (d.toDateString() === new Date().toDateString() ? 'dziś' : d.toLocaleDateString('pl-PL')) + ' ' + time(t).slice(0, 5); };

  // ---------- Alerty ----------
  const alerts = load('alerty', { on: false, log: [], unread: 0, watch: {} });
  const saveAlerts = () => store('alerty', alerts);
  const presence = W.createPresence();
  const reported = new Set();
  let hidden = false;

  function event(title, text, mac) {
    alerts.log.unshift({ t: Date.now(), title, text, mac: mac || null });
    alerts.log.length = Math.min(alerts.log.length, 200);
    if (ctx.tab() !== 'alerts' || hidden) alerts.unread++;
    saveAlerts(); renderAlerts();
    if (alerts.on && canMonitor) bridge.notify(title, text);
  }
  function renderAlerts() {
    $('[data-tab=alerts]').textContent = alerts.unread ? `Alerty (${alerts.unread})` : 'Alerty';
    if (bridge.setBadge) bridge.setBadge(alerts.unread);
    if (ctx.tab() !== 'alerts') return;
    $('#monitor').checked = alerts.on;
    const w = Object.entries(alerts.watch);
    patch($('#watched'), w.length ? w.map(([mac, name]) => `<p><button data-unwatch="${mac}">Przestań pilnować</button> <b>${esc(name)}</b> <span class="mac">${mac}</span></p>`).join('') : '<p class="muted">Żaden. Otwórz szczegóły nadajnika i wybierz „Powiadom, gdy zniknie”.</p>');
    patch($('#log'), alerts.log.length ? alerts.log.map((e) => `<tr${e.mac && aps.has(e.mac) ? ` data-open="${e.mac}" class="link"` : ''}><td>${when(e.t)}</td><td><b>${esc(e.title)}</b><br>${esc(e.text)}</td></tr>`).join('') : '<tr><td class="muted">Brak zdarzeń.</td></tr>');
    $('#logClear').disabled = !alerts.log.length;
  }
  function openAlerts() { alerts.unread = 0; saveAlerts(); renderAlerts(); }

  function afterScan(r, seen) {
    for (const a of aps.values()) {
      if (!a.alert || a.alert.level !== 'high' || !seen.has(a.bssid)) continue;
      const k = a.bssid + a.security;
      if (reported.has(k)) continue;
      reported.add(k);
      event('Możliwa podróbka sieci', `„${nameOf(a)}” (${a.bssid}). ${a.alert.reasons[0]}`, a.bssid);
    }
    guardLink();
    if (r.error || r.stale) return; // nieudany skan nie znaczy, że nadajnik zniknął
    for (const e of presence(seen, Object.keys(alerts.watch))) {
      event(e.type === 'gone' ? 'Nadajnik zniknął' : 'Nadajnik wrócił', `„${alerts.watch[e.mac]}” (${e.mac}) ${e.type === 'gone' ? 'przestał nadawać lub wyszedł z zasięgu.' : 'znowu nadaje.'}`, e.mac);
    }
  }

  function detailButtons(a) {
    return `<div class="acts"><button data-act="find">Szukaj tego nadajnika</button><button data-act="watch">${alerts.watch[a.bssid] ? 'Przestań pilnować' : 'Powiadom, gdy zniknie'}</button><button data-act="report">Raport tej sieci</button></div>`;
  }
  function detailAction(act, a) {
    if (act === 'find') return openFinder(a.bssid);
    if (act === 'report') return ctx.report(a);
    if (alerts.watch[a.bssid]) delete alerts.watch[a.bssid]; else alerts.watch[a.bssid] = nameOf(a);
    saveAlerts(); render();
  }

  // ---------- Ochrona połączenia ----------
  const Sh = window.WifiShield, mem = load('polaczenie', Sh.empty());
  const told = new Set();
  let findings = [], netInfo = null, shielding = null, router = null, routerBusy = false;
  function linkedAp() {
    const l = ctx.link(), a = l && aps.get(C.normalizeMac(l.bssid));
    return a ? { ssid: l.ssid || a.ssid, bssid: a.bssid, security: a.security, wps: a.wps, rank: window.WifiGuard.rank(a.security), suspicious: !!(a.alert && a.alert.level === 'high') } : null;
  }
  // Czyta tylko dane systemu, więc może działać po każdym skanie. Trwające sprawdzenie nie jest dublowane.
  function guardLink() { shielding = shielding || checkShield().finally(() => { shielding = null; }); return shielding; }
  async function checkShield() {
    const before = linkedAp(), info = await bridge.networkInfo().catch(() => null), ap = linkedAp();
    if ((before && before.bssid) !== (ap && ap.bssid)) return; // przełączenie w trakcie: dane z dwóch sieci
    netInfo = info;
    const dev = (current && nets[current] && nets[current].dev) || {};
    const nameOfIp = (ip) => { const d = Object.values(dev).find((x) => x.ip === ip); return d && (d.name || d.host); };
    const was = JSON.stringify(mem);
    findings = ap ? [
      ...Sh.checkLink(mem, ap).map((f) => ({ ...f, kind: 'link' })),
      ...(ap.suspicious ? [] : Sh.checkNet(mem, ap.bssid, info, nameOfIp)).map((f) => ({ ...f, kind: f.id.startsWith('dns|') ? 'dns' : 'router' })),
    ] : [];
    if (JSON.stringify(mem) !== was) store('polaczenie', mem);
    for (const f of findings) if (!told.has(f.id)) { told.add(f.id); event(f.title, f.text + ' ' + f.fix, f.kind === 'link' ? ap.bssid : null); }
    renderShield();
  }
  const finding = (f, extra = '') => `<div class="find ${f.level}"><b>${esc({ high: 'Ważne', medium: 'Do sprawdzenia', low: 'Informacja' }[f.level])}: ${esc(f.title)}</b>${f.text ? `<p>${esc(f.text)}</p>` : ''}<p>${esc(f.fix)}</p>${extra}</div>`;
  function renderShield() {
    const high = findings.find((f) => f.level === 'high');
    $('#shieldBar').hidden = !high;
    if (high) $('#shieldBar span').textContent = high.title + '. ' + high.fix;
    if (ctx.tab() !== 'alerts') return;
    renderGrade();
    const ap = linkedAp(), l = ctx.link();
    const dns = netInfo && netInfo.dns.length ? netInfo.dns.map((ip) => `${ip} (${Sh.dnsName(ip, netInfo.gateway)})`).join(', ') : 'nieznany';
    patch($('#shield'), !l ? '<p class="muted">Brak połączenia z siecią Wi-Fi.</p>' : !ap ? '<p class="muted">Sprawdzę połączenie po najbliższym skanie.</p>'
      : (findings.length ? findings.map((f) => finding(f, `<button data-accept="${f.kind}">To w porządku, zapamiętaj</button>`)).join('') : ap.suspicious ? '<p>Ten nadajnik wygląda na podróbkę. Szczegóły są w zakładce Nadajniki.</p>' : `<p>✓ Nie widzę nic podejrzanego w połączeniu z siecią „${esc(ap.ssid)}”.</p>`)
        + `<p class="muted">Zabezpieczenia: ${esc(ap.security)}. Router: ${netInfo ? esc(netInfo.gateway + (netInfo.gatewayMac ? ', ' + netInfo.gatewayMac : '')) : 'nieznany, możliwe że działa VPN'}. DNS: ${esc(dns)}.</p>`);
  }
  // ---------- Ocena sieci ----------
  const grades = load('oceny', {}); // nazwa sieci -> ostatnie pełne oceny
  let grading = false;
  const rated = (l) => l.map((a) => ({ ...a, rank: window.WifiGuard.rank(a.security) }));
  /* Pełna ocena tylko dla sieci, z którą jest połączenie; dane routera i urządzeń z innej sieci się nie liczą. */
  function gradeOf(ssid, list) {
    const ap = linkedAp();
    if (!ap || !ssid || ap.ssid !== ssid) return Sh.assess({ list: rated(list) });
    const net = current && nets[current];
    const sameNet = net && netInfo && (current === netInfo.gatewayMac || current.startsWith(netInfo.gateway + '|')) && net.label === ssid;
    const known = sameNet && Object.keys(net.dev).some((id) => id.includes(':'));
    return Sh.assess({
      list: rated(list), findings: netInfo ? findings : null, router: router && router.ssid === ssid ? router.wifiless : null,
      unknown: known ? Object.values(net.dev).filter((d) => !d.ok).length : null,
    });
  }
  function myGrade() {
    const ap = linkedAp();
    return ap && gradeOf(ap.ssid, [...aps.values()].filter((a) => a.bssid === ap.bssid || (ap.ssid && a.ssid === ap.ssid && !ctx.isStale(a))));
  }
  function renderGrade() {
    $('#gradeRun').disabled = grading || !linkedAp(); $('#gradeRun').textContent = grading ? 'Oceniam…' : 'Oceń sieć';
    const ap = linkedAp(), g = myGrade();
    if (!g) { patch($('#grade'), '<p class="muted">Połącz się z siecią Wi-Fi, aby ją ocenić.</p>'); return; }
    const past = (grades[ap.ssid] || []).slice(-2), prev = past.find((x) => x.letter !== g.letter);
    const goal = g.letter && g.fixes ? (g.fixes === 1 ? 'Popraw pierwszy punkt, a ocena wzrośnie do A.' : `Popraw pierwsze punkty (${g.fixes}), a ocena wzrośnie do A.`) : '';
    patch($('#grade'), `<div class="grade"><b class="g${g.letter || ''}">${g.letter || '?'}</b><div>
      <p><strong>Sieć „${esc(ap.ssid || 'ukryta')}”: ${g.letter ? (g.partial ? 'ocena wstępna ' : 'ocena ') + g.letter : 'za mało danych'}</strong></p>
      ${g.partial ? `<p>Nie sprawdzono: ${esc(g.missing.join(', '))}. ${bridge.setBackground ? 'Pełna ocena może być niższa.' : 'Pełna ocena może być niższa. Android nie pozwala rozpoznać obcych urządzeń.'}</p>` : ''}
      ${goal ? `<p>${goal}</p>` : ''}${prev ? `<p class="muted">Wcześniej: ${esc(prev.letter)}, ${when(prev.t)}.</p>` : ''}
      ${g.issues.length ? `<ol>${g.issues.map((i) => `<li><b>${esc(i.title)}</b>. ${esc(i.fix)}</li>`).join('')}</ol>` : ''}
      ${g.ok.length ? `<p class="muted">W porządku: ${esc(g.ok.join(', '))}.</p>` : ''}</div></div>`);
  }
  $('#gradeRun').onclick = async () => {
    if (grading) return;
    const start = linkedAp();
    grading = true; renderGrade();
    try { await Promise.all([checkRouter(), checkDevices(true)]); await guardLink(); } finally { grading = false; }
    const ap = linkedAp(), g = myGrade();
    if (g && g.letter && ap.ssid && start && start.ssid === ap.ssid) {
      const list = grades[ap.ssid] = grades[ap.ssid] || [], last = list[list.length - 1];
      // Zapisujemy tylko zmiany, żeby było widać stan przed poprawkami.
      if (!last || last.letter !== g.letter) { list.push({ t: Date.now(), letter: g.letter }); if (list.length > 20) list.shift(); store('oceny', grades); }
    }
    renderAlerts(); renderShield();
  };

  $('#shield').onclick = (e) => {
    const kind = e.target.dataset.accept, ap = linkedAp();
    if (!kind || !ap) return;
    if (kind === 'link') Sh.acceptLink(mem, ap); else Sh.acceptNet(mem, ap.bssid, netInfo, kind);
    store('polaczenie', mem); guardLink();
  };
  $('#shieldShow').onclick = () => document.querySelector('[data-tab=alerts]').click();
  async function checkRouter() {
    if (routerBusy) return;
    const from = linkedAp();
    routerBusy = true; $('#routerRun').disabled = true; $('#routerRun').textContent = 'Sprawdzam…'; $('#routerMsg').textContent = '';
    let r;
    try { r = await bridge.routerCheck(); } catch (e) { r = { error: 'Sprawdzenie routera się nie powiodło: ' + e.message }; }
    routerBusy = false; $('#routerRun').disabled = false; $('#routerRun').textContent = 'Sprawdź router';
    const ap = linkedAp();
    if ((from && from.bssid) !== (ap && ap.bssid)) r = { error: 'W trakcie sprawdzania zmieniła się sieć. Spróbuj ponownie.' };
    router = r.error ? null : { ...Sh.routerReport(r, ap), ssid: ap && ap.ssid, wifiless: Sh.routerReport(r, null), gateway: r.gateway, t: Date.now() };
    $('#routerOut').hidden = !router;
    if (!router) { $('#routerMsg').textContent = r.error; return; }
    if (!router.answered) { $('#routerOut').hidden = true; $('#routerMsg').textContent = `Router ${r.gateway} nie odpowiedział na żadne zapytanie, więc nie da się go ocenić.`; return; }
    $('#routerOut').innerHTML = (router.bad.length ? router.bad.map((f) => finding(f)).join('') : '<p>✓ Nie znalazłem ryzykownych usług.</p>')
      + `<p>W porządku: ${esc(router.ok.join(', ') || 'brak')}.</p><p class="muted">Router ${esc(router.gateway)}, sprawdzony ${when(router.t)}. Aplikacja nie widzi, co router udostępnia do internetu, ani czy ma domyślne hasło. Sprawdź w jego panelu: własne hasło administratora, aktualne oprogramowanie i wyłączone zarządzanie z internetu.</p>`;
    renderShield();
  }
  $('#routerRun').onclick = checkRouter;

  $('#monitorBox').hidden = !canMonitor; $('#monitorNo').hidden = canMonitor;
  $('#monitor').onchange = (e) => { alerts.on = e.target.checked; saveAlerts(); bridge.setBackground(alerts.on); };
  $('#log').onclick = (e) => { const t = e.target.closest('[data-open]'); if (t) ctx.select(t.dataset.open); };
  $('#logClear').onclick = () => { if (confirm('Wyczyścić listę zdarzeń?')) { alerts.log = []; alerts.unread = 0; saveAlerts(); renderAlerts(); } };
  $('#watched').onclick = (e) => { const m = e.target.dataset.unwatch; if (m) { delete alerts.watch[m]; saveAlerts(); renderAlerts(); } };
  if (canMonitor) {
    bridge.setBackground(alerts.on);
    bridge.onVisibility((h) => { hidden = h; ctx.visibility(h); });
  }

  // ---------- Urządzenia ----------
  const nets = load('urzadzenia', {});
  const saveNets = () => store('urzadzenia', nets);
  let current = null, online = new Set(), info = null, busy = false;

  async function checkDevices(quiet) {
    if (busy) return;
    busy = true; if (!quiet) $('#devMsg').textContent = ''; renderDevices();
    try {
      const r = await bridge.devices();
      if (r.error) { if (!quiet) $('#devMsg').textContent = r.error; return; }
      const l = ctx.link(), key = r.key || 'nieznana';
      const net = nets[key] = nets[key] || { label: '', watch: false, dev: {} };
      if (l && l.ssid) net.label = l.ssid;
      const list = r.devices.map((d) => ({ ...d, mac: C.normalizeMac(d.mac) }));
      const fresh = W.mergeDevices(net, list, Date.now());
      current = key; info = r; online = new Set(list.map((d) => d.mac || d.ip));
      info.self = (list.find((d) => d.self) || {}).ip;
      saveNets();
      // Bez MAC (Android) adres IP może dostać inne urządzenie, więc nie zgłaszamy "nowych".
      for (const id of fresh) {
        if (!id.includes(':')) { net.dev[id].ok = true; continue; }
        const d = net.dev[id];
        event('Nowe urządzenie w sieci', `${d.host || C.vendorOf(id, window.OUI).name || 'Nieznane urządzenie'}, IP ${d.ip}, MAC ${id}${net.label ? ', sieć „' + net.label + '”' : ''}.`);
      }
    } catch (e) { if (!quiet) $('#devMsg').textContent = 'Sprawdzenie się nie powiodło: ' + e.message; }
    finally { busy = false; renderDevices(); }
  }

  function renderDevices() {
    if (ctx.tab() !== 'devices') return;
    $('#devScan').disabled = busy; $('#devScan').textContent = busy ? 'Sprawdzam…' : 'Sprawdź urządzenia';
    const net = current && nets[current];
    $('#devTable').hidden = !net; $('#devWatchBox').hidden = !net || !canMonitor || current === 'nieznana';
    if (!net) { $('#devSummary').textContent = busy ? 'Sprawdzanie trwa kilka sekund.' : ''; return; }
    $('#devWatch').checked = net.watch;
    const rows = Object.entries(net.dev).map(([id, d]) => ({ id, d, on: online.has(id) })).sort((a, b) => (a.d.ok - b.d.ok) || (b.on - a.on) || a.d.ip.localeCompare(b.d.ip, 'pl', { numeric: true }));
    const fresh = rows.filter((x) => !x.d.ok).length;
    $('#devSummary').textContent = `${net.label ? 'Sieć „' + net.label + '”: ' : ''}${plural(online.size, 'urządzenie', 'urządzenia', 'urządzeń')} teraz${fresh ? ', ' + plural(fresh, 'nowe', 'nowe', 'nowych') : ''}.${info && info.partial ? ' Sieć jest duża, sprawdzono tylko 254 najbliższe adresy.' : ''}`;
    $('#devKnow').hidden = !fresh;
    patch($('#devRows'), rows.map(({ id, d, on }) => {
      const mac = id.includes(':') ? id : null, v = C.vendorOf(mac, window.OUI);
      const tags = [d.ip === info.gateway && on && 'router', d.ip === info.self && on && 'to urządzenie'].filter(Boolean).map((t) => `<span class="tag">${t}</span>`).join('');
      return `<tr class="${on ? '' : 'stale'}"><td>${esc(d.name || d.host || v.name || 'Bez nazwy')}${tags}${d.ok ? '' : '<span class="alert">Nowe</span>'}</td><td class="mac">${esc(d.ip)}</td><td class="mac">${mac || 'niedostępny'}<span class="sub">${mac ? esc(v.name ? v.name + (v.local ? ' (prawdopodobnie)' : '') : v.local ? 'losowy adres, zwykle telefon lub laptop' : 'producent nieznany') : ''}</span></td><td>${on ? 'teraz' : when(d.last)}</td><td><button data-dev="${esc(id)}">Nazwij</button></td></tr>`;
    }).join(''));
  }
  $('#devScan').onclick = () => checkDevices(false);
  $('#devKnow').onclick = () => { for (const d of Object.values(nets[current].dev)) d.ok = true; saveNets(); renderDevices(); };
  $('#devWatch').onchange = (e) => {
    nets[current].watch = e.target.checked; saveNets();
    $('#devMsg').textContent = e.target.checked && !alerts.on ? 'Aby aplikacja sprawdzała tę sieć, włącz też pracę w tle w zakładce Alerty.' : '';
  };
  $('#devRows').onclick = async (e) => {
    const d = e.target.dataset.dev && nets[current].dev[e.target.dataset.dev];
    if (!d) return;
    const v = await ask('Nazwa urządzenia, np. Telewizor salon', d.name || d.host || '');
    if (v) { d.name = v; d.ok = true; saveNets(); renderDevices(); }
  };
  // Najpierw samo rozpoznanie sieci; przeszukujemy tylko tę, którą użytkownik kazał pilnować.
  if (canMonitor) setInterval(async () => {
    if (!alerts.on || busy || !Object.values(nets).some((n) => n.watch)) return;
    try { const k = await bridge.networkKey(); if (k && nets[k] && nets[k].watch) checkDevices(true); } catch (e) { /* następnym razem */ }
  }, ctx.deviceInterval);

  // ---------- Test połączenia ----------
  let test = null, testing = false;
  const ms = (v) => (v == null ? '–' : (v < 10 ? v.toFixed(1).replace('.', ',') : Math.round(v)) + ' ms');
  function renderTest() {
    $('#testRun').disabled = testing; $('#testRun').textContent = testing ? 'Sprawdzam…' : 'Sprawdź połączenie';
    if (!test) return;
    const row = (name, s) => `<tr><td>${name}</td>${s ? `<td class="num">${ms(s.avg)}</td><td class="num">${ms(s.max)}</td><td class="num">${ms(s.avg == null ? null : s.jitter)}</td><td class="num">${s.loss}%</td>` : '<td colspan="4">nie znaleziono</td>'}</tr>`;
    $('#testOut').hidden = false;
    $('#testVerdict').textContent = { good: '✓ ', warn: '⚠ ', bad: '✕ ' }[test.d.level] + test.d.text;
    $('#testVerdict').className = 'verdict ' + test.d.level;
    $('#testRows').innerHTML = row('Do routera', test.r) + row('Do internetu', test.n);
    $('#testTime').textContent = 'Pomiar z ' + time(test.t) + '. Dotyczy połączenia, którego urządzenie używa teraz, także kabla lub VPN.';
  }
  $('#testRun').onclick = async () => {
    testing = true; renderTest();
    try {
      const [r, n] = (await Promise.all([bridge.ping('router', 20), bridge.ping('internet', 20)])).map(W.stats);
      test = { r, n, d: W.diagnose(r, n), t: Date.now() };
    } catch (e) { test = { r: null, n: null, t: Date.now(), d: { level: 'bad', text: 'Test się nie powiódł: ' + e.message } }; }
    testing = false; renderTest();
  };

  // ---------- Szukanie nadajnika ----------
  let find = null, audio = null;
  function openFinder(mac) {
    find = { mac, missed: 0, rssi: null, hist: [], timer: null };
    $('#finder').hidden = false; $('#findClose').focus();
    try { audio = audio || new AudioContext(); audio.resume(); } catch (e) { audio = null; }
    const a = aps.get(mac);
    if (a && Date.now() - a.seen < 15000) reading(a.rssi);
    drawFinder(); track(find); beep(find);
  }
  function closeFinder() { if (!find) return false; clearTimeout(find.timer); find = null; $('#finder').hidden = true; return true; }
  function reading(rssi) {
    if (rssi == null) { if (++find.missed >= 2) find.rssi = null; return; }
    find.missed = 0; find.rssi = rssi; find.hist.push(rssi);
    if (find.hist.length > 8) find.hist.shift();
  }
  async function track(me) {
    while (find === me) {
      const a = aps.get(me.mac), l = ctx.link();
      if (a && linked(a) && l.rssi) { reading(l.rssi); me.live = true; drawFinder(); await new Promise((r) => setTimeout(r, 1000)); continue; }
      me.live = false;
      const t0 = Date.now(), r = await scan();
      if (find !== me) return;
      const now = aps.get(me.mac);
      if (!r.error && !r.stale) { if (now && now.seen >= t0 - 1000) reading(now.rssi); else if (!bridge.saveFile) reading(null); }
      me.error = r.error ? r.error.message : null;
      drawFinder();
      await new Promise((r) => setTimeout(r, bridge.saveFile ? 5000 : 300));
    }
  }
  function drawFinder() {
    if (!find) return;
    const a = aps.get(find.mac), p = find.rssi == null ? null : C.dbmToPercent(find.rssi), h = find.hist;
    // Pojedynczy pomiar skacze o kilka dB, więc kierunek wynika ze średnich.
    const avg = (v) => v.reduce((s, x) => s + x, 0) / v.length;
    const diff = h.length >= 4 ? avg(h.slice(-2)) - avg(h.slice(-4, -2)) : 0;
    $('#findName').textContent = a ? nameOf(a) : find.mac; $('#findMac').textContent = find.mac;
    $('#findPct').textContent = p == null ? '–' : p + '%';
    $('#findDbm').textContent = p == null ? 'Nie słychać nadajnika' : find.rssi + ' dBm';
    $('#findBar').style.width = (p || 0) + '%';
    $('#findDir').textContent = find.error || (p == null ? 'Wróć tam, gdzie był sygnał.' : diff >= 3 ? '▲ Cieplej, idziesz w dobrą stronę' : diff <= -3 ? '▼ Zimniej, zawróć' : 'Przejdź kilka kroków i poczekaj na nowy pomiar');
    $('#findRate').textContent = find.live ? 'Odświeżanie co sekundę.' : bridge.saveFile ? 'Android pozwala na nowy pomiar tej sieci mniej więcej co 30 sekund.' : 'Nowy pomiar co kilka sekund. Rób małe kroki.';
  }
  function beep(me) {
    if (find !== me) return;
    if (audio && me.rssi != null && $('#findSound').checked) {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
      o.frequency.value = 500 + 7 * C.dbmToPercent(me.rssi);
      g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.08);
    }
    me.timer = setTimeout(() => beep(me), me.rssi == null ? 1000 : W.beepGap(C.dbmToPercent(me.rssi)));
  }
  $('#findClose').onclick = closeFinder;

  // ---------- Kopia zapasowa ----------
  const msg = (t, bad) => { $('#mapMsg').textContent = t; $('#mapMsg').classList.toggle('bad', !!bad); };
  $('#backupSave').onclick = async () => {
    const d = new Date(), day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    await saveFile(`wifi-analizator-kopia-${day}.json`, new Blob([W.makeBackup(await ctx.map.all(), nets)], { type: 'application/json' }));
  };
  $('#backupLoad').onclick = () => $('#backupFile').click();
  $('#backupFile').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const b = W.readBackup(await f.text()), plan = W.planImport(await ctx.map.all(), b.maps);
      await ctx.map.add(plan.add);
      let names = 0;
      for (const [k, n] of Object.entries(b.devices)) {
        const net = nets[k] = nets[k] || { label: n.label, watch: false, dev: {} };
        for (const [id, v] of Object.entries(n.dev)) {
          if (!net.dev[id]) { net.dev[id] = v; if (v.name) names++; } else if (!net.dev[id].name && v.name) { net.dev[id].name = v.name; names++; }
        }
      }
      saveNets();
      msg(`Wczytano kopię. Dodane mapy: ${plan.add.length}, już obecne: ${plan.same}, dodane nazwy urządzeń: ${names}. Nic nie zostało nadpisane.`);
    } catch (err) { msg(err.message, true); }
  };

  return {
    reportData: () => {
      const net = current && nets[current], cell = (s) => (s ? [ms(s.avg), ms(s.max), s.loss + '%'] : ['–', '–', 'nie znaleziono']);
      return {
        devices: net ? { label: net.label, rows: Object.entries(net.dev).sort((a, b) => a[1].ip.localeCompare(b[1].ip, 'pl', { numeric: true })).map(([id, d]) => {
          const mac = id.includes(':') ? id : null, v = C.vendorOf(mac, window.OUI);
          return [(d.name || d.host || 'Bez nazwy') + (d.ok ? '' : ' (nowe)'), d.ip, mac || '–', v.name || (v.local ? 'losowy adres' : '–'), online.has(id) ? 'teraz' : when(d.last)];
        }) } : null,
        test: test ? { text: test.d.text, date: when(test.t), rows: [['Do routera', ...cell(test.r)], ['Do internetu', ...cell(test.n)]] } : null,
      };
    },
    afterScan, detailButtons, detailAction, closeFinder, openAlerts,
    guardLink, gradeOf, render: () => { renderAlerts(); renderShield(); renderDevices(); },
    monitoring: () => alerts.on && canMonitor, finding: () => !!find,
  };
};
