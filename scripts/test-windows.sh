#!/bin/bash
# Test warstwy Windows bez Windowsa: node.exe pod Wine + podstawiona wlanapi.dll.
# Użycie: scripts/test-windows.sh ścieżka/do/node.exe   (wymaga wine64 i x86_64-w64-mingw32-gcc)
set -euo pipefail
cd "$(dirname "$0")/.."
NODE=${1:?podaj ścieżkę do node.exe}
D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
cp "$NODE" "$D/node.exe"; NODE="$D/node.exe"  # DLL szukane są obok programu
CC=x86_64-w64-mingw32-gcc
$CC -w test/offsets.c -o "$D/offsets.exe"
$CC -w -shared test/fake/wlanapi.c -o "$D/wlanapi.dll"
# Eksporty noszą prefiks T_, bo nagłówek deklaruje oryginały jako importowane.
printf 'LIBRARY iphlpapi.dll\nEXPORTS\nConvertInterfaceGuidToLuid=T_ConvertInterfaceGuidToLuid\nGetIfEntry2=T_GetIfEntry2\n' > "$D/ip.def"
$CC -w -shared test/fake/iphlpapi.c "$D/ip.def" -o "$D/fakeip.dll"
run() { env -i HOME="$HOME" PATH="$PATH" LANG=C.UTF-8 WINEDEBUG=-all WINEDLLOVERRIDES='wlanapi=n' WINEPATH="$(winepath_of "$D")" WIFI_SCAN_WAIT_MS=50 "$@"; }
winepath_of() { echo "Z:${1//\//\\}"; }
run timeout 50 wine "$D/offsets.exe" | tr -d '\r' > "$D/offsets.txt"
node -e '
const {layout:l}=require("./src/native/windows");const t=require("fs").readFileSync(process.argv[1],"utf8");
const g=(k)=>Number((t.match(new RegExp("^"+k.replace(/\./g,"\\.")+" (\\d+)$","m"))||[])[1]);const a=require("assert");
const B="WLAN_BSS_ENTRY.",A="WLAN_CONNECTION_ATTRIBUTES.",W=A+"wlanAssociationAttributes.";
for(const [v,k] of [[l.BSS.size,"BSS"],[l.BSS.bssid,B+"dot11Bssid"],[l.BSS.rssi,B+"lRssi"],[l.BSS.beacon,B+"usBeaconPeriod"],[l.BSS.cap,B+"usCapabilityInformation"],[l.BSS.freq,B+"ulChCenterFrequency"],[l.BSS.ieOffset,B+"ulIeOffset"],[l.BSS.ieSize,B+"ulIeSize"],[l.IFACE.size,"IFI"],[l.IFACE.state,"WLAN_INTERFACE_INFO.isState"],[l.CONN.bssid,W+"dot11Bssid"],[l.CONN.rx,W+"ulRxRate"],[l.CONN.tx,W+"ulTxRate"],[l.ROW2.size,"ROW"],[l.ROW2.rx,"MIB_IF_ROW2.InOctets"],[l.ROW2.tx,"MIB_IF_ROW2.OutOctets"],[l.ROW2.macLen,"MIB_IF_ROW2.PhysicalAddressLength"],[l.ROW2.mac,"MIB_IF_ROW2.PhysicalAddress"]])a.strictEqual(v,g(k),k);
console.log("OFFSETS OK")' "$D/offsets.txt"
run WIFI_IPHLP=fakeip.dll timeout 60 wine "$NODE" test/windows-check.js </dev/null >"$D/out.txt" 2>&1 || { cat "$D/out.txt"; exit 1; }; cat "$D/out.txt"
run WIFI_IPHLP=fakeip.dll FAKE_BSS_ERROR=5 timeout 60 wine "$NODE" test/windows-check.js </dev/null >"$D/out.txt" 2>&1 || { cat "$D/out.txt"; exit 1; }; cat "$D/out.txt"
for v in OFF BUSY CLONE; do run WIFI_IPHLP=fakeip.dll FAKE_$v=1 timeout 60 wine "$NODE" test/windows-check.js </dev/null >"$D/out.txt" 2>&1 || { cat "$D/out.txt"; exit 1; }; cat "$D/out.txt"; done
