# LernWelt Android APK

This folder contains the source files and build script for `LernWelt.apk` (placed directly in the project root).

## Details
- **Package Name:** `com.lernwelt.app`
- **Version:** `1.2.0` (`versionCode: 3`)
- **Minimum Android Version:** Android 7.0 (`minSdkVersion 24`)
- **Target Android Version:** Android 14 (`targetSdkVersion 34`)
- **Signing:** APK Signature Scheme v1, v2 & v3 (`lernwelt-signing.keystore`)

## Features
- Full-screen LernWelt experience pointing to the live shared web app (includes the updated LernWelt logo, punctuated welcome quotes, per-teacher ₹999 monthly pass & chat lock, and Dr. Hannah Lindner at ₹1 / month).
- Automatic WebView cache refresh when upgrading from an older APK version so updated pricing and branding appear immediately.
- Android 11+ intent queries for UPI payment apps, browser links, phone, and email handoff.
- Camera & microphone runtime permission support for WebRTC rooms and live profile photo capture.
- Gallery / device camera file chooser support for profile photo uploads.
- Persistent login cookies and local storage across app launches.
- Hardware-accelerated rendering, back-button navigation, and offline retry screen.

## Installing on Android
1. Download `LernWelt.apk` directly from the project root or via `/download/LernWelt.apk` (also available at `/api/download/apk` and `/LernWelt.apk`).
2. Tap the downloaded file on your Android device.
3. If prompted, allow **Install unknown apps** for your browser or file manager, then tap **Install** (or **Update** if v1.0.0 is already installed).

## Rebuilding (Secure Signing)
Set your signing credentials via environment variables (or CI secrets / Secret Manager) — **never commit keystores or hardcode passwords**:
```bash
export KEYSTORE_PATH=/secure/path/lernwelt-release.keystore
export KEYSTORE_ALIAS=lernwelt
export KEYSTORE_PASS="your-keystore-password"
export KEY_PASS="your-key-password"
bash android-apk/build-apk.sh
```
Requires `JAVA_HOME` (JDK 17+) and `ANDROID_HOME` (Android SDK platform 34 & build-tools 34.0.0).

> **Security notice:** If an older `lernwelt-signing.keystore` file exists locally in the repository folder, move it to Secret Manager / CI secrets outside version control and rotate your signing key if it was ever shared or committed.
