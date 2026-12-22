'use strict';
/* macOS: CoreWLAN + CoreLocation wywoływane przez środowisko uruchomieniowe Objective-C.
   Od macOS 14 system podaje SSID i BSSID tylko aplikacji ze zgodą na lokalizację. */
const koffi = require('koffi');
const { execFile } = require('child_process');

let o;
function load() {
  if (o) return o;
  const objc = koffi.load(process.env.WIFI_OBJC_LIB || '/usr/lib/libobjc.A.dylib');
  if (!process.env.WIFI_OBJC_LIB) {
    for (const f of ['Foundation', 'CoreWLAN', 'CoreLocation']) koffi.load(`/System/Library/Frameworks/${f}.framework/${f}`);
  }
  // Każdy podpis objc_msgSend to osobna deklaracja; typ musi zgadzać się z metodą.
  const send = (ret, ...args) => objc.func('objc_msgSend', ret, ['void *', 'void *', ...args]);
  const cls = objc.func('void *objc_getClass(const char *name)');
  const selRaw = objc.func('void *sel_registerName(const char *name)');
  const cache = new Map();
  const sel = (n) => { if (!cache.has(n)) cache.set(n, selRaw(n)); return cache.get(n); };
  const id = send('void *'), idPtr = send('void *', 'void *'), idIdx = send('void *', 'uint64_t');
  const int = send('int64_t'), i32 = send('int32_t'), bool = send('bool'), dbl = send('double');
  const str = send('const char *'), vPtr = send('void', 'void *'), setArg = send('void', 'void *', 'int64_t'), boolInt = send('bool', 'int64_t');
  o = {
    cls,
    id: (t, s) => (t ? id(t, sel(s)) : null),
    idPtr: (t, s, a) => idPtr(t, sel(s), a),
    at: (t, i) => idIdx(t, sel('objectAtIndex:'), i),
    int: (t, s) => (t ? Number(int(t, sel(s))) : 0),
    i32: (t, s) => i32(t, sel(s)),
    bool: (t, s) => bool(t, sel(s)),
    supports: (t, kind) => boolInt(t, sel('supportsSecurity:'), kind),
    dbl: (t, s) => dbl(t, sel(s)),
    str: (t) => (t ? str(t, sel('UTF8String')) : null),
    do: (t, s, a) => vPtr(t, sel(s), a === undefined ? null : a),
    setArg: (t, buf, i) => setArg(t, sel('setArgument:atIndex:'), buf, i),
    sel,
  };
  return o;
}

function pooled(fn) {
  const pool = o.id(o.id(o.cls('NSAutoreleasePool'), 'alloc'), 'init');
  try { return fn(); } finally { o.do(pool, 'drain'); }
}

let manager = null;
let asked = false;
// 0 = nie pytano, 1 = ograniczone, 2 = odmowa, 3 i 4 = zgoda
function locationStatus() {
  if (!manager) manager = o.id(o.id(o.cls('CLLocationManager'), 'alloc'), 'init');
  const status = o.i32(manager, 'authorizationStatus');
  if (status === 0 && !asked) {
    asked = true;
    o.do(manager, 'requestWhenInUseAuthorization');
    o.do(manager, 'startUpdatingLocation'); // część wersji macOS pokazuje pytanie dopiero po tym
  } else if (status !== 0 && asked) {
    asked = false;
    o.do(manager, 'stopUpdatingLocation');
  }
  return status;
}

const iface = () => o.id(o.id(o.cls('CWWiFiClient'), 'sharedWiFiClient'), 'interface');
const WIDTH = { 1: 20, 2: 40, 3: 80, 4: 160 };
const BAND = { 1: '2.4', 2: '5', 3: '6' };

function dataToBase64(data) {
  return data ? o.str(o.idPtr(data, 'base64EncodedStringWithOptions:', null)) : null;
}

function readNetwork(n) {
  const ch = o.id(n, 'wlanChannel');
  return {
    ssid: o.str(o.id(n, 'ssid')) || '',
    bssid: o.str(o.id(n, 'bssid')),
    rssi: o.int(n, 'rssiValue'),
    noise: o.int(n, 'noiseMeasurement') || null,
    channel: o.int(ch, 'channelNumber') || null,
    band: BAND[o.int(ch, 'channelBand')] || null,
    width: WIDTH[o.int(ch, 'channelWidth')] || null,
    privacy: o.supports(n, 0) ? false : o.supports(n, 1) ? true : undefined, // kCWSecurityNone, kCWSecurityWEP
    beacon: o.int(n, 'beaconInterval') || null,
    ie: dataToBase64(o.id(n, 'informationElementData')),
  };
}

