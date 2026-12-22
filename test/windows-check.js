'use strict';
// Uruchamiane w node.exe lub Electronie pod Wine przez scripts/test-windows.sh.
const assert = require('assert'), C = require('../src/ui/core.js');
(async () => {
  const w = require('../src/native/windows');
  const s = await w.scan();
  if (process.env.FAKE_BSS_ERROR) {
    assert.strictEqual(s.error.code, 'location'); assert.strictEqual(s.networks.length, 0);
    return console.log('WINDOWS-ERROR-PATH OK');
  }
  if (process.env.FAKE_OFF) { assert.strictEqual(s.error.code, 'off'); assert.strictEqual(s.networks.length, 0); return console.log('WINDOWS-OFF OK'); }
  if (process.env.FAKE_BUSY) { assert.strictEqual(s.stale, true); assert.strictEqual(s.networks.length, 2); return console.log('WINDOWS-STALE OK'); }
  if (process.env.FAKE_CLONE) { assert.deepStrictEqual(s.networks.map((n) => C.describe(n, {}).security).sort(), ['Otwarta', 'WPA3']); return console.log('WINDOWS-CLONE OK'); }
  assert.strictEqual(s.stale, false); assert.strictEqual(s.error, null); assert.strictEqual(s.iface, 'Karta ł');
  const [a, b] = s.networks.map((n) => C.describe(n, {}));
  assert.deepStrictEqual([a.ssid, a.bssid, a.rssi, a.percent, a.freq, a.channel, a.security, a.beacon], ['Zażółć', '50:C7:BF:01:02:00', -48, 100, 2437, 6, 'WPA3', 100]);
  assert.deepStrictEqual([b.ssid, b.bssid, b.rssi, b.freq, b.channel, b.security], ['Zażółć', '50:C7:BF:01:02:01', -71, 5180, 36, 'Otwarta']);
  const t = await w.traffic();
  assert.deepStrictEqual(t.link, { ssid: 'Dom', bssid: '50:c7:bf:01:02:00', rssi: -59, rxRate: 780, txRate: 866 });
  assert.strictEqual(t.rx, 5000000000); assert.strictEqual(t.tx, 123456); assert.strictEqual(t.mac, 'a4:83:e7:01:02:03');
  console.log('WINDOWS-CHECK OK');
})().catch((e) => { console.error(e); process.exit(1); });
