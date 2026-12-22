'use strict';
const test = require('node:test'), assert = require('node:assert');
const G = require('../src/ui/guard.js');
let n = 0;
const ap = (ssid, security, o = {}) => ({ ssid, security, vendor: 'TP-Link', bssid: `50:C7:BF:00:${(++n).toString(16).padStart(2, '0').toUpperCase()}:01`, ...o });
const level = (list, opt) => { const r = G.inspect(list, opt); return list.map((a) => (r.get(a.bssid) || {}).level || null); };

test('otwarta kopia zabezpieczonej sieci: podejrzana jest tylko otwarta', () => {
  assert.deepStrictEqual(level([ap('Dom', 'WPA2'), ap('Dom', 'Otwarta')]), [null, 'high']);
  assert.deepStrictEqual(level([ap('Dom', 'WPA3'), ap('Dom', 'WEP (niebezpieczne)')]), [null, 'high']);
});
test('łudząco podobne nazwy bez hasła', () => {
  for (const x of ['D0m Nowak', 'dom nowak', 'Dom_Nowak', 'Dоm Nowak', 'Dom\u200b Nowak', 'Dom Nowak ', 'Dorn Nowak']) assert.strictEqual(level([ap('Dom Nowak', 'WPA2'), ap(x, 'Otwarta')])[1], 'high', JSON.stringify(x));
  for (const x of ['Dom Nowakk', 'Dom Novak', 'Dom Nowak Free', 'Dom Nowak_Guest']) assert.strictEqual(level([ap('Dom Nowak', 'WPA2'), ap(x, 'Otwarta')])[1], 'medium', x);
});
test('zwykłe sytuacje bez ostrzeżeń', () => {
  for (const l of [
    [ap('Dom', 'WPA2'), ap('Dom', 'WPA2')],
    [ap('Dom', 'WPA2'), ap('Dom', 'WPA3')], // ten sam producent, inne pasmo
    [ap('Dom', 'WPA2'), ap('Dom', 'WPA2', { vendor: 'Netgear' })],
    [ap('Dom', 'WPA2'), ap('dom', 'WPA2')], // dwaj sąsiedzi
    [ap('Dom', 'WPA2'), ap('Kawiarnia', 'Otwarta')],
    [ap('UPC1234567', 'WPA2'), ap('UPC1234568', 'Otwarta')],
    [ap('TP-Link_1A0B', 'WPA2'), ap('TP-Link_1A0D', 'Otwarta')],
    [ap('Dom', 'WPA2'), ap('Dom', 'Nieznane')],
    [ap('', 'WPA2'), ap('', 'Otwarta')], [ap('😀', 'WPA2'), ap('😎', 'Otwarta')],
    [ap('Kawiarnia', 'Otwarta'), ap('Kawiarnia', 'Otwarta')],
  ]) assert.deepStrictEqual(level(l), [null, null], l.map((a) => a.ssid + '/' + a.security).join(' + '));
});
test('sieć dla gości z tego samego routera nie jest podejrzana', () => {
  assert.deepStrictEqual(level([ap('Dom', 'WPA2', { bssid: '50:C7:BF:11:22:33' }), ap('Dom_Guest', 'Otwarta', { bssid: '52:C7:BF:11:22:34' })]), [null, null]);
});
test('sieć użytkownika: zabezpieczona, ale podobna nazwa', () => {
  assert.deepStrictEqual(level([ap('Dom', 'WPA2'), ap('D0m', 'WPA2')], { mine: ['Dom'] }), [null, 'medium']);
  assert.deepStrictEqual(level([ap('Dom', 'WPA2'), ap('Dоm', 'WPA2')]).includes('medium'), true);
});
test('inny producent: słabsze zabezpieczenia albo obcy przy zaufanym', () => {
  assert.deepStrictEqual(level([ap('Dom', 'WPA3'), ap('Dom', 'WPA2', { vendor: 'Alfa, Inc.' })]), [null, 'medium']);
  const a = ap('Dom', 'WPA2'), b = ap('Dom', 'WPA2', { vendor: 'Alfa, Inc.' });
  assert.deepStrictEqual(level([a, b], { mine: ['Dom'], trusted: { [a.bssid]: 'WPA2' } }), [null, 'medium']);
  assert.deepStrictEqual(level([a, b], { mine: ['Dom'], trusted: { [a.bssid]: 'WPA2', [b.bssid]: 'WPA2' } }), [null, null]);
});
test('zaufanie wygasa po zmianie zabezpieczeń i nie ukrywa kopii MAC', () => {
  const a = ap('Dom', 'Otwarta', { downgradedFrom: 'WPA2' });
  assert.deepStrictEqual(level([a], { trusted: { [a.bssid]: 'WPA2' } }), ['high']);
  const c = ap('Dom', 'WPA2', { clone: true });
  assert.deepStrictEqual(level([c], { trusted: { [c.bssid]: 'WPA2' } }), ['high']);
});
test('numery fabryczne to nie podmiana liter, a rzadkie homoglify tak', () => {
  assert.notStrictEqual(level([ap('TP-Link_8A10', 'WPA2'), ap('TP-Link_BA10', 'Otwarta')])[1], 'high');
  for (const x of ['\u0501om Nowak', 'Dom N\u0585wak', 'Dom\u3164 Nowak']) assert.strictEqual(level([ap('dom Nowak', 'WPA2'), ap(x, 'Otwarta')])[1], 'high', x);
});
