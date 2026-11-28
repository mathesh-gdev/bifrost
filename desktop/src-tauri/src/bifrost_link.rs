//! Bifrost Link engine: manages `bifrost_core::Node`, QR/SAS pairing,
//! paired phone devices, incoming phone notifications & calls, Windows toast
//! forwarding (`desktop.notify`), and 60fps screen mirroring stream hosting.

use std::collections::{HashMap, HashSet, VecDeque};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};

use base64::Engine;
use bifrost_core::{
    ButtonAction, CallCommand, ConnectionPath, DECK_ACTIONS, DeckState, DesktopNotificationEvent,
    DeviceId, DeviceInfo, DeviceKind, Direction, DiscoveredDevice, FileSource, INPUT_INJECT,
    KeyMod, LinkState, MIRROR_VIEW, MirrorConfig, MirrorInput, MirrorSink, MirrorStart,
    MouseButton, Node, NodeConfig, NodeEvent, Notification, OutgoingFile, PC_AUDIO, PC_HIBERNATE,
    PC_RESTART, PC_SHUTDOWN, PairedDevice, PairingEvent, PairingFailure, Platform, PowerAction,
    PowerLevel, RemoteInput, SlideAction, TouchAction, Transfer, TransferState, remote_keys,
};
use qrcode::{QrCode, render::svg};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PeerSummary {
    pub id: String,
    pub name: String,
    pub model: Option<String>,
    pub os: String,
    pub os_ver: String,
    pub online: bool,
    pub link_status: String,
    pub path: Option<String>,
    pub rtt_ms: Option<u32>,
    pub battery_percent: Option<u8>,
    pub battery_charging: Option<bool>,
    pub remote_input_allowed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MirrorConfigDto {
    pub codec: String,
    pub width: u32,
    pub height: u32,
    pub session: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MirrorFrameDto {
    pub keyframe: bool,
    pub time_us: u64,
    pub data: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MirrorStateResponse {
    pub config: Option<MirrorConfigDto>,
    pub last_keyframe: Option<MirrorFrameDto>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredSummary {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneNotificationActionDto {
    pub id: String,
    pub title: String,
    pub reply: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneNotificationDto {
    pub key: String,
    pub device_id: String,
    pub app: String,
    pub app_name: String,
    pub title: String,
    pub text: String,
    pub when: i64,
    pub ongoing: bool,
    pub actions: Vec<PhoneNotificationActionDto>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveCallDto {
    pub device_id: String,
    pub id: String,
    pub state: String,
    pub incoming: bool,
    pub number: Option<String>,
    pub name: Option<String>,
    pub since: Option<i64>,
    pub media_auto_paused: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingUiState {
    pub active: bool,
    pub uri: Option<String>,
    pub qr_svg: Option<String>,
    pub sas_code: Option<String>,
    pub sas_peer: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BifrostSnapshot {
    pub local_device_id: String,
    pub local_name: String,
    pub peers: Vec<PeerSummary>,
    pub discovered: Vec<DiscoveredSummary>,
    pub pairing: PairingUiState,
    pub active_call: Option<ActiveCallDto>,
    pub phone_notifications: Vec<PhoneNotificationDto>,
    pub mirroring: bool,
    pub mirror_peer: Option<String>,
    pub startup_error: Option<String>,
}

#[derive(Default)]
struct InnerState {
    node: Option<Arc<Node>>,
    startup_error: Option<String>,
    batteries: HashMap<DeviceId, (u8, bool)>,
    discovered: HashMap<DeviceId, DiscoveredDevice>,
    phone_notifications: HashMap<(DeviceId, String), Notification>,
    active_call: Option<ActiveCallDto>,
    pairing: Option<PairingUiState>,
    mirror_peer: Option<DeviceId>,
    mirror_config: Option<MirrorConfigDto>,
    mirror_last_keyframe: Option<MirrorFrameDto>,
}

#[derive(Clone)]
pub struct BifrostState {
    inner: Arc<Mutex<InnerState>>,
}

impl Default for BifrostState {
    fn default() -> Self {
        Self {
            inner: Arc::new(Mutex::new(InnerState::default())),
        }
    }
}

impl BifrostState {
    pub fn node(&self) -> Option<Arc<Node>> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner()).node.clone()
    }

    pub fn node_or_err(&self) -> Result<Arc<Node>, String> {
        let locked = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(node) = locked.node.as_ref() {
            return Ok(Arc::clone(node));
        }
        if let Some(err) = locked.startup_error.as_ref() {
            return Err(format!("Bifrost link failed to start: {err}"));
        }
        Err("Bifrost link not started".to_string())
    }

    pub fn active_call_target(&self) -> Option<(DeviceId, String)> {
        let locked = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let call = locked.active_call.as_ref()?;
        let peer = call.device_id.parse::<DeviceId>().ok()?;
        Some((peer, call.id.clone()))
    }

    pub fn snapshot(&self) -> BifrostSnapshot {
        let locked = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let local_name = hostname_string();
        let local_device_id = locked
            .node
            .as_ref()
            .map(|n| n.device_id().to_string())
            .unwrap_or_default();

        let peers = locked
            .node
            .as_ref()
            .and_then(|n| n.paired_devices().ok())
            .unwrap_or_default()
            .into_iter()
            .map(|p| {
                let remote_input_allowed = locked
                    .node
                    .as_ref()
                    .and_then(|n| n.device_toggles(p.id).ok())
                    .map(|toggles| toggles.into_iter().any(|(name, on)| name == "remote_input" && on))
                    .unwrap_or(false);
                peer_to_summary(&p, locked.batteries.get(&p.id).copied(), remote_input_allowed)
            })
            .collect();

        let discovered = locked
            .discovered
            .values()
            .map(|d| DiscoveredSummary {
                id: d.id.to_string(),
                name: d.name.clone().unwrap_or_else(|| "Nearby Phone".into()),
            })
            .collect();

        let mut phone_notifications: Vec<PhoneNotificationDto> = locked
            .phone_notifications
            .iter()
            .map(|((dev, _), n)| PhoneNotificationDto {
                key: n.key.clone(),
                device_id: dev.to_string(),
                app: n.app.clone(),
                app_name: n.app_name.clone(),
                title: n.title.clone().unwrap_or_default(),
                text: n.text.clone().unwrap_or_default(),
                when: n.when,
                ongoing: n.ongoing,
                actions: n
                    .actions
                    .iter()
                    .map(|a| PhoneNotificationActionDto {
                        id: a.id.clone(),
                        title: a.title.clone(),
                        reply: a.reply,
                    })
                    .collect(),
            })
            .collect();
        phone_notifications.sort_by(|a, b| b.when.cmp(&a.when));

        BifrostSnapshot {
            local_device_id,
            local_name,
            peers,
            discovered,
            pairing: locked.pairing.clone().unwrap_or(PairingUiState {
                active: false,
                uri: None,
                qr_svg: None,
                sas_code: None,
                sas_peer: None,
                error: None,
            }),
            active_call: locked.active_call.clone(),
            phone_notifications,
            mirroring: locked.mirror_peer.is_some(),
            mirror_peer: locked.mirror_peer.map(|d| d.to_string()),
            startup_error: locked.startup_error.clone(),
        }
    }
}

fn peer_to_summary(
    p: &PairedDevice,
    battery: Option<(u8, bool)>,
    remote_input_allowed: bool,
) -> PeerSummary {
    let (online, link_status, path, rtt_ms) = match p.link {
        LinkState::Online { path, rtt_ms } => (
            true,
            "online".to_string(),
            Some(
                match path {
                    ConnectionPath::Lan => "LAN",
                    ConnectionPath::Usb => "USB",
                    ConnectionPath::Relay => "Relay",
                    ConnectionPath::Bluetooth => "Bluetooth",
                }
                .to_string(),
            ),
            Some(rtt_ms),
        ),
        LinkState::Connecting => (false, "connecting".to_string(), None, None),
        LinkState::Offline { .. } => (false, "offline".to_string(), None, None),
    };
    PeerSummary {
        id: p.id.to_string(),
        name: p.info.name.clone(),
        model: p.info.model.clone(),
        os: p.info.os.clone(),
        os_ver: p.info.os_ver.clone(),
        online,
        link_status,
        path,
        rtt_ms,
        battery_percent: battery.map(|b| b.0),
        battery_charging: battery.map(|b| b.1),
        remote_input_allowed,
    }
}

fn hostname_string() -> String {
    std::env::var("COMPUTERNAME")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "Windows-PC".into())
}

fn bifrost_data_dir() -> PathBuf {
    let dir = dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("Bifrost")
        .join("link");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

struct TauriMirrorSink {
    app: AppHandle,
    peer: DeviceId,
    state: BifrostState,
}

impl MirrorSink for TauriMirrorSink {
    fn config(&self, config: MirrorConfig) {
        let dto = MirrorConfigDto {
            codec: config.codec,
            width: config.width,
            height: config.height,
            session: config.session,
        };
        {
            let mut locked = self.state.inner.lock().unwrap_or_else(|e| e.into_inner());
            locked.mirror_config = Some(dto.clone());
            locked.mirror_last_keyframe = None;
        }
        let _ = self.app.emit_to("mirror", "mirror-config", &dto);
    }

    fn packet(&self, keyframe: bool, time_us: u64, data: Vec<u8>) {
        let b64 = base64::engine::general_purpose::STANDARD.encode(&data);
        let dto = MirrorFrameDto {
            keyframe,
            time_us,
            data: b64,
        };
        if keyframe {
            self.state
                .inner
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .mirror_last_keyframe = Some(dto.clone());
        }
        let _ = self.app.emit_to("mirror", "mirror-frame", &dto);
    }

    fn ended(&self) {
        {
            let mut locked = self.state.inner.lock().unwrap_or_else(|e| e.into_inner());
            if locked.mirror_peer == Some(self.peer) {
                locked.mirror_peer = None;
                locked.mirror_config = None;
                locked.mirror_last_keyframe = None;
            }
        }
        let _ = self.app.emit_to("mirror", "mirror-ended", ());
        let _ = self.app.emit("bifrost-state", self.state.snapshot());
    }
}

struct BifrostPlatform {
    app: AppHandle,
    state: BifrostState,
}

impl Platform for BifrostPlatform {
    fn set_clipboard(&self, text: &str) -> Result<(), String> {
        crate::win_clipboard::write_text_from_phone(text)
    }

    fn set_clipboard_image(&self, mime: &str, bytes: &[u8]) -> Result<(), String> {
        crate::win_clipboard::write_image_from_phone(mime, bytes)
    }

    fn open_link(&self, _from: &DeviceId, url: &str) -> Result<(), String> {
        #[cfg(target_os = "windows")]
        {
            use windows::Win32::UI::Shell::ShellExecuteW;
            use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
            use windows::core::HSTRING;

            unsafe {
                ShellExecuteW(
                    None,
                    &HSTRING::from("open"),
                    &HSTRING::from(url),
                    None,
                    None,
                    SW_SHOWNORMAL,
                );
            }
            return Ok(());
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = url;
            Err("Opening links is only supported on Windows".into())
        }
    }

    fn power(&self, action: PowerAction) -> Result<(), String> {
        #[cfg(target_os = "windows")]
        {
            let mut cmd = match action {
                PowerAction::Lock => {
                    let mut c = std::process::Command::new("rundll32.exe");
                    c.arg("user32.dll,LockWorkStation");
                    c
                }
                PowerAction::Sleep => {
                    let mut c = std::process::Command::new("rundll32.exe");
                    c.arg("powrprof.dll,SetSuspendState").arg("0,1,0");
                    c
                }
                PowerAction::Hibernate => {
                    let mut c = std::process::Command::new("shutdown.exe");
                    c.arg("/h");
                    c
                }
                PowerAction::Shutdown => {
                    let mut c = std::process::Command::new("shutdown.exe");
                    c.args(["/s", "/t", "0"]);
                    c
                }
                PowerAction::Restart => {
                    let mut c = std::process::Command::new("shutdown.exe");
                    c.args(["/r", "/t", "0"]);
                    c
                }
            };
            cmd.spawn().map_err(|e| format!("Power command failed: {e}"))?;
            return Ok(());
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = action;
            Err("Power actions are only supported on Windows".into())
        }
    }

    fn set_pc_audio(
        &self,
        _from: &DeviceId,
        volume: Option<u8>,
        muted: Option<bool>,
    ) -> Result<(), String> {
        if let Some(v) = volume {
            crate::set_system_volume_sync(u32::from(v.min(100)))?;
        }
        if let Some(m) = muted {
            crate::set_system_mute(m)?;
        }
        sync_deck_audio_state(&self.state);
        Ok(())
    }

    fn remote_input(&self, _peer: &DeviceId, input: RemoteInput) -> Result<(), String> {
        #[cfg(target_os = "windows")]
        {
            return inject_windows_remote_input(input);
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = input;
            Err("Remote input is only supported on Windows".into())
        }
    }

    fn deck_press(&self, _from: &DeviceId, tile: &str) -> Result<(), String> {
        match tile {
            "play_pause" => crate::media_play_pause_sync(),
            "next_track" => crate::media_next_sync(),
            "prev_track" => crate::media_previous_sync(),
            "vol_up" => {
                let cur = crate::get_system_volume_sync()?;
                crate::set_system_volume_sync((cur.level + 5).min(100))?;
                sync_deck_audio_state(&self.state);
                Ok(())
            }
            "vol_down" => {
                let cur = crate::get_system_volume_sync()?;
                crate::set_system_volume_sync(cur.level.saturating_sub(5))?;
                sync_deck_audio_state(&self.state);
                Ok(())
            }
            "vol_mute" => {
                let _ = crate::toggle_mute_sync()?;
                sync_deck_audio_state(&self.state);
                Ok(())
            }
            "lock_pc" => self.power(PowerAction::Lock),
            "show_desktop" => {
                #[cfg(target_os = "windows")]
                {
                    inject_windows_key_combo(&[KeyMod::Win], "d")
                }
                #[cfg(not(target_os = "windows"))]
                Err("Only supported on Windows".into())
            }
            "switch_window" => {
                #[cfg(target_os = "windows")]
                {
                    inject_windows_key_combo(&[KeyMod::Alt], remote_keys::TAB)
                }
                #[cfg(not(target_os = "windows"))]
                Err("Only supported on Windows".into())
            }
            "screenshot" => {
                #[cfg(target_os = "windows")]
                {
                    inject_windows_key_combo(&[KeyMod::Win, KeyMod::Shift], "s")
                }
                #[cfg(not(target_os = "windows"))]
                Err("Only supported on Windows".into())
            }
            _ => Err(format!("Unsupported deck action: {tile}")),
        }
    }

    fn mirror_sink(&self, peer: &DeviceId, _session: u32) -> Option<Arc<dyn MirrorSink>> {
        open_or_focus_mirror_window(&self.app, *peer);
        Some(Arc::new(TauriMirrorSink {
            app: self.app.clone(),
            peer: *peer,
            state: self.state.clone(),
        }))
    }
}

fn stop_mirror_on_window_close(app: &AppHandle) {
    let state = app.state::<BifrostState>().inner().clone();
    let (node, peer) = {
        let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        let peer = locked.mirror_peer.take();
        locked.mirror_config = None;
        locked.mirror_last_keyframe = None;
        (locked.node.clone(), peer)
    };
    if peer.is_some() {
        let _ = app.emit("bifrost-state", state.snapshot());
    }
    if let (Some(node), Some(peer)) = (node, peer) {
        tauri::async_runtime::spawn(async move {
            node.mirror_stop(peer, 0).await;
        });
    }
}

fn open_or_focus_mirror_window(app: &AppHandle, peer: DeviceId) {
    let expected_peer = peer.to_string();
    if let Some(existing) = app.get_webview_window("mirror") {
        let same_peer = existing
            .url()
            .ok()
            .and_then(|u| {
                u.query_pairs()
                    .find(|(k, _)| k == "peer")
                    .map(|(_, v)| v.into_owned())
            })
            .as_deref()
            == Some(expected_peer.as_str());
        if !same_peer
            && let Ok(mut url) = existing.url()
        {
            url.set_query(Some(&format!("window=mirror&peer={peer}")));
            let _ = existing.navigate(url);
        }
        let _ = existing.show();
        let _ = existing.set_focus();
        return;
    }
    let url = format!("index.html?window=mirror&peer={peer}");
    if let Ok(win) = WebviewWindowBuilder::new(app, "mirror", WebviewUrl::App(url.into()))
        .title("Bifrost — Phone Screen Mirror")
        .inner_size(420.0, 820.0)
        .min_inner_size(320.0, 560.0)
        .decorations(true)
        .resizable(true)
        .build()
    {
        let app_handle = app.clone();
        win.on_window_event(move |event| {
            if matches!(
                event,
                tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed
            ) {
                stop_mirror_on_window_close(&app_handle);
            }
        });
    }
}

pub fn init_and_spawn(app: AppHandle, state: BifrostState) {
    let state_clone = state.clone();
    tauri::async_runtime::spawn(async move {
        let device = DeviceInfo {
            name: hostname_string(),
            kind: DeviceKind::Desktop,
            os: "Windows".into(),
            os_ver: std::env::consts::OS.into(),
            model: Some("Bifrost Desktop".into()),
            accent: Some(0xFF22_D3EE),
            screen: None,
            install_id: None,
        };
        let mut cfg = NodeConfig::new(bifrost_data_dir(), device, env!("CARGO_PKG_VERSION"));
        cfg.power = PowerLevel::NotApplicable;
        cfg.adb_server = Some(std::net::SocketAddr::from(([127, 0, 0, 1], 5037)));
        cfg.downloads_dir = Some(crate::win_share_shelf::downloads_dir());
        for cap in [
            "clip.write",
            "clip.share",
            "files.transfer",
            "notify.mirror",
            "desktop.notify",
            "calls.handle",
            "media.remote",
            "toggles.show",
            "links.open",
            PC_AUDIO,
            DECK_ACTIONS,
            INPUT_INJECT,
            MIRROR_VIEW,
            "pc.power",
            PC_HIBERNATE,
            PC_RESTART,
            PC_SHUTDOWN,
        ] {
            if !cfg.capabilities.iter().any(|c| c == cap) {
                cfg.capabilities.push(cap.to_string());
            }
        }

        let platform = Arc::new(BifrostPlatform {
            app: app.clone(),
            state: state_clone.clone(),
        });

        match Node::start(cfg, platform).await {
            Ok(node) => {
                let node = Arc::new(node);
                let mut rx = node.events();
                {
                    let mut locked = state_clone.inner.lock().unwrap_or_else(|e| e.into_inner());
                    locked.node = Some(Arc::clone(&node));
                    locked.startup_error = None;
                }
                sync_deck_audio_state(&state_clone);
                let _ = app.emit("bifrost-state", state_clone.snapshot());

                while let Ok(evt) = rx.recv().await {
                    handle_node_event(&app, &state_clone, evt);
                }
            }
            Err(e) => {
                let msg = e.to_string();
                eprintln!("[Bifrost] Failed to start Bifrost Node: {msg}");
                {
                    let mut locked = state_clone.inner.lock().unwrap_or_else(|e| e.into_inner());
                    locked.startup_error = Some(msg);
                }
                let _ = app.emit("bifrost-state", state_clone.snapshot());
            }
        }
    });
}

fn format_pairing_failure(reason: &PairingFailure) -> String {
    match reason {
        PairingFailure::Rejected => "Pairing code did not match. Please try again.".into(),
        PairingFailure::Declined => "Pairing was declined on your phone.".into(),
        PairingFailure::Expired => "Pairing session expired. Please try again.".into(),
        PairingFailure::Unreachable => "Could not reach your phone on the local network.".into(),
        PairingFailure::NotPairing => "Open the pairing screen on your phone first.".into(),
        PairingFailure::Other(msg) => {
            if msg.trim().is_empty() {
                "Pairing failed. Please try again.".into()
            } else {
                format!("Pairing failed: {msg}")
            }
        }
    }
}

fn handle_node_event(app: &AppHandle, state: &BifrostState, evt: NodeEvent) {
    match evt {
        NodeEvent::Discovered(d) => {
            state
                .inner
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .discovered
                .insert(d.id, d);
        }
        NodeEvent::DiscoveryExpired(id) => {
            state
                .inner
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .discovered
                .remove(&id);
        }
        NodeEvent::Battery { device, battery } => {
            state
                .inner
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .batteries
                .insert(device, (battery.level, battery.charging));
        }
        NodeEvent::NotificationsReset { device, items } => {
            let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
            locked.phone_notifications.retain(|(d, _), _| *d != device);
            for item in items {
                locked.phone_notifications.insert((device, item.key.clone()), item);
            }
        }
        NodeEvent::NotificationPosted { device, notification } => {
            let dto = PhoneNotificationDto {
                key: notification.key.clone(),
                device_id: device.to_string(),
                app: notification.app.clone(),
                app_name: notification.app_name.clone(),
                title: notification.title.clone().unwrap_or_default(),
                text: notification.text.clone().unwrap_or_default(),
                when: notification.when,
                ongoing: notification.ongoing,
                actions: notification
                    .actions
                    .iter()
                    .map(|a| PhoneNotificationActionDto {
                        id: a.id.clone(),
                        title: a.title.clone(),
                        reply: a.reply,
                    })
                    .collect(),
            };
            state
                .inner
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .phone_notifications
                .insert((device, notification.key.clone()), notification);
            let _ = app.emit("phone-notification-posted", &dto);
        }
        NodeEvent::NotificationRemoved { device, key } => {
            state
                .inner
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .phone_notifications
                .remove(&(device, key.clone()));
            let _ = app.emit(
                "phone-notification-removed",
                serde_json::json!({ "deviceId": device.to_string(), "key": key }),
            );
        }
        NodeEvent::Call { device, call } => {
            let media_auto_paused = crate::win_calls_media::handle_call_media_ducking(&call);
            let dto = ActiveCallDto {
                device_id: device.to_string(),
                id: call.id.clone(),
                state: call.state.clone(),
                incoming: call.incoming,
                number: call.number.clone(),
                name: call.name.clone(),
                since: call.since,
                media_auto_paused,
            };
            {
                let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
                if call.state == "ended" {
                    locked.active_call = None;
                } else {
                    locked.active_call = Some(dto.clone());
                }
            }
            let _ = app.emit("phone-call-changed", &dto);
        }
        NodeEvent::Pairing(pe) => {
            let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
            match pe {
                PairingEvent::SasCode { peer, code } => {
                    let mut current = locked.pairing.take().unwrap_or(PairingUiState {
                        active: true,
                        uri: None,
                        qr_svg: None,
                        sas_code: None,
                        sas_peer: None,
                        error: None,
                    });
                    current.active = true;
                    current.sas_code = Some(code);
                    current.sas_peer = Some(peer.to_string());
                    current.error = None;
                    locked.pairing = Some(current);
                }
                PairingEvent::Paired(_) => {
                    locked.pairing = None;
                    if let Some(node) = locked.node.as_ref() {
                        node.set_discovery_fast(false);
                    }
                }
                PairingEvent::Failed(reason) => {
                    if let Some(node) = locked.node.as_ref() {
                        node.set_discovery_fast(false);
                    }
                    locked.pairing = Some(PairingUiState {
                        active: false,
                        uri: None,
                        qr_svg: None,
                        sas_code: None,
                        sas_peer: None,
                        error: Some(format_pairing_failure(&reason)),
                    });
                }
            }
        }
        NodeEvent::ClipboardReceived { .. } | NodeEvent::ClipboardHistoryChanged => {
            let _ = app.emit("clipboard-updated", ());
        }
        NodeEvent::Mirroring { device, on, .. } => {
            let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
            if on {
                locked.mirror_peer = Some(device);
            } else if locked.mirror_peer == Some(device) {
                locked.mirror_peer = None;
            }
        }
        NodeEvent::Transfer(t) => {
            if t.direction == Direction::Incoming
                && let TransferState::Done { ref saved } = t.state
                && !saved.is_empty()
            {
                let paths: Vec<String> = saved
                    .iter()
                    .map(|p| p.to_string_lossy().into_owned())
                    .collect();
                crate::win_share_shelf::add_paths_internal(paths);
                let _ = app.emit("shelf-updated", ());
            }
            let _ = app.emit("bifrost-transfer", transfer_to_json(&t));
        }
        NodeEvent::RemoteInputRequested { device } => {
            let _ = app.emit(
                "remote-input-requested",
                serde_json::json!({ "deviceId": device.to_string() }),
            );
        }
        NodeEvent::DeviceAdded(_)
        | NodeEvent::DeviceRemoved(_)
        | NodeEvent::LinkChanged { .. }
        | NodeEvent::PeerInfoChanged { .. }
        | NodeEvent::Capabilities(_) => {}
        _ => {}
    }
    let _ = app.emit("bifrost-state", state.snapshot());
}

struct PushedToastCache {
    set: HashSet<u32>,
    order: VecDeque<u32>,
}

static PUSHED_TOAST_IDS: OnceLock<Mutex<PushedToastCache>> = OnceLock::new();

pub fn forward_windows_notification_to_phones(
    app: &AppHandle,
    win_notif_id: u32,
    app_name: String,
    title: String,
    body: String,
    timestamp: i64,
) {
    let seen = PUSHED_TOAST_IDS.get_or_init(|| {
        Mutex::new(PushedToastCache {
            set: HashSet::new(),
            order: VecDeque::new(),
        })
    });
    {
        let mut locked = seen.lock().unwrap_or_else(|e| e.into_inner());
        if !locked.set.insert(win_notif_id) {
            return;
        }
        locked.order.push_back(win_notif_id);
        while locked.order.len() > 512 {
            if let Some(oldest) = locked.order.pop_front() {
                locked.set.remove(&oldest);
            }
        }
    }

    let state = app.state::<BifrostState>().inner().clone();
    tauri::async_runtime::spawn(async move {
        let Some(node) = state.node() else {
            return;
        };
        let event = DesktopNotificationEvent {
            app_name,
            title,
            body,
            timestamp: timestamp.max(0) as u64,
            priority: 1,
            dismiss_id: win_notif_id.to_string(),
        };
        node.push_desktop_notification(event).await;
    });
}

fn render_qr_svg(uri: &str) -> Result<String, String> {
    let code = QrCode::new(uri.as_bytes()).map_err(|e| format!("QR encoding error: {e}"))?;
    Ok(code
        .render::<svg::Color>()
        .min_dimensions(200, 200)
        .dark_color(svg::Color("#09090B"))
        .light_color(svg::Color("#FFFFFF"))
        .build())
}

#[tauri::command]
pub fn bifrost_get_snapshot(state: tauri::State<'_, BifrostState>) -> BifrostSnapshot {
    state.snapshot()
}

#[tauri::command]
pub async fn bifrost_start_qr_pairing(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
) -> Result<PairingUiState, String> {
    let node = state.node_or_err()?;
    node.set_discovery_fast(true);
    let pairing_uri = node.pairing_start_qr().await.map_err(|e| e.to_string())?;
    let uri = pairing_uri.to_uri();
    let qr_svg = render_qr_svg(&uri)?;
    let ui = PairingUiState {
        active: true,
        uri: Some(uri),
        qr_svg: Some(qr_svg),
        sas_code: None,
        sas_peer: None,
        error: None,
    };
    state.inner.lock().unwrap_or_else(|e| e.into_inner()).pairing = Some(ui.clone());
    let _ = app.emit("bifrost-state", state.snapshot());
    Ok(ui)
}

#[tauri::command]
pub fn bifrost_cancel_pairing(app: AppHandle, state: tauri::State<'_, BifrostState>) {
    if let Some(node) = state.node() {
        node.pairing_cancel();
        node.set_discovery_fast(false);
    }
    state.inner.lock().unwrap_or_else(|e| e.into_inner()).pairing = None;
    let _ = app.emit("bifrost-state", state.snapshot());
}

#[tauri::command]
pub async fn bifrost_pair_nearby(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    peer_id: String,
) -> Result<(), String> {
    let node = state.node_or_err()?;
    let peer: DeviceId = peer_id.parse().map_err(|_| "Invalid peer ID".to_string())?;
    node.set_discovery_fast(true);
    {
        let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        locked.pairing = Some(PairingUiState {
            active: true,
            uri: None,
            qr_svg: None,
            sas_code: None,
            sas_peer: Some(peer.to_string()),
            error: None,
        });
    }
    let _ = app.emit("bifrost-state", state.snapshot());
    if let Err(e) = node.pairing_start_nearby(peer).await {
        node.set_discovery_fast(false);
        let msg = e.to_string();
        state.inner.lock().unwrap_or_else(|e| e.into_inner()).pairing = Some(PairingUiState {
            active: false,
            uri: None,
            qr_svg: None,
            sas_code: None,
            sas_peer: None,
            error: Some(msg.clone()),
        });
        let _ = app.emit("bifrost-state", state.snapshot());
        return Err(msg);
    }
    let _ = app.emit("bifrost-state", state.snapshot());
    Ok(())
}

#[tauri::command]
pub fn bifrost_confirm_sas(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    codes_match: bool,
) -> Result<(), String> {
    let node = state.node_or_err()?;
    node.pairing_confirm(codes_match).map_err(|e| e.to_string())?;
    if !codes_match {
        state.inner.lock().unwrap_or_else(|e| e.into_inner()).pairing = None;
    }
    let _ = app.emit("bifrost-state", state.snapshot());
    Ok(())
}

#[tauri::command]
pub async fn bifrost_unpair(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    peer_id: String,
) -> Result<(), String> {
    let node = state.node_or_err()?;
    let peer: DeviceId = peer_id.parse().map_err(|_| "Invalid peer ID".to_string())?;
    node.unpair(peer).await.map_err(|e| e.to_string())?;
    let _ = app.emit("bifrost-state", state.snapshot());
    Ok(())
}

#[tauri::command]
pub async fn bifrost_refresh_devices(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
) -> Result<(), String> {
    let node = state.node_or_err()?;
    node.set_discovery_fast(true);
    node.network_changed().await;
    node.refresh().await;
    {
        let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        for dev in node.discovered_devices() {
            locked.discovered.insert(dev.id, dev);
        }
    }
    let _ = app.emit("bifrost-state", state.snapshot());
    let node_for_reset = Arc::clone(&node);
    let state_for_reset = state.inner().clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(10)).await;
        let pairing_active = state_for_reset
            .inner
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .pairing
            .as_ref()
            .is_some_and(|p| p.active);
        if !pairing_active {
            node_for_reset.set_discovery_fast(false);
        }
    });
    Ok(())
}

#[tauri::command]
pub async fn bifrost_dismiss_phone_notification(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    device_id: String,
    key: String,
) -> Result<(), String> {
    let node = state.node_or_err()?;
    let peer: DeviceId = device_id.parse().map_err(|_| "Invalid device ID".to_string())?;
    node.dismiss_notification(peer, key.clone())
        .await
        .map_err(|e| e.to_string())?;
    state
        .inner
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .phone_notifications
        .remove(&(peer, key));
    let _ = app.emit("bifrost-state", state.snapshot());
    Ok(())
}

#[tauri::command]
pub async fn bifrost_notification_action(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    device_id: String,
    key: String,
    action_id: String,
    reply: Option<String>,
) -> Result<(), String> {
    let node = state.node_or_err()?;
    let peer: DeviceId = device_id.parse().map_err(|_| "Invalid device ID".to_string())?;
    node.run_notification_action(peer, key, action_id, reply)
        .await
        .map_err(|e| e.to_string())?;
    let _ = app.emit("bifrost-state", state.snapshot());
    Ok(())
}

#[tauri::command]
pub async fn bifrost_call_command(
    state: tauri::State<'_, BifrostState>,
    device_id: String,
    call_id: String,
    action: String,
) -> Result<(), String> {
    let node = state.node_or_err()?;
    let peer: DeviceId = device_id.parse().map_err(|_| "Invalid device ID".to_string())?;
    let cmd = CallCommand::parse(&action, None)
        .ok_or_else(|| format!("Unsupported call action: {action}"))?;
    node.call_command(peer, call_id, cmd)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn bifrost_quick_sms(
    state: tauri::State<'_, BifrostState>,
    device_id: String,
    number: String,
    body: String,
) -> Result<(), String> {
    let node = state.node_or_err()?;
    let peer: DeviceId = device_id.parse().map_err(|_| "Invalid device ID".to_string())?;
    node.sms_send(peer, vec![number], body)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn bifrost_start_mirror(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    device_id: String,
) -> Result<(), String> {
    let node = state.node_or_err()?;
    let peer: DeviceId = device_id.parse().map_err(|_| "Invalid device ID".to_string())?;
    {
        let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        locked.mirror_peer = Some(peer);
        locked.mirror_config = None;
        locked.mirror_last_keyframe = None;
    }
    open_or_focus_mirror_window(&app, peer);
    let opts = MirrorStart {
        max_size: 1280,
        fps: 60,
        bitrate: 8_000_000,
        audio: false,
        session: 0,
        app: None,
        stay_awake: true,
        screen_off: false,
        watch: None,
        sound_only: false,
        display: None,
    };
    if let Err(e) = node.mirror_start(peer, opts).await {
        {
            let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
            if locked.mirror_peer == Some(peer) {
                locked.mirror_peer = None;
                locked.mirror_config = None;
                locked.mirror_last_keyframe = None;
            }
        }
        if let Some(w) = app.get_webview_window("mirror") {
            let _ = w.close();
        }
        let _ = app.emit("bifrost-state", state.snapshot());
        return Err(e.to_string());
    }
    let _ = app.emit("bifrost-state", state.snapshot());
    Ok(())
}

#[tauri::command]
pub async fn bifrost_stop_mirror(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    device_id: String,
) -> Result<(), String> {
    let node = state.node_or_err()?;
    let peer: DeviceId = device_id.parse().map_err(|_| "Invalid device ID".to_string())?;
    node.mirror_stop(peer, 0).await;
    {
        let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        locked.mirror_peer = None;
        locked.mirror_config = None;
        locked.mirror_last_keyframe = None;
    }
    let _ = app.emit("bifrost-state", state.snapshot());
    Ok(())
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum FrontendMirrorInput {
    Touch { action: String, x: f32, y: f32 },
    Scroll { x: f32, y: f32, dx: f32, dy: f32 },
    Key { key: String },
    Text { text: String },
}

#[tauri::command]
pub async fn bifrost_mirror_input(
    state: tauri::State<'_, BifrostState>,
    device_id: String,
    input: FrontendMirrorInput,
) -> Result<(), String> {
    let node = state.node_or_err()?;
    let peer: DeviceId = device_id.parse().map_err(|_| "Invalid device ID".to_string())?;
    let mapped = match input {
        FrontendMirrorInput::Touch { action, x, y } => MirrorInput::Touch {
            action: match action.as_str() {
                "down" => TouchAction::Down,
                "move" => TouchAction::Move,
                _ => TouchAction::Up,
            },
            x,
            y,
        },
        FrontendMirrorInput::Scroll { x, y, dx, dy } => MirrorInput::Scroll { x, y, dx, dy },
        FrontendMirrorInput::Key { key } => MirrorInput::Key { key },
        FrontendMirrorInput::Text { text } => MirrorInput::Text { text },
    };
    node.mirror_input(peer, 0, mapped)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn bifrost_mirror_power(
    state: tauri::State<'_, BifrostState>,
    device_id: String,
    stay_awake: bool,
    screen_off: bool,
) -> Result<(), String> {
    let node = state.node_or_err()?;
    let peer: DeviceId = device_id.parse().map_err(|_| "Invalid device ID".to_string())?;
    node.mirror_power(peer, stay_awake, screen_off)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn bifrost_mirror_rotate(
    state: tauri::State<'_, BifrostState>,
    device_id: String,
    landscape: bool,
) -> Result<(), String> {
    let node = state.node_or_err()?;
    let peer: DeviceId = device_id.parse().map_err(|_| "Invalid device ID".to_string())?;
    node.mirror_rotate(peer, landscape)
        .await
        .map_err(|e| e.to_string())
}

fn transfer_to_json(t: &Transfer) -> serde_json::Value {
    let direction = match t.direction {
        Direction::Outgoing => "outgoing",
        Direction::Incoming => "incoming",
    };
    let (status, saved_paths): (&str, Vec<String>) = match &t.state {
        TransferState::Requested => ("requested", Vec::new()),
        TransferState::Waiting => ("waiting", Vec::new()),
        TransferState::Running => ("running", Vec::new()),
        TransferState::Paused => ("paused", Vec::new()),
        TransferState::Done { saved } => (
            "done",
            saved
                .iter()
                .map(|p| p.to_string_lossy().into_owned())
                .collect(),
        ),
        TransferState::Failed(_) => ("failed", Vec::new()),
        TransferState::Cancelled => ("cancelled", Vec::new()),
    };
    serde_json::json!({
        "id": t.id,
        "deviceId": t.device.to_string(),
        "direction": direction,
        "names": t.names,
        "files": t.files,
        "total": t.total,
        "done": t.done,
        "status": status,
        "savedPaths": saved_paths,
    })
}

/// Push-only file transfer from PC dropzone/shelf to a paired phone.
#[tauri::command]
pub async fn bifrost_send_files(
    state: tauri::State<'_, BifrostState>,
    device_id: Option<String>,
    paths: Vec<String>,
) -> Result<String, String> {
    let node = state.node_or_err()?;
    let peer: DeviceId = match device_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(id) => id.parse().map_err(|_| "Invalid device ID".to_string())?,
        None => {
            let paired = node.paired_devices().map_err(|e| e.to_string())?;
            paired
                .iter()
                .find(|p| matches!(p.link, LinkState::Online { .. }))
                .or_else(|| paired.first())
                .map(|p| p.id)
                .ok_or_else(|| "No paired phone connected".to_string())?
        }
    };

    let mut outgoing = Vec::new();
    for raw in paths {
        let path = PathBuf::from(&raw);
        if path.is_file() {
            let name = path
                .file_name()
                .and_then(|s| s.to_str())
                .map(|s| s.to_string())
                .unwrap_or_else(|| "file".to_string());
            outgoing.push(OutgoingFile {
                name,
                folder: None,
                source: FileSource::Path(path),
            });
        }
    }
    if outgoing.is_empty() {
        return Err("Select at least one file to send to your phone".to_string());
    }

    node.send_files(peer, outgoing)
        .await
        .map_err(|e| e.to_string())
}

fn sync_deck_audio_state(state: &BifrostState) {
    let Some(node) = state.node() else {
        return;
    };
    let Ok(vol) = crate::get_system_volume_sync() else {
        return;
    };
    let deck_state = DeckState {
        volume: vol.level.min(100) as u8,
        muted: vol.is_muted,
        ..Default::default()
    };
    tauri::async_runtime::spawn(async move {
        let _ = node.set_deck_state(deck_state).await;
    });
}

#[tauri::command]
pub fn bifrost_get_mirror_state(state: tauri::State<'_, BifrostState>) -> MirrorStateResponse {
    let locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
    MirrorStateResponse {
        config: locked.mirror_config.clone(),
        last_keyframe: locked.mirror_last_keyframe.clone(),
    }
}

#[tauri::command]
pub async fn bifrost_set_remote_input(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    device_id: String,
    enabled: bool,
) -> Result<(), String> {
    let node = state.node_or_err()?;
    let peer: DeviceId = device_id.parse().map_err(|_| "Invalid device ID".to_string())?;
    node.set_device_toggle(peer, "remote_input", enabled)
        .map_err(|e| e.to_string())?;
    let _ = app.emit("bifrost-state", state.snapshot());
    Ok(())
}

#[cfg(target_os = "windows")]
fn win_vk_for_mod(m: KeyMod) -> windows::Win32::UI::Input::KeyboardAndMouse::VIRTUAL_KEY {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        VK_CONTROL, VK_LWIN, VK_MENU, VK_SHIFT,
    };
    match m {
        KeyMod::Ctrl => VK_CONTROL,
        KeyMod::Alt => VK_MENU,
        KeyMod::Shift => VK_SHIFT,
        KeyMod::Win => VK_LWIN,
    }
}

#[cfg(target_os = "windows")]
fn win_vk_for_key(
    key: &str,
) -> Option<windows::Win32::UI::Input::KeyboardAndMouse::VIRTUAL_KEY> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        VIRTUAL_KEY, VK_BACK, VK_DELETE, VK_DOWN, VK_END, VK_ESCAPE, VK_F1, VK_F10, VK_F11,
        VK_F12, VK_F2, VK_F3, VK_F4, VK_F5, VK_F6, VK_F7, VK_F8, VK_F9, VK_HOME, VK_LEFT,
        VK_LWIN, VK_NEXT, VK_PRIOR, VK_RETURN, VK_RIGHT, VK_SPACE, VK_TAB, VK_UP,
    };
    let vk = match key {
        remote_keys::ENTER => VK_RETURN,
        remote_keys::BACKSPACE => VK_BACK,
        remote_keys::TAB => VK_TAB,
        remote_keys::ESCAPE => VK_ESCAPE,
        remote_keys::SPACE => VK_SPACE,
        remote_keys::LEFT => VK_LEFT,
        remote_keys::RIGHT => VK_RIGHT,
        remote_keys::UP => VK_UP,
        remote_keys::DOWN => VK_DOWN,
        remote_keys::HOME => VK_HOME,
        remote_keys::END => VK_END,
        remote_keys::PAGE_UP => VK_PRIOR,
        remote_keys::PAGE_DOWN => VK_NEXT,
        remote_keys::DELETE => VK_DELETE,
        remote_keys::WIN => VK_LWIN,
        remote_keys::F1 => VK_F1,
        remote_keys::F2 => VK_F2,
        remote_keys::F3 => VK_F3,
        remote_keys::F4 => VK_F4,
        remote_keys::F5 => VK_F5,
        remote_keys::F6 => VK_F6,
        remote_keys::F7 => VK_F7,
        remote_keys::F8 => VK_F8,
        remote_keys::F9 => VK_F9,
        remote_keys::F10 => VK_F10,
        remote_keys::F11 => VK_F11,
        remote_keys::F12 => VK_F12,
        _ => {
            if let [b] = key.as_bytes()
                && (b.is_ascii_alphanumeric())
            {
                VIRTUAL_KEY(u16::from(b.to_ascii_uppercase()))
            } else {
                return None;
            }
        }
    };
    Some(vk)
}

#[cfg(target_os = "windows")]
fn send_win_inputs(inputs: &[windows::Win32::UI::Input::KeyboardAndMouse::INPUT]) -> Result<(), String> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{INPUT, SendInput};
    if inputs.is_empty() {
        return Ok(());
    }
    let sent = unsafe { SendInput(inputs, std::mem::size_of::<INPUT>() as i32) };
    if sent == 0 {
        return Err("Windows SendInput failed".into());
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn make_key_input(
    vk: windows::Win32::UI::Input::KeyboardAndMouse::VIRTUAL_KEY,
    key_up: bool,
) -> windows::Win32::UI::Input::KeyboardAndMouse::INPUT {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, KEYBD_EVENT_FLAGS,
    };
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: 0,
                dwFlags: if key_up {
                    KEYEVENTF_KEYUP
                } else {
                    KEYBD_EVENT_FLAGS(0)
                },
                time: 0,
                dwExtraInfo: 0,
            },
        },
    }
}

#[cfg(target_os = "windows")]
fn make_mouse_input(
    dx: i32,
    dy: i32,
    mouse_data: u32,
    flags: windows::Win32::UI::Input::KeyboardAndMouse::MOUSE_EVENT_FLAGS,
) -> windows::Win32::UI::Input::KeyboardAndMouse::INPUT {
    use windows::Win32::UI::Input::KeyboardAndMouse::{INPUT, INPUT_0, INPUT_MOUSE, MOUSEINPUT};
    INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                dx,
                dy,
                mouseData: mouse_data,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    }
}

#[cfg(target_os = "windows")]
fn inject_windows_key_combo(mods: &[KeyMod], key: &str) -> Result<(), String> {
    if mods.is_empty() {
        match key {
            remote_keys::COPY => return inject_windows_key_combo(&[KeyMod::Ctrl], "c"),
            remote_keys::PASTE => return inject_windows_key_combo(&[KeyMod::Ctrl], "v"),
            remote_keys::CUT => return inject_windows_key_combo(&[KeyMod::Ctrl], "x"),
            remote_keys::UNDO => return inject_windows_key_combo(&[KeyMod::Ctrl], "z"),
            remote_keys::SELECT_ALL => return inject_windows_key_combo(&[KeyMod::Ctrl], "a"),
            remote_keys::TASK_VIEW => {
                return inject_windows_key_combo(&[KeyMod::Win], remote_keys::TAB);
            }
            remote_keys::LOCK => return inject_windows_key_combo(&[KeyMod::Win], "l"),
            _ => {}
        }
    }

    let vk = win_vk_for_key(key).ok_or_else(|| format!("Unsupported key: {key}"))?;
    let mut seq = Vec::with_capacity(mods.len() * 2 + 2);
    for &m in mods {
        seq.push(make_key_input(win_vk_for_mod(m), false));
    }
    seq.push(make_key_input(vk, false));
    seq.push(make_key_input(vk, true));
    for &m in mods.iter().rev() {
        seq.push(make_key_input(win_vk_for_mod(m), true));
    }
    send_win_inputs(&seq)
}

#[cfg(target_os = "windows")]
fn inject_windows_remote_input(input: RemoteInput) -> Result<(), String> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE,
        MOUSEEVENTF_HWHEEL, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MIDDLEDOWN,
        MOUSEEVENTF_MIDDLEUP, MOUSEEVENTF_MOVE, MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP,
        MOUSEEVENTF_WHEEL, VIRTUAL_KEY,
    };

    match input {
        RemoteInput::Move { dx, dy } => {
            let ev = make_mouse_input(dx.round() as i32, dy.round() as i32, 0, MOUSEEVENTF_MOVE);
            send_win_inputs(&[ev])
        }
        RemoteInput::Button { button, action } => {
            let (down_flag, up_flag) = match button {
                MouseButton::Left => (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP),
                MouseButton::Right => (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP),
                MouseButton::Middle => (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP),
            };
            match action {
                ButtonAction::Down => send_win_inputs(&[make_mouse_input(0, 0, 0, down_flag)]),
                ButtonAction::Up => send_win_inputs(&[make_mouse_input(0, 0, 0, up_flag)]),
                ButtonAction::Click => send_win_inputs(&[
                    make_mouse_input(0, 0, 0, down_flag),
                    make_mouse_input(0, 0, 0, up_flag),
                ]),
            }
        }
        RemoteInput::Scroll { dx, dy } => {
            let mut seq = Vec::new();
            let v = (-dy * 120.0).round() as i32;
            if v != 0 {
                seq.push(make_mouse_input(0, 0, v as u32, MOUSEEVENTF_WHEEL));
            }
            let h = (dx * 120.0).round() as i32;
            if h != 0 {
                seq.push(make_mouse_input(0, 0, h as u32, MOUSEEVENTF_HWHEEL));
            }
            send_win_inputs(&seq)
        }
        RemoteInput::Text { text } => {
            let mut seq = Vec::new();
            for unit in text.encode_utf16() {
                seq.push(INPUT {
                    r#type: INPUT_KEYBOARD,
                    Anonymous: INPUT_0 {
                        ki: KEYBDINPUT {
                            wVk: VIRTUAL_KEY(0),
                            wScan: unit,
                            dwFlags: KEYEVENTF_UNICODE,
                            time: 0,
                            dwExtraInfo: 0,
                        },
                    },
                });
                seq.push(INPUT {
                    r#type: INPUT_KEYBOARD,
                    Anonymous: INPUT_0 {
                        ki: KEYBDINPUT {
                            wVk: VIRTUAL_KEY(0),
                            wScan: unit,
                            dwFlags: KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
                            time: 0,
                            dwExtraInfo: 0,
                        },
                    },
                });
            }
            send_win_inputs(&seq)
        }
        RemoteInput::Key { key, mods } => inject_windows_key_combo(&mods, &key),
        RemoteInput::Slide { action } => match action {
            SlideAction::Next => inject_windows_key_combo(&[], remote_keys::RIGHT),
            SlideAction::Previous => inject_windows_key_combo(&[], remote_keys::LEFT),
            SlideAction::Start => inject_windows_key_combo(&[], remote_keys::F5),
            SlideAction::Stop => inject_windows_key_combo(&[], remote_keys::ESCAPE),
            SlideAction::Black => inject_windows_key_combo(&[], "b"),
        },
        RemoteInput::Laser { .. } | RemoteInput::Pad { .. } | RemoteInput::PadOff => Ok(()),
        RemoteInput::Gesture { gesture } => {
            use bifrost_core::TouchGesture;
            match gesture {
                TouchGesture::Search => inject_windows_key_combo(&[KeyMod::Win], "s"),
                TouchGesture::Notifications => inject_windows_key_combo(&[KeyMod::Win], "n"),
                TouchGesture::TaskView => {
                    inject_windows_key_combo(&[KeyMod::Win], remote_keys::TAB)
                }
                TouchGesture::ShowDesktop => inject_windows_key_combo(&[KeyMod::Win], "d"),
                TouchGesture::SwitcherNext => {
                    inject_windows_key_combo(&[KeyMod::Alt], remote_keys::TAB)
                }
                TouchGesture::SwitcherPrevious => {
                    inject_windows_key_combo(&[KeyMod::Alt, KeyMod::Shift], remote_keys::TAB)
                }
                TouchGesture::SwitcherDone => Ok(()),
                TouchGesture::DesktopNext => {
                    inject_windows_key_combo(&[KeyMod::Win, KeyMod::Ctrl], remote_keys::RIGHT)
                }
                TouchGesture::DesktopPrevious => {
                    inject_windows_key_combo(&[KeyMod::Win, KeyMod::Ctrl], remote_keys::LEFT)
                }
                TouchGesture::ZoomIn | TouchGesture::ZoomOut => {
                    let delta = if gesture == TouchGesture::ZoomIn { 120i32 } else { -120i32 };
                    use windows::Win32::UI::Input::KeyboardAndMouse::VK_CONTROL;
                    send_win_inputs(&[
                        make_key_input(VK_CONTROL, false),
                        make_mouse_input(0, 0, delta as u32, MOUSEEVENTF_WHEEL),
                        make_key_input(VK_CONTROL, true),
                    ])
                }
            }
        }
    }
}
