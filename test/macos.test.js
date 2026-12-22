'use strict';
// Kod macOS na atrapie Objective-C (Linux x64 z gcc). Nie zastępuje próby na prawdziwym Macu.
const test = require('node:test'), assert = require('node:assert'), { execFileSync } = require('child_process'), path = require('path'), os = require('os'), fs = require('fs');
const C = require('../src/ui/core.js');
const skip = process.platform !== 'linux' || process.arch !== 'x64';
const run = (env, body) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'objc-')), lib = path.join(dir, 'libobjc.so');
  execFileSync('gcc', ['-shared', '-fPIC', '-Wl,-Bsymbolic', '-w', path.join(__dirname, 'fake/objc.c'), '-o', lib]);
  const js = `const m=require(${JSON.stringify(path.join(__dirname, '../src/native/macos.js'))});(async()=>{${body}})()`;
  return JSON.parse(execFileSync(process.execPath, ['-e', js], { env: { ...process.env, ...env, WIFI_OBJC_LIB: lib } }));
};
test('macOS: skanowanie', { skip }, () => {
  const r = run({}, 'console.log(JSON.stringify(await m.scan()))');
  assert.strictEqual(r.error, null); assert.strictEqual(r.iface, 'en0');
  const [a, b] = r.networks.map((n) => C.describe(n, {}));
  assert.deepStrictEqual([a.ssid, a.bssid, a.rssi, a.noise, a.band, a.channel, a.freq, a.width, a.security], ['Dom', '50:C7:BF:00:02:01', -55, -92, '6', 37, 6135, 80, 'WPA3']);
  assert.deepStrictEqual([b.hidden, b.bssid, b.freq, b.security], [true, '00:1A:0B:0C:0D:0E', 2437, 'Otwarta']);
});
test('macOS: nieudane skanowanie to błąd, a nie pusta lista', { skip }, () => {
  const r = run({ FAKE_SCAN_ERROR: '1' }, 'console.log(JSON.stringify(await m.scan()))');
  assert.strictEqual(r.error.code, 'system'); assert.strictEqual(r.stale, true);
});
test('macOS: brak zgody na lokalizację daje czytelny komunikat', { skip }, () => {
  const r = run({ FAKE_NO_LOCATION: '1' }, 'console.log(JSON.stringify(await m.scan()))');
  assert.strictEqual(r.error.code, 'location'); assert.strictEqual(r.networks.length, 0);
});