let queue = null;
let running = null;
let errorSlot = null; // tu CoreWLAN zapisuje wskaźnik NSError; sprawdzamy tylko, czy jest
// Skanowanie trwa kilka sekund, więc idzie przez NSOperationQueue, a nie w wątku okna.
function startScan() {
  if (!queue) queue = o.id(o.id(o.cls('NSOperationQueue'), 'alloc'), 'init');
  const itf = iface();
  const selector = o.sel('scanForNetworksWithName:includeHidden:error:');
  const sig = o.idPtr(itf, 'methodSignatureForSelector:', selector);
  const inv = o.idPtr(o.cls('NSInvocation'), 'invocationWithMethodSignature:', sig);
  o.do(inv, 'setTarget:', itf);
  o.do(inv, 'setSelector:', selector);
  o.setArg(inv, Buffer.alloc(8), 2);
  o.setArg(inv, Buffer.from([1]), 3);
  if (!errorSlot) errorSlot = koffi.alloc('void *', 1);
  koffi.encode(errorSlot, 'void *', null);
  const slot = Buffer.alloc(8);
  slot.writeBigUInt64LE(koffi.address ? koffi.address(errorSlot) : errorSlot);
  o.setArg(inv, slot, 4);
  o.do(inv, 'retainArguments');
  const op = o.idPtr(o.id(o.cls('NSInvocationOperation'), 'alloc'), 'initWithInvocation:', inv);
  o.do(queue, 'addOperation:', op);
  return op;
}

async function scan() {
  load();
  const pre = pooled(() => {
    const itf = iface();
    if (!itf) return { code: 'no-adapter', message: 'Ten Mac nie ma karty Wi-Fi.' };
    if (!o.bool(itf, 'powerOn')) return { code: 'off', message: 'Wi-Fi jest wyłączone. Włącz je i skanuj ponownie.' };
    return null;
  });
  if (pre) return { networks: [], error: pre };
  const status = locationStatus();

  if (!running) running = pooled(startScan);
  const deadline = Date.now() + 20000;
  while (!o.bool(running, 'isFinished') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 150));
  const finished = o.bool(running, 'isFinished');
  const failed = !finished || koffi.decode(errorSlot, 'void *') !== null;
  if (finished) { o.do(running, 'release'); running = null; }

  return pooled(() => {
    const itf = iface();
    const list = o.id(o.id(itf, 'cachedScanResults'), 'allObjects');
    const networks = [];
    for (let i = 0, n = o.int(list, 'count'); i < n; i++) networks.push(readNetwork(o.at(list, i)));
    const named = networks.filter((n) => n.bssid);
    let error = null;
    if (failed && !networks.length) error = { code: 'system', message: 'macOS nie dokończył skanowania. Spróbuj ponownie za chwilę.' };
    else if (networks.length && !named.length) {
      error = {
        code: 'location',
        message: status === 0
          ? 'macOS ukrywa nazwy i adresy MAC sieci. Zezwól aplikacji na dostęp do lokalizacji w oknie, które pokazał system.'
          : 'macOS ukrywa nazwy i adresy MAC sieci. Włącz „WiFi Analizator” w Ustawieniach systemowych → Prywatność i ochrona → Usługi lokalizacji.',
      };
    }
    return { networks: named, stale: failed, error, iface: o.str(o.id(itf, 'interfaceName')) };
  });
}

function parseNetstat(text) {
  const row = text.split('\n').find((l) => l.includes('<Link#'));
  if (!row) return null;
  const c = row.trim().split(/\s+/);
  // ... Ipkts Ierrs Ibytes Opkts Oerrs Obytes Coll
  return { rx: Number(c[c.length - 5]), tx: Number(c[c.length - 2]) };
}

async function traffic() {
  load();
  const info = pooled(() => {
    const itf = iface();
    if (!itf) return null;
    const bssid = o.str(o.id(itf, 'bssid'));
    const rate = o.dbl(itf, 'transmitRate');
    return {
      iface: o.str(o.id(itf, 'interfaceName')),
      link: rate > 0 ? { ssid: o.str(o.id(itf, 'ssid')), bssid, rssi: o.int(itf, 'rssiValue') || null, txRate: rate, rxRate: null, noise: o.int(itf, 'noiseMeasurement') || null } : null,
    };
  });
  if (!info || !info.iface) return null;
  const text = await new Promise((r) => execFile('/usr/sbin/netstat', ['-ibn', '-I', info.iface], (e, out) => r(e ? '' : out)));
  const bytes = parseNetstat(text);
  return bytes && { ...info, ...bytes };
}

module.exports = { scan, traffic, parseNetstat, settingsUrl: 'x-apple.systempreferences:com.apple.preference.security?Privacy_LocationServices' };
