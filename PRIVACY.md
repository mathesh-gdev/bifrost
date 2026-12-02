# Privacy Policy for Bifrost Island

**Effective Date:** December 2, 2026  
**Publisher:** YoZi Interactive  
**App Name:** Bifrost Island (Windows) and Bifrost Companion (Android)  
**Source & Support:** https://github.com/mathesh-gdev/bifrost  
**Contact:** [mathesh.gdev@outlook.com](mailto:mathesh.gdev@outlook.com)

## 1. Overview
Bifrost Island is a local-first Windows desktop HUD and Android Phone Link companion developed by YoZi Interactive. We do not operate cloud user accounts, analytics servers, behavioral tracking, or advertising SDKs.

## 2. Information Processed Locally on Your Device
To provide desktop overlay and companion features, Bifrost processes the following data locally on your devices:
- **System & Media State:** Currently playing media title, artist, album art, timeline/playback controls, system and per-app volume levels, display brightness, battery status, and system resource counters (CPU/RAM/network) shown in the HUD.
- **Notifications, Calls, Messages & Contacts (Phone Link):** When you pair your Android phone, notifications, active/recent call details, contacts list, and quick-reply SMS commands are transmitted between your phone and PC so you can view alerts and reply from your desktop.
- **Clipboard & Files:** Clipboard text/images and files added to the Share Shelf are processed locally and encrypted at rest on disk when saved in local history. Sensitive on-device classifications filter OTPs and password manager copies out of clipboard sync.
- **App Preferences:** Accent color, appearance, layout, and toggle settings saved locally in your application data directory.

## 3. Peer-to-Peer Phone Link Connections
- Connections between your Windows PC and Android phone use end-to-end encrypted peer-to-peer QUIC (`iroh`) transport over your local Wi-Fi network or USB (ADB), verified via QR code and a 6-digit Short Authentication String.
- Your pairing keys never leave your devices except during the peer-to-peer handshake with the device you explicitly pair with.
- If direct local network traversal is blocked by a router or firewall, encrypted handshake/relay packets may pass through standard `iroh` relay infrastructure strictly to establish the encrypted tunnel; relay servers cannot decrypt your synced data.

## 4. Optional Network Requests
- **Song Lyrics Lookup (User-Triggered):** Only when you click the **Lyrics** button inside the Media panel does Bifrost query the public LRCLIB API (`https://lrclib.net/api/get`) with the current track title, artist name, and track duration. No personal identifiers or account information are transmitted.
- **Updates (Microsoft Store vs. Standalone):** Microsoft Store installations receive updates exclusively through the Microsoft Store (GitHub updater checks are disabled in packaged Store builds). Standalone GitHub builds check `https://github.com/mathesh-gdev/bifrost/releases/latest/download/latest.json` for new releases.

## 5. Data Sharing & Third Parties
YoZi Interactive does not sell, rent, trade, or share your personal data, notifications, files, clipboard history, or usage analytics with third parties, data brokers, or advertisers.

## 6. Data Retention & Deletion
Settings, pairing keys, logs, and local caches remain on your device until you clear history in the app, unpair a device, or uninstall Bifrost Island.

## 7. Children's Privacy
Bifrost Island does not knowingly collect personal information from children under 13 (or the applicable age of digital consent in your jurisdiction).

## 8. Changes to This Policy
Material updates to this Privacy Policy will be published on this page with an updated effective date.

## 9. Contact Us
If you have questions or privacy requests, contact YoZi Interactive at [mathesh.gdev@outlook.com](mailto:mathesh.gdev@outlook.com) or open an issue at https://github.com/mathesh-gdev/bifrost/issues.
