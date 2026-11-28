# Bifrost for Android

Native Android companion app built with **Kotlin**, **Jetpack Compose**, and the shared Rust core (`core/bifrost-ffi` via UniFFI).

## Prerequisites

- Android SDK (`compileSdk 37`, `minSdk 26`, `targetSdk 37`)
- Android NDK `30.0.16248370`
- Java 17+
- Rust Android targets and `cargo-ndk`:
  ```sh
  rustup target add aarch64-linux-android x86_64-linux-android
  cargo install cargo-ndk
  ```

## Build

From `android/`:

```sh
.\gradlew.bat :app:assembleDebug       # Build debug APK (arm64 + x86_64)
.\gradlew.bat :app:testDebugUnitTest   # Run JVM unit tests
```

## Key Components

- **Core Bridge (`core/`)**: Owns the Rust peer node (`Core`), state reducer (`CoreState`), and secure Android Keystore identity protection.
- **Notifications (`notifications/`, `links/`)**: Mirrors Android notifications to PC with inline action/reply forwarding, and posts incoming PC notifications and clipboard alerts as native Android notifications.
- **Clipboard & Files (`clipboard/`, `files/`)**: Share-sheet/Quick Settings clipboard sync and received file publishing.
- **Media & Foreground Connection (`media/`, `service/ConnectionService`)**: Media session mirroring and persistent local-network connection service.

## Release Signing

No signing keystores or passwords are stored in this repository. For signed release builds, set:

- `BIFROST_KEYSTORE` — path to the `.jks` keystore file
- `BIFROST_KEYSTORE_PASSWORD` — keystore password

## License

Licensed under **GPL-3.0-or-later** ([../LICENSES/GPL-3.0-or-later.txt](../LICENSES/GPL-3.0-or-later.txt)) with the additional permission in [../LICENSES/APP-STORE-EXCEPTION.md](../LICENSES/APP-STORE-EXCEPTION.md).
