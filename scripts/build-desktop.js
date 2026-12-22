'use strict';
/* Pakuje aplikację dla Windows i macOS z dowolnego systemu.
   ELECTRON_ZIP_DIR - katalog z pobranymi paczkami Electrona (opcjonalnie)
   RCODESIGN        - ścieżka do rcodesign (podpis ad-hoc macOS poza Makiem) */
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..'), dist = path.join(root, 'dist');
const { version } = require('../node_modules/electron/package.json');
const TARGETS = [['win32', 'x64', 'Windows'], ['darwin', 'arm64', 'Mac-Apple-Silicon']];
const why = 'macOS podaje nazwy i adresy MAC sieci Wi-Fi tylko aplikacjom z dostępem do lokalizacji. Położenie nie jest zapisywane ani wysyłane.';

// Electron deklaruje kamerę, mikrofon i Bluetooth, których ta aplikacja nie używa.
function trimPlist(file) {
  let s = fs.readFileSync(file, 'utf8');
  s = s.replace(/\s*<key>NS(Camera|Microphone|AudioCapture|Bluetooth\w*)UsageDescription<\/key>\s*<string>[^<]*<\/string>/g, '')
    .replace(/(<key>NSAllowsArbitraryLoads<\/key>\s*)<true\/>/, '$1<false/>');
  fs.writeFileSync(file, s);
}

async function build([platform, arch, label]) {
  const { packager } = await import('@electron/packager');
  const keep = `koffi-${platform}-${arch}`;
  if (!fs.existsSync(path.join(root, 'node_modules/@koromix', keep))) throw new Error('Brak @koromix/' + keep + '. Uruchom: npm run prepare-natives');
  const [out] = await packager({
    dir: root, out: path.join(root, 'build/desktop'), overwrite: true, quiet: true, platform, arch, electronVersion: version,
    name: 'WiFi Analizator', executableName: 'WiFi Analizator', appBundleId: 'pl.wifianalizator.desktop', appCopyright: 'WiFi Analizator',
    icon: path.join(root, 'build', platform === 'win32' ? 'icon.ico' : 'icon.icns'), asar: false, prune: false,
    electronZipDir: process.env.ELECTRON_ZIP_DIR || undefined,
    // Do paczki trafia tylko kod aplikacji i moduł koffi dla danego systemu.
    ignore: (p) => p && !(/^\/(package\.json|src)(\/|$)/.test(p) || /^\/node_modules(\/koffi(\/(?!doc|vendor).*)?)?$/.test(p) ||
      p === '/node_modules/@koromix' || p === '/node_modules/@koromix/' + keep || p.startsWith('/node_modules/@koromix/' + keep + '/')),
    win32metadata: { CompanyName: 'WiFi Analizator', FileDescription: 'WiFi Analizator' },
    extendInfo: { NSLocationWhenInUseUsageDescription: why, NSLocationUsageDescription: why,
      NSLocalNetworkUsageDescription: 'Aplikacja sprawdza, jakie urządzenia są w Twojej sieci. Robi to tylko na Twoje polecenie.' },
  });
  const zip = path.join(dist, `WiFi-Analizator-${label}.zip`);
  fs.rmSync(zip, { force: true });
  if (platform === 'darwin') {
    const app = path.join(out, 'WiFi Analizator.app');
    trimPlist(path.join(app, 'Contents/Info.plist'));
    if (process.platform === 'darwin') execFileSync('codesign', ['--force', '--deep', '--sign', '-', app]);
    else execFileSync(process.env.RCODESIGN || 'rcodesign', ['sign', app], { stdio: ['ignore', 'ignore', 'inherit'] });
    execFileSync('zip', ['-qry', zip, 'WiFi Analizator.app', 'LICENSE', 'LICENSES.chromium.html'], { cwd: out });
  } else {
    execFileSync('zip', ['-qr', zip, path.basename(out)], { cwd: path.dirname(out) });
  }
  console.log(`${path.basename(zip)}  ${(fs.statSync(zip).size / 1e6).toFixed(0)} MB`);
}

fs.mkdirSync(dist, { recursive: true });
const only = process.argv[2];
Promise.all(TARGETS.filter((t) => !only || t[0] === only).map(build)).catch((e) => { console.error(e); process.exit(1); });
