# MASTER_PROMPT.md — Project BIFROST

## 1. Mission & Identity
You are building **Bifrost**, a local-first, zero-account, bidirectional **Windows ↔ Android Dynamic Island & Phone Link** ecosystem inside `C:\Projects\Bifrost`.

**Core Thesis:** Merge the local-first Rust networking engine of **NectarLink** (`thtbee/nectarlink`) directly into the lightweight Tauri 2 Dynamic Island shell of **PILLAR** (`warpirate/pillar-dynamic-island-for-windows`), while porting the utility UX patterns of **NabyScape** (Smart Clipboard History, File Shelf, Queued Notification Center) and adding a matching **Android Dynamic Island** overlay.

**Strict Non-Negotiables:**
- **Zero Cloud / Zero Microsoft Account:** 100% local LAN (Wi-Fi) or USB via `iroh` / QUIC + TLS 1.3.
- **No Qt 6:** Drop NectarLink's Qt desktop app completely. Desktop UI is **Tauri 2 + React + TypeScript + Tailwind CSS + Motion**.
- **No File Transfer / Storage Mounting:** Hard-strip file transfer, photo gallery sync, and remote storage browsing from both the Rust protocol and Android app.
- **Keep Only:** Screen Mirroring (60fps Wireless Debugging), Calls (with PC media auto-pause), Bidirectional Notifications (Phone ↔ PC), Bidirectional Clipboard (PC Island ↔ Phone Island), and Desktop-only File Shelf + Share-to-App Dropzone (e.g., WhatsApp Desktop).
- **UI & Branding:** Flat dark-themed UI (`#09090B` / `#121216` surfaces, crisp white/silver text, electric cyan or amber-violet accents — **strictly NO green** in any brand/UI accent). Display typography: `Bruno Ace SC` or `Azonix` for headers/brand marks, clean sans-serif for body/notifications.
- **Performance:** Target ultra-low idle RAM and CPU. Must auto-hide in fullscreen Windows apps/games.

---

## 2. Target Monorepo Architecture

