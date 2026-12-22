'use strict';
// Udostępnia interfejsowi ten sam obiekt window.wifi co preload.js na komputerze.
(() => {
  const calls = new Map();
  let next = 1;
  window.__reply = (id, json) => { const f = calls.get(id); calls.delete(id); if (f) f(JSON.parse(json)); };
  window.wifi = {
    scanIntervalMs: 32000, // Android pozwala na 4 skany w ciągu 2 minut
    scan: () => new Promise((r) => { const id = next++; calls.set(id, r); Android.scan(id); }),
    traffic: async () => JSON.parse(Android.traffic()),
    openSettings: () => Android.openSettings(),
    share: (name, text) => Android.share(name, text),
  };
})();
