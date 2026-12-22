'use strict';
const test = require('node:test'), assert = require('node:assert'), net = require('net'), http = require('http'), dgram = require('dgram');
const S = require('../src/ui/shield.js'), G = require('../src/ui/guard.js'), L = require('../src/native/lan.js');
const M1 = '50:C7:BF:00:00:01', M2 = '50:C7:BF:00:00:09', X = '00:C0:CA:00:00:01';
const ap = (o) => { const a = { ssid: 'Dom', bssid: M1, security: 'WPA2', ...o }; return { ...a, rank: G.rank(a.security) }; };
const info = (o) => ({ gateway: '192.168.1.1', gatewayMac: 'A', same: [], dns: ['192.168.1.1'], ...o });
const ids = (l) => l.map((f) => f.id.split('|')[0] + ':' + f.level);

test('strażnik: znana sieć, mesh, obcy nadajnik, osłabienie', () => {
  const m = S.empty();
  assert.deepStrictEqual(S.checkLink(m, ap()), []);
  assert.deepStrictEqual(S.checkLink(m, ap({ bssid: M2, security: 'WPA2/WPA3' })), []);
  assert.deepStrictEqual(ids(S.checkLink(m, ap({ bssid: X }))), ['new:medium']);
  assert.deepStrictEqual(ids(S.checkLink(m, ap({ bssid: X }))), ['new:medium'], 'nie uczy się sam');
  assert.deepStrictEqual(ids(S.checkLink(m, ap({ security: 'Otwarta' }))), ['weaker:high']);
  assert.deepStrictEqual(ids(S.checkLink(m, ap({ security: 'WPA/WPA2' }))), ['weaker:high']);
  S.acceptLink(m, ap({ bssid: X })); assert.deepStrictEqual(S.checkLink(m, ap({ bssid: X })), []);
});
test('strażnik: otwarta sieć do zgody użytkownika, podejrzana nie staje się wzorem', () => {
  const m = S.empty(), o = ap({ ssid: 'Kawiarnia', security: 'Otwarta' });
  assert.deepStrictEqual(ids(S.checkLink(m, o)), ['open:medium']); S.acceptLink(m, o); assert.deepStrictEqual(S.checkLink(m, o), []);
  assert.deepStrictEqual(ids(S.checkLink(m, ap({ ssid: 'Stara', security: 'WEP (niebezpieczne)' }))), ['old:medium']);
  assert.deepStrictEqual(S.checkLink(m, ap({ ssid: 'Y', security: 'Nieznane' })), []);
  S.checkLink(m, ap({ ssid: 'Z', suspicious: true })); assert.ok(!m.ssids.Z);
});
test('podmiana routera i DNS', () => {
  const m = S.empty();
  assert.deepStrictEqual(S.checkNet(m, M1, info()), []);
  const f = S.checkNet(m, M1, info({ gatewayMac: 'B', same: ['192.168.1.66'] }), () => 'Laptop');
  assert.deepStrictEqual(ids(f), ['router:high']); assert.match(f[0].text, /192\.168\.1\.66 \(Laptop\)/);
  assert.deepStrictEqual(S.checkNet(m, M1, info()), [], 'po powrocie znika');
  assert.deepStrictEqual(ids(S.checkNet(m, M1, info({ same: ['192.168.1.9'] }))), ['same:medium']);
  const d = info({ dns: ['192.168.1.1', '6.6.6.6'] });
  assert.deepStrictEqual(ids(S.checkNet(m, M1, d)), ['dns:medium']); S.acceptNet(m, M1, d, 'dns');
  assert.deepStrictEqual(S.checkNet(m, M1, d), []); assert.deepStrictEqual(S.checkNet(m, M1, info()), []);
  assert.deepStrictEqual(S.checkNet(m, X, info({ gatewayMac: 'C' })), [], 'inna sieć to osobny wzór');
  assert.deepStrictEqual(S.checkNet(m, M1, null), []); assert.deepStrictEqual(S.checkNet(m, M1, info({ gatewayMac: null })), []);
});
test('zgoda na DNS nie ukrywa podmiany routera', () => {
  const m = S.empty(); S.checkNet(m, M1, info());
  const both = info({ gatewayMac: 'B', dns: ['6.6.6.6'] });
  S.acceptNet(m, M1, both, 'dns'); assert.deepStrictEqual(ids(S.checkNet(m, M1, both)), ['router:high']);
});
test('wspólny MAC przy pierwszym sprawdzeniu zgłaszany aż do zgody', () => {
  const m = S.empty(), i = info({ same: ['192.168.1.9'] });
  assert.strictEqual(S.checkNet(m, M1, i).length, 1); assert.strictEqual(S.checkNet(m, M1, i).length, 1);
  S.acceptNet(m, M1, i, 'router'); assert.deepStrictEqual(S.checkNet(m, M1, i), []);
});
test('ocena routera', () => {
  const all = (s, o) => ({ ports: { 21: s, 22: s, 23: s, 80: s, 139: s, 443: s, 445: s, 7547: s, 8080: s, 8443: s, ...o }, http: null, upnp: false });
  assert.strictEqual(S.routerReport(all('silent'), null).answered, false);
  assert.deepStrictEqual(S.routerReport(all('closed'), ap()).bad, []);
  const r = S.routerReport({ ...all('closed', { 22: 'open', 23: 'open', 80: 'open' }), http: 'plain', upnp: true }, ap({ wps: true }));
  assert.deepStrictEqual(r.bad.map((b) => b.level), ['high', 'medium', 'medium', 'medium', 'low']);
});
test('sprawdzanie routera na prawdziwych gniazdach', { skip: process.getuid && process.getuid() !== 0 }, async () => {
  const listen = (s, p) => new Promise((ok, no) => { s.on('error', no); s.listen(p, '127.0.0.2', ok); });
  const tel = net.createServer((c) => c.destroy()), web = http.createServer((q, a) => { a.writeHead(302, { Location: 'https://router/' }); a.end(); }), alt = http.createServer((q, a) => a.end('login'));
  const ssdp = dgram.createSocket('udp4'); ssdp.on('message', (m, f) => ssdp.send('HTTP/1.1 200 OK\r\nST: urn:schemas-upnp-org:device:InternetGatewayDevice:1\r\n\r\n', f.port, f.address));
  await Promise.all([listen(tel, 23), listen(web, 80), new Promise((ok) => ssdp.bind(1900, '127.0.0.2', ok))]);
  try {
    const a = await L.routerCheck('127.0.0.2');
    assert.deepStrictEqual([a.error, a.ports[23], a.ports[22], a.http, a.upnp], [null, 'open', 'closed', 'redirect', true]);
    await listen(alt, 8080);
    assert.strictEqual((await L.routerCheck('127.0.0.2')).http, 'plain');
  } finally { tel.close(); web.close(); alt.close(); ssdp.close(); }
});

