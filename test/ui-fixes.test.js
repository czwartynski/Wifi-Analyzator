'use strict';
const test = require('node:test'), assert = require('node:assert'), path = require('path'), fs = require('fs'), os = require('os');
const { _electron } = require('playwright-core');
/* Błędy znalezione przez agentów w 1.5.0: zgoda, zmiana sieci, pomiar i kopia, raport, szukanie. */
async function run(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wifi-')), env = { ...process.env }, errors = []; delete env.NODE_OPTIONS;
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', '--user-data-dir=' + dir, path.join(__dirname, '..'), '--demo'], env });
  const set = (name, v) => app.evaluate(({ ipcMain }, [n, x]) => { ipcMain.removeHandler(n); ipcMain.handle(n, () => x); }, [name, v]);
  try {
    const p = await app.firstWindow();
    p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await p.waitForSelector('tr.ap'); await fn({ p, app, set, dir });
    assert.deepStrictEqual(errors, []);
  } finally { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}
const GW = { gateway: '192.168.1.1', gatewayMac: '50:C7:BF:12:4A:00', same: [], dns: ['192.168.1.1'] };
const scan = async (p) => { await p.click('[data-tab=list]'); await p.click('#scan'); await p.waitForFunction(() => !document.querySelector('#scan').disabled); await p.click('[data-tab=alerts]'); };

test('fałszywy DHCP, nieudane urządzenia, wynik z innej sieci', () => run(async ({ p, set }) => {
  await p.click('[data-tab=alerts]'); await p.waitForFunction(() => /nic podejrzanego/.test(document.querySelector('#shield').innerText));
  await p.click('#gradeRun'); await p.waitForFunction(() => /: ocena [A-F]/.test(document.querySelector('#grade').innerText));
  // Sprawdzenie urządzeń się nie udaje: ocena nie może opierać się na starej liście.
  await set('devices', { error: 'Brak połączenia z siecią lokalną.', devices: [] });
  await p.click('#gradeRun'); await p.waitForFunction(() => /ocena wstępna.*nieznane urządzenia/s.test(document.querySelector('#grade').innerText));
  assert.ok(await p.locator('#routerOut').isVisible());
  await set('network-info', { ...GW, gateway: '10.0.0.1', gatewayMac: '00:C0:CA:5E:10:07', dns: ['10.0.0.1'] });
  await scan(p); await p.waitForFunction(() => /inny router niż dotąd/.test(document.querySelector('#shield').innerText));
  assert.ok(await p.locator('#routerOut').isHidden()); assert.match(await p.innerText('#routerMsg'), /Zmieniła się sieć/);
  await p.click('[data-tab=devices]'); assert.match(await p.innerText('#devSummary'), /innej sieci niż obecna/); assert.strictEqual(await p.locator('#devRows tr:not(.stale)').count(), 0);
  // Bez MAC routera (Android) aplikacja nie twierdzi, że sprawdziła podsłuch.
  await set('network-info', { ...GW, gatewayMac: null }); await scan(p);
  await p.waitForFunction(() => /Podsłuchu nie da się tu sprawdzić/.test(document.querySelector('#shield').innerText)); assert.match(await p.innerText('#grade'), /Nie sprawdzono:.*podsłuch/);
  await set('network-info', { gateway: null, gatewayMac: null, same: [], dns: [] }); await scan(p);
  await p.waitForFunction(() => /nie udało się sprawdzić/.test(document.querySelector('#shield').innerText)); assert.doesNotMatch(await p.innerText('#shield'), /null/);
}));

test('kopia w trakcie pomiaru, raport zamknięty przed zapisem, szukanie po błędzie', () => run(async ({ p, app, set, dir }) => {
  await p.click('[data-tab=map]'); await p.waitForSelector('#mapPick option', { state: 'attached' });
  const file = path.join(dir, 'k.json');
  fs.writeFileSync(file, JSON.stringify({ format: 'wifi-analizator-kopia', version: 1, maps: [{ id: 'obca12345', name: 'Obca', points: [] }], devices: {} }));
  await p.click('#plan', { position: { x: 8, y: 120 } }); assert.ok(await p.locator('#backupLoad').isDisabled());
  await p.setInputFiles('#backupFile', file); await p.waitForFunction(() => /Poczekaj na koniec pomiaru/.test(document.querySelector('#mapMsg').textContent));
  await p.waitForSelector('#marks button'); assert.strictEqual(await p.locator('#mapPick option').count(), 1);
  const [m, plan] = [await p.locator('#marks button').boundingBox(), await p.locator('#plan').boundingBox()]; assert.ok(m.x >= plan.x, 'etykieta mieści się na planie');
  await p.setInputFiles('#backupFile', file); await p.waitForFunction(() => document.querySelectorAll('#mapPick option').length === 2);
  await p.selectOption('#mapLayer', 'delay'); assert.strictEqual(await p.innerText('#mapCol'), 'Opóźnienie');
  // Zapis trwa, okno zamknięte i otwarte od nowa: przycisk zostaje zablokowany, a nowe okno się nie zamyka.
  await app.evaluate(({ dialog, shell }, f) => { shell.showItemInFolder = () => {}; dialog.showSaveDialog = () => new Promise((ok) => setTimeout(() => ok({ canceled: false, filePath: f }), 2500)); }, path.join(dir, 'r.pdf'));
  await p.click('[data-tab=list]'); await p.click('#report'); await p.click('#repPdf'); await p.click('#repAll'); assert.ok(await p.locator('#repPdf').isDisabled());
  await p.click('#repCancel'); await p.click('#report'); assert.ok(await p.locator('#repPdf').isDisabled());
  await p.waitForFunction(() => !document.querySelector('#repPdf').disabled, null, { timeout: 15000 }); assert.ok(await p.evaluate(() => document.querySelector('#rep').open)); await p.click('#repCancel');
  await p.click('th[data-sort=rssi] button'); assert.strictEqual(await p.inputValue('#sort'), 'percent');
  // Szukanie: tło jest wyłączone, a błąd skanu kasuje stary odczyt.
  await p.click('tr[data-mac="50:C7:BF:12:4A:01"]'); await p.click('[data-act=find]'); await p.waitForFunction(() => /%/.test(document.querySelector('#findPct').textContent));
  assert.ok(await p.evaluate(() => document.querySelector('nav').closest('[inert]') !== null));
  await set('scan', { networks: [], error: { code: 'off', message: 'Wi-Fi jest wyłączone.' } });
  await p.waitForFunction(() => document.querySelector('#findPct').textContent === '–' && /wyłączone/.test(document.querySelector('#findDir').textContent), null, { timeout: 15000 });
  await p.keyboard.press('Escape'); assert.ok(await p.evaluate(() => !document.querySelector('[inert]')));
}));
