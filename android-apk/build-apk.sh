#!/usr/bin/env bash
set -euo pipefail

# Build LernWelt.apk using Android SDK command-line tools (no Gradle required).
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

JAVA_HOME="${JAVA_HOME:-/tmp/android-toolchain/jdk}"
ANDROID_HOME="${ANDROID_HOME:-/tmp/android-toolchain/sdk}"
BUILD_TOOLS="$ANDROID_HOME/build-tools/34.0.0"
PLATFORM_JAR="$ANDROID_HOME/platforms/android-34/android.jar"

export PATH="$JAVA_HOME/bin:$BUILD_TOOLS:$PATH"

BUILD_DIR="$SCRIPT_DIR/build"
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/compiled" "$BUILD_DIR/gen" "$BUILD_DIR/classes" "$BUILD_DIR/dex"

# 1. Compile Android resources
"$BUILD_TOOLS/aapt2" compile --dir "$SCRIPT_DIR/res" -o "$BUILD_DIR/compiled/res.zip"

# 2. Link resources + manifest and generate R.java
"$BUILD_TOOLS/aapt2" link \
  -o "$BUILD_DIR/app-unsigned-unaligned.apk" \
  -I "$PLATFORM_JAR" \
  --manifest "$SCRIPT_DIR/AndroidManifest.xml" \
  --java "$BUILD_DIR/gen" \
  --auto-add-overlay \
  "$BUILD_DIR/compiled/res.zip"

# 3. Compile Java sources (target Java 8 bytecode with Android platform bootclasspath)
javac -source 8 -target 8 \
  -bootclasspath "$PLATFORM_JAR" \
  -classpath "$PLATFORM_JAR" \
  -d "$BUILD_DIR/classes" \
  "$BUILD_DIR/gen/com/lernwelt/app/R.java" \
  "$SCRIPT_DIR/src/com/lernwelt/app/MainActivity.java"

# 4. Dex compiled classes
CLASS_FILES=()
while IFS= read -r -d '' file; do
  CLASS_FILES+=("$file")
done < <(find "$BUILD_DIR/classes" -name '*.class' -print0)

"$BUILD_TOOLS/d8" --lib "$PLATFORM_JAR" --min-api 24 --output "$BUILD_DIR/dex" "${CLASS_FILES[@]}"

# 5. Add classes.dex to the APK archive using python3 zipfile
python3 - "$BUILD_DIR/app-unsigned-unaligned.apk" "$BUILD_DIR/dex/classes.dex" <<'PY'
import sys, zipfile
apk_path, dex_path = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk_path, 'a', compression=zipfile.ZIP_DEFLATED) as zf:
    zf.write(dex_path, arcname='classes.dex')
PY

# 6. Align APK on 4-byte boundaries (required by Android)
"$BUILD_TOOLS/zipalign" -f -p 4 \
  "$BUILD_DIR/app-unsigned-unaligned.apk" \
  "$BUILD_DIR/app-unsigned-aligned.apk"

# 7. Create a persistent signing keystore if missing
KEYSTORE="$SCRIPT_DIR/lernwelt-signing.keystore"
KEY_ALIAS="lernwelt"
STORE_PASS="${KEYSTORE_PASS:-lernwelt123}"
KEY_PASS="${KEY_PASS:-lernwelt123}"

if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" \
    -alias "$KEY_ALIAS" \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -storetype PKCS12 \
    -storepass "$STORE_PASS" \
    -keypass "$KEY_PASS" \
    -dname "CN=LernWelt, O=LernWelt, L=Global, C=US"
fi

# 8. Sign APK with v1, v2, and v3 schemes (maximum Android 7–15 compatibility)
OUTPUT_APK="$PROJECT_ROOT/LernWelt.apk"
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-key-alias "$KEY_ALIAS" \
  --ks-pass "pass:$STORE_PASS" \
  --key-pass "pass:$KEY_PASS" \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --v3-signing-enabled true \
  --out "$OUTPUT_APK" \
  "$BUILD_DIR/app-unsigned-aligned.apk"

# 9. Verify signature and manifest metadata
"$BUILD_TOOLS/apksigner" verify --verbose --print-certs "$OUTPUT_APK"
"$BUILD_TOOLS/aapt2" dump badging "$OUTPUT_APK" | head -n 20
"$BUILD_TOOLS/zipalign" -c -v 4 "$OUTPUT_APK" | tail -n 5
ls -lh "$OUTPUT_APK"