test('ocena sieci', () => {
  const none = { findings: [], router: { answered: true, bad: [], ok: [] }, unknown: 0 }, g = (list, o) => S.assess({ list, ...none, ...o });
  const best = g([ap({ security: 'WPA3' })]); assert.deepStrictEqual([best.letter, best.partial, best.fixes, best.issues], ['A', false, 0, []]);
  assert.strictEqual(g([ap()]).letter, 'A');
  assert.strictEqual(g([ap({ security: 'Otwarta' })]).letter, 'F'); assert.strictEqual(g([ap({ security: 'WPA/WPA2' })]).letter, 'D');
  const two = g([ap({ security: 'WPA3', wps: true })], { router: { answered: true, ok: [], bad: [{ cost: 30, level: 'high', title: 'Telnet', fix: '' }] } });
  assert.deepStrictEqual([two.letter, two.fixes, two.issues[0].title], ['C', 2, 'Telnet']);
  assert.strictEqual(g([ap(), ap({ bssid: M2, security: 'Otwarta', alert: null })]).letter, 'F', 'liczy się najsłabszy własny nadajnik');
  const fake = g([ap({ security: 'WPA3' }), ap({ bssid: X, security: 'Otwarta', alert: { level: 'high', reasons: [] } })]);
  assert.deepStrictEqual([fake.letter, fake.issues.length], ['D', 1], 'podróbka nie liczy się jako brak hasła');
  assert.strictEqual(g([ap()], { unknown: 9 }).letter, 'B');
});
test('ocena mówi, czego nie sprawdzono', () => {
  const r = S.assess({ list: [ap({ security: 'WPA3' })] }); assert.deepStrictEqual([r.letter, r.partial, r.missing.length], ['A', true, 3]);
  assert.ok(S.assess({ list: [ap()], router: S.routerReport({ ports: { 23: 'silent' }, http: null, upnp: false }, null) }).missing.includes('usługi routera'));
  assert.strictEqual(S.assess({ list: [ap({ security: 'Nieznane' })] }).letter, null);
});
