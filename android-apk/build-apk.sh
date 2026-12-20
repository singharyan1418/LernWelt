#!/usr/bin/env bash
set -euo pipefail

# Build LernWelt.apk using Android SDK command-line tools (no Gradle required).
# SECURITY: Signing credentials MUST be supplied via environment / CI secrets.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

JAVA_HOME="${JAVA_HOME:-/tmp/android-toolchain/jdk}"
ANDROID_HOME="${ANDROID_HOME:-/tmp/android-toolchain/sdk}"
BUILD_TOOLS="$ANDROID_HOME/build-tools/34.0.0"
PLATFORM_JAR="$ANDROID_HOME/platforms/android-34/android.jar"

export PATH="$JAVA_HOME/bin:$BUILD_TOOLS:$PATH"

: "${KEYSTORE_PATH:?KEYSTORE_PATH must point to your external signing keystore}"
: "${KEYSTORE_ALIAS:?KEYSTORE_ALIAS must be set}"
: "${KEYSTORE_PASS:?KEYSTORE_PASS must be set via secret manager}"
: "${KEY_PASS:?KEY_PASS must be set via secret manager}"

if [ ! -f "$KEYSTORE_PATH" ]; then
  echo "ERROR: Signing keystore not found at $KEYSTORE_PATH" >&2
  exit 1
fi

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

# 3. Compile Java sources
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

# 5. Add classes.dex to the APK archive
python3 - "$BUILD_DIR/app-unsigned-unaligned.apk" "$BUILD_DIR/dex/classes.dex" <<'PY'
import sys, zipfile
apk_path, dex_path = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk_path, 'a', compression=zipfile.ZIP_DEFLATED) as zf:
    zf.write(dex_path, arcname='classes.dex')
PY

# 6. Align APK on 4-byte boundaries
"$BUILD_TOOLS/zipalign" -f -p 4 \
  "$BUILD_DIR/app-unsigned-unaligned.apk" \
  "$BUILD_DIR/app-unsigned-aligned.apk"

# 7. Sign APK with external keystore credentials (v1, v2, and v3 schemes)
OUTPUT_APK="$PROJECT_ROOT/LernWelt.apk"
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE_PATH" \
  --ks-key-alias "$KEYSTORE_ALIAS" \
  --ks-pass "env:KEYSTORE_PASS" \
  --key-pass "env:KEY_PASS" \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --v3-signing-enabled true \
  --out "$OUTPUT_APK" \
  "$BUILD_DIR/app-unsigned-aligned.apk"

# 8. Verify signature and manifest metadata
"$BUILD_TOOLS/apksigner" verify --verbose --print-certs "$OUTPUT_APK"
"$BUILD_TOOLS/aapt2" dump badging "$OUTPUT_APK" | head -n 20
"$BUILD_TOOLS/zipalign" -c -v 4 "$OUTPUT_APK" | tail -n 5
ls -lh "$OUTPUT_APK"
