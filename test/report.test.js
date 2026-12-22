'use strict';
const test = require('node:test'), assert = require('node:assert');
const R = require('../src/ui/report.js');
const ap = (o) => ({ ssid: 'Dom', bssid: '50:C7:BF:00:00:01', rssi: -50, percent: 100, band: '5', channel: 36, freq: 5180, width: 80, security: 'WPA3', history: [[1, -50], [2, -60]], ...o });
const make = (o) => R.html({ title: 'T', date: 'dziś', networks: [['s:Dom', [ap()]]], maps: [], ...o });

test('zalecenia tylko wtedy, gdy wynikają z danych', () => {
  assert.deepStrictEqual(R.recommend([ap()]), []);
  const all = R.recommend([ap({ security: 'WEP (niebezpieczne)', wps: true, band: '2.4', channel: 3, width: 40, utilization: 80, alert: { level: 'high', reasons: ['x'] } })]).join(' ');
  for (const re of [/przestarzałe/, /WPS/, /1, 6 lub 11/, /20 MHz/, /zajęty/, /podejrzany/]) assert.match(all, re);
  assert.match(R.recommend([ap({ security: 'Otwarta' })])[0], /nie ma hasła/);
  assert.deepStrictEqual(R.recommend([ap({ security: 'Nieznane' })]), []);
});
test('nadajnik, którego już nie słychać, jest oznaczony', () => {
  assert.ok(!make().includes('niesłyszalny'));
  assert.match(make({ networks: [['s:Dom', [ap({ lost: '12:00:00' })]]] }), /Już niesłyszalny, ostatnio 12:00:00/);
});
test('ocena w raporcie', () => {
  const g = { letter: 'C', partial: true, issues: [{ kind: 'router', title: 'Telnet <b>', fix: 'Wyłącz.' }], ok: [], missing: ['nieznane urządzenia'] };
  const h = make({ grades: { 's:Dom': g } });
  assert.match(h, /Ocena wstępna.*Telnet &#60;b&#62;.*Nie sprawdzono: nieznane urządzenia.*<li>Telnet &#60;b&#62;\. Wyłącz\./s);
});
test('grupowanie: wspólna nazwa razem, ukryte osobno', () => {
  const g = R.group([ap({ rssi: -70 }), ap({ bssid: 'B', rssi: -40 }), ap({ ssid: '', bssid: 'C' }), ap({ ssid: '', bssid: 'D' })]);
  assert.deepStrictEqual([...g.keys()], ['s:Dom', 'm:C', 'm:D']); assert.strictEqual(g.get('s:Dom')[0].bssid, 'B');
});
test('raport nie przepuszcza HTML z nazw i notatek', () => {
  const x = '<script>alert(1)</script>';
  const h = make({ title: x, note: x, networks: [['s:' + x, [ap({ ssid: x, vendor: x, security: x, alert: { level: 'high', reasons: [x] } })]]], devices: { label: x, rows: [[x, x, x, x, x]] }, maps: [{ key: 's:' + x, img: 'data:image/jpeg;base64,AA', caption: x }] });
  assert.ok(!h.includes('<script')); assert.match(h, /od -60 do -50 dBm, pomiary: 2/);
});
