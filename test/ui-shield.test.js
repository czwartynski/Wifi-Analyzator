'use strict';
const test = require('node:test'), assert = require('node:assert'), path = require('path'), fs = require('fs'), os = require('os');
const { _electron } = require('playwright-core');
const shots = path.join(__dirname, '../build/shots');
test('ochrona połączenia i kontrola routera', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wifi-')), env = { ...process.env }, errors = []; delete env.NODE_OPTIONS;
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', '--user-data-dir=' + dir, path.join(__dirname, '..'), '--demo'], env });
  const answer = (v) => app.evaluate(({ ipcMain }, x) => { ipcMain.removeHandler('network-info'); ipcMain.handle('network-info', () => x); }, v);
  const good = { gateway: '192.168.1.1', gatewayMac: '50:C7:BF:12:4A:00', same: [], dns: ['192.168.1.1'] };
  try {
    const p = await app.firstWindow();
    p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await p.waitForSelector('tr.ap'); await p.click('[data-tab=alerts]');
    await p.waitForFunction(() => /nic podejrzanego/.test(document.querySelector('#shield').innerText));
    assert.match(await p.innerText('#shield'), /DNS: 192\.168\.1\.1 \(router\)/);
    const events = await p.locator('#log tr').count();
    await answer({ ...good, gatewayMac: '00:C0:CA:5E:10:07', same: ['192.168.1.66'], dns: ['6.6.6.6'] });
    await p.click('[data-tab=list]'); await p.click('#scan'); await p.waitForSelector('#shieldBar:not([hidden])');
    assert.match(await p.innerText('#shieldBar'), /Router ma inny adres/);
    await p.click('#shieldShow'); assert.strictEqual(await p.locator('#shield .find').count(), 2); assert.strictEqual(await p.locator('#log tr').count(), events + 2);
    await p.click('#routerRun'); await p.waitForSelector('#routerOut:not([hidden])');
    assert.match(await p.innerText('#routerOut'), /Telnet jest włączony.*UPnP/s);
    await p.screenshot({ path: shots + '/ochrona.png', fullPage: true });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(390, 800)); await p.waitForTimeout(300);
    assert.ok(await p.evaluate(() => { const s = document.querySelector('#tab-alerts'); return s.scrollWidth <= s.clientWidth; }));
    await p.screenshot({ path: shots + '/ochrona-telefon.png' });
    await p.click('[data-accept=dns]'); await p.waitForFunction(() => document.querySelectorAll('#shield .find').length === 1);
    assert.ok(await p.locator('#shieldBar').isVisible());
    await p.click('[data-accept=router]');
    await p.waitForFunction(() => /nic podejrzanego/.test(document.querySelector('#shield').innerText)); assert.ok(await p.locator('#shieldBar').isHidden());
    // Zapamiętane po ponownym wczytaniu; powrót starego DNS nie alarmuje.
    await p.waitForTimeout(300); await p.reload(); await p.waitForSelector('tr.ap'); await p.click('[data-tab=alerts]');
    await p.waitForFunction(() => /nic podejrzanego/.test(document.querySelector('#shield').innerText));
    // Brak danych (VPN) nie jest alarmem.
    await answer(null); await p.click('#scan'); await p.waitForFunction(() => /możliwe że działa VPN/.test(document.querySelector('#shield').innerText));
    assert.strictEqual(await p.locator('#shield .find').count(), 0);
    assert.deepStrictEqual(errors, []);
  } finally { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
