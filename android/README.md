# Bifrost for Android

Native Android companion and Dynamic Island overlay built with **Kotlin**, **Jetpack Compose**, and the shared Rust core (`core/nectarlink-ffi` via UniFFI).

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

- **Dynamic Island Overlay (`service/OverlayService`)**: Top-center system overlay with island/notch styling, accent color customization, media waveform tap-to-open, custom timer ring progress, and notification toast expansion.
- **Core Bridge (`core/`)**: Owns the Rust peer node (`Core`), state reducer (`CoreState`), and secure Android Keystore identity protection.
- **Notifications (`notifications/`)**: Notification listener mirroring Android alerts to PC with inline action/reply forwarding and per-app filtering.
- **Clipboard & Files (`clipboard/`, `files/`)**: Share-sheet/Quick Settings clipboard sync and received file publishing.
- **Media & Foreground Connection (`media/`, `service/ConnectionService`)**: Media session mirroring and persistent local-network connection service.

## Release Signing

No signing keystores or passwords are stored in this repository. For signed release builds, set:

- `NECTARLINK_KEYSTORE` — path to the `.jks` keystore file
- `NECTARLINK_KEYSTORE_PASSWORD` — keystore password

## License

Licensed under **GPL-3.0-or-later** ([../LICENSES/GPL-3.0-or-later.txt](../LICENSES/GPL-3.0-or-later.txt)) with the additional permission in [../LICENSES/APP-STORE-EXCEPTION.md](../LICENSES/APP-STORE-EXCEPTION.md).
