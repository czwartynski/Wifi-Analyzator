'use strict';
const test = require('node:test'), assert = require('node:assert');
const C = require('../src/ui/core.js');
const demo = require('../src/native/demo');
const { parseNetstat } = require('../src/native/macos');

test('procenty: -100 dBm = 0, -50 dBm = 100, poza skalą przycięte', () => {
  assert.deepStrictEqual([-110, -100, -75, -50, -20].map(C.dbmToPercent), [0, 0, 50, 100, 100]);
});
test('kanał <-> częstotliwość', () => {
  for (const [f, c, b] of [[2412, 1, '2.4'], [2472, 13, '2.4'], [2484, 14, '2.4'], [5180, 36, '5'], [5825, 165, '5'], [5955, 1, '6'], [5935, 2, '6'], [7115, 233, '6']]) {
    assert.strictEqual(C.freqToChannel(f), c); assert.strictEqual(C.bandOf(f), b); assert.strictEqual(C.channelToFreq(c, b), f);
  }
});
test('MAC z pominiętymi zerami i błędny MAC', () => {
  assert.strictEqual(C.normalizeMac('0:1a:b:c:d:e'), '00:1A:0B:0C:0D:0E');
  assert.strictEqual(C.normalizeMac('zz:1a:b:c:d:e'), null);
  assert.strictEqual(C.normalizeMac(null), null);
});
test('producent także dla adresu z bitem lokalnym', () => {
  const oui = { '50C7BF': 'TP-Link' };
  assert.deepStrictEqual(C.vendorOf('50:C7:BF:00:00:00', oui), { name: 'TP-Link', local: false });
  assert.deepStrictEqual(C.vendorOf('52:C7:BF:00:00:00', oui), { name: 'TP-Link', local: true });
});
test('dekodowanie ramek: szerokość, zabezpieczenia, standard, obciążenie', async () => {
  const { networks } = await demo.scan();
  const a = Object.fromEntries(networks.map((n) => [n.bssid.slice(-5), C.describe(n, {})]));
  assert.strictEqual(a['4a:02'].width, 80); assert.strictEqual(a['4a:02'].centerFreq, 5210);
  assert.strictEqual(a['4a:02'].security, 'WPA2/WPA3'); assert.strictEqual(a['4a:02'].gen, 'Wi-Fi 6 (802.11ax)');
  assert.strictEqual(a['4a:03'].width, 160); assert.strictEqual(a['4a:03'].centerFreq, 6025); assert.strictEqual(a['4a:03'].security, 'WPA3');
  assert.strictEqual(a['4a:01'].stations, 7); assert.strictEqual(a['4a:01'].utilization, 38);
  assert.strictEqual(a['01:10'].security, 'WPA2 Enterprise'); assert.strictEqual(a['01:11'].security, 'Otwarta');
  assert.strictEqual(a['44:d1'].security, 'WPA/WPA2'); assert.strictEqual(a['44:d1'].centerFreq, 2432); assert.strictEqual(a['44:d1'].wps, true);
  assert.strictEqual(a['12:09'].security, 'WEP (niebezpieczne)'); assert.strictEqual(a['20:5c'].hidden, true);
});
test('uszkodzone i losowe ramki nie wywracają dekodera', () => {
  let s = 1; const rnd = () => (s = (s * 48271) % 2147483647) & 255;
  for (let i = 0; i < 20000; i++) C.parseIEs(Uint8Array.from({ length: rnd() }, rnd), C.BANDS[i % 3]);
});
test('CSV: cudzysłowy i formuły w SSID', () => {
  const csv = C.toCsv([{ ssid: '=1+1"', rssi: -50 }]);
  assert.ok(csv.includes(`"'=1+1"""`)); assert.ok(csv.includes('"-50"'));
});
test('kanał z mniejszym zakłóceniem ma mniejszą moc', () => {
  const l = C.channelLoad([{ band: '2.4', centerFreq: 2437, width: 20, rssi: -40 }], '2.4');
  assert.deepStrictEqual(l.map((c) => c.count), [0, 1, 0]);
});
test('netstat z macOS, także bez kolumny adresu', () => {
  const h = 'Name  Mtu Network Address Ipkts Ierrs Ibytes Opkts Oerrs Obytes Coll\n';
  assert.deepStrictEqual(parseNetstat(h + 'en0 1500 <Link#11> a:b:c:d:e:f 10 0 1234 20 0 5678 0\nen0 1500 192.168 192.168.1.2 1 - 1 1 - 1 -'), { rx: 1234, tx: 5678 });
  assert.deepStrictEqual(parseNetstat(h + 'en0 1500 <Link#11> 10 0 1234 20 0 5678 0'), { rx: 1234, tx: 5678 });
});

