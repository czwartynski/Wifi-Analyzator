'use strict';
// Uruchamia prawdziwą aplikację Electron z danymi przykładowymi i klika jak użytkownik.
const test = require('node:test'), assert = require('node:assert'), path = require('path'), fs = require('fs');
const { _electron } = require('playwright-core');
const shots = path.join(__dirname, '../build/shots');

test('interfejs aplikacji', async () => {
  fs.mkdirSync(shots, { recursive: true });
  const env = { ...process.env }; delete env.NODE_OPTIONS;
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..'), '--demo'], env });
  try {
    const p = await app.firstWindow(), errors = [];
    await p.evaluate(() => localStorage.clear()); await p.reload();
    p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await p.waitForSelector('tr.ap');
    assert.strictEqual(await p.locator('tr.ap').count(), 11);
    assert.match(await p.locator('tr.group').innerText(), /Dom.*4 nadajniki o tej nazwie/);
    assert.ok(await p.locator('#demo').isVisible());
    await p.screenshot({ path: shots + '/lista.png' });
    await p.fill('#q', '50:c7'); assert.strictEqual(await p.locator('tr.ap').count(), 3); await p.fill('#q', '');
    await p.selectOption('#band', '6'); assert.strictEqual(await p.locator('tr.ap').count(), 1); await p.selectOption('#band', '');
    // Podejrzane: otwarta kopia "Dom" i "Biuro N0wak"; prawdziwe sieci bez ostrzeżeń.
    assert.strictEqual(await p.innerText('#suspects'), 'Podejrzane (2)');
    await p.click('#suspects'); assert.strictEqual(await p.locator('tr.ap').count(), 2);
    await p.click('tr[data-mac="00:C0:CA:5E:10:07"]');
    assert.match(await p.innerText('.why'), /bez hasła.*zabezpieczony/s);
    await p.screenshot({ path: shots + '/podejrzane.png' });
    await p.click('#trustOn'); assert.strictEqual(await p.locator('.why').count(), 0);
    assert.strictEqual(await p.innerText('#suspects'), 'Podejrzane (1)');
    await p.click('#trustOff'); assert.strictEqual(await p.innerText('#suspects'), 'Podejrzane (2)');
    await p.keyboard.press('Escape'); await p.click('#suspects');
    await p.click('tr[data-mac="50:C7:BF:12:4A:02"]');
    const d = await p.locator('#detail').innerText();
    for (const x of ['Dom', '50:C7:BF:12:4A:02', '5180 MHz', '5 GHz', '36', '80 MHz', 'WPA2/WPA3', 'TP-LINK']) assert.ok(d.toUpperCase().includes(x.toUpperCase()), x);
    // Odświeżenie nie może zgubić zaznaczenia ani fokusu.
    await p.focus('#close');
    await p.click('#scan');
    await p.evaluate(() => { getSelection().selectAllChildren(document.querySelector('dd.mac')); document.querySelector('#close').focus({ preventScroll: true }); });
    await p.waitForTimeout(900);
    assert.strictEqual(await p.evaluate(() => document.activeElement.id), 'close');
    assert.strictEqual(await p.evaluate(() => String(getSelection()).trim()), '50:C7:BF:12:4A:02');
    await p.click('#scan'); await p.waitForFunction(() => !document.querySelector('#scan').disabled);
    await p.screenshot({ path: shots + '/szczegoly.png' });
    await p.keyboard.press('Escape'); assert.ok(await p.locator('#detail').isHidden());
    await p.click('[data-tab=channels]'); assert.strictEqual(await p.locator('.shape').count(), 8);
    await p.screenshot({ path: shots + '/kanaly.png' });
    await p.click('#chanBand [data-band="5"]'); await p.screenshot({ path: shots + '/kanaly5.png' });
    await p.click('[data-tab=traffic]'); await p.waitForTimeout(6000);
    assert.match(await p.locator('#tiles').innerText(), /Pobieranie/); assert.ok(await p.locator('#trafficChart .l2').count());
    await p.screenshot({ path: shots + '/ruch.png' });
    for (const w of [770, 900, 965, 1100, 1240]) for (const open of [false, true]) {
      await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setContentSize(w, 800), w);
      await p.click('[data-tab=list]'); await p.waitForTimeout(200);
      if (open) await p.locator('tr.ap').first().click();
      assert.ok(await p.evaluate(() => { const s = document.querySelector('#tab-list'); return s.scrollWidth <= s.clientWidth; }), `lista mieści się: ${w} px, szczegóły: ${open}`);
      if (open) { await p.screenshot({ path: `${shots}/w${w}.png` }); await p.keyboard.press('Escape'); }
    }
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(400, 800));
    await p.click('[data-tab=list]'); await p.waitForTimeout(400); await p.screenshot({ path: shots + '/waska.png' });
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'brak przewijania w bok');
    await p.locator('tr.ap').first().click(); await p.screenshot({ path: shots + '/waska-szczegoly.png' });
    assert.deepStrictEqual(errors, []);
  } finally { await app.close(); }
});
