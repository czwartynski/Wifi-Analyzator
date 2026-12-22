/* Wspólny rdzeń: przeliczenia sygnału, kanałów i dekodowanie ramek beacon.
   Działa w Electronie, w Android WebView i w testach Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WifiCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const BANDS = ['2.4', '5', '6'];

  // Ta sama skala, której używa Windows: -100 dBm = 0 %, -50 dBm = 100 %.
  function dbmToPercent(dbm) {
    return Math.max(0, Math.min(100, Math.round(2 * (dbm + 100))));
  }

  function quality(dbm) {
    if (dbm >= -50) return 'doskonały';
    if (dbm >= -60) return 'bardzo dobry';
    if (dbm >= -67) return 'dobry';
    if (dbm >= -75) return 'słaby';
    return 'bardzo słaby';
  }

  function bandOf(freq) {
    if (freq >= 2400 && freq < 2500) return '2.4';
    if (freq >= 5150 && freq < 5925) return '5';
    if (freq >= 5925 && freq <= 7125) return '6';
    return null;
  }

  function freqToChannel(freq) {
    if (freq === 2484) return 14;
    if (freq === 5935) return 2;
    const band = bandOf(freq);
    if (band === '2.4') return Math.round((freq - 2407) / 5);
    if (band === '5') return Math.round((freq - 5000) / 5);
    if (band === '6') return Math.round((freq - 5950) / 5);
    return null;
  }

  function channelToFreq(channel, band) {
    if (!channel) return null;
    if (band === '2.4') return channel === 14 ? 2484 : 2407 + 5 * channel;
    if (band === '5') return 5000 + 5 * channel;
    if (band === '6') return channel === 2 ? 5935 : 5950 + 5 * channel;
    return null;
  }

  function normalizeMac(mac) {
    if (!mac) return null;
    const parts = String(mac).split(/[:-]/);
    if (parts.length !== 6) return null;
    // macOS potrafi pominąć zera wiodące ("0:1a:...").
    const out = parts.map((p) => p.padStart(2, '0').toUpperCase());
    return out.every((p) => /^[0-9A-F]{2}$/.test(p)) ? out.join(':') : null;
  }

  function vendorOf(mac, oui) {
    if (!mac) return { name: null, local: false };
    const first = parseInt(mac.slice(0, 2), 16);
    const local = (first & 2) !== 0;
    const tail = mac.slice(3).replace(/:/g, '');
    // IEEE dzieli część prefiksów między firmy, więc najpierw pasuje najdłuższy (9, 7, 6 znaków).
    const find = (n) => {
      const full = n.toString(16).toUpperCase().padStart(2, '0') + tail;
      return oui[full.slice(0, 9)] || oui[full.slice(0, 7)] || oui[full.slice(0, 6)];
    };
    // Routery tworzą adresy kolejnych sieci, ustawiając bit "lokalny";
    // po jego zdjęciu zwykle zostaje prefiks producenta.
    const name = (oui && (find(first) || (local && find(first & ~2)))) || null;
    return { name, local };
  }

  function fromBase64(b64) {
    if (!b64) return new Uint8Array(0);
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  const u16 = (b, o) => b[o] | (b[o + 1] << 8);

  function parseRsn(b) {
    const akms = [];
    akms.pmfRequired = false;
    if (b.length < 8) return akms;
    let o = 6;
    o += 2 + 4 * u16(b, o); // szyfry parowe
    if (o + 2 > b.length) return akms;
    const n = u16(b, o);
    o += 2;
    for (let i = 0; i < n && o + 4 <= b.length; i++, o += 4) {
      if (b[o] === 0x00 && b[o + 1] === 0x0f && b[o + 2] === 0xac) akms.push(b[o + 3]);
    }
    if (o + 2 <= b.length) akms.pmfRequired = (u16(b, o) & 0x40) !== 0;
    return akms;
  }

  /* Dekoduje elementy informacyjne (IE) z ramki beacon / probe response. */
  function parseIEs(bytes, band) {
    const r = {
      akms: null, wpa1: false, wps: false, gen: null, width: null, center: null,
      primary: null, stations: null, utilization: null, country: null, ssid: null, maxGenRank: 0, cut: false, other: null,
    };
    const rank = (n, name) => { if (n > r.maxGenRank) { r.maxGenRank = n; r.gen = name; } };
    let vht = null, he6 = null, eht = null, ht = null;

    for (let o = 0; o + 2 <= bytes.length;) {
      const id = bytes[o], len = bytes[o + 1];
      if (o + 2 + len > bytes.length) { r.cut = true; break; } // ucięty element
      const b = bytes.subarray(o + 2, o + 2 + len);
      o += 2 + len;

      if (id === 0) r.ssid = b;
      else if (id === 3 && len >= 1) r.primary = b[0];
      else if (id === 7 && len >= 2) r.country = String.fromCharCode(b[0], b[1]);
      else if (id === 11 && len >= 5) {
        r.stations = u16(b, 0);
        r.utilization = Math.round((b[2] / 255) * 100);
      } else if (id === 45) rank(4, 'Wi-Fi 4 (802.11n)');
      else if (id === 48) r.akms = parseRsn(b);
      else if (id === 61 && len >= 2) ht = { primary: b[0], offset: b[1] & 3, ccfs2: len >= 4 ? (u16(b, 2) >> 5) & 255 : 0 };
      else if (id === 68) r.other = 'WAPI';
      else if (id === 191 && band !== '2.4') rank(5, 'Wi-Fi 5 (802.11ac)');
      else if (id === 192 && len >= 3) vht = { w: b[0], s0: b[1], s1: b[2] };
      else if (id === 221 && len >= 4 && b[0] === 0x00 && b[1] === 0x50 && b[2] === 0xf2) {
        if (b[3] === 1) r.wpa1 = true;
        if (b[3] === 4) r.wps = true;
      } else if (id === 221 && len >= 4 && b[0] === 0x50 && b[1] === 0x6f && b[2] === 0x9a && b[3] === 0x12) r.other = 'OSEN (Hotspot 2.0)';
      else if (id === 255 && len >= 1) {
        const ext = b[0];
        if (ext === 35) rank(6, band === '6' ? 'Wi-Fi 6E (802.11ax)' : 'Wi-Fi 6 (802.11ax)');
        else if (ext === 108) rank(7, 'Wi-Fi 7 (802.11be)');
        else if (ext === 36 && len >= 7) {
          const p = b[1] | (b[2] << 8) | (b[3] << 16);
          let q = 7;
          if (p & (1 << 14)) q += 3;
          if (p & (1 << 15)) q += 1;
          if ((p & (1 << 17)) && q + 4 <= b.length) {
            he6 = { primary: b[q], w: b[q + 1] & 3, s0: b[q + 2], s1: b[q + 3] };
          }
        } else if (ext === 106 && len >= 9 && (b[1] & 1)) {
          eht = { w: b[6] & 7, s0: b[7], s1: b[8] };
        }
      }
    }

    if (ht) {
      r.primary = ht.primary;
      r.width = ht.offset === 1 || ht.offset === 3 ? 40 : 20;
      r.center = ht.offset === 1 ? ht.primary + 2 : ht.offset === 3 ? ht.primary - 2 : ht.primary;
    }
    const wide = (s0, s1) => {
      if (s1 && Math.abs(s1 - s0) === 8) { r.width = 160; r.center = s1; }
      else { r.width = 80; r.center = s0; }
    };
    if (vht && vht.w === 1 && vht.s0) wide(vht.s0, vht.s1 || (ht && ht.ccfs2));
    else if (vht && vht.w === 3 && vht.s0) { r.width = 80; r.center = vht.s0; } // 80+80: pokazujemy segment z kanałem głównym
    else if (vht && vht.w === 2 && vht.s0) { r.width = 160; r.center = vht.s0; }
    if (he6) {
      r.primary = he6.primary;
      if (he6.w === 3) wide(he6.s0, he6.s1);
      else { r.width = [20, 40, 80][he6.w]; r.center = he6.s0 || he6.primary; }
    }
    if (eht && eht.w <= 4) {
      r.width = [20, 40, 80, 160, 320][eht.w];
      r.center = eht.w >= 3 && eht.s1 ? eht.s1 : eht.s0;
    }
    return r;
  }

  // Android poniżej 11 nie podaje ramek, tylko opis w rodzaju "[WPA2-PSK-CCMP][ESS]".
  function securityFromCaps(caps) {
    const has = (re) => re.test(caps);
    if (has(/OWE/)) return 'OWE (szyfrowana, bez hasła)';
    if (has(/SAE/)) return has(/PSK/) ? 'WPA2/WPA3' : 'WPA3';
    if (has(/SUITE_B/)) return 'WPA3 Enterprise';
    if (has(/EAP/)) return has(/WPA2|RSN/) ? 'WPA2 Enterprise' : 'WPA Enterprise (przestarzałe)';
    if (has(/WPA2|RSN/)) return has(/WPA-/) ? 'WPA/WPA2' : 'WPA2';
    if (has(/WPA/)) return 'WPA (przestarzałe)';
    if (has(/WAPI/)) return 'WAPI';
    if (has(/OSEN/)) return 'OSEN (Hotspot 2.0)';
    return has(/WEP/) ? 'WEP (niebezpieczne)' : 'Otwarta';
  }

  function securityOf(ie, hasIe, privacy, caps, band) {
    if (!hasIe && caps) return securityFromCaps(caps);
    if (!hasIe) return privacy === false ? 'Otwarta' : 'Nieznane';
    if (ie.akms) {
      const has = (...a) => ie.akms.some((x) => a.includes(x));
      const sae = has(8, 9, 24, 25), psk = has(2, 4, 6, 19, 20);
      if (has(18)) return 'OWE (szyfrowana, bez hasła)';
      if (sae && psk) return 'WPA2/WPA3';
      if (sae) return 'WPA3';
      if (has(12, 13)) return 'WPA3 Enterprise';
      if (has(1, 3, 5, 11, 22, 23)) return band === '6' || (ie.akms.pmfRequired && !has(1, 3)) ? 'WPA3 Enterprise' : 'WPA2 Enterprise';
      if (psk) return ie.wpa1 ? 'WPA/WPA2' : 'WPA2';
      return 'WPA2 (inny wariant)';
    }
    if (ie.wpa1) return 'WPA (przestarzałe)';
    if (ie.other) return ie.other;
    // Brak danych o szyfrowaniu w uciętej ramce nie znaczy, że to WEP.
    if (ie.cut && privacy !== false) return caps ? securityFromCaps(caps) : 'Nieznane';
    if (privacy === true) return 'WEP (niebezpieczne)';
    return privacy === false ? 'Otwarta' : 'Nieznane';
  }

  /* raw: { ssid, bssid, rssi, freq?, channel?, band?, width?, noise?, beacon?, privacy?, ie? } */
  function describe(raw, oui) {
    const band = raw.freq ? bandOf(raw.freq) : raw.band || null;
    const bytes = fromBase64(raw.ie);
    const ie = parseIEs(bytes, band);
    const channel = raw.channel || (raw.freq ? freqToChannel(raw.freq) : null) || ie.primary;
    const freq = raw.freq || channelToFreq(channel, band);
    const width = ie.width || raw.width || 20;
    const centerFreq = (ie.center && ie.width && channelToFreq(ie.center, band)) || raw.centerFreq || freq;
    const bssid = normalizeMac(raw.bssid);
    const vendor = vendorOf(bssid, oui);
    let ssid = raw.ssid || '';
    // Android wpisuje to zamiast nazwy, której nie umie odczytać jako UTF-8.
    if (ssid === '<unknown ssid>') ssid = ie.ssid ? new TextDecoder().decode(ie.ssid) : '';
    if (/^\0*$/.test(ssid)) ssid = ''; // ukryta sieć bywa rozgłaszana jako same zera
    return {
      ssid,
      hidden: !ssid,
      bssid,
      vendor: vendor.name,
      localMac: vendor.local,
      rssi: raw.rssi,
      percent: dbmToPercent(raw.rssi),
      quality: quality(raw.rssi),
      noise: raw.noise || null,
      band, channel, freq, width, centerFreq,
      security: securityOf(ie, bytes.length > 0, raw.privacy, raw.caps, band),
      gen: ie.gen,
      wps: ie.wps,
      stations: ie.stations,
      utilization: ie.utilization,
      country: ie.country,
      beacon: raw.beacon || null,
    };
  }

  /* Suma mocy (mW) sieci nachodzących na każdy kanał-kandydat. */
  function channelLoad(aps, band) {
    const candidates = { '2.4': [1, 6, 11], '5': [36, 40, 44, 48, 52, 56, 60, 64, 100, 104, 108, 112, 116, 120, 124, 128, 132, 136, 140] }[band];
    if (!candidates) return [];
    return candidates.map((channel) => {
      const f = channelToFreq(channel, band);
      let mw = 0, count = 0;
      for (const ap of aps) {
        if (ap.band !== band || !ap.centerFreq) continue;
        const overlap = Math.min(f + 10, ap.centerFreq + ap.width / 2) - Math.max(f - 10, ap.centerFreq - ap.width / 2);
        if (overlap > 0) { mw += Math.pow(10, ap.rssi / 10) * Math.min(1, overlap / 20); count++; }
      }
      return { channel, mw, count };
    });
  }

  /* Średnia ważona odwrotnością kwadratu odległości. points: [{x, y, dbm}] */
  function interpolate(points, x, y) {
    let sum = 0, weight = 0, near = Infinity;
    for (const p of points) {
      const d2 = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d2 < near) near = d2;
      if (d2 < 1e-9) return { dbm: p.dbm, dist: 0 };
      sum += p.dbm / d2; weight += 1 / d2;
    }
    return { dbm: sum / weight, dist: Math.sqrt(near) };
  }

  function formatRate(bytesPerSec) {
    const bits = bytesPerSec * 8;
    if (bits >= 1e6) return (bits / 1e6).toFixed(bits >= 1e8 ? 0 : 1).replace('.', ',') + ' Mb/s';
    return Math.round(bits / 1e3) + ' kb/s';
  }

  function formatBytes(n) {
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    while (n >= 1000 && i < units.length - 1) { n /= 1000; i++; }
    return (i ? n.toFixed(1).replace('.', ',') : n) + ' ' + units[i];
  }

  function toCsv(aps) {
    const cell = (v) => {
      let s = v == null ? '' : String(v);
      // SSID jest treścią od obcych: nie pozwalamy arkuszowi uznać go za formułę.
      if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return '"' + s.replace(/"/g, '""') + '"';
    };
    const head = ['SSID', 'MAC (BSSID)', 'Producent', 'Pasmo GHz', 'Kanał', 'Częstotliwość MHz', 'Szerokość MHz', 'Moc dBm', 'Sygnał %', 'Zabezpieczenia', 'Standard', 'Ostrzeżenie'];
    const rows = aps.map((a) => [a.ssid, a.bssid, a.vendor, a.band, a.channel, a.freq, a.width, a.rssi, a.percent, a.security, a.gen, a.alert ? a.alert.reasons.join(' ') : '']);
    return '\ufeff' + [head, ...rows].map((r) => r.map(cell).join(';')).join('\r\n');
  }

  return {
    BANDS, dbmToPercent, quality, bandOf, freqToChannel, channelToFreq, normalizeMac,
    vendorOf, parseIEs, describe, channelLoad, interpolate, formatRate, formatBytes, toCsv,
  };
});