const b64 = (...els) => Buffer.concat(els.map(([id, ...b]) => Buffer.from([id, b.length, ...b]))).toString('base64');
const rsn = (akm, caps = 0) => [48, 1, 0, 0, 15, 172, 4, 1, 0, 0, 15, 172, 4, 1, 0, 0, 15, 172, akm, caps, 0];
const D = (o) => C.describe({ bssid: '00:00:00:00:00:01', rssi: -50, freq: 5180, ...o }, {});
test('Enterprise: WPA3 tylko z wymaganym PMF albo w 6 GHz', () => {
  assert.strictEqual(D({ ie: b64(rsn(5, 0xc0)) }).security, 'WPA3 Enterprise');
  assert.strictEqual(D({ ie: b64(rsn(5, 0x80)) }).security, 'WPA2 Enterprise');
  assert.strictEqual(D({ ie: b64(rsn(1)) }).security, 'WPA2 Enterprise');
  assert.strictEqual(D({ freq: 5975, ie: b64(rsn(5)) }).security, 'WPA3 Enterprise');
});
test('zabezpieczenia z opisu starszego Androida', () => {
  for (const [caps, want] of [['[WPA2-PSK-CCMP][ESS]', 'WPA2'], ['[WPA-PSK-CCMP+TKIP][WPA2-PSK-CCMP][ESS]', 'WPA/WPA2'], ['[WEP][ESS]', 'WEP (niebezpieczne)'], ['[ESS]', 'Otwarta'], ['[RSN-PSK+SAE-CCMP][ESS]', 'WPA2/WPA3'], ['[WPA2-EAP-CCMP][ESS]', 'WPA2 Enterprise']]) assert.strictEqual(D({ caps }).security, want, caps);
});
test('nazwy ukryte i nieczytelne', () => {
  assert.strictEqual(D({ ssid: '\0\0\0' }).hidden, true);
  assert.strictEqual(D({ ssid: '<unknown ssid>', ie: b64([0, 0x43, 0xb3]) }).ssid, 'C\ufffd');
});
test('160 MHz zapisane w HT Operation', () => {
  const a = D({ ie: b64([61, 36, 1, (50 << 5) & 255, (50 << 5) >> 8, ...Array(18).fill(0)], [192, 1, 42, 0, 0, 0]) });
  assert.deepStrictEqual([a.width, a.centerFreq], [160, 5250]);
});
test('producent z dłuższego prefiksu', () => {
  const oui = { '1006480': 'Flextronics', '70B3D5000': 'Mała firma' };
  assert.strictEqual(C.vendorOf('10:06:48:00:00:01', oui).name, 'Flextronics');
  assert.strictEqual(C.vendorOf('70:B3:D5:00:0F:FF', oui).name, 'Mała firma');
  assert.strictEqual(C.vendorOf('10:06:48:10:00:01', oui).name, null);
});

test('interpolacja mapy zasięgu', () => {
  const p = [{ x: 0, y: 0, dbm: -40 }, { x: 1, y: 0, dbm: -80 }];
  assert.deepStrictEqual(C.interpolate(p, 0, 0), { dbm: -40, dist: 0 });
  assert.deepStrictEqual(C.interpolate(p, 0.5, 0), { dbm: -60, dist: 0.5 });
  assert.ok(C.interpolate(p, 0.2, 0).dbm > -50);
});
test('ucięta ramka, WAPI, OSEN i kanał 80+80', () => {
  const b = (...x) => Buffer.from(x).toString('base64');
  assert.strictEqual(D({ privacy: true, ie: b(0, 3, 68, 111, 109, 48, 20, 1, 0) }).security, 'Nieznane');
  assert.strictEqual(D({ privacy: true, ie: b(0, 3, 68, 111, 109, 48, 20, 1), caps: '[WPA2-PSK-CCMP][ESS]' }).security, 'WPA2');
  assert.strictEqual(D({ privacy: true, ie: b(68, 2, 1, 0) }).security, 'WAPI'); assert.strictEqual(D({ caps: '[WAPI-WAPI-PSK-SMS4][ESS]' }).security, 'WAPI');
  assert.match(D({ privacy: true, ie: b(221, 5, 0x50, 0x6f, 0x9a, 0x12, 0) }).security, /^OSEN/);
  assert.strictEqual(D({ ie: b(61, 4, 36, 1, 0, 0, 192, 3, 3, 42, 155) }).width, 80);
});
