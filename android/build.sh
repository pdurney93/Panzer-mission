#!/usr/bin/env bash
# Local build with Android SDK 35, build-tools 35.0.1 and JDK 17+.
set -euo pipefail
cd "$(dirname "$0")/.."
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
bt="${BUILD_TOOLS:-$sdk/build-tools/35.0.1}"
platform="${ANDROID_JAR:-$sdk/platforms/android-35/android.jar}"
[[ -f "$platform" && -x "$bt/aapt2" ]] || { echo 'Set ANDROID_HOME to the SDK root with platform 35 and build-tools 35.0.1.' >&2; exit 1; }
out="$PWD/android/out"
mkdir -p "$out"
temp=$(mktemp -d "$out/build.XXXXXXXX")
trap 'find "$temp" -depth -delete' EXIT
mkdir -p "$temp"/{www,classes,dex}
cp -R index.html assets field media licenses CREDITS.md "$temp/www/"
"$bt/aapt2" compile --dir android/res -o "$temp/res.zip"
"$bt/aapt2" link -I "$platform" --manifest android/AndroidManifest.xml -A "$temp/www" \
    -o "$temp/plain.apk" -0 webm -0 ttf "$temp/res.zip"
if [[ -n "${ECJ_JAR:-}" ]]; then
  java -jar "$ECJ_JAR" -proc:none -1.8 -bootclasspath "$platform" -d "$temp/classes" android/MainActivity.java
else
  javac -source 8 -target 8 -bootclasspath "$platform" -d "$temp/classes" android/MainActivity.java
fi
"$bt/d8" --min-api 28 --lib "$platform" --output "$temp/dex" "$temp"/classes/io/github/pdurney93/ironfront/*.class
(cd "$temp/dex" && zip -q -0 "$temp/plain.apk" classes.dex)
"$bt/zipalign" -P 16 -f 4 "$temp/plain.apk" "$temp/aligned.apk"
key="${IRON_KEYSTORE:-$HOME/.android/iron-front-debug.p12}"
alias="${IRON_ALIAS:-ironfront}"
if [[ -z "${IRON_KEYSTORE:-}" ]]; then
  export IRON_KEYPASS=android
  if [[ ! -f "$key" ]]; then
    mkdir -p "$(dirname "$key")"
    (umask 077; keytool -genkeypair -keystore "$key" -storetype PKCS12 -alias "$alias" \
      -keyalg RSA -keysize 3072 -validity 10000 -storepass:env IRON_KEYPASS \
      -dname "CN=Iron Front Local Build")
  fi
fi
file="$out/Iron-Front-Command-v19.apk"
"$bt/apksigner" sign --ks "$key" --ks-key-alias "$alias" --ks-pass env:IRON_KEYPASS --out "$file" "$temp/aligned.apk"
"$bt/apksigner" verify --verbose --print-certs "$file"
"$bt/zipalign" -c -P 16 4 "$file"
echo "$file"
