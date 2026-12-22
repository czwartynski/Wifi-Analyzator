'use strict';
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const out = path.join(__dirname, '../build');
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch(), p = await b.newPage();
  const svg = fs.readFileSync(path.join(__dirname, 'icon.svg'), 'utf8');
  const png = {};
  for (const s of [48, 72, 96, 144, 192, 256, 512, 1024]) {
    await p.setViewportSize({ width: s, height: s });
    await p.setContent(`<style>*{margin:0}svg{display:block;width:${s}px;height:${s}px}</style>${svg}`);
    png[s] = await p.screenshot({ omitBackground: true });
    fs.writeFileSync(`${out}/icon-${s}.png`, png[s]);
  }
  // Ikona przy zegarze: na Macu czarna z przezroczystością, system sam dobiera kolor.
  const assets = path.join(__dirname, '../src/assets');
  fs.mkdirSync(assets, { recursive: true });
  const glyph = svg.replace(/<rect[^>]*>/, '').replace('viewBox="0 0 1024 1024"', 'viewBox="190 280 644 540"').replace(/#fff/g, '#000');
  for (const [file, s, art] of [['trayTemplate.png', 18, glyph], ['trayTemplate@2x.png', 36, glyph], ['tray.png', 32, svg]]) {
    await p.setViewportSize({ width: s, height: s });
    await p.setContent(`<style>*{margin:0}svg{display:block;width:${s}px;height:${s}px}</style>${art}`);
    fs.writeFileSync(path.join(assets, file), await p.screenshot({ omitBackground: true }));
  }
  await b.close();
  const parts = [['ic08', 256], ['ic09', 512], ['ic10', 1024]].map(([t, s]) => {
    const h = Buffer.alloc(8); h.write(t); h.writeUInt32BE(png[s].length + 8, 4); return Buffer.concat([h, png[s]]);
  });
  const body = Buffer.concat(parts), head = Buffer.alloc(8);
  head.write('icns'); head.writeUInt32BE(body.length + 8, 4);
  fs.writeFileSync(`${out}/icon.icns`, Buffer.concat([head, body]));
  const ico = Buffer.alloc(22);
  ico.writeUInt16LE(1, 2); ico.writeUInt16LE(1, 4); ico.writeUInt16LE(1, 10); ico.writeUInt16LE(32, 12);
  ico.writeUInt32LE(png[256].length, 14); ico.writeUInt32LE(22, 18);
  fs.writeFileSync(`${out}/icon.ico`, Buffer.concat([ico, png[256]]));
})();
