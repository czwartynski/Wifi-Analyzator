/* Wykrywanie sieci, które mogą podszywać się pod inne. Wynik to podejrzenie z powodem, nie dowód. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WifiGuard = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const RANK = [
    ['Otwarta', 0], ['OWE', 0], ['WEP', 1], ['WPA/WPA2', 3], ['WPA (', 2], ['WPA Enterprise', 2],
    ['WPA2/WPA3', 5], ['WPA2', 4], ['WPA3', 6],
  ];
  const rank = (security) => { const r = RANK.find(([p]) => String(security).startsWith(p)); return r ? r[1] : null; };

  // Znaki wyglądające jak łacińskie litery (cyrylica i greka).
  const LOOK = { а: 'a', в: 'b', е: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', α: 'a', β: 'b', ε: 'e', ι: 'i', κ: 'k', ν: 'v', ο: 'o', ρ: 'p', τ: 't', υ: 'u', χ: 'x', ł: 'l', ԁ: 'd', һ: 'h', ı: 'i', ӏ: 'l', ɡ: 'g', ո: 'n', օ: 'o', ս: 'u', հ: 'h' };
  const LEET = { 0: 'o', 1: 'l', i: 'l', '!': 'l', '|': 'l', 3: 'e', 4: 'a', '@': 'a', 5: 's', $: 's', 8: 'b' };
  const each = (s, map) => [...s].map((c) => map[c] || c).join('');

  /* Nazwa tak, jak widzi ją człowiek: bez niewidocznych znaków i obcych alfabetów. */
  function visual(ssid) {
    return each(ssid.normalize('NFKC').replace(/[\p{Cc}\p{Cf}\u115f\u1160\u2800]/gu, '').trim().replace(/\s+/g, ' ').toLowerCase(), LOOK);
  }
  /* Szkielet: podobne znaki i odstępy sprowadzone do jednej postaci ("D0m" i "dom" dają to samo). */
  function skeleton(ssid) {
    const base = visual(ssid).normalize('NFD').replace(/\p{M}/gu, '');
    return each(base, LEET).replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/[^\p{L}\p{N}]/gu, '');
  }
  function baseName(ssid) {
    return skeleton(visual(ssid).replace(/([\s_.-]*(guest|goscie|goście|free|open|public|wi-?fi|ext|5\s?ghz|2[.,]?4\s?ghz|5g|2[.,]?4g))+$/u, ''));
  }

  /* Jedna literówka; różnice cyfr i znaków szesnastkowych to zwykłe numery w nazwach fabrycznych. */
  function oneTypo(a, b) {
    const x = [...visual(a)], y = [...visual(b)];
    if (Math.min(x.length, y.length) < 5 || Math.abs(x.length - y.length) > 1) return false;
    let i = 0;
    while (i < x.length && i < y.length && x[i] === y[i]) i++;
    let j = 0;
    while (j < x.length - i && j < y.length - i && x[x.length - 1 - j] === y[y.length - 1 - j]) j++;
    const dx = x.slice(i, x.length - j), dy = y.slice(i, y.length - j);
    if (dx.length > 1 || dy.length > 1 || dx.length + dy.length === 0) return false;
    return ![...dx, ...dy].every((c) => /[0-9a-f\s_.-]/.test(c));
  }

  /* "TP-Link_8A10" i "TP-Link_BA10" to dwa numery fabryczne, a nie podmienione litery. */
  function factoryPair(a, b) {
    const x = visual(a).match(/^(.*?)([0-9a-f]{4,})$/), y = visual(b).match(/^(.*?)([0-9a-f]{4,})$/);
    return !!x && !!y && x[1] === y[1] && x[2].length === y[2].length && x[2] !== y[2] && /\d/.test(x[2]) && /\d/.test(y[2]);
  }

  // Sieci jednego routera mają zwykle adresy różniące się pierwszym lub ostatnim bajtem.
  const sameDevice = (a, b) => a.bssid.slice(3, 14) === b.bssid.slice(3, 14);
  const brand = (a) => (a.vendor ? a.vendor.toLowerCase().split(/[\s,.]/)[0] : null);
  const otherBrand = (a, b) => !!brand(a) && !!brand(b) && brand(a) !== brand(b);

  /* aps: nadajniki z WifiCore.describe; opcjonalnie clone (różne zabezpieczenia pod jednym MAC)
     i downgradedFrom (poprzednie, mocniejsze zabezpieczenia).
     mine: nazwy sieci, z którymi łączył się użytkownik. trusted: { MAC: zabezpieczenia }.
     Zwraca Map: MAC -> { level: 'high' | 'medium', reasons: [tekst] } */
  function inspect(aps, { mine = [], trusted = {} } = {}) {
    const out = new Map(), own = new Set(mine);
    const named = aps.filter((a) => a.ssid.trim());
    const secured = named.filter((a) => rank(a.security) >= 2);
    const key = new Map(named.map((a) => [a, { v: visual(a.ssid), s: skeleton(a.ssid), b: baseName(a.ssid) }]));

    for (const a of aps) {
      const found = new Map(); // tekst -> poziom
      const add = (level, text) => { if (found.get(text) !== 'high') found.set(text, level); };
      const ra = rank(a.security), weak = ra === 0 || ra === 1, how = ra === 0 ? 'bez hasła' : 'z przestarzałym zabezpieczeniem WEP';

      if (a.clone) add('high', 'Ten sam adres MAC nadaje jednocześnie z różnymi zabezpieczeniami. Ktoś mógł skopiować adres prawdziwego nadajnika.');
      if (a.downgradedFrom) add('high', `Zabezpieczenia tego nadajnika zmieniły się z ${a.downgradedFrom} na: ${a.security}.`);

      if (key.has(a) && ra !== null) {
        const ka = key.get(a);
        for (const r of secured) {
          if (r === a || r.bssid === a.bssid) continue;
          const kr = key.get(r), isMine = own.has(r.ssid);
          if (r.ssid === a.ssid) {
            if (weak) add('high', `Sieć ${how}, a inny nadajnik o tej samej nazwie jest zabezpieczony hasłem.`);
            else if (otherBrand(a, r) && !sameDevice(a, r)) {
              if (ra < rank(r.security)) add('medium', `Inny producent i słabsze zabezpieczenia (${a.security}) niż w pozostałych nadajnikach tej sieci (${r.security}).`);
              else if (isMine && trusted[r.bssid] === r.security) add('medium', 'Nadajnik o nazwie Twojej sieci, ale innego producenta niż ten, który oznaczono jako zaufany.');
            }
            continue;
          }
          if (own.has(a.ssid) && !isMine && !weak) continue; // z dwóch podobnych podejrzana jest ta obca
          const q = `„${r.ssid}”`;
          if (ka.v && ka.v === kr.v && a.ssid.toLowerCase() !== r.ssid.toLowerCase()) {
            add(weak ? 'high' : 'medium', `Nazwa wygląda tak samo jak zabezpieczona sieć ${q}, ale zawiera inne lub niewidoczne znaki.`);
          } else if (factoryPair(a.ssid, r.ssid)) {
            continue;
          } else if (ka.s.length >= 3 && ka.s === kr.s) {
            if (weak) add(sameDevice(a, r) ? 'medium' : 'high', `Nazwa łudząco podobna do zabezpieczonej sieci ${q}, a sieć jest ${how}.`);
            else if (isMine && !sameDevice(a, r)) add('medium', `Nazwa łudząco podobna do Twojej sieci ${q}.`);
          } else if (weak && !sameDevice(a, r) && ((ka.b.length >= 3 && ka.b === kr.b) || oneTypo(a.ssid, r.ssid))) {
            add('medium', `Nazwa podobna do zabezpieczonej sieci ${q}, a sieć jest ${how}. Może to być zwykła sieć dla gości.`);
          }
        }
      }
      // Zaufanie przestaje działać, gdy zmienią się zabezpieczenia albo pojawi się kopia adresu.
      if (!found.size || (trusted[a.bssid] === a.security && !a.clone)) continue;
      const list = [...found].sort((x, y) => (x[1] === 'high' ? 0 : 1) - (y[1] === 'high' ? 0 : 1));
      out.set(a.bssid, { level: list[0][1], reasons: list.map((x) => x[0]) });
    }
    return out;
  }

  return { inspect, rank, skeleton, visual, oneTypo };
});
