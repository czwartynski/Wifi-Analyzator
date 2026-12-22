'use strict';
// Zmniejsza bazę prefiksów MAC (IEEE) do samych nazw producentów.
const fs = require('fs'), path = require('path');
const data = require('oui-data');
const out = {};
for (const [k, v] of Object.entries(data)) {
  const name = v.split('\n')[0].trim();
  // Te wpisy nie mówią nic o producencie.
  if (!/^(IEEE Registration Authority|Private)$/i.test(name)) out[k.toUpperCase()] = name;
}
fs.writeFileSync(path.join(__dirname, '../src/ui/oui.js'), 'window.OUI=' + JSON.stringify(out) + ';\n');
console.log(Object.keys(out).length + ' prefiksów');
