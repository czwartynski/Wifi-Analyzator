'use strict';
/* Urządzenia w sieci lokalnej i pomiar opóźnień (Windows i macOS, tylko narzędzia systemowe). */
const os = require('os'), path = require('path'), dgram = require('dgram'), { Resolver } = require('dns').promises;
const { execFile } = require('child_process');

const win = process.platform === 'win32';
const sys = (name) => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', name);
const run = (file, args, timeout = 8000) => new Promise((ok) => execFile(file, args, { timeout, windowsHide: true, maxBuffer: 4e6 }, (e, out) => ok(String(out || ''))));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const toInt = (ip) => ip.split('.').reduce((n, x) => n * 256 + Number(x), 0);
const toIp = (n) => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join('.');
const isIp = (s) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s) && s.split('.').every((x) => Number(x) < 256);

/* Wiersze "IP ... MAC" z arp -a (Windows, dowolny język) i arp -an (macOS). */
function parseArp(text) {
  const out = new Map();
  for (const line of text.split('\n')) {
    const ip = line.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/), mac = line.match(/\b([0-9a-f]{1,2}(?:[:-][0-9a-f]{1,2}){5})\b/i);
    if (!ip || !mac || !isIp(ip[1])) continue;
    const m = mac[1].split(/[:-]/).map((x) => x.padStart(2, '0').toUpperCase()).join(':');
    if (m === 'FF:FF:FF:FF:FF:FF' || m === '00:00:00:00:00:00' || parseInt(m.slice(0, 2), 16) & 1) continue; // rozgłoszeniowe
    out.set(ip[1], m);
  }
  return out;
}
function parseGateway(text) {
  const mac = text.match(/gateway:\s*(\d+(?:\.\d+){3})/);
  if (mac) return mac[1];
  const w = text.match(/^\s*0\.0\.0\.0\s+0\.0\.0\.0\s+(\d+(?:\.\d+){3})\s/m);
  return w ? w[1] : null;
}
/* Odpowiedź poznajemy po "ttl=", bo reszta tekstu zależy od języka systemu. */
function parsePing(text, sent) {
  const times = [];
  for (const line of text.split('\n')) {
    const t = /ttl[=:]/i.test(line) && line.match(/[=<]\s*(\d+(?:[.,]\d+)?)\s*ms/i);
    if (t) times.push(Number(t[1].replace(',', '.')));
  }
  return { sent, times: times.slice(0, sent) };
}

const gateway = async () => parseGateway(win ? await run(sys('route.exe'), ['print', '-4', '0.0.0.0']) : await run('/sbin/route', ['-n', 'get', 'default']));

function ownAddress(gw) {
  const all = Object.values(os.networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'));
  const same = (i) => { const size = 2 ** (32 - Number(i.cidr.split('/')[1])); return Math.floor(toInt(i.address) / size) === Math.floor(toInt(gw) / size); };
  return (gw && all.find(same)) || all.find((i) => /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(i.address) && i.mac !== '00:00:00:00:00:00') || null;
}
function hostsOf(address, prefix) {
  const size = 2 ** (32 - Math.max(24, prefix)), base = Math.floor(toInt(address) / size) * size;
  const out = [];
  for (let i = 1; i < size - 1; i++) out.push(toIp(base + i));
  return out;
}

async function hostName(ip, gw) {
  // Pytamy tylko samo urządzenie (mDNS) i router, nigdy zewnętrznego serwera DNS.
  const ask = async (server) => {
    const r = new Resolver({ timeout: 900, tries: 1 });
    r.setServers([server]);
    return (await r.reverse(ip))[0];
  };
  for (const s of [`${ip}:5353`, gw].filter(Boolean)) {
    try { const n = await ask(s); if (n) return n.replace(/\.(local|lan|home|localdomain|fritz\.box)\.?$/i, '').slice(0, 80); } catch (e) { /* brak nazwy */ }
  }
  return null;
}

async function devices() {
  const gw = await gateway(), me = ownAddress(gw);
  if (!me) return { error: 'Brak połączenia z siecią lokalną.', devices: [] };
  const prefix = Number(me.cidr.split('/')[1]), hosts = hostsOf(me.address, prefix).filter((ip) => ip !== me.address);
  // Pusty pakiet do każdego adresu zmusza system do ustalenia MAC przez ARP.
  const sock = dgram.createSocket('udp4');
  sock.on('error', () => {});
  let failed = 0;
  await new Promise((ok) => sock.bind(0, me.address, ok));
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < hosts.length; i++) {
      sock.send(Buffer.alloc(1), 9, hosts[i], (e) => { if (e && !pass) failed++; });
      if (i % 16 === 15) await sleep(30);
    }
    await sleep(700);
  }
  sock.close();
  const arp = parseArp(await run(win ? sys('arp.exe') : '/usr/sbin/arp', win ? ['-a'] : ['-an']));
  const inNet = new Set(hosts), found = [...arp].filter(([ip]) => inNet.has(ip)).map(([ip, mac]) => ({ ip, mac }));
  if (!found.length && failed >= hosts.length * 0.9) {
    return { devices: [], error: win ? 'System zablokował sprawdzanie sieci lokalnej.' : 'macOS blokuje dostęp do sieci lokalnej. Włącz „WiFi Analizator” w Ustawieniach systemowych → Prywatność i ochrona → Sieć lokalna.' };
  }
  found.push({ ip: me.address, mac: me.mac.toUpperCase(), name: os.hostname().replace(/\.local$/, ''), self: true });
  await Promise.all(found.map(async (d) => { if (!d.self) d.name = await hostName(d.ip, gw); }));
  found.sort((a, b) => toInt(a.ip) - toInt(b.ip));
  return { error: null, gateway: gw, key: (gw && arp.get(gw)) || null, partial: prefix < 24, devices: found };
}

/* Rozpoznaje sieć po adresie MAC routera, bez przeszukiwania jej. */
async function networkKey() {
  const gw = await gateway();
  return gw ? parseArp(await run(win ? sys('arp.exe') : '/usr/sbin/arp', win ? ['-a'] : ['-an'])).get(gw) || null : null;
}

const INTERNET = '1.1.1.1';
async function ping(target, count) {
  const n = Math.max(1, Math.min(30, Number(count) || 20)), host = target === 'router' ? await gateway() : INTERNET;
  if (!host) return { host: null, sent: 0, times: [] };
  const text = win ? await run(sys('ping.exe'), ['-n', String(n), '-w', '1000', host], n * 2000 + 3000)
    : await run('/sbin/ping', ['-n', '-c', String(n), '-i', '0.5', '-W', '1000', host], n * 700 + 4000);
  return { host, ...parsePing(text, n) };
}

module.exports = { devices, networkKey, ping, parseArp, parseGateway, parsePing, hostsOf, ownAddress };
