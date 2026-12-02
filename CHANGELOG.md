# Changelog

All notable changes to Bifrost.

## 1.0.0

### Added
- **Always-Visible Desktop Call HUD**: Incoming and outgoing phone calls now always surface on Windows (even over fullscreen apps or when the island is tucked or expanded), displaying caller name, phone number, live call duration, Accept/Silence/Decline actions, Quick SMS reply, and active call controls (End Call, PC Audio, Mute, Speaker, and Hold).
- **Gaming OSD in Quick Settings**: Added the Gaming OSD Mode toggle and quick metric switches (FPS, Frametime, GPU, CPU, Temps, RAM) directly inside the island's Settings tab.
- **Banking-Safe Android Companion Flavor**: Added a `bankingSafe` Android release build (`Bifrost-android.apk`) that removes Accessibility Service, overlay, and self-install permissions flagged by Indian UPI apps (GPay, PhonePe, Paytm), alongside a `full` build (`Bifrost-full-android.apk`) and pre-seeded UPI package defaults in Banking Pause.
- **Microsoft Store Packaging Support**: Added MSIX packaging (`YoZiInteractive.BifrostIsland`) and automatic Store-package updater suppression via `GetCurrentPackageFullName`.

### Changed
- **Solid Logo-Purple Design**: Stripped all neon glows, gradients, and cyan accents across the desktop UI in favor of flat solid surfaces and the solid Bifrost logo purple (`#7C5CBF`) accent.

### Fixed
- **Desktop Call Visibility (`call.show`)**: Added missing `call.show` and `contacts.show` capabilities to the Windows node configuration so Android reliably streams incoming and outgoing call states to the desktop island.

## 0.1.8

### Added
- **Gaming OSD Mode**: Fully transparent, click-through HUD overlay driven by a custom ETW (Event Tracing for Windows) session on DXGI/D3D9 Present events. Shows live FPS, Frametime, GPU Usage & Temperature (NVML for NVIDIA, PDH fallback for AMD/Intel), CPU Usage & Temperature (sysinfo thermal zones), and RAM Usage. Zero dependency on MSI Afterburner or RivaTuner — built directly into Bifrost using our own telemetry engine sharing the same architecture.
- **Phone Calls Module**: Dedicated tab in the pill with a real 3×4 numbered dialer, paginated contact list with search, call history with swipe-to-dismiss, live active-call banner, and Ctrl+Shift+A / Ctrl+Shift+X global hotkeys for Answer / Decline. Call audio on PC, dial from PC, answer, reject, and end calls all supported.
- **Split-Pill Notification**: When both a media session and notification arrive simultaneously, the pill splits into two capsules — one for media controls and one for the notification — displayed side-by-side.
- **Privacy Indicator Dots**: Green dot for active camera, orange dot for active microphone shown in the pill's right indicator slot, queried live from Windows CapabilityAccessManager.
- **Real Album Art**: SMTC thumbnail bytes read directly from Windows stream, cached by track, and rendered as a `data:image/...;base64` URL in the media player UI.
- **Synced Lyrics**: LRC lyrics fetched from LRCLIB API (`lrclib.net`) with 3-second timeout, parsed line-by-line, and scroll-synced to the current playback position.
- **Web Player Detection**: Media scanner identifies Spotify Web, YouTube Music, SoundCloud, Apple Music, and browser-hosted audio sources via SMTC `SourceAppUserModelId` heuristics.
- **App Dock Context Menu**: Right-clicking a recent-app icon now shows "Close Window" (PostMessage WM_CLOSE) and "Pin to Bifrost" / "Unpin" actions, persisted in layout settings.
- **Ctrl+Hover Click-Through**: Holding Ctrl while hovering the pill activates transparent click-through mode for 2.2 seconds so the input can reach apps behind the island.
- **Fullscreen Settings Window**: "More Options" button in the Settings tab opens a dedicated full-screen settings window with six sections — Appearance, Layout, Gaming OSD, Media, Continuity, and System.
- **Continuity Controls in Link Tab**: PC-to-Phone Mirror, App Window Mirror, Phone as Speaker, Phone as Webcam, Phone as Microphone, and Document Scanner controls added to the Link tab.
- **Swipe-to-Dismiss Notifications**: Notification toasts and cards support horizontal swipe-to-dismiss. Dragging on the pill body moves it; dragging a notification card dismisses only the card.
- **Share Sheet Integration (Android)**: Bifrost appears in Android's standard share sheet; tapping it shows a confirmation dialog "Send to `<PC Name>`?" before dispatching the content.
- **Accent Color Persistence**: Appearance settings are now saved via a dedicated `update_appearance_settings` Tauri command that atomically merges only the appearance fields, preventing accent color resets on update.

