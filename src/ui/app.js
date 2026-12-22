'use strict';
(() => {
  const C = window.WifiCore, G = window.WifiGuard, $ = (s) => document.querySelector(s);
  const bridge = window.wifi;
  const params = new URLSearchParams(location.search);
  const interval = Number(bridge.scanIntervalMs) || 10000;
  const STALE = interval * 2.5, FORGET = 180000, KEEP = 360;

  const aps = new Map(); // MAC -> nadajnik wraz z historią
  const samples = [];    // przepustowość własnego połączenia
  const S = { tab: 'list', sort: 'percent', dir: -1, sel: null, chan: '2.4', chanPicked: false, link: null, start: null, last: null, scanning: null, lastScan: 0 };

  const suffix = params.has('demo') ? '-demo' : '';
  const guardKey = 'ochrona' + suffix;
  const guard = { mine: [], trusted: {} }; // moje sieci i nadajniki oznaczone jako zaufane
  try { Object.assign(guard, JSON.parse(localStorage.getItem(guardKey)) || {}); } catch (e) { /* zaczynamy od pustej listy */ }
  const saveGuard = () => { try { localStorage.setItem(guardKey, JSON.stringify(guard)); } catch (e) { /* zadziała do zamknięcia aplikacji */ } };
  const ALERT = { high: 'Możliwa podróbka', medium: 'Do sprawdzenia' };
  const alertTag = (a) => (a.alert ? `<span class="alert ${a.alert.level}">⚠ ${ALERT[a.alert.level]}</span>` : '');

  function inspect() {
    const l = S.link, ap = l && aps.get(C.normalizeMac(l.bssid)), name = l && (l.ssid || (ap && ap.ssid));
    let found = G.inspect([...aps.values()], guard);
    // Do "moich sieci" trafia tylko nadajnik, który nie wygląda na podróbkę.
    if (name && ap && !guard.mine.includes(name) && (found.get(ap.bssid) || {}).level !== 'high') {
      guard.mine = [...guard.mine, name].slice(-50); saveGuard();
      found = G.inspect([...aps.values()], guard);
    }
    let n = 0;
    for (const a of aps.values()) { a.alert = found.get(a.bssid) || null; if (a.alert && !isStale(a)) n++; }
    $('#suspects').textContent = `Podejrzane (${n})`;
    $('#suspects').classList.toggle('some', n > 0);
    const bad = ap && ap.alert && ap.alert.level === 'high';
    $('#danger').hidden = !bad;
    if (bad) $('#danger span').textContent = `Masz połączenie z podejrzaną siecią „${nameOf(ap)}”. Rozłącz się i nie podawaj żadnych haseł, dopóki tego nie sprawdzisz.`;
  }

  // SSID pochodzi od obcych nadajników, więc zawsze trafia do strony jako tekst, nigdy jako HTML.
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const nameOf = (a) => (a.ssid ? (a.ssid.trim() ? a.ssid : 'Nazwa z samych spacji') : 'Sieć ukryta');
  /* Zmienia tylko to, co się różni, żeby odświeżenie nie gubiło fokusu ani zaznaczonego tekstu. */
  function patch(el, html) {
    const t = document.createElement(el.tagName === 'TBODY' ? 'tbody' : 'div');
    t.innerHTML = html;
    sync(el, t);
  }
  function sync(from, to) {
    if (from.id === 'hist') return; // wykres rysuje się osobno
    const a = [...from.childNodes], b = [...to.childNodes];
    b.forEach((n, i) => {
      const o = a[i];
      if (!o) from.appendChild(n);
      else if (o.nodeName !== n.nodeName) from.replaceChild(n, o);
      else if (n.nodeType === 3) { if (o.data !== n.data) o.data = n.data; }
      else {
        for (const x of [...o.attributes]) if (!n.hasAttribute(x.name)) o.removeAttribute(x.name);
        for (const x of [...n.attributes]) if (o.getAttribute(x.name) !== x.value) o.setAttribute(x.name, x.value);
        sync(o, n);
      }
    });
    a.slice(b.length).forEach((n) => n.remove());
  }
  // Po zmianie kolejności fokus idzie za nadajnikiem, a nie za pozycją.
  function patchKeyed(el, html) {
    const act = document.activeElement, mac = act && el.contains(act) ? act.dataset.mac : null;
    patch(el, html);
    if (mac) { const n = el.querySelector(`[data-mac="${mac}"]`); if (n && n !== document.activeElement) n.focus({ preventScroll: true }); }
  }
  const bandLabel = (b) => (b ? b.replace('.', ',') + ' GHz' : 'nieznane');
  const vendorText = (a) => a.vendor ? a.vendor + (a.localMac ? ' (prawdopodobnie)' : '') : a.localMac ? 'adres nadany programowo' : 'producent nieznany';
  const isStale = (a) => S.failed || S.lastScan - a.seen > STALE;
  const linked = (a) => S.link && C.normalizeMac(S.link.bssid) === a.bssid;
  const time = (t) => new Date(t).toLocaleTimeString('pl-PL');
  const plural = (n, one, few, many) => n + ' ' + (n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many);

  function showError(err) {
    $('#error').hidden = !err;
    if (!err) return;
    $('#error span').textContent = err.message;
    $('#settings').hidden = err.code !== 'location';
  }

  // Kto trafi na trwający skan, dostaje jego wynik.
  function scan() {
    S.scanning = S.scanning || runScan().finally(() => { S.scanning = null; });
    return S.scanning;
  }

  async function runScan() {
    $('#scan').disabled = true;
    $('#scan').textContent = 'Skanuję…';
    let r;
    try { r = await bridge.scan(); } catch (e) { r = { networks: [], error: { code: 'system', message: 'Skanowanie nie powiodło się: ' + e.message } }; }
    const now = Date.now();
    S.lastScan = now;
    S.failed = !!r.error && !r.networks.length;
    const inScan = new Map();
    for (const raw of r.networks) {
      const a = C.describe(raw, window.OUI);
      if (!a.bssid) continue;
      const twin = inScan.get(a.bssid);
      if (twin) {
        const x = G.rank(a.security), y = G.rank(twin.security);
        if (x !== null && y !== null && Math.min(x, y) < 2 && Math.max(x, y) >= 2) twin.clone = a.clone = true;
        if (twin.rssi >= a.rssi) continue;
      }
      inScan.set(a.bssid, a);
      const old = aps.get(a.bssid), at = now - (raw.age || 0);
      // System oddał wcześniejszy pomiar: nie udajemy, że to nowy.
      if (old && (r.stale || at < old.seen + 500)) { a.old = true; continue; }
      a.history = old ? old.history : [];
      if (old) {
        const x = G.rank(old.security), y = G.rank(a.security);
        if (old.downgradedFrom && y === x) a.downgradedFrom = old.downgradedFrom;
        else if (x >= 2 && y !== null && y < 2) a.downgradedFrom = old.security;
      }
      a.first = old ? old.first : at;
      a.seen = at;
      a.history.push([at, a.rssi]);
      if (a.history.length > KEEP) a.history.shift();
      aps.set(a.bssid, a);
    }
    for (const [k, a] of aps) if (now - a.seen > FORGET && k !== S.sel) aps.delete(k);
    showError(r.error);
    $('#scan').disabled = false;
    $('#scan').textContent = 'Skanuj';
    const live = [...aps.values()].filter((a) => !isStale(a));
    $('#status').textContent = S.failed ? 'Skan nieudany · ' + time(now) : plural(live.length, 'nadajnik', 'nadajniki', 'nadajników') + ' · ' + time(now);
    if (!S.chanPicked && live.length && !live.some((a) => a.band === S.chan)) S.chan = live[0].band || S.chan;
    render();
    tools.afterScan(r, new Set([...inScan].filter(([, a]) => !a.old).map(([m]) => m)));
    return r;
  }

  function visible() {
    const q = $('#q').value.trim().toLowerCase(), band = $('#band').value;
    const qMac = q.replace(/[^0-9a-f]/g, '');
    const macLike = /^[0-9a-f:\-\s]+$/.test(q) && qMac.length >= 2;
    return [...aps.values()].filter((a) => (!S.onlyAlerts || a.alert) && (!band || a.band === band) && (!q ||
      nameOf(a).toLowerCase().includes(q) || (a.vendor || '').toLowerCase().includes(q) ||
      (macLike && a.bssid.replace(/:/g, '').toLowerCase().includes(qMac))));
  }

  function compare(a, b) {
    const x = a[S.sort], y = b[S.sort];
    if (x == null || y == null) return (x == null) - (y == null);
    const d = typeof x === 'string' ? x.localeCompare(y, 'pl') : x - y;
    return d * S.dir || b.rssi - a.rssi || a.bssid.localeCompare(b.bssid);
  }

  function apRow(a, child) {
    return `<tr class="ap${child ? ' child' : ''}${isStale(a) ? ' stale' : ''}${a.bssid === S.sel ? ' sel' : ''}" data-mac="${a.bssid}" tabindex="0">
      <td>${esc(nameOf(a))}${linked(a) && !child ? '<span class="tag">połączono</span>' : ''}${child ? '' : alertTag(a)}</td>
      <td class="mac">${a.bssid}${linked(a) && child ? '<span class="tag">połączono</span>' : ''}${child ? alertTag(a) : ''}<span class="sub">${esc(vendorText(a))}</span><span class="sub meta">${a.rssi} dBm · ${a.freq ? a.freq + ' MHz' : '–'} · kanał ${a.channel || '–'} · ${esc(a.security)}</span></td>
      <td><span class="meter"><i style="width:${a.percent}%"></i></span><span class="pct">${a.percent}%</span></td>
      <td class="num">${a.rssi} dBm</td><td class="num">${a.freq ? a.freq + ' MHz' : '–'}</td><td class="num">${a.channel || '–'}</td><td>${esc(a.security)}</td></tr>`;
  }

  function renderList() {
    const list = visible().sort(compare);
    let html = '';
    if ($('#group').checked) {
      const groups = new Map();
      // Sieci ukryte nie mają wspólnej nazwy, więc każda zostaje osobno.
      for (const a of list) {
        const k = a.hidden ? 'h:' + a.bssid : 's:' + a.ssid;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(a);
      }
      for (const g of groups.values()) {
        if (g.length === 1) { html += apRow(g[0], false); continue; }
        html += `<tr class="group"><td colspan="7">${esc(nameOf(g[0]))} <span class="muted">${plural(g.length, 'nadajnik', 'nadajniki', 'nadajników')} o tej nazwie</span></td></tr>`;
        html += g.map((a) => apRow(a, true)).join('');
      }
    } else html = list.map((a) => apRow(a, false)).join('');
    patchKeyed($('#rows'), html);
    $('#empty').textContent = list.length ? '' : S.onlyAlerts && !S.failed ? 'Nie wykryto podejrzanych nadajników.' : aps.size ? 'Żaden nadajnik nie pasuje do filtrów.' : S.failed ? 'Brak wyników, bo skanowanie się nie udało.' : S.lastScan ? 'Nie znaleziono żadnego nadajnika.' : 'Trwa pierwsze skanowanie…';
    document.querySelectorAll('th[data-sort]').forEach((th) => {
      if (th.dataset.sort === S.sort) th.setAttribute('aria-sort', S.dir > 0 ? 'ascending' : 'descending');
      else th.removeAttribute('aria-sort');
    });
    $('#sort').value = S.sort === 'rssi' ? 'percent' : S.sort;
  }

  /* Wykres liniowy: series = [{ cls, pts: [[t, v]] }]; dymek pokazuje najbliższy pomiar. */
  function lineChart(el, series, { h, min, max, fmt, ticks, label, tip, t0, t1 }) {
    const w = Math.max(280, el.clientWidth), L = 62, R = 10, T = 10, B = 22;
    const x = (t) => L + ((t - t0) / Math.max(1, t1 - t0)) * (w - L - R);
    const y = (v) => T + (1 - (v - min) / (max - min)) * (h - T - B);
    let s = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}">`;
    for (const v of ticks) s += `<line class="grid" x1="${L}" x2="${w - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`;
    s += `<text x="${L}" y="${h - 5}">${time(t0)}</text><text x="${w - R}" y="${h - 5}" text-anchor="end">${time(t1)}</text>`;
    for (const q of series) s += `<path class="${q.cls}" d="${q.pts.map((p, i) => (i ? 'L' : 'M') + x(p[0]).toFixed(1) + ' ' + y(Math.max(min, Math.min(max, p[1]))).toFixed(1)).join('')}"/>`;
    el.innerHTML = s + `<line class="cross" y1="${T}" y2="${h - B}" visibility="hidden"/></svg>`;
    const cross = el.querySelector('.cross');
    el.onpointermove = (e) => {
      const pts = series[0].pts;
      if (!pts.length) return;
      const box = el.getBoundingClientRect();
      const t = t0 + (((e.clientX - box.left) * w / box.width - L) / (w - L - R)) * (t1 - t0);
      let i = 0;
      pts.forEach((p, k) => { if (Math.abs(p[0] - t) < Math.abs(pts[i][0] - t)) i = k; });
      cross.setAttribute('x1', x(pts[i][0])); cross.setAttribute('x2', x(pts[i][0])); cross.setAttribute('visibility', 'visible');
      showTip(e, tip(i));
    };
    el.onpointerleave = () => { cross.setAttribute('visibility', 'hidden'); hideTip(); };
  }

  function showTip(e, text) {
    const t = $('#tip');
    t.textContent = text; t.hidden = false;
    t.style.left = Math.max(6, Math.min(e.clientX + 14, innerWidth - t.offsetWidth - 6)) + 'px';
    t.style.top = Math.max(6, Math.min(e.clientY + 14, innerHeight - t.offsetHeight - 6)) + 'px';
  }
  const hideTip = () => { $('#tip').hidden = true; };

  function renderDetail() {
    const el = $('#detail'), a = S.sel && aps.get(S.sel);
    el.hidden = !a;
    document.body.classList.toggle('has-detail', !!a);
    if (!a) { S.shown = null; return; }
    const same = a.hidden ? [] : [...aps.values()].filter((b) => b.ssid === a.ssid && b !== a);
    const rows = [
      ['Nazwa (SSID)', nameOf(a)], ['MAC (BSSID)', a.bssid], ['Producent', vendorText(a)],
      ['Pasmo', bandLabel(a.band)], ['Częstotliwość', a.freq ? a.freq + ' MHz' : '–'], ['Kanał', a.channel || '–'],
      ['Szerokość kanału', a.width + ' MHz'],
      a.width > 20 && a.centerFreq ? ['Zakres nadawania', `${a.centerFreq - a.width / 2}–${a.centerFreq + a.width / 2} MHz`] : null,
      ['Moc sygnału', a.rssi + ' dBm'], a.noise ? ['Szum', a.noise + ' dBm'] : null, a.noise ? ['Odstęp od szumu', a.rssi - a.noise + ' dB'] : null,
      ['Standard', a.gen || 'starszy niż Wi-Fi 4 lub nieznany'], ['Zabezpieczenia', a.security], ['WPS', a.wps ? 'włączone' : 'nie wykryto'],
      a.stations != null ? ['Podłączone urządzenia', a.stations] : null, a.utilization != null ? ['Zajętość kanału', a.utilization + '%'] : null,
      a.country ? ['Kraj w ustawieniach', a.country] : null, a.beacon ? ['Odstęp ramek beacon', a.beacon + ' TU'] : null,
      ['Pierwszy raz widziany', time(a.first)], ['Ostatnio widziany', time(a.seen)],
    ].filter(Boolean);
    patch(el, `<div class="top"><h2>${esc(nameOf(a))}</h2><button id="close" aria-label="Zamknij szczegóły">Zamknij</button></div>
      <p class="big">${a.percent}%</p><p class="muted" style="margin:2px 0 14px">${isStale(a) ? 'poza zasięgiem, ostatni pomiar' : 'sygnał ' + a.quality}, ${a.rssi} dBm</p>
      ${a.alert ? `<div class="why ${a.alert.level}"><b>⚠ ${ALERT[a.alert.level]}</b><ul>${a.alert.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul><p>To podejrzenie, nie pewność. ${a.alert.level === 'high' ? 'Nie łącz się z tą siecią i nie podawaj w niej haseł. ' : ''}Porównaj MAC z naklejką na routerze lub wzmacniaczu.</p><button id="trustOn">To mój nadajnik, oznacz jako zaufany</button></div>` : ''}
      ${tools.detailButtons(a)}
      <div class="chart" id="hist"></div>
      <dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd${k.startsWith('MAC') ? ' class="mac"' : ''}>${esc(v)}</dd>`).join('')}</dl>
      ${guard.trusted[a.bssid] ? '<button id="trustOff">Cofnij oznaczenie jako zaufany</button>' : ''}
      ${same.length ? `<h2 style="font-size:15px;margin-top:24px">Inne nadajniki o tej nazwie</h2>${same.sort((x, y) => y.rssi - x.rssi).map((b) => `<p style="margin:8px 0"><button data-mac="${b.bssid}" style="width:100%;text-align:left"><span class="mac">${b.bssid}</span><br><span class="muted">${b.percent}%, ${bandLabel(b.band)}, kanał ${b.channel || '–'}</span></button></p>`).join('')}` : ''}`);
    if (S.shown !== a.bssid) { S.shown = a.bssid; el.scrollTop = 0; }
    const h = a.history, end = h[h.length - 1][0];
    lineChart($('#hist'), [{ cls: 'l1', pts: h.length > 1 ? h : [[end - 1000, a.rssi], h[0]] }], {
      h: 130, min: -100, max: -30, ticks: [-90, -70, -50, -30], fmt: (v) => v + ' dBm', label: 'Historia mocy sygnału',
      t0: h.length > 1 ? h[0][0] : end - 1000, t1: end,
      tip: (i) => { const p = h[Math.min(i, h.length - 1)]; return `${time(p[0])}\n${p[1]} dBm, ${C.dbmToPercent(p[1])}%`; },
    });
  }

  const RANGES = { '2.4': [2400, 2490, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]], '5': [5160, 5890, [36, 48, 64, 100, 116, 132, 149, 165]], '6': [5935, 7125, [1, 33, 65, 97, 129, 161, 193, 225]] };

  function renderChannels() {
    const live = [...aps.values()].filter((a) => !isStale(a));
    patch($('#chanBand'), C.BANDS.map((b) => `<button data-band="${b}" aria-pressed="${b === S.chan}">${bandLabel(b)} (${live.filter((a) => a.band === b).length})</button>`).join(''));
    const list = live.filter((a) => a.band === S.chan && a.centerFreq).sort((a, b) => b.rssi - a.rssi);
    const best = C.channelLoad(live, S.chan).sort((a, b) => a.mw - b.mw || a.channel - b.channel);
    $('#advice').innerHTML = !best.length || !list.length ? '' :
      `Najmniej zakłócany kanał z ${best.length === 3 ? '1, 6 i 11' : 'pasma 5 GHz (36–140)'}: <b>${best[0].channel}</b> (${best[0].count ? plural(best[0].count, 'nachodząca sieć', 'nachodzące sieci', 'nachodzących sieci') : 'brak nachodzących sieci'}).`;
    const el = $('#spectrum'), w = Math.max(300, el.clientWidth), h = Math.max(260, Math.min(440, w * 0.42)), L = 62, R = 10, T = 24, B = 40;
    const [f0, f1, chans] = RANGES[S.chan];
    const x = (f) => L + ((f - f0) / (f1 - f0)) * (w - L - R), y = (v) => T + (1 - (Math.max(-100, Math.min(-20, v)) + 100) / 80) * (h - T - B);
    let s = `<svg viewBox="0 0 ${w} ${h}" role="group" aria-label="Zajętość kanałów">`;
    for (const v of [-100, -80, -60, -40, -20]) s += `<line class="${v === -100 ? 'axis' : 'grid'}" x1="${L}" x2="${w - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v} dBm</text>`;
    const step = w < 480 && S.chan === '2.4' ? 2 : 1;
    chans.forEach((c, i) => { if (i % step === 0) s += `<text x="${x(C.channelToFreq(c, S.chan))}" y="${h - B + 16}" text-anchor="middle">${c}</text>`; });
    s += `<text x="${(L + w - R) / 2}" y="${h - 6}" text-anchor="middle">Kanał</text>`;
    // Słabsze rysujemy później, żeby mocniejsze ich nie zakryły.
    for (const a of list) {
      const half = a.width / 2, c = x(a.centerFreq), l = x(a.centerFreq - half), r = x(a.centerFreq + half), sl = (r - l) * 0.12, b = y(-100), t = y(a.rssi);
      s += `<path class="shape${a.bssid === S.sel ? ' sel' : ''}" data-mac="${a.bssid}" tabindex="0" role="button" aria-label="${esc(nameOf(a))}, ${a.rssi} dBm, kanał ${a.channel}" d="M${l} ${b}L${l + sl} ${t}L${r - sl} ${t}L${r} ${b}Z"/>`;
      a._c = c; a._t = t;
    }
    const placed = [];
    for (const a of list) {
      const text = [...nameOf(a)].slice(0, 18).join(''), half = text.length * 3.6;
      const cx = Math.max(L + half, Math.min(w - R - half, a._c)), ty = a._t - 6;
      if (placed.some((p) => Math.abs(p[0] - cx) < p[2] + half + 4 && Math.abs(p[1] - ty) < 15)) continue;
      placed.push([cx, ty, half]);
      s += `<text class="lab" x="${cx}" y="${ty}" text-anchor="middle" pointer-events="none">${esc(text)}</text>`;
    }
    patchKeyed(el, s + '</svg>' + (list.length ? '' : `<p class="muted">W paśmie ${bandLabel(S.chan)} nie widać teraz żadnego nadajnika.</p>`));
  }

  function renderTraffic() {
    const last = samples[samples.length - 1], l = S.link;
    const ap = l && aps.get(C.normalizeMac(l.bssid));
    const down = last ? last[1] : 0, up = last ? last[2] : 0;
    const tile = (k, v, sub, color) => `<div class="tile"><span>${color ? `<i class="key" style="background:var(${color})"></i>` : ''}${k}</span><b>${esc(v)}</b><small>${esc(sub)}</small></div>`;
    $('#tiles').innerHTML = !S.last ? '<p class="muted">Brak danych o ruchu karty Wi-Fi.</p>' :
      tile('Pobieranie', C.formatRate(down), 'od startu ' + C.formatBytes(S.last.rx - S.start.rx), '--s1') +
      tile('Wysyłanie', C.formatRate(up), 'od startu ' + C.formatBytes(S.last.tx - S.start.tx), '--s2') +
      tile('Połączono z', l ? l.ssid || (ap ? nameOf(ap) : 'siecią Wi-Fi') : 'brak połączenia Wi-Fi', l ? [C.normalizeMac(l.bssid), ap && ap.percent + '%, kanał ' + ap.channel].filter(Boolean).join(' · ') : '') +
      (l && l.txRate ? tile('Prędkość łącza Wi-Fi', Math.round(l.txRate) + ' Mb/s', l.rxRate ? 'odbiór ' + Math.round(l.rxRate) + ' Mb/s' : 'nadawanie') : '');
    if (samples.length > 1) {
      const peak = Math.max(125000, ...samples.map((s) => Math.max(s[1], s[2])));
      const mag = Math.pow(10, Math.floor(Math.log10(peak * 8)));
      const max = [1, 2, 4, 5, 10].map((k) => k * mag).find((v) => v >= peak * 8) / 8;
      lineChart($('#trafficChart'), [{ cls: 'l1', pts: samples.map((s) => [s[0], s[1]]) }, { cls: 'l2', pts: samples.map((s) => [s[0], s[2]]) }], {
        h: 240, min: 0, max, ticks: [0, max / 2, max], fmt: C.formatRate, label: 'Pobieranie i wysyłanie w czasie', t0: samples[0][0], t1: last[0],
        tip: (i) => `${time(samples[i][0])}\nPobieranie: ${C.formatRate(samples[i][1])}\nWysyłanie: ${C.formatRate(samples[i][2])}`,
      });
    } else $('#trafficChart').innerHTML = '';
    const load = [...aps.values()].filter((a) => a.utilization != null && !isStale(a)).sort((a, b) => b.utilization - a.utilization);
    $('#load').innerHTML = load.map((a) => `<tr><td>${esc(nameOf(a))}</td><td class="mac">${a.bssid}</td><td class="num">${a.channel}</td><td class="num">${a.stations}</td><td class="num">${a.utilization}%</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Żaden widoczny router nie podaje obciążenia.</td></tr>';
  }

  function render() {
    inspect();
    renderDetail(); // najpierw, bo zmienia szerokość pozostałych widoków
    if (S.tab === 'list') renderList();
    if (S.tab === 'channels') renderChannels();
    if (S.tab === 'map') { if (!map.busy()) map.render(); }
    if (S.tab === 'traffic') renderTraffic();
    tools.render();
  }

  async function pollTraffic() {
    try {
      const r = await bridge.traffic(), now = Date.now();
      const before = S.link && S.link.bssid;
      S.link = r ? r.link : null;
      if (r) {
        // Zmiana karty albo wyzerowany licznik zaczyna pomiar od nowa.
        if (!S.last || S.last.iface !== r.iface || r.rx < S.last.rx || r.tx < S.last.tx) { S.start = r; samples.length = 0; }
        else {
          const dt = (now - S.last.at) / 1000;
          samples.push([now, (r.rx - S.last.rx) / dt, (r.tx - S.last.tx) / dt]);
          if (samples.length > 120) samples.shift();
        }
        S.last = { ...r, at: now };
      } else { S.last = null; samples.length = 0; }
      if (S.tab === 'traffic') renderTraffic();
      else if (before !== (S.link && S.link.bssid)) render();
      if (before !== (S.link && S.link.bssid)) tools.guardLink();
    } catch (e) { /* kolejna próba za sekundę */ }
    setTimeout(pollTraffic, document.hidden ? 5000 : 1000);
  }

  const select = (mac) => { S.sel = mac; hideTip(); render(); };

  document.querySelector('nav').onclick = (e) => {
    const t = e.target.dataset.tab;
    if (!t) return;
    S.tab = t;
    document.querySelectorAll('nav button').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === t));
    for (const n of ['list', 'channels', 'map', 'devices', 'traffic', 'alerts']) $('#tab-' + n).hidden = n !== t;
    hideTip(); render();
    if (t === 'alerts') tools.openAlerts();
  };
  $('#scan').onclick = scan;
  /* Okienko z nazwą; Electron nie obsługuje prompt(). Zwraca null po anulowaniu. */
  function ask(text, value) {
    const d = $('#ask');
    $('#askLabel').textContent = text; $('#askInput').value = value; d.returnValue = '';
    d.showModal(); $('#askInput').select();
    return new Promise((ok) => { d.onclose = () => ok(d.returnValue === 'ok' && $('#askInput').value.trim() ? $('#askInput').value.trim() : null); });
  }
  $('#askCancel').onclick = () => $('#ask').close('');
  async function saveFile(name, blob) {
    if (bridge.saveFile) {
      const url = await new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(blob); });
      return bridge.saveFile(name, blob.type, url.slice(url.indexOf(',') + 1));
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob); link.download = name; link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }
  const map = window.initMap({
    core: C, scan, waitForScan: async () => { if (S.scanning) await S.scanning; }, link: () => S.link, aps, esc, plural, time, bandLabel,
    android: !!bridge.saveFile, ask, saveFile, ping: bridge.ping, stats: window.WifiWatch.stats, storageKey: params.has('demo') ? 'mapa-demo' : 'mapa',
  });
  // ---------- Raport ----------
  const R = window.WifiReport;
  let repGroups = new Map(), repMaps = [];
  const repTitleOf = () => {
    const keys = repPicked();
    return keys.length === 1 ? 'Raport sieci ' + ((a) => (a.ssid ? nameOf(a) : 'ukrytej ' + a.bssid))(repGroups.get(keys[0])[0]) : 'Raport sieci Wi-Fi';
  };
  const repPicked = () => [...document.querySelectorAll('#repNets input:checked')].map((i) => [...repGroups.keys()][+i.value]);
  let repOwnTitle = false, repSaving = false, repOpen = 0;
  function repUpdate() {
    if (!repOwnTitle) $('#repTitle').value = repTitleOf();
    const none = !repPicked().length;
    $('#repPdf').disabled = none || repSaving; $('#repCsv').disabled = none;
    $('#repMsg').textContent = none ? 'Zaznacz co najmniej jedną sieć.' : repSaving ? 'Przygotowuję raport…' : '';
  }
  async function openReport(ap) {
    // Zdjęcie danych z chwili otwarcia, żeby kolejne skany nie zmieniały listy pod ręką.
    repGroups = R.group([...aps.values()].map((a) => ({ ...a, history: [...a.history], lost: isStale(a) ? time(a.seen) : null })));
    if (!repGroups.size) return showError({ code: 'system', message: 'Brak sieci do raportu. Najpierw wykonaj skanowanie.' });
    const own = [...aps.values()].find(linked), want = ap || own;
    const first = want ? R.keyOf(want) : null;
    $('#repNets').innerHTML = [...repGroups].map(([k, l], i) => `<label><input type="checkbox" value="${i}"${!first || k === first ? ' checked' : ''}><span>${esc(nameOf(l[0]))}${l[0].hidden ? ' ' + l[0].bssid : ''} <span class="muted">${plural(l.length, 'nadajnik', 'nadajniki', 'nadajników')}, ${l[0].percent}%</span></span></label>`).join('');
    repMaps = (await map.all()).filter((m) => m.points.length);
    $('#repMapsHead').hidden = !repMaps.length;
    $('#repMaps').innerHTML = repMaps.map((m, i) => `<label><input type="checkbox" value="${i}"><span>${esc(m.name)} <span class="muted">${plural(m.points.length, 'punkt', 'punkty', 'punktów')}</span></span></label>`).join('');
    const extra = tools.reportData();
    $('#repTestBox').hidden = !extra.test; $('#repTest').checked = !!extra.test;
    $('#repDevBox').hidden = !extra.devices; $('#repDev').checked = false;
    repOwnTitle = false; $('#repNote').value = ''; repOpen++;
    repUpdate(); $('#rep').showModal();
  }
  const repName = () => ($('#repTitle').value.trim() || 'Raport').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'raport';
  async function reportHtml() {
    const keys = repPicked(), extra = tools.reportData(), pictures = [];
    let skipped = 0;
    for (const i of [...document.querySelectorAll('#repMaps input:checked')].map((x) => +x.value)) {
      for (const k of [...keys, null]) {
        if (pictures.length >= 30) { skipped++; continue; }
        const img = await map.image(repMaps[i], k);
        if (img) pictures.push({ key: k, img, caption: `Mapa „${repMaps[i].name}”, ${plural(repMaps[i].points.length, 'punkt pomiarowy', 'punkty pomiarowe', 'punktów pomiarowych')}` });
      }
    }
    const live = [...aps.values()].filter((a) => !isStale(a));
    return R.html({
      title: $('#repTitle').value.trim() || 'Raport sieci Wi-Fi', note: $('#repNote').value.trim(), date: new Date().toLocaleString('pl-PL'), demo: params.has('demo'),
      networks: keys.map((k) => [k, repGroups.get(k)]), grades: Object.fromEntries(keys.map((k) => { const l = repGroups.get(k), now = l.filter((a) => !a.lost); return [k, tools.gradeOf(l[0].ssid, now.length ? now : l)]; })), maps: pictures, mapsSkipped: skipped,
      test: $('#repTest').checked ? extra.test : null, devices: $('#repDev').checked ? extra.devices : null,
      channels: $('#repChan').checked ? C.BANDS.map((b) => {
        const best = C.channelLoad(live, b).sort((x, y) => x.mw - y.mw || x.channel - y.channel)[0], n = live.filter((a) => a.band === b).length;
        return [bandLabel(b), n, best && n ? String(best.channel) : '–'];
      }) : null,
    });
  }
  $('#report').onclick = () => openReport(null);
  $('#repNets').onchange = repUpdate;
  $('#repTitle').oninput = () => { repOwnTitle = true; };
  $('#repAll').onclick = $('#repNone').onclick = (e) => { document.querySelectorAll('#repNets input').forEach((i) => { i.checked = e.target.id === 'repAll'; }); repUpdate(); };
  $('#repCancel').onclick = () => $('#rep').close();
  $('#repCsv').onclick = async () => { await saveFile(repName() + '.csv', new Blob([C.toCsv(repPicked().flatMap((k) => repGroups.get(k)))], { type: 'text/csv' })); $('#rep').close(); };
  $('#repPdf').onclick = async () => {
    if (repSaving) return;
    const mine = repOpen, here = () => mine === repOpen && $('#rep').open; // okno mogło zostać zamknięte i otwarte od nowa
    let text = '';
    repSaving = true; repUpdate();
    try {
      const r = await bridge.savePdf(repName() + '.pdf', await reportHtml());
      if (r && r.error) throw new Error(r.error);
      if (!(r && r.canceled) && here()) $('#rep').close();
    } catch (e) { text = 'Nie udało się zapisać raportu: ' + e.message; }
    repSaving = false; repUpdate();
    if (text && here()) $('#repMsg').textContent = text;
  };

  const tools = window.initTools({
    report: (a) => openReport(a), isStale: (a) => isStale(a),
    core: C, watch: window.WifiWatch, bridge, aps, esc, plural, time, patch, ask, nameOf, linked, saveFile, scan, render, map, suffix,
    // Windows podaje MAC karty, macOS jej nazwę; bez tych danych zakładamy, że ruch idzie przez Wi-Fi.
    viaWifi: (r) => {
      const w = S.last;
      if (!w || !r.iface) return true;
      return w.mac ? !r.mac || C.normalizeMac(r.mac) === C.normalizeMac(w.mac) : !/^en\d+$/.test(w.iface) || r.iface === w.iface;
    },
    link: () => S.link, tab: () => S.tab, select: (m) => select(m), deviceInterval: 300000,
    visibility: (h) => { S.bg = h; if (!h) loop(); },
  });
  $('#settings').onclick = () => bridge.openSettings();
  $('#q').oninput = $('#band').onchange = $('#group').onchange = renderList;
  document.querySelectorAll('#tab-list th').forEach((th) => {
    th.onclick = () => {
      const k = th.dataset.sort;
      if (S.sort === k) S.dir = -S.dir;
      else { S.sort = k; S.dir = k === 'percent' || k === 'rssi' ? -1 : 1; }
      renderList();
    };
  });
  $('#sort').onchange = (e) => { S.sort = e.target.value; S.dir = S.sort === 'percent' ? -1 : 1; renderList(); };
  const pick = (e) => { const el = e.target.closest('[data-mac]'); if (el) select(el.dataset.mac); };
  const pickKey = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(e); } };
  $('#rows').onclick = pick; $('#rows').onkeydown = pickKey;
  $('#spectrum').onclick = pick; $('#spectrum').onkeydown = pickKey;
  $('#spectrum').onpointermove = (e) => {
    const m = e.target.dataset && e.target.dataset.mac, a = m && aps.get(m);
    if (a) showTip(e, `${nameOf(a)}\n${a.bssid}\n${a.rssi} dBm, ${a.percent}%\nkanał ${a.channel}, ${a.width} MHz`); else hideTip();
  };
  $('#spectrum').onpointerleave = hideTip;
  $('#detail').onclick = (e) => {
    const a = aps.get(S.sel);
    if (a && e.target.dataset.act) return tools.detailAction(e.target.dataset.act, a);
    if (a && e.target.id === 'trustOn') { guard.trusted[a.bssid] = a.security; a.downgradedFrom = null; saveGuard(); return render(); }
    if (a && e.target.id === 'trustOff') { delete guard.trusted[a.bssid]; saveGuard(); return render(); }
    if (e.target.closest('#close')) select(null); else pick(e); };
  $('#chanBand').onclick = (e) => { const b = e.target.dataset.band; if (b) { S.chan = b; S.chanPicked = true; renderChannels(); } };
  addEventListener('keydown', (e) => { if (e.key !== 'Escape' || $('#ask').open || $('#rep').open) return; if (!tools.closeFinder() && S.sel) select(null); });
  // Przycisk "wstecz" na Androidzie: true, gdy było co zamknąć.
  window.closeDetail = () => { for (const d of [$('#ask'), $('#rep')]) if (d.open) { d.close(''); return true; } if (tools.closeFinder()) return true; if (!S.sel) return false; select(null); return true; };
  $('#suspects').onclick = () => { S.onlyAlerts = !S.onlyAlerts; $('#suspects').setAttribute('aria-pressed', S.onlyAlerts); renderList(); };
  $('#dangerShow').onclick = () => { if (S.link) select(C.normalizeMac(S.link.bssid)); };
  $('#csv').onclick = () => {
    const csv = C.toCsv(visible().sort(compare)), d = new Date();
    const name = 'wifi-' + [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join('-') + '.csv';
    saveFile(name, new Blob([csv], { type: 'text/csv' }));
  };
  let rt;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(render, 120); });

  $('#demo').hidden = !params.has('demo');
  let loopTimer, loopId = 0;
  async function loop() {
    const id = ++loopId;
    clearTimeout(loopTimer);
    const bg = S.bg || document.hidden;
    const want = bg ? tools.monitoring() : $('#auto').checked && S.tab !== 'map';
    if ((want || !S.lastScan) && !map.busy() && !tools.finding()) await scan();
    if (id === loopId) loopTimer = setTimeout(loop, bg ? 60000 : interval);
  }
  loop();
  pollTraffic();
  renderList();
})();
