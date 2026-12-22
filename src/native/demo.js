'use strict';
/* Dane przykładowe do podglądu i testów interfejsu (--demo). Nigdy nie włącza się samo. */
const ie = (...els) => Buffer.concat(els.map(([id, ...b]) => Buffer.from([id, b.length, ...b]))).toString('base64');
const RSN = (...akm) => [48, 1, 0, 0, 15, 172, 4, 1, 0, 0, 15, 172, 4, akm.length, 0, ...akm.flatMap((a) => [0, 15, 172, a]), 0, 0];
const HT = [45, ...Array(26).fill(0)], VHT = [191, ...Array(12).fill(0)], HE = [255, 35, ...Array(21).fill(0)], EHT = [255, 108, ...Array(12).fill(0)];
const HTOP = (ch, off) => [61, ch, off, ...Array(20).fill(0)];
const LOAD = (sta, util) => [11, sta, 0, Math.round(util * 2.55), 0, 0];
const HE6 = (p, w, s0, s1) => [255, 36, 0, 0, 2, 0, 0, 0, p, w, s0, s1, 0];

const BASE = [
  { ssid: 'Dom', bssid: '50:c7:bf:12:4a:01', rssi: -46, freq: 2437, privacy: true, ie: ie(HTOP(6, 0), RSN(2), HT, HE, LOAD(7, 38)) },
  { ssid: 'Dom', bssid: '50:c7:bf:12:4a:02', rssi: -52, freq: 5180, privacy: true, ie: ie(HTOP(36, 1), RSN(2, 8), HT, VHT, [192, 1, 42, 0, 0, 0], HE, LOAD(4, 12)) },
  { ssid: 'Dom', bssid: '50:c7:bf:98:10:aa', rssi: -71, freq: 2412, privacy: true, ie: ie(HTOP(1, 0), RSN(2), HT, LOAD(2, 55)) },
  { ssid: 'Dom-6G', bssid: '52:c7:bf:12:4a:03', rssi: -58, freq: 5975, privacy: true, ie: ie(RSN(8), HE, HE6(5, 3, 7, 15), EHT, LOAD(1, 3)) },
  { ssid: 'Biuro Nowak', bssid: '24:a4:3c:77:01:10', rssi: -63, freq: 5500, privacy: true, ie: ie(HTOP(100, 1), RSN(1), HT, VHT, [192, 1, 106, 0, 0, 0], LOAD(18, 44)) },
  { ssid: 'Goście', bssid: '26:a4:3c:77:01:11', rssi: -64, freq: 2462, privacy: false, ie: ie(HTOP(11, 0), HT) },
  { ssid: '', bssid: '00:1d:aa:3e:20:5c', rssi: -78, freq: 2462, privacy: true, ie: ie(HTOP(11, 3), RSN(2), HT) },
  { ssid: 'Sąsiad_2.4GHz', bssid: 'c0:25:e9:0b:44:d1', rssi: -82, freq: 2422, privacy: true, ie: ie(HTOP(3, 1), RSN(2), HT, [221, 0, 80, 242, 1, 1, 0], [221, 0, 80, 242, 4, 16]) },
  { ssid: 'Dom', bssid: '00:c0:ca:5e:10:07', rssi: -60, freq: 2437, privacy: false, ie: ie(HTOP(6, 0), HT) },
  { ssid: 'Biuro N0wak', bssid: '00:c0:ca:5e:10:08', rssi: -66, freq: 2462, privacy: false, ie: ie(HTOP(11, 0), HT) },
  { ssid: 'stary-router', bssid: '00:14:bf:aa:12:09', rssi: -88, freq: 2427, privacy: true, ie: ie([3, 4]) },
];
let t = 0, rx = 4e8, tx = 6e7;
module.exports = {
  settingsUrl: null,
  async scan() {
    t++;
    await new Promise((r) => setTimeout(r, 400));
    return { iface: 'karta przykładowa', error: null, networks: BASE.map((n, i) => ({ ...n, rssi: n.rssi + Math.round(3 * Math.sin(t * 0.7 + i * 2)) })) };
  },
  async traffic() {
    const s = Date.now() / 1000;
    rx += 1.4e6 * (1.2 + Math.sin(s / 5) + 0.4 * Math.sin(s * 1.7));
    tx += 2.2e5 * (1.3 + Math.sin(s / 3));
    return { iface: 'karta przykładowa', rx, tx, link: { ssid: 'Dom', bssid: BASE[1].bssid, txRate: 866, rxRate: 780 } };
  },
};
