'use strict';
// Interfejs w Chromium z podstawionym window.wifi: błędy, zanik danych, nietypowe nazwy.
const test = require('node:test'), assert = require('node:assert'), path = require('path');
const { chromium } = require('playwright');
test('stany brzegowe interfejsu', async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 390, height: 800 } });
  try {
    await p.addInitScript(() => {
      window.T = { rx: 0 };
      const n = (ssid, i) => ({ ssid, bssid: '50:c7:bf:00:00:0' + i, rssi: -50 - i, freq: 2412 + 5 * i, privacy: true });
      window.R = { networks: [n('<img src=x onerror="window.X=1">', 1), n('W'.repeat(32), 2), n('   ', 3), n('a'.repeat(17) + '😀😀', 4)], error: null };
      window.wifi = { scanIntervalMs: 1e6, scan: async () => window.R, openSettings() {},
        traffic: async () => (window.T ? { iface: 'x', rx: (window.T.rx += 1e6), tx: 5, link: { ssid: 'W'.repeat(32), bssid: '50:c7:bf:00:00:02', txRate: 100 } } : null) };
    });
    await p.goto('file://' + path.join(__dirname, '../src/ui/index.html'));
    await p.waitForSelector('tr.ap');
    assert.strictEqual(await p.evaluate(() => window.X), undefined);
    assert.match(await p.locator('#rows').innerText(), /Nazwa z samych spacji/);
    await p.selectOption('#sort', 'bssid');
    assert.match(await p.locator('tr.ap').first().innerText(), /00:01/);
    await p.click('[data-tab=channels]');
    assert.ok(!(await p.locator('#spectrum').innerHTML()).includes('\ufffd'));
    await p.locator('.shape').first().press('Enter');
    assert.strictEqual(await p.evaluate(() => document.activeElement.classList.contains('shape')), true);
    await p.keyboard.press('Escape');
    await p.click('[data-tab=traffic]');
    await p.waitForSelector('#trafficChart svg');
    assert.ok(await p.evaluate(() => { const s = document.querySelector('#tab-traffic'); return s.scrollWidth <= s.clientWidth; }));
    await p.evaluate(() => { window.T = null; });
    await p.waitForFunction(() => /Brak danych/.test(document.querySelector('#tiles').innerText));
    assert.strictEqual(await p.locator('#trafficChart svg').count(), 0);
    await p.click('[data-tab=list]');
    await p.evaluate(() => { window.R = { networks: [], error: { code: 'off', message: 'Wi-Fi jest wyłączone.' } }; });
    await p.click('#scan');
    await p.waitForFunction(() => /nieudany/.test(document.querySelector('#status').textContent));
    assert.strictEqual(await p.locator('tr.ap:not(.stale)').count(), 0);
    // Połączony nadajnik traci hasło: ostrzeżenie na każdej zakładce.
    await p.evaluate(() => { window.T = { rx: 0 }; window.R = { networks: [{ ssid: 'Dom', bssid: '50:c7:bf:00:00:02', rssi: -50, freq: 2412, privacy: true, caps: '[WPA2-PSK-CCMP][ESS]' }], error: null }; });
    await p.click('#scan'); await p.waitForFunction(() => /WPA2/.test(document.querySelector('#rows').innerText));
    await p.waitForTimeout(1200); assert.ok(await p.locator('#danger').isHidden());
    await p.evaluate(() => { window.R.networks[0].caps = '[ESS]'; }); await p.click('#scan');
    await p.waitForSelector('#danger:not([hidden])'); await p.click('#dangerShow');
    assert.match(await p.innerText('.why'), /zmieniły się z WPA2 na: Otwarta/);
    await p.keyboard.press('Escape');
    await p.setViewportSize({ width: 1240, height: 800 });
    await p.focus('#csv'); await p.keyboard.press('Tab');
    assert.strictEqual(await p.evaluate(() => document.activeElement.closest('th') !== null), true);
  } finally { await b.close(); }
});
