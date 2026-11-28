# Changelog

All notable changes to Bifrost.

## 0.1.6

### Added
- Recent 5 desktop apps quick-switch icon dock when hovering over the idle island pill (with native app icon extraction and one-click window focus/launch).
- Movable top-edge island positioning: horizontal left-click-hold drag along the top edge, Left / Center / Right anchor presets, multi-monitor display picker, and 5-second click-through Quick Tuck (`Tuck 5s` or right-click idle pill / chevron).
- 12-hour / 24-hour clock format selector in Desktop Quick Settings.
- Copyable QR pairing URI fallback and pending/error feedback in Desktop Phone Link.
- Target device selector and error notifications in Desktop Clipboard Vault.
- GitHub Actions release workflow (`.github/workflows/release.yml`) for Windows installers and Android release APKs.

### Fixed
- Timer progress border now hugs the outer pill/notch border cleanly in idle, hover, and expanded states (replacing the overlapping inner progress circle in the Timer tab).
- Automatically stop Android screen mirroring and clear `mirror_peer` when the Desktop Mirror window closes or startup fails; sync peer target when switching devices.
- Surface `pairing.error` cleanly in Desktop Phone Link, pause notification toast auto-dismiss while typing a reply, prevent collapsed-pill active call clipping, and stop hover-leave collapse when unsaved drafts exist.
- Prevent sensitive clipboard values and internal `content://` URIs from appearing in Android clipboard notifications, ensure notification channels exist before posting, and isolate desktop notification keys.
- Updated repository/update/issue URLs across Core and Android to `mathesh-gdev/bifrost`, cleaned Rust & Kotlin compiler warnings, and removed orphaned photo/storage unit tests so `:app:testDebugUnitTest` passes.

## 0.1.5

### New
- **Bifrost Core Engine.** Local-first Windows and Android Dynamic Island and companion bridge over QUIC LAN/USB.