```text
C:\Projects\Bifrost\
├── Cargo.toml                 # Root Rust workspace (links core/ + desktop/src-tauri/)
├── core/                      # Forked nectarlink-core + nectarlink-protocol (stripped & extended)
│   ├── nectarlink-protocol/   # Capability matrix & message schemas (file/storage removed; desktop.notify added)
│   └── nectarlink-core/       # QUIC LAN/USB transport, pairing, clipboard vault, mirror & call engines
├── desktop/                   # Forked PILLAR (Tauri 2 + React + TS + Tailwind + Motion)
│   ├── src-tauri/             # Rust backend importing ../core + Win32 Clipboard, GSMTC, Share Sheet
│   └── src/                   # Bifrost Desktop Island UI (Pill, Notification Center, Clipboard, File Shelf, Mirror)
├── android/                   # Forked NectarLink Android (Kotlin + Jetpack Compose)
│   └── app/                   # Storage stripped + Bifrost Mobile Island overlay service
└── _upstream/                 # Temporary reference clones (delete or gitignore after extraction)
3. Execution Phases
Phase 0: Workspace Bootstrap & Upstream Cloning
Execute in C:\Projects\Bifrost:

Initialize a clean Git repo at C:\Projects\Bifrost and create _upstream/.

Clone upstream repositories into _upstream/:

git clone https://github.com/thtbee/nectarlink.git _upstream/nectarlink

git clone https://github.com/warpirate/pillar-dynamic-island-for-windows.git _upstream/pillar

Inspect _upstream/nectarlink/Cargo.toml and _upstream/pillar/src-tauri/Cargo.toml to align Rust editions, Tokio versions, and dependency trees before copying.

Extract modules into the monorepo:

Copy _upstream/nectarlink/core/* → core/

Copy _upstream/pillar/* → desktop/ (excluding its .git folder)

Copy _upstream/nectarlink/android/* → android/

Create a root Cargo.toml workspace that cleanly resolves core/* and desktop/src-tauri.

Phase 1: Strip & Extend the Rust Core (core/)
Hard-Strip Unwanted Capabilities:

In core/nectarlink-protocol, remove/disable files.transfer, photos.sync, and storage.browse message variants and capability flags.

In core/nectarlink-core, remove corresponding transfer/storage handlers so neither peer ever advertises or accepts file/storage sync.

Add Bidirectional Desktop → Phone Notifications:

Extend nectarlink-protocol with a DesktopNotificationEvent payload (app_name, title, body, timestamp, priority, dismiss_id).

Add a notifications.desktop_push capability flag so the Windows app can stream selected Windows Toast notifications to the Android Island.

Verify Core Build:

Run cargo check --workspace --exclude bifrost-desktop (or check core/ crates directly) until zero errors.

Phase 2: Build the Desktop Island (desktop/)
Clean PILLAR Base:

Rebrand identifiers, window titles, and tray icons to Bifrost.

Strip out any bundled cloud/AI modules (e.g., Groq/Prism) to keep the binary lean and 100% offline.

Apply the Bifrost dark palette (no green accents) and typography.

Wire nectarlink-core into desktop/src-tauri/:

Add nectarlink-core and nectarlink-protocol as path dependencies in desktop/src-tauri/Cargo.toml.

Expose Tauri commands & events for:

Local QR / 6-digit pairing status & device connection.

Incoming Android notifications & call events (Answer / Decline / Quick-SMS).

Launching the 60fps Wireless Debugging screen mirror window.

Pushing Windows notifications → Android (DesktopNotificationEvent).

Port NabyScape Utility Features & Custom Dropzone (Rust + React):

Queued Notification Banner + Center: Incoming notifications (both Windows & Android, badged by source) expand the pill for 4–8s, pause on hover, queue cleanly, and show a subtle unread indicator line.

Bidirectional Smart Clipboard: Hook Windows AddClipboardFormatListener in Rust. Store recent text/image history locally in a drawer, and push new text clips immediately through nectarlink-core to the Android Island (with a pause/privacy toggle).

Call Automation: Hook Windows GSMTC (Windows.Media.Control) to auto-pause PC media on incoming phone calls and resume on hangup. Register global hotkeys (Ctrl+Shift+A answer, Ctrl+Shift+X decline).

File Shelf + Direct App Share Dropzone: Handle tauri://drag-drop on the pill. Hovering a file expands two zones:

Shelf: Holds file references (path + thumbnail, no file duplication) for later drag-out.

Share Targets: Triggers Windows Native Share Sheet (IDataTransferManagerInterop — exposes WhatsApp Desktop, Telegram, etc.) plus pinned custom .exe / URI protocol targets (whatsapp://send?text=...).

Verify Desktop Build:

Run npm install in desktop/ and cargo tauri dev (or cargo check in desktop/src-tauri) to verify compilation.

Phase 3: Android Companion & Mobile Island (android/)
Strip Storage/Files:

Remove storage and photos packages/UI tabs from the forked NectarLink Android app. Keep pairing, NotificationListenerService, calls, mirror server, and clipboard sync.

Build the Bifrost Mobile Island Overlay:

Implement a lightweight foreground overlay service (TYPE_APPLICATION_OVERLAY / Jetpack Compose pill positioned at the top cutout/notch).

Trigger 1 — PC Clipboard Sync: When ConnectionService receives a clipboard payload from Windows, expand the Mobile Island with a 1-line preview and a Tap to Copy button (which writes to ClipboardManager and collapses).

Trigger 2 — PC Notifications: When DesktopNotificationEvent arrives from Windows, expand the Mobile Island with the Windows app name, title, and body, auto-collapsing after 5 seconds.

Verify Android Build:

Run ./gradlew assembleDebug (or verify Gradle sync & Kotlin compilation if Android SDK is present; if SDK/NDK is missing, document exact missing env vars and keep code compile-ready).

4. Operating Rules for Antigravity
Work Incrementally: Complete and verify Phase 0 → Phase 1 → Phase 2 → Phase 3 in order. Do not jump ahead while Rust compilation is broken.

No Stubbing Core Logic: Write real WinRT/Win32 bindings (windows crate) for clipboard, GSMTC media pause, and share sheet interop.

Preserve Licenses: Keep original MIT / MPL-2.0 / GPL-3.0 notices from PILLAR and NectarLink in a root THIRD_PARTY_LICENSES.md.

Report Progress: After each phase, output a concise checklist of what was built, verified commands run, and any environment prerequisites needed (e.g., MSVC Build Tools, WebView2, Android NDK).

Start now with Phase 0: inspect C:\Projects\Bifrost, clone the upstream repos into _upstream/, and map out the exact Cargo dependency alignment.