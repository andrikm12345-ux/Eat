#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

release=$(node -p "require('./package.json').version")
version="${1:-$release}"
if [[ "$version" != "$release" ]]; then
  echo "Версия APK должна совпадать с версией Eat в package.json ($release)." >&2
  exit 1
fi
if [[ ! "$version" =~ ^[1-9][0-9]{0,2}\.[0-9]{1,2}\.[0-9]{1,2}$ ]]; then
  echo 'Expected a version such as 1.0.0.' >&2
  exit 1
fi
IFS=. read -r major minor patch <<<"$version"
version_code=$((10#$major * 10000 + 10#$minor * 100 + 10#$patch))
output="${2:-android/build/Eat.apk}"
sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:?Set ANDROID_SDK_ROOT or ANDROID_HOME.}}"
tools="$sdk/build-tools/35.0.0"
platform="$sdk/platforms/android-35/android.jar"
: "${EAT_ANDROID_KEYSTORE:?Set EAT_ANDROID_KEYSTORE to the release keystore.}"
: "${EAT_ANDROID_PASSWORD_FILE:?Set EAT_ANDROID_PASSWORD_FILE to its private password file.}"

expected_cert=$(cat android/release-certificate.sha256)
actual_cert=$(
  keytool -exportcert -keystore "$EAT_ANDROID_KEYSTORE" -alias eat-release \
    -storepass:file "$EAT_ANDROID_PASSWORD_FILE" | sha256sum | cut -d' ' -f1
)
if [[ "$actual_cert" != "$expected_cert" ]]; then
  echo 'Сертификат ключа не совпадает с сертификатом канала CaloriQ.' >&2
  exit 1
fi

for path in "$tools/aapt2" "$tools/d8" "$tools/zipalign" "$tools/apksigner" "$platform"; do
  if [[ ! -f "$path" ]]; then
    echo 'Install Android SDK packages platforms;android-35 and build-tools;35.0.0.' >&2
    exit 1
  fi
done

build=$(mktemp -d)
trap 'rm -rf -- "$build"' EXIT
app=android/app/src/main
mkdir -p "$build/assets/web" "$build/classes" "$build/dex" "$build/res/mipmap" "$(dirname "$output")"

COMMIT_REF="${COMMIT_REF:-$(git rev-parse HEAD)}" npm run build:android
cp -R android/build/web/. "$build/assets/web/"
cp -R "$app/res/." "$build/res/"
cp public/icons/icon-192.png "$build/res/mipmap/ic_launcher.png"

"$tools/aapt2" compile --dir "$build/res" -o "$build/resources.zip"
"$tools/aapt2" link -o "$build/resources.apk" -I "$platform" --manifest "$app/AndroidManifest.xml" \
  --min-sdk-version 28 --target-sdk-version 35 --version-code "$version_code" --version-name "$version" \
  -A "$build/assets" "$build/resources.zip"

mapfile -t sources < <(find "$app/java" -name '*.java' -type f | sort)
javac --release 11 -classpath "$platform" -d "$build/classes" "${sources[@]}"
jar cf "$build/classes.jar" -C "$build/classes" .
"$tools/d8" --release --min-api 28 --lib "$platform" --output "$build/dex" "$build/classes.jar"
zip -q -j "$build/resources.apk" "$build/dex/classes.dex"
"$tools/zipalign" -f 4 "$build/resources.apk" "$build/aligned.apk"
"$tools/apksigner" sign --ks "$EAT_ANDROID_KEYSTORE" --ks-key-alias eat-release \
  --ks-pass "file:$EAT_ANDROID_PASSWORD_FILE" --out "$build/Eat.apk" "$build/aligned.apk"
"$tools/apksigner" verify --print-certs "$build/Eat.apk" > "$build/signature.txt"
if ! grep -Fxq "Signer #1 certificate SHA-256 digest: $expected_cert" "$build/signature.txt"; then
  echo 'Не удалось подтвердить сертификат готового APK.' >&2
  exit 1
fi
install -m 644 "$build/Eat.apk" "$output"
sha256sum "$output"
