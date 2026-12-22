/* Raport o wybranych sieciach: zalecenia i samodzielny dokument HTML, z którego powstaje PDF. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WifiReport = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const nl = (s) => esc(s).replace(/\n/g, '<br>');
  const keyOf = (a) => (a.ssid ? 's:' + a.ssid : 'm:' + a.bssid);
  const band = (b) => (b ? b.replace('.', ',') + ' GHz' : 'pasmo nieznane');

  function group(aps) {
    const out = new Map();
    for (const a of aps) { const k = keyOf(a); if (!out.has(k)) out.set(k, []); out.get(k).push(a); }
    for (const l of out.values()) l.sort((x, y) => y.rssi - x.rssi);
    return out;
  }

  /* Tylko wnioski, które wynikają wprost ze zmierzonych danych. */
  function recommend(list) {
    const out = [], macs = (l) => l.map((a) => a.bssid).join(', ');
    const pick = (f, text) => { const l = list.filter(f); if (l.length) out.push(`${text} Dotyczy: ${macs(l)}.`); };
    pick((a) => a.alert, 'Sprawdź, czy to na pewno Twój sprzęt, bo nadajnik został oznaczony jako podejrzany.');
    pick((a) => a.security === 'Otwarta', 'Sieć nie ma hasła. Włącz WPA2 lub WPA3, chyba że to celowo otwarta sieć dla gości.');
    pick((a) => /^(WEP|WPA \(|WPA Enterprise|WPA\/WPA2)/.test(a.security), 'Zabezpieczenie jest przestarzałe. Ustaw WPA2 lub WPA3.');
    pick((a) => a.wps, 'WPS jest włączone. Wyłącz je, jeśli z niego nie korzystasz, bo ułatwia ataki na hasło.');
    pick((a) => a.band === '2.4' && a.channel && ![1, 6, 11].includes(a.channel), 'W paśmie 2,4 GHz lepiej użyć kanału 1, 6 lub 11, bo pozostałe nachodzą na dwa sąsiednie.');
    pick((a) => a.band === '2.4' && a.width > 20, 'W paśmie 2,4 GHz ustaw szerokość kanału 20 MHz, żeby ograniczyć zakłócenia.');
    pick((a) => a.utilization >= 60, 'Kanał jest mocno zajęty. Rozważ zmianę kanału albo pasma.');
    return out;
  }

  const CSS = `@page{size:A4;margin:14mm 13mm 16mm}*{box-sizing:border-box}body{margin:0;color:#191919;font:10.5pt/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
h1{font-size:21pt;margin:0 0 4pt;overflow-wrap:anywhere}h2{font-size:14pt;margin:20pt 0 6pt;border-bottom:1pt solid #ccc;padding-bottom:3pt;break-after:avoid;overflow-wrap:anywhere}h3{font-size:11pt;margin:12pt 0 4pt;break-after:avoid}
p{margin:4pt 0}.m{color:#666}table{width:100%;border-collapse:collapse;margin:6pt 0}th{text-align:left;color:#666;font-weight:500;border-bottom:1pt solid #999;padding:3pt 6pt 3pt 0}
td{border-bottom:.5pt solid #ddd;padding:4pt 6pt 4pt 0;vertical-align:top;overflow-wrap:anywhere}tr,figure{break-inside:avoid}.mac{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:9.5pt;white-space:nowrap}
small{color:#666;font-size:8.5pt}ul{margin:4pt 0;padding-left:15pt}.w{background:#fde8e8;border-radius:4pt;padding:6pt 9pt;margin:6pt 0;break-inside:avoid}.w.medium{background:#fff4dc}.demo{background:#fff4dc;padding:6pt 9pt;border-radius:4pt}
.g{display:flex;gap:10pt;align-items:flex-start;margin:6pt 0;break-inside:avoid}.g>b{flex:none;width:34pt;height:34pt;border-radius:5pt;background:#595959;color:#fff;font-size:21pt;line-height:34pt;text-align:center}.g>.A,.g>.B{background:#1757ac}.g>.C,.g>.D{background:#8a5a00}.g>.E,.g>.F{background:#b42323}
figure{margin:8pt 0}figure img{display:block;max-width:100%;max-height:105mm;border:.5pt solid #ccc}figcaption{color:#666;margin-top:3pt}`;

  /* d: { title, note, date, demo, networks: [[klucz, lista]], channels, devices, test, maps } */
  function html(d) {
    const nameOf = (l) => l[0].ssid.trim() || (l[0].ssid ? 'Nazwa z samych spacji' : 'Sieć ukryta ' + l[0].bssid);
    const table = (head, rows) => `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    const gradeOf = (k) => (d.grades && d.grades[k]) || null;
    const all = d.networks.flatMap((n) => n[1]), suspect = all.filter((a) => a.alert).length;
    let h = `<h1>${esc(d.title)}</h1><p class="m">Raport WiFi Analizator, ${esc(d.date)}</p>`;
    if (d.demo) h += '<p class="demo"><b>Dane przykładowe.</b> Sieci w tym raporcie są zmyślone.</p>';
    if (d.note) h += `<p>${nl(d.note)}</p>`;
    h += `<h2>Podsumowanie</h2>${table(['Sieć', 'Ocena', 'Nadajniki', 'Najsilniejszy sygnał', 'Pasma', 'Zabezpieczenia'], d.networks.map(([k, l]) => [
      `<b>${esc(nameOf(l))}</b>`, mark(gradeOf(k)), l.length, `${l[0].percent}% (${l[0].rssi} dBm)`,
      esc([...new Set(l.map((a) => band(a.band)))].sort().join(', ')), esc([...new Set(l.map((a) => a.security))].join(', '))]))}`;
    h += `<p>${suspect ? `<b>Nadajniki oznaczone jako podejrzane: ${suspect}.</b> Szczegóły są przy sieciach.` : 'W wybranych sieciach nie wykryto podejrzanych nadajników.'}</p>`;
    if (d.test) h += `<h2>Test połączenia</h2><p><b>${esc(d.test.text)}</b></p>${table(['Odcinek', 'Średnio', 'Najgorzej', 'Straty'], d.test.rows.map((r) => r.map(esc)))}<p class="m">Pomiar z ${esc(d.test.date)}.</p>`;
    for (const [key, l] of d.networks) {
      h += `<h2>${l[0].ssid ? 'Sieć: ' : ''}${esc(nameOf(l))}</h2>`;
      const g = gradeOf(key);
      if (g) h += `<div class="g"><b class="${esc(g.letter || '')}">${esc(g.letter || '?')}</b><div><b>${g.letter ? (g.partial ? 'Ocena wstępna' : 'Ocena bezpieczeństwa') : 'Za mało danych do oceny'}</b>${g.issues.length ? `<br>Obniżają ocenę: ${esc(g.issues.map((i) => i.title).join('; '))}.` : ''}${g.ok.length ? `<br>W porządku: ${esc(g.ok.join(', '))}.` : ''}${g.missing.length ? `<br>Nie sprawdzono: ${esc(g.missing.join(', '))}. Pełna ocena może być niższa.` : ''}</div></div>`;
      for (const a of l) if (a.alert) h += `<div class="w ${a.alert.level === 'high' ? 'high' : 'medium'}"><b>${a.alert.level === 'high' ? 'Możliwa podróbka' : 'Do sprawdzenia'}: <span class="mac">${esc(a.bssid)}</span></b><ul>${a.alert.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>`;
      h += table(['Nadajnik', 'Sygnał', 'Częstotliwość', 'Zabezpieczenia'], l.map((a) => {
        const v = a.history.map((x) => x[1]), n = v.length;
        return [`<span class="mac">${esc(a.bssid)}</span><br><small>${esc(a.vendor ? a.vendor + (a.localMac ? ' (prawdopodobnie)' : '') : 'producent nieznany')}${a.lost ? `<br>Już niesłyszalny, ostatnio ${esc(a.lost)}` : ''}</small>`,
          `<b>${a.percent}%</b>, ${a.rssi} dBm<br><small>${n > 1 ? `od ${Math.min(...v)} do ${Math.max(...v)} dBm, pomiary: ${n}` : 'jeden pomiar'}</small>`,
          `${a.freq ? a.freq + ' MHz' : '–'}, kanał ${a.channel || '–'}<br><small>${band(a.band)}, szerokość ${a.width} MHz</small>`,
          `${esc(a.security)}${a.wps ? ', WPS' : ''}<br><small>${esc(a.gen || 'standard nieznany')}${a.stations != null ? `, urządzenia: ${a.stations}, zajętość: ${a.utilization}%` : ''}</small>`];
      }));
      const rec = recommend(l).concat(g ? g.issues.filter((i) => i.kind !== 'wifi').map((i) => `${i.title}. ${i.fix}`) : []);
      h += `<h3>Zalecenia</h3>${rec.length ? `<ul>${rec.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : '<p>Z zebranych danych nie wynikają żadne zalecenia.</p>'}`;
      for (const m of d.maps.filter((x) => x.key === key)) h += figure(m);
    }
    const rest = d.maps.filter((x) => !x.key);
    if (rest.length) h += `<h2>Opóźnienie do routera</h2>${rest.map(figure).join('')}`;
    if (d.mapsSkipped) h += `<p class="m">Pominięto mapy ponad limit 30 obrazów: ${d.mapsSkipped}. Wybierz mniej sieci lub map, aby je zobaczyć.</p>`;
    if (d.channels) h += `<h2>Zajętość kanałów w okolicy</h2><p class="m">Liczy wszystkie słyszalne sieci, także spoza raportu.</p>${table(['Pasmo', 'Słyszalne nadajniki', 'Najmniej zakłócany kanał'], d.channels.map((r) => r.map(esc)))}`;
    if (d.devices) h += `<h2>Urządzenia w sieci${d.devices.label ? ' „' + esc(d.devices.label) + '”' : ''}</h2>${table(['Urządzenie', 'IP', 'MAC', 'Producent', 'Widziane'], d.devices.rows.map((r) => r.map((c, i) => (i === 1 || i === 2 ? `<span class="mac">${esc(c)}</span>` : esc(c)))))}`;
    h += '<p class="m" style="margin-top:18pt">Moc sygnału zależy od miejsca i chwili pomiaru. Ostrzeżenia o podejrzanych sieciach są przypuszczeniem, a nie dowodem. Ocena od A do F obejmuje tylko to, co aplikacja potrafi sprawdzić, i nie zastępuje audytu. Kolory na mapach między punktami są szacunkiem.</p>';
    return `<!DOCTYPE html><html lang="pl"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><title>${esc(d.title)}</title><style>${CSS}</style></head><body>${h}</body></html>`;
  }
  const mark = (g) => (g && g.letter ? `<b>${esc(g.letter)}</b>${g.partial ? ' <small>wstępna</small>' : ''}` : '–');
  const figure = (m) => `<figure><img src="${esc(m.img)}"><figcaption>${esc(m.caption)}</figcaption></figure>`;

  return { html, recommend, group, keyOf };
});
