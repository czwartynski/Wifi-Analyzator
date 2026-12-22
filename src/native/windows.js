'use strict';
/* Windows: Native Wifi API (wlanapi.dll). Układ struktur sprawdza test/offsets.c. */
const koffi = require('koffi');

const BSS = { size: 360, bssid: 40, rssi: 56, beacon: 66, cap: 88, freq: 92, ieOffset: 352, ieSize: 356, first: 8 };
const IFACE = { size: 532, desc: 16, state: 528, first: 8 };
const CONN = { state: 0, ssid: 520, bssid: 560, quality: 576, rx: 580, tx: 584 };
const ROW2 = { size: 1352, macLen: 1056, mac: 1060, rx: 1208, tx: 1280 };

let api;
function load() {
  if (api) return api;
  const wlan = koffi.load('wlanapi.dll');
  const kernel = koffi.load('kernel32.dll');
  const ip = koffi.load(process.env.WIFI_IPHLP || 'iphlpapi.dll');
  api = {
    open: wlan.func('uint32_t __stdcall WlanOpenHandle(uint32_t ver, void *res, void *neg, void *handle)'),
    enumIfaces: wlan.func('uint32_t __stdcall WlanEnumInterfaces(void *h, void *res, void *list)'),
    scan: wlan.func('uint32_t __stdcall WlanScan(void *h, void *guid, void *ssid, void *ie, void *res)'),
    bssList: wlan.func('uint32_t __stdcall WlanGetNetworkBssList(void *h, void *guid, void *ssid, int type, int sec, void *res, void *list)'),
    query: wlan.func('uint32_t __stdcall WlanQueryInterface(void *h, void *guid, int op, void *res, void *size, void *data, void *type)'),
    free: wlan.func('void __stdcall WlanFreeMemory(void *p)'),
    copy: kernel.func('void __stdcall RtlMoveMemory(void *dst, void *src, size_t n)'),
    guidToLuid: ip.func('uint32_t __stdcall ConvertInterfaceGuidToLuid(void *guid, void *luid)'),
    ifEntry: ip.func('uint32_t __stdcall GetIfEntry2(void *row)'),
  };
  return api;
}

function read(ptr, size) {
  const buf = Buffer.alloc(size);
  api.copy(buf, ptr, size);
  return buf;
}

// Wywołuje funkcję zwracającą wskaźnik przez ostatni argument, kopiuje dane i zwalnia pamięć.
function fetch(call, sizeOf) {
  const out = Buffer.alloc(8);
  const code = call(out);
  if (code !== 0) return { code };
  const ptr = out.readBigUInt64LE(0);
  if (!ptr) return { code: -1 };
  try {
    return { code: 0, data: read(ptr, sizeOf(ptr)) };
  } finally {
    api.free(ptr);
  }
}

function fail(code) {
  if (code === 5) return { code: 'location', message: 'Windows blokuje listę sieci, dopóki usługa lokalizacji jest wyłączona. Włącz lokalizację oraz opcję „Zezwalaj aplikacjom klasycznym na dostęp do lokalizacji”.' };
  if (code === 1062) return { code: 'service', message: 'Usługa Wi-Fi systemu Windows (WLAN AutoConfig) nie działa.' };
  if (code >>> 0 === 0x80342002) return { code: 'off', message: 'Wi-Fi jest wyłączone. Włącz je i skanuj ponownie.' };
  return { code: 'system', message: 'Windows zwrócił błąd ' + code + ' przy odczycie sieci Wi-Fi.' };
}

let handle = null;
function openHandle() {
  load();
  if (handle) return 0;
  const neg = Buffer.alloc(4), h = Buffer.alloc(8);
  const code = api.open(2, null, neg, h);
  if (code === 0) handle = h.readBigUInt64LE(0);
  return code;
}

function interfaces() {
  const r = fetch((out) => api.enumIfaces(handle, null, out), (p) => IFACE.first + read(p, 4).readUInt32LE(0) * IFACE.size);
  if (r.code) return r;
  const list = [];
  for (let i = 0, n = r.data.readUInt32LE(0); i < n; i++) {
    const b = r.data.subarray(IFACE.first + i * IFACE.size, IFACE.first + (i + 1) * IFACE.size);
    list.push({ guid: Buffer.from(b.subarray(0, 16)), name: b.subarray(IFACE.desc, IFACE.state).toString('utf16le').split('\0')[0] });
  }
  return { code: 0, list };
}

