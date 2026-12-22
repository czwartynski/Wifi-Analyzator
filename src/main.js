'use strict';
const { app, BrowserWindow, ipcMain, shell, Menu, session } = require('electron');
const path = require('path');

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

function createWindow() {
  const win = new BrowserWindow({
    width: 1240, height: 800, minWidth: 380, minHeight: 500, title: 'WiFi Analizator', backgroundColor: '#ffffff',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'ui', 'index.html'), { query: demo ? { demo: '1' } : {} });
}

if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
app.whenReady().then(() => {
  // Aplikacja działa w całości lokalnie: bez pobierania słowników i bez połączeń z internetem.
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.setSpellCheckerLanguages([]);
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (d, cb) => cb({ cancel: true }));
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