### Fixed
- **Lock-Screen Mirror Freeze**: `MirrorConsentActivity` now calls `setShowWhenLocked` / `setTurnScreenOn` and `FLAG_KEEP_SCREEN_ON`; `StreamPower` guards `setScreenOff` with a `KeyguardManager.isKeyguardLocked()` check; `MirrorService` defers power operations and resets display state unconditionally on stop.

## 0.1.7

### Added
- **Auto-Updater Everywhere**: Desktop Tauri v2 updater (`tauri-plugin-updater` + `tauri-plugin-process`) checks `latest.json` on startup, shows an update prompt asking permission to Update & Restart, and adds a Software Updates section in Quick Settings; Android `AppUpdater` prefers `Bifrost-<version>-android.apk` with `Bifrost-android.apk` fallback and SHA-256 verification.
- **Personalized Startup Greeting & Name Setting**: Dynamic Island greets you by name on startup (`"Hey, <Name>"`), editable in Quick Settings with OS username fallback.
- **Global Show/Hide Shortcut (`Alt+B`) & Smooth Animations**: Configurable show/hide hotkey (`Alt+B`, `Ctrl+Shift+Space`, `Alt+Space`, or `Off`) with smooth spring slide/scale hide-and-reveal animations and click-through when hidden.
- **Expanded System Tray Controls**: Added Show/Hide Island, Tuck for 5s, Recenter Island, Open Settings, and Check for Updates directly in the tray menu.
- **Settings Recenter & Clear ON/OFF Toggles**: One-click Recenter icon snaps the island back to top-center; replaced dim buttons in Appearance and Quick Settings with clear cyan ON/OFF toggle switches; locked the Settings tab so it can never be accidentally hidden.
- **Installed Media Player Scanner**: Music tab can scan and quick-launch installed Windows media players (VLC, Spotify, foobar2000, AIMP, MusicBee, PotPlayer, Windows Media Player).
- **Phone Mirror Keyboard Input & Per-Device Reconnect**: Laptop keyboard typing, navigation keys, copy/cut/paste, and a Stop Mirror bar button in `MirrorViewer`; per-device Reconnect button inside Phone Link cards; 1-click "Send to [Phone]" banner on drag-and-drop onto the island.
- **Android Unrestricted Battery Banner**: Home screen prompts in one tap to allow unrestricted background execution so Android doesn't kill screen mirroring or phone sync.
- **Release CI Signing & Direct Website Downloads**: Publishes signed `latest.json` + `.sig` updater manifests (`TAURI_SIGNING_PRIVATE_KEY`), optional Windows Authenticode signing hook (`WINDOWS_CERT_PFX`), and unversioned `Bifrost-setup.exe`, `Bifrost-installer.msi`, and `Bifrost-android.apk` download assets.

### Fixed
- **Recent Apps Dock Inside the Notch**: Hovering over the island/notch now expands the container itself and renders the 5 recent app icons neatly inside the border directly under the time instead of floating outside.
- **Notification Reply Wipe**: Fixed Spacebar/keystrokes inside the phone notification reply input bubbling up to dismiss the toast; reply toasts now stay open until sent or manually closed.
- **Screen Mirroring Stability & Button Sync**: Increased core mirror lag tolerance (`MAX_LAG` 250ms -> 600ms), stream write timeout (5s -> 12s), and session heartbeat tolerance (`5s` + `3s` retry); added `VideoDecoder` keyframe recovery, closed `"mirror"` window on stop, added 30s unaccepted-prompt timeout, and synchronized mirror toggle OFF state cleanly.
- **Timer + Media Coexistence**: Collapsed pill smoothly displays both the active media waveform and timer countdown together.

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
