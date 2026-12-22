'use strict';
const test = require('node:test'), assert = require('node:assert'), path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const shots = path.join(__dirname, '../build/shots');
const plan = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="640"><rect width="1000" height="640" fill="#fff"/><g fill="none" stroke="#333" stroke-width="8"><rect x="20" y="20" width="960" height="600"/><path d="M420 20v250M420 360v260M420 330H700M790 330h190M20 330h260"/></g><g font-family="sans-serif" font-size="24" fill="#555"><text x="60" y="70">Salon</text><text x="460" y="70">Sypialnia</text><text x="60" y="590">Kuchnia</text><text x="460" y="590">Pokój</text></g></svg>`;

test('mapa zasięgu', async () => {
  fs.mkdirSync(shots, { recursive: true });
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 1240, height: 900 }, acceptDownloads: true }), p = await ctx.newPage(), errors = [];
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  p.on('dialog', (d) => d.accept());
  const url = 'file://' + path.join(__dirname, '../src/ui/index.html');
  await p.addInitScript(() => {
    window.POS = [0.2, 0.2]; window.scans = 0; window.mode = '';
    window.wifi = { scanIntervalMs: 500, openSettings() {}, networkInfo: async () => null, traffic: async () => ({ iface: 'x', rx: 1, tx: 1, link: { ssid: 'Dom', bssid: '50:c7:bf:00:00:01', txRate: 100 } }),
      scan: async () => {
        window.scans++;
        await new Promise((r) => setTimeout(r, 30));
        if (window.mode === 'error') return { networks: [], error: { code: 'off', message: 'Wi-Fi jest wyłączone.' } };
        const d = (x, y) => Math.round(-38 - 55 * Math.hypot(window.POS[0] - x, (window.POS[1] - y) * 0.64));
        const n = [{ ssid: 'Dom', bssid: '50:c7:bf:00:00:01', rssi: d(0.15, 0.2), freq: 5180, privacy: true }, { ssid: 'Dom', bssid: '50:c7:bf:00:00:02', rssi: d(0.15, 0.2) - 12, freq: 2437, privacy: true }];
        if (window.POS[0] < 0.5) n.push({ ssid: 'Sąsiad', bssid: 'c0:25:e9:00:00:03', rssi: -80, freq: 2412, privacy: true });
        return { networks: n, stale: window.mode === 'stale', error: null };
      } };
  });
  try {
    await p.goto(url); await p.waitForSelector('tr.ap');
    await p.click('[data-tab=map]');
    await p.setInputFiles('#mapFile', { name: 'plan.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(plan) });
    await p.waitForSelector('#planImg:not([hidden])');
    // W tej zakładce automatyczne skanowanie stoi.
    await p.waitForTimeout(700); const s0 = await p.evaluate(() => window.scans); await p.waitForTimeout(1200);
    assert.strictEqual(await p.evaluate(() => window.scans), s0);
    const at = async (x, y) => {
      await p.evaluate((v) => { window.POS = v; }, [x, y]);
      const box = await p.locator('#plan').boundingBox();
      await p.mouse.click(box.x + x * box.width, box.y + y * box.height);
      await p.waitForFunction(() => !document.querySelector('.pending'));
    };
    for (const [x, y] of [[0.15, 0.25], [0.35, 0.35], [0.2, 0.75], [0.55, 0.25], [0.88, 0.2], [0.55, 0.75], [0.9, 0.8]]) await at(x, y);
    assert.strictEqual(await p.locator('#marks button').count(), 7);
    assert.strictEqual(await p.inputValue('#mapTarget'), 's:Dom');
    assert.match(await p.locator('#mapRows tr').first().innerText(), /Punkt 7/);
    await p.screenshot({ path: shots + '/mapa.png', fullPage: false });
    // Stary wynik ani błąd nie mogą utworzyć punktu.
    await p.evaluate(() => { window.mode = 'stale'; }); await at(0.7, 0.5);
    assert.strictEqual(await p.locator('#marks button').count(), 7); assert.match(await p.locator('#mapMsg').innerText(), /nie wykonał nowego skanu/);
    await p.evaluate(() => { window.mode = 'error'; }); await at(0.7, 0.5);
    assert.strictEqual(await p.locator('#marks button').count(), 7); assert.match(await p.locator('#mapMsg').innerText(), /wyłączone/);
    await p.evaluate(() => { window.mode = ''; });
    await p.selectOption('#mapTarget', 's:Sąsiad');
    assert.strictEqual(await p.locator('#marks button', { hasText: 'brak' }).count(), 4);
    await p.selectOption('#mapTarget', 'm:50:C7:BF:00:00:02');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#mapPng')]); await dl.saveAs(shots + '/mapa-export.png');
    await p.click('[data-del="7"]'); assert.strictEqual(await p.locator('#marks button').count(), 6);
    await p.waitForTimeout(300);
    await p.reload(); await p.waitForSelector('tr.ap'); await p.click('[data-tab=map]'); await p.waitForSelector('#marks button');
    assert.strictEqual(await p.locator('#marks button').count(), 6); assert.ok(await p.locator('#planImg').isVisible());
    await p.setViewportSize({ width: 390, height: 800 }); await p.waitForTimeout(300);
    assert.ok(await p.evaluate(() => { const s = document.querySelector('#tab-map'); return s.scrollWidth <= s.clientWidth; }));
    await p.screenshot({ path: shots + '/mapa-telefon.png' });
    await p.setViewportSize({ width: 1240, height: 900 });
    // Druga mapa: osobne punkty, nazwy i zapis.
    const type = async (v) => { await p.fill('#askInput', v); await p.press('#askInput', 'Enter'); await p.waitForFunction(() => !document.querySelector('#ask').open); await p.waitForTimeout(100); };
    await p.click('#mapRename'); await type('Dom');
    await p.click('#mapNew'); await type('Firma <b>parter</b>');
    assert.strictEqual(await p.locator('#marks button').count(), 0); assert.ok(await p.locator('#planImg').isHidden());
    await at(0.3, 0.3);
    await p.click('[data-name="1"]'); await type('Magazyn');
    assert.match(await p.innerText('#mapSummary'), /Magazyn/);
    await p.click('#mapNew'); await p.click('#askCancel');
    assert.deepStrictEqual(await p.locator('#mapPick option').allInnerTexts(), ['Dom (6 punktów)', 'Firma <b>parter</b> (1 punkt)']);
    await p.waitForTimeout(200); await p.reload(); await p.waitForSelector('tr.ap'); await p.click('[data-tab=map]');
    await p.waitForSelector('#marks button'); assert.match(await p.innerText('#mapRows'), /Magazyn/);
    await p.selectOption('#mapPick', { index: 0 }); assert.strictEqual(await p.locator('#marks button').count(), 6);
    await p.screenshot({ path: shots + '/mapy.png' });
    await p.selectOption('#mapPick', { index: 1 }); await p.click('#mapDelete');
    await p.waitForFunction(() => document.querySelectorAll('#mapPick option').length === 1);
    assert.strictEqual(await p.locator('#marks button').count(), 6);
    await p.click('#mapClear'); assert.strictEqual(await p.locator('#marks button').count(), 0);
    assert.deepStrictEqual(errors, []);
  } finally { await b.close(); }
});
