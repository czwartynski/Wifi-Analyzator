#!/bin/bash
# Buduje APK bez Android Studio. Debian/Ubuntu: apt install aapt apksigner zipalign dalvik-exchange libandroid-23-java
set -euo pipefail
cd "$(dirname "$0")/.."
B=build/android; rm -rf "$B"; mkdir -p "$B/assets" "$B/classes" "$B/res" dist build/cache
RES=/usr/lib/android-sdk/platforms/android-23/android.jar
API=build/cache/android-all-14.jar
[ -f "$API" ] || curl -sSfL -o "$API" https://repo1.maven.org/maven2/org/robolectric/android-all/14-robolectric-10818077/android-all-14-robolectric-10818077.jar
cp -r android/res/. "$B/res/"
for d in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do mkdir -p "$B/res/mipmap-${d%:*}"; cp "build/icon-${d#*:}.png" "$B/res/mipmap-${d%:*}/icon.png"; done
cp src/ui/{style.css,core.js,oui.js,guard.js,report.js,shield.js,watch.js,tools.js,map.js,app.js} android/bridge.js "$B/assets/"
sed 's#<script src="app.js">#<script src="bridge.js"></script>\n<script src="app.js">#' src/ui/index.html > "$B/assets/index.html"
grep -q bridge.js "$B/assets/index.html"
javac -nowarn --release 8 -encoding UTF-8 -cp "$API" -d "$B/classes" android/src/pl/wifianalizator/*.java
dalvik-exchange --dex --min-sdk-version=24 --output="$B/classes.dex" "$B/classes"
aapt package -f -M android/AndroidManifest.xml -S "$B/res" -A "$B/assets" -I "$RES" -0 arsc -F "$B/raw.apk"
(cd "$B" && aapt add raw.apk classes.dex >/dev/null)
zipalign -f 4 "$B/raw.apk" "$B/aligned.apk"
KS=${ANDROID_KEYSTORE:-android/release.keystore}
export KSPASS=${ANDROID_KEYSTORE_PASS:-wifianalizator}
[ -f "$KS" ] || keytool -genkeypair -keystore "$KS" -storepass "$KSPASS" -alias app -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=WiFi Analizator" 2>/dev/null
apksigner sign --ks "$KS" --ks-pass env:KSPASS --min-sdk-version 24 --out dist/WiFi-Analizator-Android.apk "$B/aligned.apk"
rm -f dist/*.idsig
apksigner verify --min-sdk-version 24 dist/WiFi-Analizator-Android.apk
ls -la dist/WiFi-Analizator-Android.apk