function parseBssList(data) {
  const out = [];
  for (let i = 0, n = data.readUInt32LE(4); i < n; i++) {
    const at = BSS.first + i * BSS.size;
    if (at + BSS.size > data.length) break;
    const e = data.subarray(at, at + BSS.size);
    const ieStart = at + e.readUInt32LE(BSS.ieOffset);
    const ie = data.subarray(ieStart, ieStart + e.readUInt32LE(BSS.ieSize));
    const ssid = e.subarray(4, 4 + Math.min(32, e.readUInt32LE(0)));
    out.push({
      ssid: ssid.every((x) => x === 0) ? '' : ssid.toString('utf8'),
      bssid: [...e.subarray(BSS.bssid, BSS.bssid + 6)].map((x) => x.toString(16).padStart(2, '0')).join(':'),
      rssi: e.readInt32LE(BSS.rssi),
      freq: Math.round(e.readUInt32LE(BSS.freq) / 1000), // kHz -> MHz
      beacon: e.readUInt16LE(BSS.beacon),
      privacy: (e.readUInt16LE(BSS.cap) & 0x10) !== 0,
      ie: ie.toString('base64'),
    });
  }
  return out;
}

const scanWait = Number(process.env.WIFI_SCAN_WAIT_MS) || 4000;

async function scan() {
  let code = openHandle();
  if (code) return { networks: [], error: fail(code) };
  const ifs = interfaces();
  if (ifs.code) { handle = null; return { networks: [], error: fail(ifs.code) }; }
  if (!ifs.list.length) return { networks: [], error: { code: 'no-adapter', message: 'Ten komputer nie ma karty Wi-Fi albo jest ona wyłączona.' } };

  const started = ifs.list.map((i) => api.scan(handle, i.guid, null, null, null));
  // Sterownik ma maksymalnie 4 s na zakończenie skanowania.
  if (started.some((c) => c === 0)) await new Promise((r) => setTimeout(r, scanWait));

  // Żadna karta nie zaczęła skanu: lista z systemu może być stara.
  const stale = started.every((c) => c !== 0);
  if (stale && started.some((c) => c >>> 0 === 0x80342002)) return { networks: [], error: fail(0x80342002) };

  const best = new Map();
  let error = null, ok = false;
  for (const i of ifs.list) {
    const r = fetch((out) => api.bssList(handle, i.guid, null, 3, 0, null, out), (p) => read(p, 4).readUInt32LE(0));
    if (r.code) { error = fail(r.code); continue; }
    ok = true;
    for (const n of parseBssList(r.data)) {
      // Ten sam MAC na dwóch częstotliwościach zostaje osobno: interfejs sprawdza, czy to nie kopia.
      // Otwarta kopia na tym samym kanale też musi zostać osobno.
      const key = n.bssid + '@' + n.freq + '@' + n.privacy, old = best.get(key);
      const top = !old || n.rssi > old.rssi ? n : old;
      top.ssid = top.ssid || n.ssid || (old ? old.ssid : ''); // wpis ukryty i nazwany mogą dotyczyć jednego nadajnika
      best.set(key, top);
    }
  }
  if (ok && stale && !best.size) { error = fail(started[0]); ok = false; }
  return { networks: [...best.values()], stale, error: ok ? null : error, iface: ifs.list.map((i) => i.name).join(', ') };
}

async function traffic() {
  if (openHandle()) return null;
  const ifs = interfaces();
  if (ifs.code || !ifs.list.length) return null;
  let fallback = null;
  for (const i of ifs.list) {
    const luid = Buffer.alloc(8), row = Buffer.alloc(ROW2.size);
    if (api.guidToLuid(i.guid, luid)) continue;
    luid.copy(row, 0);
    if (api.ifEntry(row)) continue;
    const out = { iface: i.name, rx: Number(row.readBigUInt64LE(ROW2.rx)), tx: Number(row.readBigUInt64LE(ROW2.tx)), mac: row.readUInt32LE(ROW2.macLen) === 6 ? [...row.subarray(ROW2.mac, ROW2.mac + 6)].map((x) => x.toString(16).padStart(2, '0')).join(':') : null, link: null };
    const size = Buffer.alloc(4);
    const c = fetch((d) => api.query(handle, i.guid, 7, null, size, d, null), () => size.readUInt32LE(0));
    if (!c.code && c.data.length >= CONN.tx + 4 && c.data.readUInt32LE(CONN.state) === 1) {
      const d = c.data, len = Math.min(32, d.readUInt32LE(CONN.ssid));
      out.link = {
        ssid: d.subarray(CONN.ssid + 4, CONN.ssid + 4 + len).toString('utf8'),
        bssid: [...d.subarray(CONN.bssid, CONN.bssid + 6)].map((x) => x.toString(16).padStart(2, '0')).join(':'),
        rssi: Math.round(d.readUInt32LE(CONN.quality) / 2 - 100), rxRate: d.readUInt32LE(CONN.rx) / 1000, txRate: d.readUInt32LE(CONN.tx) / 1000,
      };
      return out;
    }
    fallback = fallback || out;
  }
  return fallback;
}

module.exports = { scan, traffic, parseBssList, layout: { BSS, IFACE, CONN, ROW2 }, settingsUrl: 'ms-settings:privacy-location' };
