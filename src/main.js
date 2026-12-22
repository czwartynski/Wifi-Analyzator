'use strict';
const { app, BrowserWindow, ipcMain, shell, Menu, session, Tray, Notification, nativeImage, dialog } = require('electron');
const path = require('path'), fs = require('fs');

const demo = process.argv.includes('--demo');
function backend() {
  if (demo) return require('./native/demo');
  if (process.platform === 'win32') return require('./native/windows');
  if (process.platform === 'darwin') return require('./native/macos');
  return null;
}

let api = null;
let loadError = null;
try { api = backend(); } catch (e) { loadError = e; }
const unsupported = () => ({ networks: [], error: { code: 'system', message: loadError ? 'Nie udało się uruchomić modułu Wi-Fi: ' + loadError.message : 'Ten system nie jest obsługiwany. Aplikacja działa na Windows, macOS i Androidzie.' } });

let pending = null;
ipcMain.handle('scan', () => {
  if (!api) return unsupported();
  // Równoległe żądania dzielą jedno skanowanie.
  pending = pending || api.scan()
    .catch((e) => ({ networks: [], error: { code: 'system', message: 'Skanowanie nie powiodło się: ' + e.message } }))
    .finally(() => { pending = null; });
  return pending;
});
ipcMain.handle('traffic', () => (api ? api.traffic().catch(() => null) : null));
ipcMain.handle('settings', () => { if (api && api.settingsUrl) return shell.openExternal(api.settingsUrl); });

// Demo ma własne dane, więc udaje też sieć lokalną.
const lan = demo ? require('./native/demo') : require('./native/lan');
ipcMain.handle('devices', () => lan.devices().catch((e) => ({ devices: [], error: 'Sprawdzenie sieci się nie powiodło: ' + e.message })));
ipcMain.handle('network-key', () => lan.networkKey().catch(() => null));
ipcMain.handle('network-info', () => lan.networkInfo().catch(() => null));
ipcMain.handle('router-check', () => lan.routerCheck().catch((e) => ({ error: 'Sprawdzenie routera się nie powiodło: ' + e.message })));
ipcMain.handle('ping', (e, target, count) => lan.ping(target, count));

ipcMain.handle('pdf', async (e, name, html) => {
  const safe = path.basename(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '-');
  const { canceled, filePath } = await dialog.showSaveDialog(win, { title: 'Zapisz raport', defaultPath: path.join(app.getPath('documents'), safe), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (canceled || !filePath) return { canceled: true };
  const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'wifi-raport-'));
  // Osobne okno bez skryptów: nazwy sieci pochodzą od obcych nadajników.
  const page = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false, spellcheck: false } });
  try {
    const file = path.join(dir, 'raport.html');
    fs.writeFileSync(file, html);
    await page.loadFile(file);
    const pdf = await page.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="font:8px sans-serif;color:#666;width:100%;text-align:center"><span class="pageNumber"></span> / <span class="totalPages"></span></div>' });
    fs.writeFileSync(filePath, pdf);
    shell.showItemInFolder(filePath);
    return { saved: true };
  } catch (err) {
    return { error: err.message };
  } finally {
    page.destroy(); fs.rmSync(dir, { recursive: true, force: true });
  }
});

let win = null, tray = null, background = false, quitting = false, notes = new Set();
function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}
ipcMain.on('background', (e, on) => {
  background = on;
  if (win) win.webContents.setBackgroundThrottling(!on);
  if (on && !tray) {
    const mac = process.platform === 'darwin';
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets', mac ? 'trayTemplate.png' : 'tray.png')));
    tray.setToolTip('WiFi Analizator');
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Otwórz WiFi Analizator', click: showWindow }, { type: 'separator' }, { label: 'Zakończ', click: () => app.quit() }]));
    if (!mac) tray.on('click', showWindow);
  } else if (!on && tray) { tray.destroy(); tray = null; }
});
ipcMain.on('badge', (e, n) => {
  if (tray && process.platform === 'darwin') tray.setTitle(n ? String(n) : '');
  if (tray) tray.setToolTip(n ? `WiFi Analizator: nowe alerty ${n}` : 'WiFi Analizator');
  if (app.dock) app.dock.setBadge(n ? String(n) : '');
});
ipcMain.on('notify', (e, title, body) => {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: title.slice(0, 100), body: body.slice(0, 300) });
  const done = () => notes.delete(n);
  n.on('click', () => { done(); showWindow(); }); n.on('close', done);
  // Gdy system odrzuci powiadomienie, zostaje licznik przy ikonie i lista w zakładce Alerty.
  n.on('failed', () => { done(); if (app.dock) app.dock.bounce(); });
  notes.add(n); n.show();
});

function createWindow() {
  win = new BrowserWindow({
    width: 1240, height: 800, minWidth: 380, minHeight: 500, title: 'WiFi Analizator', backgroundColor: '#ffffff',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  const tell = (hidden) => { if (win && !win.isDestroyed()) win.webContents.send('visibility', hidden); };
  win.on('close', (e) => { if (background && !quitting) { e.preventDefault(); win.hide(); } });
  win.on('hide', () => tell(true)); win.on('minimize', () => tell(true));
  win.on('show', () => tell(false)); win.on('restore', () => tell(false));
  win.on('closed', () => { win = null; });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'ui', 'index.html'), { query: demo ? { demo: '1' } : {} });
}

if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
app.setAppUserModelId('pl.wifianalizator.desktop');
app.on('before-quit', () => { quitting = true; });
// Drugie uruchomienie pokazuje działające okno, także ukryte przy zegarze.
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', showWindow);
app.whenReady().then(() => {
  // Aplikacja działa w całości lokalnie: bez pobierania słowników i bez połączeń z internetem.
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.setSpellCheckerLanguages([]);
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => cb({ cancel: /^(https?|wss?|ftp):/i.test(d.url) || /^file:\/\/[^/]/i.test(d.url) }));
  // Interfejs nie używa kamery, mikrofonu, położenia ani innych uprawnień przeglądarki.
  session.defaultSession.setPermissionRequestHandler((wc, what, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  createWindow();
  app.on('activate', showWindow);
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
