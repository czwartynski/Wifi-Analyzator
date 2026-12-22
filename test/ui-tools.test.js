'use strict';
const test = require('node:test'), assert = require('node:assert'), path = require('path'), fs = require('fs'), os = require('os');
const { _electron } = require('playwright-core');
const shots = path.join(__dirname, '../build/shots');
test('urządzenia, test połączenia, alerty, szukanie, kopia i praca w tle', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wifi-')), env = { ...process.env }, errors = []; delete env.NODE_OPTIONS;
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', '--user-data-dir=' + dir, path.join(__dirname, '..'), '--demo'], env });
  try {
    const p = await app.firstWindow();
    p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await p.waitForSelector('tr.ap');
    await p.click('[data-tab=devices]'); await p.click('#devScan'); await p.waitForSelector('#devRows tr');
    assert.strictEqual(await p.locator('#devRows tr').count(), 4); assert.strictEqual(await p.locator('#devRows .alert').count(), 0);
    await p.click('#devScan'); await p.waitForSelector('#devRows .alert');
    assert.match(await p.locator('#devRows tr').first().innerText(), /Espressif.*Nowe.*192\.168\.1\.57/s);
    await p.locator('#devRows button').first().click(); await p.fill('#askInput', 'Żarówka <b>'); await p.press('#askInput', 'Enter');
    await p.waitForFunction(() => /Żarówka <b>/.test(document.querySelector('#devRows').innerText));
    await p.screenshot({ path: shots + '/urzadzenia.png' });
    await p.click('[data-tab=traffic]'); await p.click('#testRun'); await p.waitForSelector('#testOut:not([hidden])');
    assert.match(await p.innerText('#testVerdict'), /Wi-Fi i internet działają dobrze/); await p.screenshot({ path: shots + '/polaczenie.png' });
    // Dwie podróbki z danych przykładowych i nowe urządzenie.
    assert.strictEqual(await p.innerText('[data-tab=alerts]'), 'Alerty (3)');
    await p.click('[data-tab=alerts]'); assert.strictEqual(await p.locator('#log tr').count(), 3); assert.strictEqual(await p.innerText('[data-tab=alerts]'), 'Alerty');
    await p.click('[data-tab=list]'); await p.click('tr[data-mac="50:C7:BF:12:4A:01"]');
    await p.click('[data-act=watch]'); assert.strictEqual(await p.innerText('[data-act=watch]'), 'Przestań pilnować');
    await p.click('[data-act=find]'); await p.waitForFunction(() => /%/.test(document.querySelector('#findPct').textContent));
    await p.waitForTimeout(2500); await p.screenshot({ path: shots + '/szukanie.png' });
    await p.keyboard.press('Escape'); assert.ok(await p.locator('#finder').isHidden()); assert.ok(await p.locator('#detail').isVisible());
    await p.keyboard.press('Escape');
    // Kopia: zapis, usunięcie mapy, odczyt.
    await p.click('[data-tab=map]'); await p.check('#mapPing');
    await p.click('#mapNew'); await p.fill('#askInput', 'Firma'); await p.press('#askInput', 'Enter'); await p.waitForTimeout(200);
    await p.click('#plan', { position: { x: 200, y: 150 } }); await p.waitForSelector('#marks button');
    await p.selectOption('#mapLayer', 'delay'); assert.match(await p.locator('#marks button').innerText(), /^4 ms|^5 ms/);
    const file = path.join(dir, 'kopia.json');
    const text = await p.evaluate(async () => { let b; const o = URL.createObjectURL; URL.createObjectURL = (x) => { b = x; return o(x); }; HTMLAnchorElement.prototype.click = () => {}; document.querySelector('#backupSave').click(); await new Promise((r) => setTimeout(r, 300)); return b.text(); });
    fs.writeFileSync(file, text);
    await p.evaluate(() => { window.confirm = () => true; }); await p.click('#mapDelete'); await p.waitForFunction(() => document.querySelectorAll('#mapPick option').length === 1);
    await p.setInputFiles('#backupFile', file); await p.waitForFunction(() => /Dodane mapy: 1/.test(document.querySelector('#mapMsg').textContent));
    assert.match(await p.innerText('#mapPick'), /Firma \(1 punkt\)/);
    await p.setInputFiles('#backupFile', file); await p.waitForFunction(() => /Dodane mapy: 0/.test(document.querySelector('#mapMsg').textContent));
    // Raport PDF z wybranych sieci, z mapą, testem i urządzeniami.
    const pdf = path.join(dir, 'raport.pdf');
    await app.evaluate(({ dialog, shell }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); shell.showItemInFolder = () => {}; }, pdf);
    await p.click('[data-tab=list]'); await p.click('#report');
    assert.strictEqual(await p.inputValue('#repTitle'), 'Raport sieci Dom'); assert.strictEqual(await p.locator('#repNets input:checked').count(), 1);
    await p.click('#repNone'); assert.ok(await p.locator('#repPdf').isDisabled()); await p.click('#repAll');
    assert.strictEqual(await p.inputValue('#repTitle'), 'Raport sieci Wi-Fi');
    await p.fill('#repNote', 'Notatka <i>testowa</i>'); await p.check('#repDev'); await p.locator('#repMaps input').first().check();
    await p.screenshot({ path: shots + '/raport-okno.png' });
    await p.click('#repPdf'); await p.waitForFunction(() => !document.querySelector('#rep').open, null, { timeout: 20000 });
    assert.strictEqual(fs.readFileSync(pdf).subarray(0, 5).toString(), '%PDF-'); fs.copyFileSync(pdf, shots + '/raport.pdf');
    // Praca w tle: zamknięcie okna chowa je, wyłączenie opcji przywraca zwykłe zamykanie.
    await p.click('[data-tab=alerts]'); await p.check('#monitor'); await p.waitForTimeout(300);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await p.waitForTimeout(500);
    assert.deepStrictEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.isVisible())), [false]);
    await app.evaluate(({ app: a }) => a.emit('second-instance')); await p.waitForTimeout(300);
    assert.deepStrictEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.isVisible())), [true]);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(390, 800)); await p.waitForTimeout(300);
    for (const t of ['list', 'channels', 'map', 'devices', 'traffic', 'alerts']) {
      await p.click(`[data-tab=${t}]`); await p.waitForTimeout(100);
      assert.ok(await p.evaluate((t) => { const s = document.querySelector('#tab-' + t); return s.scrollWidth <= s.clientWidth; }, t), t + ' mieści się w 390 px');
    }
    await p.screenshot({ path: shots + '/alerty-telefon.png' });
    assert.deepStrictEqual(errors, []);
  } finally { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
