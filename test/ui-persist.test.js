'use strict';
const test = require('node:test'), assert = require('node:assert'), path = require('path'), fs = require('fs'), os = require('os');
const { _electron } = require('playwright-core');
test('mapy przetrwają zamknięcie aplikacji', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wifi-')), env = { ...process.env }; delete env.NODE_OPTIONS;
  const open = async () => {
    const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', '--user-data-dir=' + dir, path.join(__dirname, '..'), '--demo'], env });
    const p = await app.firstWindow(); await p.waitForSelector('tr.ap'); await p.click('[data-tab=map]');
    return { app, p };
  };
  let { app, p } = await open();
  await p.click('#mapNew'); await p.fill('#askInput', 'Firma'); await p.press('#askInput', 'Enter');
  await p.waitForFunction(() => document.querySelectorAll('#mapPick option').length === 2);
  await p.click('#plan', { position: { x: 100, y: 100 } }); await p.waitForSelector('#marks button');
  await p.waitForTimeout(300); await app.close();
  ({ app, p } = await open());
  await p.waitForSelector('#marks button');
  assert.match(await p.locator('#mapPick option:checked').innerText(), /Firma \(1 punkt\)/);
  await app.close(); fs.rmSync(dir, { recursive: true, force: true });
});
