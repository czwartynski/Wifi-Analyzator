'use strict';
/* Mapa zasięgu: plan mieszkania, punkty pomiarowe i kolorowanie szacowanego sygnału. */
window.initMap = ({ core: C, scan, waitForScan, link, aps, esc, plural, time, bandLabel, android, ask, saveFile, ping, stats, storageKey }) => {
  const $ = (s) => document.querySelector(s);
  const NONE = -95; // sieć niesłyszalna w tym miejscu
  const REACH = 0.24; // jak daleko od punktu kolorujemy (część dłuższego boku planu)
  const SCANS = android ? 1 : 2; // Android ogranicza liczbę skanów, więc tam jeden
  const CLASSES = [
    [-50, 'doskonały', '#1757ac'], [-60, 'bardzo dobry', '#6aabf1'], [-67, 'dobry', '#bdbdbd'],
    [-75, 'słaby', '#f0a3a0'], [-Infinity, 'bardzo słaby lub brak', '#c93434'],
  ];
  // Opóźnienie zapisujemy ze znakiem minus, żeby w obu warstwach więcej znaczyło lepiej.
  const DELAYS = [
    [-10, 'do 10 ms', '#1757ac'], [-20, 'do 20 ms', '#6aabf1'], [-50, 'do 50 ms', '#bdbdbd'],
    [-100, 'do 100 ms', '#f0a3a0'], [-Infinity, 'powyżej 100 ms, zrywa lub brak', '#c93434'],
  ];
  let layer = 'signal';
  // Widok = mapa, warstwa i sieć. Raport rysuje własne widoki bez zmieniania tego, co na ekranie.
  const here = () => ({ m: map, l: layer, t: map.target });
  const classes = (w = here()) => (w.l === 'signal' ? CLASSES : DELAYS);
  // Zaokrąglenie: błąd obliczeń nie może przerzucać wartości z samej granicy raz do jednej, raz do drugiej klasy.
  const colorOf = (v, w) => (v == null ? '#888888' : classes(w).find((c) => Math.round(v * 1e6) / 1e6 >= c[0])[2]);
  const empty = (name) => ({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, created: Date.now(), img: null, w: 4, h: 3, points: [], next: 1, target: null });
  let maps = [], map = null, pending = null, selected = null;

  /* Mapy z planami bywają duże, dlatego leżą w IndexedDB, a nie w localStorage. */
  const wait = (req) => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
  const db = new Promise((ok, no) => {
    const req = indexedDB.open(storageKey, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('mapy', { keyPath: 'id' });
    req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error);
  });
  const store = async (mode) => (await db).transaction('mapy', mode).objectStore('mapy');
  const currentKey = storageKey + '-aktualna';

  function use(m) {
    map = m; selected = null; message('');
    localStorage.setItem(currentKey, m.id);
  }
  const ready = (async () => {
    try { maps = (await wait((await store('readonly')).getAll())).sort((a, b) => a.created - b.created); }
    catch (e) { message('Nie udało się odczytać zapisanych map.', true); }
    if (!maps.length) maps = [empty('Moja mapa')];
    map = maps.find((m) => m.id === localStorage.getItem(currentKey)) || maps[0];
  })();

  const nameOf = (p) => p.name || 'Punkt ' + p.id;

  function message(text, bad) { const m = $('#mapMsg'); m.textContent = text || ''; m.classList.toggle('bad', !!bad); }
  async function save(m = map) {
    try { await wait((await store('readwrite')).put(m)); }
    catch (e) { message('Nie udało się zapisać mapy na dysku. Zniknie po zamknięciu aplikacji.', true); }
  }

  /* Wynik wybranej sieci w punkcie; przy wyborze nazwy liczy się najsilniejszy nadajnik. */
  function reading(p, w = here()) {
    const t = w.t;
    let best = null;
    for (const [mac, [ssid, rssi, band]] of Object.entries(p.r)) {
      if (t && (t[0] === 'm' ? mac !== t.slice(2) : ssid !== t.slice(2))) continue;
      if (!best || rssi > best.rssi) best = { mac, rssi, band };
    }
    return best;
  }

  /* Wartość punktu w wybranej warstwie; null = nie mierzono. */
  function score(p, w = here()) {
    if (w.l === 'signal') { const r = reading(p, w); return r ? r.rssi : NONE; }
    if (!p.q) return null;
    return p.q.ms == null || p.q.loss >= 10 ? -200 : -p.q.ms;
  }
  function label(p, w = here()) {
    if (w.l === 'signal') { const r = reading(p, w); return r ? C.dbmToPercent(r.rssi) + '%' : 'brak'; }
    if (!p.q) return '–';
    return p.q.ms == null ? 'brak' : Math.max(1, Math.round(p.q.ms)) + ' ms' + (p.q.loss ? `, straty ${p.q.loss}%` : '');
  }

  function targets() {
    const nets = new Map(); // nazwa -> Map(MAC -> pasmo)
    const add = (ssid, mac, band) => {
      const k = ssid ? 's:' + ssid : 'm:' + mac;
      if (!nets.has(k)) nets.set(k, new Map());
      nets.get(k).set(mac, band);
    };
    for (const p of map.points) for (const [mac, [ssid, , band]] of Object.entries(p.r)) add(ssid, mac, band);
    for (const a of aps.values()) add(a.ssid, a.bssid, a.band);
    return nets;
  }

  function defaultTarget(nets) {
    const l = link(), mac = l && C.normalizeMac(l.bssid), ap = mac && aps.get(mac);
    const name = (l && l.ssid) || (ap && ap.ssid);
    if (name && nets.has('s:' + name)) return 's:' + name;
    const best = [...aps.values()].filter((a) => a.ssid).sort((a, b) => b.rssi - a.rssi)[0];
    return best ? 's:' + best.ssid : nets.keys().next().value || null;
  }

  function renderSelect() {
    const nets = targets();
    if (!map.target) map.target = defaultTarget(nets);
    const opts = [];
    const keys = [...nets.keys()].sort((a, b) => a[0] === b[0] ? a.localeCompare(b, 'pl') : a[0] === 's' ? -1 : 1);
    for (const k of keys) {
      const macs = nets.get(k), label = k[0] === 's' ? k.slice(2) : 'Sieć ukryta ' + k.slice(2);
      opts.push([k, label + (macs.size > 1 ? ' (najsilniejszy nadajnik)' : '')]);
      if (macs.size > 1) for (const [mac, band] of macs) opts.push(['m:' + mac, `${label}: ${mac}, ${bandLabel(band)}`]);
    }
    if (map.target && !opts.some((o) => o[0] === map.target)) opts.unshift([map.target, map.target.slice(2)]);
    const sel = $('#mapTarget'), html = opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
    if (sel.dataset.html !== html) { sel.innerHTML = html; sel.dataset.html = html; }
    sel.value = map.target || '';
    sel.disabled = !opts.length;
  }

  function paint(canvas, w, v = here()) {
    const h = Math.round(w * v.m.h / v.m.w), ctx = canvas.getContext('2d');
    canvas.width = w; canvas.height = h;
    const aspect = v.m.h / v.m.w, reach = REACH * Math.max(1, aspect);
    const pts = v.m.points.map((p) => ({ x: p.x, y: p.y * aspect, dbm: score(p, v) })).filter((p) => p.dbm != null);
    if (!pts.length) return;
    const rgb = new Map(classes(v).map((c) => [c[2], [1, 3, 5].map((i) => parseInt(c[2].slice(i, i + 2), 16))]));
    const img = ctx.createImageData(w, h);
    for (let j = 0, o = 0; j < h; j++) for (let i = 0; i < w; i++, o += 4) {
      const e = C.interpolate(pts, i / w, j / w);
      if (e.dist > reach) continue;
      const c = rgb.get(colorOf(e.dbm, v));
      img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2];
      img.data[o + 3] = 165 * Math.min(1, (reach - e.dist) / (reach * 0.3));
    }
    ctx.putImageData(img, 0, 0);
  }


  function render() {
    if (!map) return void ready.then(render);
    $('#mapPick').innerHTML = maps.map((m) => `<option value="${m.id}">${esc(m.name)} (${plural(m.points.length, 'punkt', 'punkty', 'punktów')})</option>`).join('');
    $('#mapPick').value = map.id;
    // Podczas pomiaru nie można zmienić mapy, bo punkt trafiłby na inną.
    for (const id of ['mapPick', 'mapNew', 'mapDelete', 'mapLoad', 'backupLoad']) $('#' + id).disabled = !!pending;
    renderSelect();
    const plan = $('#plan');
    plan.style.aspectRatio = `${map.w} / ${map.h}`;
    plan.style.maxWidth = `calc(68vh * ${map.w / map.h})`;
    plan.classList.toggle('blank', !map.img);
    const im = $('#planImg');
    im.hidden = !map.img;
    if (map.img && im.src !== map.img) im.src = map.img;
    paint($('#heat'), 360);
    $('#marks').innerHTML = map.points.map((p) => {
      return `<button class="mark${p.id === selected ? ' sel' : ''}" data-id="${p.id}" style="${spot(p, label(p).length * 4 + 12)};border-color:${colorOf(score(p))}" title="${esc(nameOf(p))}" aria-label="${esc(nameOf(p))}: ${label(p)}">${label(p)}</button>`;
    }).join('') + (pending ? `<span class="mark pending" style="${spot(pending, 46)}">mierzę…</span>` : '');
    const rows = map.points.map((p) => ({ p, r: reading(p) })).sort((a, b) => (score(a.p) ?? 1) - (score(b.p) ?? 1));
    $('#mapRows').innerHTML = rows.map(({ p, r }) => `<tr class="${p.id === selected ? 'sel' : ''}" data-id="${p.id}"><td>${esc(nameOf(p))}</td><td>${label(p)}</td><td class="num">${r ? r.rssi + ' dBm' : '–'}</td><td class="mac">${r ? r.mac : '–'}</td><td>${r ? bandLabel(r.band) : '–'}</td><td>${new Date(p.t).toLocaleDateString('pl-PL')} ${time(p.t)}</td><td><button data-name="${p.id}" aria-label="Nazwij punkt ${p.id}">Nazwij</button> <button data-del="${p.id}" aria-label="Usuń punkt ${p.id}">Usuń</button></td></tr>`).join('');
    $('#mapTable').hidden = !rows.length;
    const known = rows.filter((x) => score(x.p) != null), weak = known.filter((x) => score(x.p) < (layer === 'signal' ? -67 : -50)).length, low = known[0];
    $('#mapSummary').textContent = !rows.length ? '' : !low ? 'Żaden punkt nie ma pomiaru opóźnienia. Zaznacz pomiar opóźnienia i dodaj punkty.' : `Najsłabsze miejsce: ${nameOf(low.p)} (${label(low.p)}). ` +
      (layer === 'signal'
        ? (weak ? `Słaby sygnał: ${plural(weak, 'punkt', 'punkty', 'punktów')} z ${known.length}.` : 'We wszystkich punktach sygnał jest co najmniej dobry.')
        : (weak ? `Za duże opóźnienie lub straty: ${plural(weak, 'punkt', 'punkty', 'punktów')} z ${known.length}.` : 'We wszystkich zmierzonych punktach opóźnienie jest w porządku.'));
    $('#mapNet').hidden = layer !== 'signal'; $('#mapCol').textContent = layer === 'signal' ? 'Sygnał' : 'Opóźnienie';
    drawLegend();
    $('#mapHint').hidden = map.points.length >= 3;
    $('#mapClear').disabled = !map.points.length || !!pending;
    $('#mapPng').disabled = !map.points.length;
  }

  // Etykieta przy krawędzi planu przesuwa się do środka, żeby była cała widoczna.
  const spot = (p, half) => `left:clamp(${half}px,${p.x * 100}%,calc(100% - ${half}px));top:clamp(14px,${p.y * 100}%,calc(100% - 14px))`;
  function drawLegend() {
    $('#legend').innerHTML = classes().map(([min, name, color], i) => `<span><i style="background:${color}"></i>${name}${layer === 'signal' ? ` <small>${i === 0 ? 'od 100%' : min === -Infinity ? 'poniżej 50%' : `od ${C.dbmToPercent(min)}%`}</small>` : ''}</span>`).join('');
  }

  async function measure(x, y) {
    if (pending || !map) return;
    const m = map;
    pending = { x, y }; selected = null;
    message(SCANS > 1 ? 'Stój w miejscu, pomiar trwa około 10 sekund.' : 'Stój w miejscu, trwa pomiar.');
    render();
    const got = new Map();
    let error = null, complete = 0;
    try {
      await waitForScan(); // wcześniejszy skan mógł objąć drogę do tego miejsca
      const start = Date.now();
      for (let i = 0; i < SCANS; i++) {
        const r = await scan(), now = Date.now();
        if (r.error) { error = r.error.message; break; }
        const fresh = r.stale ? [] : r.networks.filter((n) => now - (n.age || 0) >= start - 300);
        if (r.stale || (r.networks.length && !fresh.length)) continue; // system oddał stare wyniki
        complete++;
        const top = new Map(); // jeden MAC liczy się raz na skan
        for (const raw of fresh) { const o = top.get(raw.bssid); if (!o || raw.rssi > o.rssi) top.set(raw.bssid, raw); }
        for (const raw of top.values()) {
          const a = C.describe(raw);
          if (!a.bssid) continue;
          const g = got.get(a.bssid) || { ssid: a.ssid, band: a.band, v: [] };
          g.v.push(a.rssi); g.ssid = g.ssid || a.ssid;
          got.set(a.bssid, g);
        }
      }
    } catch (e) { error = 'Pomiar się nie udał: ' + e.message; }
    let q = null;
    if (!error && complete && $('#mapPing').checked) {
      message('Stój jeszcze chwilę, mierzę opóźnienie do routera.');
      try { const s = stats(await ping('router', 10)); if (s) q = { ms: s.avg == null ? null : Math.round(s.avg * 10) / 10, loss: s.loss }; } catch (e) { /* punkt bez opóźnienia */ }
    }
    pending = null;
    if (error || !complete) {
      message(error || (!android ? 'System nie wykonał nowego skanu. Kliknij to miejsce jeszcze raz.' : 'Android pozwala na 4 skany w ciągu 2 minut. Odczekaj chwilę i dotknij tego miejsca jeszcze raz.'), true);
      return render();
    }
    const r = {};
    for (const [mac, g] of got) r[mac] = [g.ssid, Math.round(g.v.reduce((s, v) => s + v, 0) / g.v.length), g.band];
    const id = m.next++;
    m.points.push({ id, x, y, t: Date.now(), r, ...(q ? { q } : {}) });
    selected = id;
    message(`Punkt ${id} zapisany. Przejdź dalej i kliknij następne miejsce.`);
    save(m); render();
  }

  function remove(id) {
    map.points = map.points.filter((p) => p.id !== id);
    if (selected === id) selected = null;
    message(`Punkt ${id} usunięty.`);
    save(); render();
  }

  async function loadPlan(file) {
    if (!file) return;
    await ready;
    if (map.points.length && !confirm('Nowy plan usunie dotychczasowe punkty. Kontynuować?')) return;
    const bad = () => message('Nie udało się otworzyć tego pliku. Użyj obrazu PNG lub JPG, np. zdjęcia albo zrzutu ekranu planu.', true);
    const reader = new FileReader();
    reader.onerror = bad;
    reader.onload = () => {
      const im = new Image();
      im.onerror = bad;
      im.onload = () => {
        const w0 = im.naturalWidth || 1000, h0 = im.naturalHeight || 750, k = Math.min(1, 1600 / Math.max(w0, h0));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w0 * k)); c.height = Math.max(1, Math.round(h0 * k));
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
        Object.assign(map, { img: c.toDataURL('image/jpeg', 0.85), w: c.width, h: c.height, points: [], next: 1 });
        selected = null;
        message('Plan wczytany. Stań w wybranym miejscu i kliknij je na planie.');
        save(); render();
      };
      im.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  async function draw(v, W, title) {
    const map = v.m, H = Math.round(W * map.h / map.w), c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = W; c.height = H + 110;
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, c.height);
    if (map.img) { const im = new Image(); im.src = map.img; await im.decode(); g.drawImage(im, 0, 0, W, H); }
    const heat = document.createElement('canvas');
    paint(heat, 800, v); g.drawImage(heat, 0, 0, W, H);
    g.font = '600 24px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const p of map.points) {
      const x = p.x * W, y = p.y * H, short = label(p, v).split(',')[0];
      g.beginPath(); g.arc(x, y, 36, 0, 7); g.fillStyle = '#fff'; g.fill();
      g.lineWidth = 6; g.strokeStyle = colorOf(score(p, v), v); g.stroke();
      g.fillStyle = '#191919'; g.fillText(short, x, y, 62);
    }
    g.textAlign = 'left'; g.font = '600 26px system-ui, sans-serif'; g.fillStyle = '#191919';
    g.fillText(title, 20, H + 32, W - 40);
    g.font = '22px system-ui, sans-serif';
    let x = 20;
    for (const [, name, color] of classes(v)) {
      g.fillStyle = color; g.fillRect(x, H + 68, 24, 24); g.fillStyle = '#191919'; g.fillText(name, x + 34, H + 81);
      x += 34 + g.measureText(name).width + 40;
    }
    return c;
  }

  async function exportPng() {
    const c = await draw(here(), 1600, map.name + (layer === 'signal' ? ', sieć: ' + $('#mapTarget').selectedOptions[0].textContent : ', opóźnienie do routera'));
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    await saveFile('mapa-' + (map.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'zasiegu') + '.png', blob);
  }

  $('#plan').onclick = (e) => {
    const m = e.target.closest('.mark');
    if (m) { if (m.dataset.id) { selected = +m.dataset.id; render(); } return; }
    const b = $('#plan').getBoundingClientRect(), f = (v) => Math.max(0, Math.min(1, v));
    measure(f((e.clientX - b.left) / b.width), f((e.clientY - b.top) / b.height));
  };
  $('#mapRows').onclick = (e) => {
    const n = map.points.find((p) => p.id === +e.target.dataset.name);
    if (n) return void ask('Nazwa miejsca, np. Salon albo Magazyn', n.name || '').then((v) => { if (v) { n.name = v; save(); render(); } });
    const d = e.target.dataset.del, tr = e.target.closest('tr');
    if (d) remove(+d); else if (tr) { selected = +tr.dataset.id; render(); }
  };
  $('#mapPick').onchange = (e) => { use(maps.find((m) => m.id === e.target.value)); render(); };
  $('#mapNew').onclick = async () => {
    await ready; // inaczej odczyt zapisanych map nadpisałby nową
    const name = await ask('Nazwa nowej mapy, np. Dom parter albo Firma', '');
    if (!name) return;
    const m = empty(name);
    maps.push(m); use(m); save(); render();
    message('Nowa mapa gotowa. Wczytaj plan albo mierz na pustej siatce.');
  };
  $('#mapRename').onclick = async () => {
    await ready;
    const m = map, name = await ask('Nazwa mapy', m.name);
    if (name) { m.name = name; save(); render(); }
  };
  $('#mapDelete').onclick = async () => {
    await ready;
    if (!confirm(`Usunąć mapę „${map.name}” razem z planem i punktami? Tego nie da się cofnąć.`)) return;
    const gone = map;
    try { await wait((await store('readwrite')).delete(gone.id)); }
    catch (e) { return message('Nie udało się usunąć mapy.', true); }
    maps = maps.filter((m) => m !== gone);
    if (!maps.length) maps = [empty('Moja mapa')];
    use(maps[0]); render(); message(`Mapa „${gone.name}” usunięta.`);
  };
  $('#mapLayer').onchange = (e) => { layer = e.target.value; render(); };
  $('#mapTarget').onchange = (e) => { if (!map) return; map.target = e.target.value; save(); render(); };
  $('#mapLoad').onclick = () => $('#mapFile').click();
  $('#mapFile').onchange = (e) => { loadPlan(e.target.files[0]); e.target.value = ''; };
  $('#mapClear').onclick = () => {
    if (!confirm('Usunąć wszystkie punkty pomiarowe? Plan zostanie.')) return;
    map.points = []; map.next = 1; selected = null; message(''); save(); render();
  };
  $('#mapPng').onclick = () => exportPng().catch(() => message('Nie udało się zapisać obrazu.', true));
    return {
    render, busy: () => !!pending,
    all: async () => { await ready; return maps; },
    /* Obraz mapy do raportu albo null, gdy na tej mapie nie słychać danej sieci. */
    image: async (m, target) => {
      const v = { m, l: target ? 'signal' : 'delay', t: target };
      if (!m.points.some((p) => (target ? reading(p, v) : p.q))) return null;
      return (await draw(v, 1200, m.name + (target ? ', sieć: ' + (target[0] === 's' ? target.slice(2) : 'ukryta ' + target.slice(2)) : ', opóźnienie do routera'))).toDataURL('image/jpeg', 0.85);
    },
    add: async (list) => {
      await ready;
      for (const m of list) { await wait((await store('readwrite')).put(m)); maps.push(m); }
      if (list.length && maps.length > list.length && !maps[0].points.length && !maps[0].img && maps[0].name === 'Moja mapa') use(list[0]);
      render();
    },
  };
};
