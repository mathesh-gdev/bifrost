<div align="center">
  <img src="assets/brand/bifrostlogo.png" alt="Bifrost logo" width="112" height="112" />
  <h1>Bifrost</h1>
  <p><strong>Local-first Windows &harr; Android bridge and Dynamic Island ecosystem.</strong></p>
  <p>Encrypted peer-to-peer connectivity over local Wi-Fi or USB using Rust, Tauri 2, and Kotlin Jetpack Compose.</p>
</div>

---

## Overview

Bifrost connects a Windows desktop and an Android device directly on your local network or over USB without cloud servers or accounts. Both devices communicate over QUIC/TLS 1.3 via the shared Rust engine in `core/`, surfaced through an always-on-top Dynamic Island overlay on Windows and a native companion app with system notifications on Android.

### Key Capabilities

- **Desktop Dynamic Island (`desktop/`)**: Media controls (Windows SMTC), custom focus timers, live notification center with inline reply, system and per-app volume control, shared clipboard history, file shelf, and screen mirroring.
- **Android Companion (`android/`)**: Native Android app notifications for PC alerts, received files, and clipboard sync, plus notification forwarding/replies, media session bridge, screen mirroring, QR/PIN pairing, and per-app notification filtering.
- **Shared Rust Core (`core/`)**: Peer discovery, QUIC/TLS 1.3 transport (`iroh`), pairing, encrypted protocol framing, ADB bridge helpers, and UniFFI Kotlin bindings.

---

## Downloads

Prebuilt Windows installers (`*-setup.exe`, `*.msi`) and the Android APK (`*.apk`) are published on the **[Releases page](https://github.com/mathesh-gdev/bifrost/releases/latest)**.

---

## Repository Structure

```text
bifrost/
├── android/                  # Kotlin + Jetpack Compose Android app & Dynamic Island service
├── assets/
│   ├── brand/                # Application logo source artwork
│   └── fonts/                # Bundled SIL OFL typography assets
├── core/
│   ├── bifrost-adb/       # ADB transport & wireless debugging helpers
│   ├── bifrost-core/      # Core peer node, state, clipboard, media & mirror engine
│   ├── bifrost-ffi/       # UniFFI bindings exposed to Android
│   └── bifrost-protocol/  # Wire framing and message schemas
├── desktop/
│   ├── public/               # Static icons and bundled desktop fonts
│   ├── src/                  # React + TypeScript + Tailwind Dynamic Island UI
│   └── src-tauri/            # Tauri 2 Rust backend, Win32 & Windows API bridges
├── docs/                     # Design tokens and architecture documentation
├── LICENSES/                 # Full text of component licenses
├── third_party/              # Patched workspace dependencies
├── Cargo.toml                # Root Rust workspace manifest
├── CHANGELOG.md              # Release notes
├── LICENSE                   # Multi-component license summary
└── THIRD_PARTY_LICENSES.md   # Upstream attribution and license breakdown
```

---

## Prerequisites

- **Rust**: Edition 2024 toolchain (`cargo`, `rustup`), plus Android targets for mobile builds:
  ```sh
  rustup target add aarch64-linux-android x86_64-linux-android
  cargo install cargo-ndk
  ```
- **Desktop**: Node.js + npm (Windows 10/11 for Tauri desktop APIs).
- **Android**: Android SDK (`compileSdk 37`, `minSdk 26`, `ndkVersion 30.0.16248370`) and JDK 17+.

---

## Building & Development

### Rust Workspace

```sh
cargo check --workspace --exclude bifrost-ffi
```

### Desktop (`desktop/`)

```sh
cd desktop
npm install
npm run build        # TypeScript check + Vite production bundle
npm run tauri dev    # Run Tauri desktop overlay in development mode
npm run tauri build  # Build Windows desktop bundle
```

### Android (`android/`)

```sh
cd android
.\gradlew.bat :app:assembleDebug
```

---

## Licensing

Bifrost combines and adapts components from **Bifrost** and **BIFROST** under their respective open-source licenses:

- `core/` — **MPL-2.0** ([LICENSES/MPL-2.0.txt](LICENSES/MPL-2.0.txt))
- `android/` — **GPL-3.0-or-later** ([LICENSES/GPL-3.0-or-later.txt](LICENSES/GPL-3.0-or-later.txt)) with [LICENSES/APP-STORE-EXCEPTION.md](LICENSES/APP-STORE-EXCEPTION.md)
- `desktop/` — **MIT** ([desktop/LICENSE](desktop/LICENSE))

See [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) for full notices and upstream attributions.
