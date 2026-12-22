'use strict';
// Udostępnia interfejsowi ten sam obiekt window.wifi co preload.js na komputerze.
(() => {
  const calls = new Map();
  let next = 1;
  window.__reply = (id, json) => { const f = calls.get(id); calls.delete(id); if (f) f(JSON.parse(json)); };
  const call = (name, ...args) => new Promise((r) => { const id = next++; calls.set(id, r); Android[name](id, ...args); });
  window.wifi = {
    scanIntervalMs: 32000, // Android pozwala na 4 skany w ciągu 2 minut
    scan: () => call('scan'),
    devices: () => call('devices'),
    networkInfo: () => call('networkInfo'),
    routerCheck: () => call('routerCheck'),
    ping: (target, count) => call('ping', target, count),
    savePdf: async (name, html) => { Android.printReport(name, html); }, // systemowe okno druku ma opcję „Zapisz jako PDF”
    saveFile: (name, mime, base64) => Android.saveFile(name, mime, base64),
    traffic: async () => JSON.parse(Android.traffic()),
    openSettings: () => Android.openSettings(),
  };
})();
