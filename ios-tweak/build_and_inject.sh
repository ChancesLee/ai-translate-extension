#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SRC_DIR="$SCRIPT_DIR/Sources"
BUILD_DIR="$SCRIPT_DIR/.build"
INPUT_IPA="${1:-/Users/leebylee/Library/Mobile Documents/com~apple~CloudDocs/SoftWare/X-12.50-decrypted.ipa}"
OUTPUT_IPA="${2:-$SCRIPT_DIR/X-12.50-XTranslate-unsigned.ipa}"

SDK="$(xcrun --sdk iphoneos --show-sdk-path)"
TARGET="arm64-apple-ios16.0"
DYLIB_NAME="XTranslateTweak.dylib"
INSTALL_NAME="@executable_path/Frameworks/$DYLIB_NAME"

rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/obj" "$BUILD_DIR/ipa"

echo "[1/4] Compiling Swift core..."
xcrun --sdk iphoneos swiftc \
  -target "$TARGET" \
  -sdk "$SDK" \
  -O \
  -wmo \
  -parse-as-library \
  -module-name XTranslateTweak \
  -emit-objc-header \
  -emit-objc-header-path "$BUILD_DIR/XTranslateTweak-Swift.h" \
  -emit-object \
  -o "$BUILD_DIR/obj/SwiftCore.o" \
  "$SRC_DIR/Preferences.swift" \
  "$SRC_DIR/Keychain.swift" \
  "$SRC_DIR/TranslationCache.swift" \
  "$SRC_DIR/TranslationService.swift" \
  "$SRC_DIR/TweakMediaSaver.swift" \
  "$SRC_DIR/TweakSettingsView.swift" \
  "$SRC_DIR/XTranslateBridge.swift"

echo "[2/4] Compiling Objective-C runtime hooks..."
xcrun --sdk iphoneos clang \
  -target "$TARGET" \
  -isysroot "$SDK" \
  -O2 \
  -fobjc-arc \
  -fmodules \
  -I "$BUILD_DIR" \
  -c "$SRC_DIR/XTranslateHooks.m" \
  -o "$BUILD_DIR/obj/XTranslateHooks.o"

echo "[3/4] Linking arm64 $DYLIB_NAME..."
xcrun --sdk iphoneos clang \
  -target "$TARGET" \
  -isysroot "$SDK" \
  -dynamiclib \
  -install_name "$INSTALL_NAME" \
  -fobjc-arc \
  -framework Foundation \
  -framework UIKit \
  -framework SwiftUI \
  -framework Security \
  -framework CryptoKit \
  -framework Photos \
  -framework AVFoundation \
  -Wl,-rpath,/usr/lib/swift \
  -o "$BUILD_DIR/$DYLIB_NAME" \
  "$BUILD_DIR/obj/SwiftCore.o" \
  "$BUILD_DIR/obj/XTranslateHooks.o"

# Strip local debug symbols for clean small dylib
xcrun strip -x "$BUILD_DIR/$DYLIB_NAME"
# Ad-hoc sign dylib so dyld/sideload tools recognize clean Mach-O signature slot
codesign --force --sign - "$BUILD_DIR/$DYLIB_NAME"

echo "[4/4] Injecting into IPA and repackaging..."
unzip -q "$INPUT_IPA" -d "$BUILD_DIR/ipa"
APP_DIR="$BUILD_DIR/ipa/Payload/Twitter.app"
cp "$BUILD_DIR/$DYLIB_NAME" "$APP_DIR/Frameworks/$DYLIB_NAME"
python3 "$SCRIPT_DIR/inject_dylib.py" "$APP_DIR/Twitter" "$INSTALL_NAME"

# Remove stale CodeSignature from main binary only? Keep frameworks intact, re-adhoc sign main binary so sideloaders accept it cleanly
codesign --force --sign - --preserve-metadata=entitlements "$APP_DIR/Twitter" 2>/dev/null || codesign --force --sign - "$APP_DIR/Twitter"

rm -f "$OUTPUT_IPA"
(cd "$BUILD_DIR/ipa" && zip -q -r -y "$OUTPUT_IPA" Payload)

echo "=== Verification ==="
otool -L "$APP_DIR/Twitter" | grep -E "XTranslateTweak"
ls -lh "$BUILD_DIR/$DYLIB_NAME" "$OUTPUT_IPA"
rm -rf "$BUILD_DIR"
echo "Done: $OUTPUT_IPA"
