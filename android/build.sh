#!/usr/bin/env bash
# Packs ../site into an APK. Runs on GitHub's build machine. Usage: build.sh release|debug
set -euo pipefail; cd "$(dirname "$0")"; mkdir -p res/drawable-nodpi; cp ../site/icon-512.png res/drawable-nodpi/logo.png
MODE=$1; BT=$(ls -d "$ANDROID_HOME"/build-tools/3[4-6].* | sort -V | tail -1); JAR=$ANDROID_HOME/platforms/android-34/android.jar
[ -f "$JAR" ] || yes | "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" "platforms;android-34" >/dev/null
VER=$(cat ../VERSION); CODE=$(echo "$VER" | awk -F. '{print $1*10000+$2*100+$3}')
W=build/$MODE; rm -rf "$W"; mkdir -p "$W/assets" "$W/classes"; cp -r ../site "$W/assets/site"
"$BT/aapt2" compile --dir res -o "$W/res.zip"
"$BT/aapt2" link -o "$W/base.apk" -I "$JAR" --manifest AndroidManifest.xml -A "$W/assets" --version-code "$CODE" --version-name "$VER" $([ "$MODE" = debug ] && echo --debug-mode) "$W/res.zip"
javac -Xlint:-options -source 11 -target 11 -classpath "$JAR" -d "$W/classes" $(find src -name '*.java')
"$BT/d8" --release --min-api 29 --lib "$JAR" --output "$W" $(find "$W/classes" -name '*.class')
(cd "$W" && zip -q base.apk classes.dex)
"$BT/zipalign" -f 4 "$W/base.apk" "$W/aligned.apk"
echo "$KEYSTORE" | base64 -d > "$W/key.p12"
"$BT/apksigner" sign --ks "$W/key.p12" --ks-type PKCS12 --ks-key-alias zipdat --ks-pass env:KEYPASS --out "zipdat-$MODE.apk" "$W/aligned.apk"; rm "$W/key.p12"
"$BT/apksigner" verify --print-certs "zipdat-$MODE.apk" | head -2; "$BT/aapt2" dump permissions "zipdat-$MODE.apk"
