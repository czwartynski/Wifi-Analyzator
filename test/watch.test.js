'use strict';
const test = require('node:test'), assert = require('node:assert');
const W = require('../src/ui/watch.js'), L = require('../src/native/lan.js');

test('arp z Windows (po polsku) i macOS', () => {
  const w = 'Interfejs: 192.168.1.5 --- 0xb\r\n  Adres internetowy      Adres fizyczny        Typ\r\n  192.168.1.1            a4-91-b1-00-01-02     dynamiczne\r\n  192.168.1.255          ff-ff-ff-ff-ff-ff     statyczne\r\n  224.0.0.22             01-00-5e-00-00-16     statyczne\r\n';
  assert.deepStrictEqual([...L.parseArp(w)], [['192.168.1.1', 'A4:91:B1:00:01:02']]);
  const m = '? (192.168.1.1) at a4:91:b1:0:1:2 on en0 ifscope [ethernet]\n? (192.168.1.7) at (incomplete) on en0 ifscope [ethernet]\n? (224.0.0.251) at 1:0:5e:0:0:fb on en0 ifscope permanent [ethernet]\n';
  assert.deepStrictEqual([...L.parseArp(m)], [['192.168.1.1', 'A4:91:B1:00:01:02']]);
});
test('brama domyślna', () => {
  assert.strictEqual(L.parseGateway('   route to: default\n    gateway: 192.168.1.1\n  interface: en0\n'), '192.168.1.1');
  assert.strictEqual(L.parseGateway('Trasy aktywne:\r\nMiejsce docelowe w sieci   Maska\r\n          0.0.0.0          0.0.0.0      192.168.0.1     192.168.0.12     35\r\n'), '192.168.0.1');
  assert.strictEqual(L.parseGateway('interface: utun3'), null);
});
test('ping w różnych językach', () => {
  assert.deepStrictEqual(L.parsePing('Odpowiedź z 1.1.1.1: bajtów=32 czas=12ms TTL=57\r\nOdpowiedź z 1.1.1.1: bajtów=32 czas<1 ms TTL=57\r\nUpłynął limit czasu żądania.\r\n    Minimum = 1 ms, Maksimum = 12 ms, Czas średni = 6 ms', 3).times, [12, 1]);
  assert.deepStrictEqual(L.parsePing('64 bytes from 1.1.1.1: icmp_seq=0 ttl=57 time=12.345 ms\nRequest timeout for icmp_seq 1\nround-trip min/avg/max/stddev = 12.3/12.3/12.3/0.0 ms', 2).times, [12.345]);
});
test('zakres adresów: duża sieć ograniczona do /24', () => {
  assert.strictEqual(L.hostsOf('10.0.5.7', 16).length, 254); assert.strictEqual(L.hostsOf('10.0.5.7', 16)[0], '10.0.5.1');
  assert.deepStrictEqual(L.hostsOf('192.168.1.130', 30), ['192.168.1.129', '192.168.1.130']);
});
test('ocena połączenia', () => {
  const s = (ms, lost = 0) => W.stats({ sent: 20, times: Array(20 - lost).fill(ms) }), dead = s(0, 20);
  assert.strictEqual(W.diagnose(s(3), s(15)).level, 'good');
  assert.match(W.diagnose(s(3, 4), s(15, 4)).text, /najpewniej w Wi-Fi/);
  assert.match(W.diagnose(s(3), s(15, 4)).text, /za routerem/);
  assert.match(W.diagnose(s(3), dead).text, /internet nie odpowiada/);
  assert.match(W.diagnose(dead, s(15)).text, /Router nie odpowiada/);
  assert.match(W.diagnose(dead, dead).text, /Brak odpowiedzi/);
  assert.strictEqual(W.stats({ sent: 0, times: [] }), null);
});
test('zanik nadajnika: po 3 skanach, ale nie gdy użytkownik odszedł', () => {
  const up = W.createPresence(), near = ['b', 'c', 'd'];
  up(new Set(['a', ...near]), ['a']);
  assert.deepStrictEqual([up(new Set(near), ['a']), up(new Set(near), ['a'])], [[], []]);
  assert.deepStrictEqual(up(new Set(near), ['a']), [{ mac: 'a', type: 'gone' }]);
  assert.deepStrictEqual(up(new Set(near), ['a']), []);
  assert.deepStrictEqual(up(new Set(['a', 'b']), ['a']), [{ mac: 'a', type: 'back' }]);
  const away = W.createPresence(); away(new Set(['a', ...near]), ['a']);
  for (let i = 0; i < 5; i++) assert.deepStrictEqual(away(new Set(['x', 'y']), ['a']), []);
});
test('urządzenia: pierwszy raz bez alarmu, potem tylko nowe', () => {
  const net = { dev: {} };
  assert.deepStrictEqual(W.mergeDevices(net, [{ ip: '1', mac: 'A' }], 1), []);
  assert.deepStrictEqual(W.mergeDevices(net, [{ ip: '2', mac: 'A' }, { ip: '3', mac: 'B' }], 2), ['B']);
  assert.strictEqual(net.dev.A.ip, '2'); assert.strictEqual(net.dev.A.first, 1); assert.strictEqual(net.dev.B.ok, false);
  assert.deepStrictEqual(W.mergeDevices(net, [{ ip: '3', mac: 'B' }], 3), []);
});
const K = '50:C7:BF:00:00:09';
test('kopia: zapis i odczyt, obce pliki, złośliwe pola', () => {
  const m = { id: 'abc12345', name: 'Dom', created: 5, img: 'data:image/jpeg;base64,AAAA', w: 4, h: 3, next: 2, target: 's:Dom', points: [{ id: 1, x: 0.5, y: 0.5, t: 9, name: 'Salon', r: { '50:C7:BF:00:00:01': ['Dom', -50, '5'] }, q: { ms: 3, loss: 0 } }] };
  const back = W.readBackup(W.makeBackup([m], { [K]: { label: 'Dom', watch: true, dev: { '50:C7:BF:00:00:01': { name: 'TV', ok: true, first: 1, last: 2, ip: '1.1.1.1', host: '' } } } }));
  assert.deepStrictEqual(back.maps[0].points, m.points); assert.strictEqual(back.maps[0].img, m.img); assert.strictEqual(back.devices[K].dev['50:C7:BF:00:00:01'].name, 'TV');
  assert.strictEqual(back.devices[K].watch, false); // pilnowanie włącza się świadomie na każdym urządzeniu
  for (const bad of ['x', '{}', '[]', 'null', '{"format":"wifi-analizator-kopia","version":9,"maps":[]}']) assert.throws(() => W.readBackup(bad));
  const evil = W.readBackup(JSON.stringify({ format: 'wifi-analizator-kopia', version: 1, maps: [{ id: '"><img>', img: 'https://zly.pl/x.png', points: [{ id: '1"', x: 0, y: 0, r: {} }, { id: 2, x: 5, y: 0, r: {} }, null] }, null] })).maps;
  assert.strictEqual(evil.length, 1); assert.match(evil[0].id, /^[a-z0-9]+$/); assert.strictEqual(evil[0].img, null); assert.strictEqual(evil[0].points.length, 0);
});
test('import nie nadpisuje i nie mnoży', () => {
  const m = { id: 'abc12345', name: 'Dom', img: null, points: [] }, changed = { ...m, points: [{ id: 1, x: 0.1, y: 0.2, t: 5, r: { B: ['Dom', -50, '5'], A: ['Dom', -60, '5'] } }] };
  assert.deepStrictEqual(W.planImport([m], [m]), { add: [], same: 1 });
  const r = W.planImport([m], [changed]); assert.strictEqual(r.add[0].name, 'Dom (z kopii)'); assert.notStrictEqual(r.add[0].id, m.id);
  assert.deepStrictEqual(W.planImport([m, r.add[0]], [changed]), { add: [], same: 1 });
  // Inna kolejność pól to ta sama mapa, a długa nazwa ucięta do 60 znaków nie mnoży kopii.
  const p = changed.points[0], turned = { ...changed, points: [{ r: { A: p.r.A, B: p.r.B }, t: 5, y: 0.2, x: 0.1, id: 1 }] };
  assert.deepStrictEqual(W.planImport([changed], [turned]), { add: [], same: 1 });
  const long = { ...m, name: 'N'.repeat(60) }, l2 = { ...changed, name: long.name }, once = W.planImport([long], [l2]);
  assert.deepStrictEqual(W.planImport([long, once.add[0]], [l2]), { add: [], same: 1 });
});
test('kopia: limity i nietypowe klucze', () => {
  const pt = (id) => ({ id, x: 0.5, y: 0.5, r: {} }), f = { format: 'wifi-analizator-kopia', version: 1 };
  const b = W.readBackup(JSON.stringify({ ...f, maps: [{ name: 'X', w: 1, h: 10000, points: Array.from({ length: 5000 }, (_, i) => pt(i + 1)) }], devices: { constructor: { dev: { '1.1.1.1': { name: 'a' } } }, '192.168.1.1|Dom': { label: 'Dom', dev: {} } } }));
  assert.strictEqual(b.maps[0].points.length, 1000); assert.deepStrictEqual([b.maps[0].w, b.maps[0].h], [4, 3]); assert.deepStrictEqual(Object.keys(b.devices), ['192.168.1.1|Dom']);
});
test('powtórne zgłoszenie dopiero po przerwie', () => {
  const r = W.createRepeat(100); assert.deepStrictEqual([r('a', 0), r('a', 90), r('a', 180), r('b', 180), r('a', 300)], [true, false, false, true, true]);
});
test('trasa domyślna: karta i najniższa metryka', () => {
  assert.deepStrictEqual(L.parseRoute('    gateway: 192.168.1.1\n  interface: en0\n'), { gw: '192.168.1.1', iface: 'en0', address: null });
  const w = '  0.0.0.0          0.0.0.0      192.168.0.1     192.168.0.12     50\r\n  0.0.0.0          0.0.0.0      10.0.0.1     10.0.0.5     25\r\n';
  assert.deepStrictEqual(L.parseRoute(w), { gw: '10.0.0.1', iface: null, address: '10.0.0.5' });
  assert.strictEqual(L.parseRoute('interface: utun3').gw, null);
});
test('dźwięk przyspiesza z mocą', () => { assert.ok(W.beepGap(0) > W.beepGap(50) && W.beepGap(50) > W.beepGap(100) && W.beepGap(100) >= 100); });
