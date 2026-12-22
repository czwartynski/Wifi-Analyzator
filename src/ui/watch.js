/* Logika bez interfejsu: ocena połączenia, zanik nadajnika, pamięć urządzeń, kopia zapasowa. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WifiWatch = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function stats(p) {
    if (!p || !p.sent) return null;
    const t = p.times, avg = t.length ? t.reduce((a, b) => a + b, 0) / t.length : null;
    let jitter = 0;
    for (let i = 1; i < t.length; i++) jitter += Math.abs(t[i] - t[i - 1]);
    return { avg, max: t.length ? Math.max(...t) : null, jitter: t.length > 1 ? jitter / (t.length - 1) : 0, loss: Math.round((1 - t.length / p.sent) * 100) };
  }

  /* r - stats routera, n - stats internetu */
  function diagnose(r, n) {
    const netDead = !n || n.loss === 100, routerSilent = !r || r.loss === 100;
    if (routerSilent && netDead) return { level: 'bad', text: 'Brak odpowiedzi z routera i z internetu. Sprawdź, czy urządzenie ma połączenie z siecią.' };
    if (routerSilent) {
      const ok = n.loss < 5 && n.avg < 80;
      return { level: ok ? 'good' : 'warn', text: (ok ? 'Internet działa dobrze.' : 'Połączenie z internetem jest niestabilne lub wolne.') + ' Router nie odpowiada na testy, więc nie da się osobno ocenić Wi-Fi.' };
    }
    const wifiBad = r.loss >= 5 || r.avg > 30 || r.jitter > 20;
    if (wifiBad) return { level: 'bad', text: 'Problem jest między tym urządzeniem a routerem, najpewniej w Wi-Fi. Podejdź bliżej routera, zmień kanał albo pasmo i powtórz test.' };
    if (netDead) return { level: 'bad', text: 'Wi-Fi działa dobrze, ale internet nie odpowiada. Problem leży w routerze lub u dostawcy.' };
    if (n.loss >= 5 || n.avg - r.avg > 80 || n.jitter > 30) return { level: 'warn', text: 'Wi-Fi działa dobrze. Opóźnienia lub straty powstają za routerem, najpewniej u dostawcy.' };
    return { level: 'good', text: 'Wi-Fi i internet działają dobrze.' };
  }

  /* Pilnuje nadajników. Zanik zgłasza po 3 kolejnych skanach bez sygnału i tylko wtedy,
     gdy nadal słychać sąsiadów, bo inaczej to użytkownik odszedł. */
  function createPresence(misses = 3) {
    const state = new Map();
    return function update(seen, watched) {
      const events = [];
      for (const mac of [...state.keys()]) if (!watched.includes(mac)) state.delete(mac);
      for (const mac of watched) {
        const s = state.get(mac);
        if (seen.has(mac)) {
          if (s && s.gone) events.push({ mac, type: 'back' });
          state.set(mac, { missed: 0, gone: false, near: [...seen].filter((m) => m !== mac) });
        } else if (s && !s.gone) {
          const still = s.near.filter((m) => seen.has(m)).length;
          if (!s.near.length || still / s.near.length < 0.3) { s.missed = 0; continue; }
          if (++s.missed >= misses) { s.gone = true; events.push({ mac, type: 'gone' }); }
        }
      }
      return events;
    };
  }

  /* Dopisuje wynik do pamięci sieci. Pierwsze sprawdzenie tworzy punkt odniesienia, bez alarmów. */
  function mergeDevices(net, list, now) {
    const first = !Object.keys(net.dev).length, fresh = [];
    for (const d of list) {
      const id = d.mac || d.ip, old = net.dev[id];
      const rec = net.dev[id] = { name: '', ok: first || !!d.self, first: now, ...old, ip: d.ip, last: now };
      if (d.name) rec.host = d.name;
      if (!old && !rec.ok) fresh.push(id);
    }
    const ids = Object.keys(net.dev);
    if (ids.length > 500) ids.filter((i) => !net.dev[i].name).sort((a, b) => net.dev[a].last - net.dev[b].last).slice(0, ids.length - 500).forEach((i) => delete net.dev[i]);
    return fresh;
  }

  /* Przepuszcza zdarzenie, gdy pojawia się pierwszy raz albo wraca po przerwie dłuższej niż gap. */
  function createRepeat(gap) {
    const last = new Map();
    return (id, now) => { const t = last.get(id); last.set(id, now); return t === undefined || now - t > gap; };
  }

  const MAX_POINTS = 1000, MAX_FILE = 150e6;
  const FORMAT = 'wifi-analizator-kopia';
  const num = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi;
  const text = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

  function makeBackup(maps, devices) { return JSON.stringify({ format: FORMAT, version: 1, created: new Date().toISOString(), maps, devices }); }

  /* Plik może pochodzić skądkolwiek, więc przepisujemy tylko znane i poprawne pola. */
  function readBackup(json) {
    let d;
    try { d = JSON.parse(json); } catch (e) { throw new Error('To nie jest plik kopii WiFi Analizatora.'); }
    if (!d || d.format !== FORMAT || !Array.isArray(d.maps)) throw new Error('To nie jest plik kopii WiFi Analizatora.');
    if (d.version !== 1) throw new Error('Ta kopia pochodzi z nowszej wersji aplikacji. Zaktualizuj aplikację i spróbuj ponownie.');
    const maps = d.maps.slice(0, 500).filter((m) => m && typeof m === 'object').map((m) => {
      const points = (Array.isArray(m.points) ? m.points : []).filter((p) => p && num(p.x, 0, 1) && num(p.y, 0, 1) && num(p.id, 1, 1e9) && p.r && typeof p.r === 'object').slice(0, MAX_POINTS).map((p) => {
        const r = {};
        for (const [mac, v] of Object.entries(p.r)) {
          if (/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac) && Array.isArray(v) && num(v[1], -130, 0)) r[mac] = [text(v[0], 64), v[1], ['2.4', '5', '6'].includes(v[2]) ? v[2] : null];
        }
        const out = { id: Math.floor(p.id), x: p.x, y: p.y, t: num(p.t, 0, 8e15) ? p.t : 0, r };
        if (p.name) out.name = text(p.name, 60);
        if (p.q && num(p.q.loss, 0, 100)) out.q = { ms: num(p.q.ms, 0, 1e5) ? p.q.ms : null, loss: p.q.loss };
        return out;
      });
      const img = typeof m.img === 'string' && /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(m.img) ? m.img : null;
      let w = num(m.w, 1, 1e4) ? m.w : 4, h = num(m.h, 1, 1e4) ? m.h : 3;
      if (w / h > 10 || h / w > 10) { w = 4; h = 3; } // taki obraz nie zmieściłby się w pamięci
      return {
        id: /^[a-z0-9]{6,24}$/.test(m.id) ? m.id : 'i' + Math.random().toString(36).slice(2, 12).padEnd(8, '0'),
        name: text(m.name, 60) || 'Mapa z kopii', created: num(m.created, 0, 8e15) ? m.created : Date.now(), img,
        w, h, points,
        next: points.reduce((n, p) => Math.max(n, p.id + 1), 1), target: /^[sm]:/.test(m.target) ? text(m.target, 70) : null,
      };
    });
    const devices = {};
    if (d.devices && typeof d.devices === 'object') {
      for (const [k, n] of Object.entries(d.devices).slice(0, 100)) {
        // Klucz to MAC routera albo adres z nazwą sieci.
        if (!/^(([0-9A-F]{2}:){5}[0-9A-F]{2}$|[\d.]{7,15}\||nieznana)/.test(k) || !n || typeof n.dev !== 'object' || !n.dev) continue;
        const dev = {};
        for (const [id, v] of Object.entries(n.dev).slice(0, 500)) {
          if (/^[0-9A-F:.]{7,17}$/.test(id) && v) dev[id] = { name: text(v.name, 60), host: text(v.host, 80), ip: text(v.ip, 15), ok: !!v.ok, first: num(v.first, 0, 8e15) ? v.first : 0, last: num(v.last, 0, 8e15) ? v.last : 0 };
        }
        devices[text(k, 80)] = { label: text(n.label, 64), watch: false, dev };
      }
    }
    return { maps, devices };
  }

  /* Kopia nigdy nie nadpisuje: identyczna mapa jest pomijana, zmieniona wchodzi jako osobna. */
  function planImport(existing, incoming) {
    const add = [];
    let same = 0;
    // Kolejność pól zależy od tego, kiedy je dopisano, więc porównujemy wartości.
    const body = (m) => JSON.stringify([m.img, m.points.map((p) => [p.id, p.x, p.y, p.t, p.name || '', p.q ? [p.q.ms, p.q.loss] : null, Object.entries(p.r).sort((a, b) => (a[0] < b[0] ? -1 : 1))])]);
    for (const m of incoming) {
      const old = existing.find((x) => x.id === m.id), copy = (m.name + ' (z kopii)').slice(0, 60);
      if (!old) add.push(m);
      else if ((old.name === m.name && body(old) === body(m)) || existing.some((x) => x.name === copy && body(x) === body(m))) same++;
      else add.push({ ...m, id: 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: copy });
    }
    return { add, same };
  }

  // Odstęp sygnałów dźwiękowych: im mocniej, tym szybciej.
  const beepGap = (percent) => Math.round(1400 * Math.pow(0.075, Math.max(0, Math.min(100, percent)) / 100));

  return { stats, diagnose, createRepeat, MAX_FILE, createPresence, mergeDevices, makeBackup, readBackup, planImport, beepGap };
});
