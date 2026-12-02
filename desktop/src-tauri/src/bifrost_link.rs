//! Bifrost Link engine: manages `bifrost_core::Node`, QR/SAS pairing,
//! paired phone devices, incoming phone notifications & calls, Windows toast
//! forwarding (`desktop.notify`), and 60fps screen mirroring stream hosting.

use std::collections::{HashMap, HashSet, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use base64::Engine;
use bifrost_core::{
    ButtonAction, CALLS_AUDIO, CALLS_CONTROL, CALLS_DIAL, CALLS_LOG, CALLS_SHOW,
    CAMERA_CONTINUITY, CONTACTS_READ, CONTACTS_SHOW, CallCommand, CallLogEntry, CameraCaptureMode,
    ConnectionPath, Contact,
    DECK_ACTIONS, DeckState, DesktopNotificationEvent, DeviceId, DeviceInfo, DeviceKind,
    Direction, DiscoveredDevice, FileSource, INPUT_INJECT, KeyMod, LinkState, MIC_LISTEN,
    MIRROR_CAPTURE, MIRROR_H264, MIRROR_LISTEN, MIRROR_VIEW, MIRROR_VIRTUAL_DISPLAY, MicSink,
    MirrorAudioConfig, MirrorConfig, MirrorDisplay, MirrorInput, MirrorSend, MirrorSink,
    MirrorStart, MouseButton, Node, NodeConfig, NodeEvent, Notification, OutgoingFile, PC_AUDIO,
    PC_HIBERNATE, PC_RESTART, PC_SHUTDOWN, PacketKind, PairedDevice, PairingEvent, PairingFailure,
    PhoneApp, Platform, PowerAction, PowerLevel, RemoteInput, SlideAction, TouchAction, Transfer,
    TransferState, WEBCAM_CAMERA_BACK, WEBCAM_CAMERA_FRONT, WEBCAM_VIRTUAL, WebcamConfig,
    WebcamSink, WebcamStart, remote_keys, safe_file_name,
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
pub struct CallControlsDto {
    pub muted: bool,
    pub speaker: bool,
    pub held: bool,
    pub can_hold: bool,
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
    pub controls: Option<CallControlsDto>,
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
pub struct ContactNumberDto {
    pub number: String,
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContactDto {
    pub id: String,
    pub name: String,
    pub numbers: Vec<ContactNumberDto>,
    pub starred: bool,
    pub photo_base64: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CallLogEntryDto {
    pub id: String,
    pub number: String,
    pub name: Option<String>,
    pub direction: String,
    pub date: i64,
    pub duration: u32,
    pub photo_base64: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneAppWindowDto {
    pub pkg: String,
    pub label: String,
    pub icon_base64: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WebcamConfigDto {
    pub codec: String,
    pub width: u32,
    pub height: u32,
    pub camera: String,
    pub fps: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocScanReceivedDto {
    pub device_id: String,
    pub request_id: String,
    pub mode: String,
    pub file_name: String,
    pub mime: String,
    pub width: u32,
    pub height: u32,
    pub path: String,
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
    mirror_generation: u64,
    contacts_cache: HashMap<DeviceId, Vec<ContactDto>>,
    call_logs_cache: HashMap<DeviceId, Vec<CallLogEntryDto>>,
    app_windows_cache: HashMap<DeviceId, Vec<PhoneAppWindowDto>>,
    call_audio_enabled: bool,
    call_audio_peer: Option<DeviceId>,
    call_audio_player: Option<Arc<WasapiAudioPlayer>>,
    call_audio_uplink_stop: Option<Arc<AtomicBool>>,
    mirror_audio_player: Option<Arc<WasapiAudioPlayer>>,
    next_app_mirror_session: u32,
    app_mirror_sessions: HashMap<u32, (DeviceId, String)>,
    pc_mirror_stop: Option<Arc<AtomicBool>>,
    pc_mirror_peer: Option<DeviceId>,
    phone_speaker_stop: Option<Arc<AtomicBool>>,
    phone_speaker_peer: Option<DeviceId>,
    webcam_peer: Option<DeviceId>,
    webcam_config: Option<WebcamConfigDto>,
    mic_peer: Option<DeviceId>,
    mic_player: Option<Arc<WasapiAudioPlayer>>,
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

    pub fn resolve_peer(&self, device_id: Option<String>) -> Result<(Arc<Node>, DeviceId), String> {
        let node = self.node_or_err()?;
        if let Some(id_str) = device_id {
            let trimmed = id_str.trim();
            if !trimmed.is_empty() {
                let peer: DeviceId = trimmed.parse().map_err(|_| "Invalid device ID".to_string())?;
                return Ok((node, peer));
            }
        }
        let peers = node.paired_devices().map_err(|e| e.to_string())?;
        if let Some(online) = peers.iter().find(|p| matches!(p.link, LinkState::Online { .. })) {
            return Ok((node, online.id));
        }
        if let Some(first) = peers.first() {
            return Ok((node, first.id));
        }
        Err("No paired phone connected".to_string())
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

struct WasapiAudioPlayer {
    tx: std::sync::mpsc::SyncSender<Vec<u8>>,
    stop: Arc<AtomicBool>,
}

impl WasapiAudioPlayer {
    fn start(rate: u32, channels: u8) -> Self {
        let (tx, rx) = std::sync::mpsc::sync_channel::<Vec<u8>>(32);
        let stop = Arc::new(AtomicBool::new(false));
        let stop_flag = Arc::clone(&stop);

        #[cfg(target_os = "windows")]
        std::thread::spawn(move || {
            use windows::Win32::Media::Audio::{
                AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
                AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, IAudioClient, IAudioRenderClient,
                IMMDeviceEnumerator, MMDeviceEnumerator, WAVEFORMATEX, eConsole, eRender,
            };
            use windows::Win32::System::Com::{
                CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx,
            };

            unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
                let Ok(enumerator): Result<IMMDeviceEnumerator, _> =
                    CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                else {
                    return;
                };
                let Ok(device) = enumerator.GetDefaultAudioEndpoint(eRender, eConsole) else {
                    return;
                };
                let Ok(client) = device.Activate::<IAudioClient>(CLSCTX_ALL, None) else {
                    return;
                };
                let ch = u16::from(channels.clamp(1, 2));
                let block_align = ch * 2;
                let wfx = WAVEFORMATEX {
                    wFormatTag: 1, // WAVE_FORMAT_PCM
                    nChannels: ch,
                    nSamplesPerSec: rate,
                    nAvgBytesPerSec: rate * u32::from(block_align),
                    nBlockAlign: block_align,
                    wBitsPerSample: 16,
                    cbSize: 0,
                };
                let flags = AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY;
                if client
                    .Initialize(AUDCLNT_SHAREMODE_SHARED, flags, 1_000_000, 0, &wfx, None)
                    .is_err()
                {
                    return;
                }
                let Ok(buffer_frames) = client.GetBufferSize() else {
                    return;
                };
                let Ok(render) = client.GetService::<IAudioRenderClient>() else {
                    return;
                };
                if client.Start().is_err() {
                    return;
                }
                let frame_bytes = usize::from(block_align);
                while !stop_flag.load(Ordering::Acquire) {
                    let Ok(pcm) = rx.recv_timeout(std::time::Duration::from_millis(20)) else {
                        continue;
                    };
                    if pcm.is_empty() {
                        continue;
                    }
                    let mut offset = 0usize;
                    while offset + frame_bytes <= pcm.len() && !stop_flag.load(Ordering::Acquire) {
                        let padding = client.GetCurrentPadding().unwrap_or(buffer_frames);
                        let avail = buffer_frames.saturating_sub(padding) as usize;
                        if avail == 0 {
                            std::thread::sleep(std::time::Duration::from_millis(5));
                            continue;
                        }
                        let frames_left = (pcm.len() - offset) / frame_bytes;
                        let to_write = avail.min(frames_left) as u32;
                        if to_write == 0 {
                            break;
                        }
                        if let Ok(dst) = render.GetBuffer(to_write) {
                            let bytes_to_copy = (to_write as usize) * frame_bytes;
                            std::ptr::copy_nonoverlapping(pcm.as_ptr().add(offset), dst, bytes_to_copy);
                            let _ = render.ReleaseBuffer(to_write, 0);
                            offset += bytes_to_copy;
                        } else {
                            break;
                        }
                    }
                }
                let _ = client.Stop();
            }
        });

        #[cfg(not(target_os = "windows"))]
        std::thread::spawn(move || {
            let _ = (rate, channels);
            while !stop_flag.load(Ordering::Acquire) {
                let _ = rx.recv_timeout(std::time::Duration::from_millis(50));
            }
        });

        Self { tx, stop }
    }

    fn push(&self, pcm: Vec<u8>) {
        if !self.stop.load(Ordering::Acquire) {
            let _ = self.tx.try_send(pcm);
        }
    }

    fn stop(&self) {
        self.stop.store(true, Ordering::Release);
    }
}

impl Drop for WasapiAudioPlayer {
    fn drop(&mut self) {
        self.stop();
    }
}

fn start_wasapi_loopback_capture(stop: Arc<AtomicBool>, node: Arc<Node>, peer: DeviceId) {
    let rt = tokio::runtime::Handle::current();
    #[cfg(target_os = "windows")]
    std::thread::spawn(move || {
        use windows::Win32::Media::Audio::{
            AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, IAudioCaptureClient,
            IAudioClient, IMMDeviceEnumerator, MMDeviceEnumerator, eConsole, eRender,
        };
        use windows::Win32::System::Com::{
            CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree,
        };

        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let Ok(enumerator): Result<IMMDeviceEnumerator, _> =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            else {
                return;
            };
            let Ok(device) = enumerator.GetDefaultAudioEndpoint(eRender, eConsole) else {
                return;
            };
            let Ok(client) = device.Activate::<IAudioClient>(CLSCTX_ALL, None) else {
                return;
            };
            let Ok(fmt_ptr) = client.GetMixFormat() else {
                return;
            };
            let wfx = *fmt_ptr;
            let sample_rate = wfx.nSamplesPerSec;
            let channels = (wfx.nChannels as u8).clamp(1, 2);
            let bits = wfx.wBitsPerSample;
            let tag = wfx.wFormatTag;
            let is_float = tag == 3 || (tag == 0xFFFE && bits == 32);
            let init_res = client.Initialize(
                AUDCLNT_SHAREMODE_SHARED,
                AUDCLNT_STREAMFLAGS_LOOPBACK,
                400_000,
                0,
                fmt_ptr,
                None,
            );
            CoTaskMemFree(Some(fmt_ptr.cast()));
            if init_res.is_err() {
                return;
            }
            let Ok(capture) = client.GetService::<IAudioCaptureClient>() else {
                return;
            };
            if client.Start().is_err() {
                return;
            }

            let src_channels = usize::from(wfx.nChannels.max(1));
            let dst_channels = usize::from(channels);
            let bytes_per_sample = usize::from((bits / 8).max(1));
            let mut accum: Vec<u8> = Vec::with_capacity(1920);
            let chunk_target = 960usize;

            while !stop.load(Ordering::Acquire) {
                let Ok(packet_frames) = capture.GetNextPacketSize() else {
                    break;
                };
                if packet_frames == 0 {
                    std::thread::sleep(std::time::Duration::from_millis(8));
                    continue;
                }
                let mut data_ptr: *mut u8 = std::ptr::null_mut();
                let mut num_frames: u32 = 0;
                let mut flags: u32 = 0;
                if capture
                    .GetBuffer(&mut data_ptr, &mut num_frames, &mut flags, None, None)
                    .is_err()
                {
                    break;
                }
                if num_frames > 0 && !data_ptr.is_null() {
                    let silent = (flags & 0x2) != 0; // AUDCLNT_BUFFERFLAGS_SILENT
                    let total_src_bytes = (num_frames as usize) * src_channels * bytes_per_sample;
                    let slice = std::slice::from_raw_parts(data_ptr, total_src_bytes);
                    for frame_idx in 0..(num_frames as usize) {
                        for ch in 0..dst_channels {
                            let sample_i16: i16 = if silent {
                                0
                            } else {
                                let off = (frame_idx * src_channels + ch) * bytes_per_sample;
                                if is_float && off + 4 <= slice.len() {
                                    let f = f32::from_le_bytes([
                                        slice[off],
                                        slice[off + 1],
                                        slice[off + 2],
                                        slice[off + 3],
                                    ]);
                                    (f.clamp(-1.0, 1.0) * 32767.0) as i16
                                } else if bits == 16 && off + 2 <= slice.len() {
                                    i16::from_le_bytes([slice[off], slice[off + 1]])
                                } else {
                                    0
                                }
                            };
                            accum.extend_from_slice(&sample_i16.to_le_bytes());
                        }
                        if accum.len() >= chunk_target {
                            let chunk = std::mem::replace(&mut accum, Vec::with_capacity(1920));
                            let node_c = Arc::clone(&node);
                            rt.spawn(async move {
                                let _ = node_c.send_pc_audio_pcm(&peer, sample_rate, channels, chunk).await;
                            });
                        }
                    }
                }
                let _ = capture.ReleaseBuffer(num_frames);
            }
            let _ = client.Stop();
        }
    });

    #[cfg(not(target_os = "windows"))]
    let _ = (stop, node, peer, rt);
}

fn start_wasapi_mic_capture(stop: Arc<AtomicBool>, stream: bifrost_core::MirrorStream) {
    #[cfg(target_os = "windows")]
    std::thread::spawn(move || {
        use windows::Win32::Media::Audio::{
            AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
            AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, IAudioCaptureClient, IAudioClient,
            IMMDeviceEnumerator, MMDeviceEnumerator, WAVEFORMATEX, eCapture, eCommunications,
        };
        use windows::Win32::System::Com::{
            CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx,
        };

        let cfg = MirrorAudioConfig {
            codec: "pcm_s16le".into(),
            rate: 16_000,
            channels: 1,
        };
        if matches!(stream.send(PacketKind::Config, 0, cfg.to_cbor()), MirrorSend::Closed) {
            return;
        }

        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let Ok(enumerator): Result<IMMDeviceEnumerator, _> =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            else {
                return;
            };
            let Ok(device) = enumerator.GetDefaultAudioEndpoint(eCapture, eCommunications) else {
                return;
            };
            let Ok(client) = device.Activate::<IAudioClient>(CLSCTX_ALL, None) else {
                return;
            };
            let wfx = WAVEFORMATEX {
                wFormatTag: 1,
                nChannels: 1,
                nSamplesPerSec: 16_000,
                nAvgBytesPerSec: 32_000,
                nBlockAlign: 2,
                wBitsPerSample: 16,
                cbSize: 0,
            };
            let flags = AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY;
            if client
                .Initialize(AUDCLNT_SHAREMODE_SHARED, flags, 400_000, 0, &wfx, None)
                .is_err()
            {
                return;
            }
            let Ok(capture) = client.GetService::<IAudioCaptureClient>() else {
                return;
            };
            if client.Start().is_err() {
                return;
            }
            let start_inst = std::time::Instant::now();
            while !stop.load(Ordering::Acquire) && !stream.is_closed() {
                let Ok(packet_frames) = capture.GetNextPacketSize() else {
                    break;
                };
                if packet_frames == 0 {
                    std::thread::sleep(std::time::Duration::from_millis(10));
                    continue;
                }
                let mut data_ptr: *mut u8 = std::ptr::null_mut();
                let mut num_frames: u32 = 0;
                let mut flags: u32 = 0;
                if capture
                    .GetBuffer(&mut data_ptr, &mut num_frames, &mut flags, None, None)
                    .is_err()
                {
                    break;
                }
                if num_frames > 0 && !data_ptr.is_null() {
                    let bytes_len = (num_frames as usize) * 2;
                    let pcm = if (flags & 0x2) != 0 {
                        vec![0u8; bytes_len]
                    } else {
                        std::slice::from_raw_parts(data_ptr, bytes_len).to_vec()
                    };
                    let ts = start_inst.elapsed().as_micros() as u64;
                    if matches!(stream.send(PacketKind::Frame, ts, pcm), MirrorSend::Closed) {
                        let _ = capture.ReleaseBuffer(num_frames);
                        break;
                    }
                }
                let _ = capture.ReleaseBuffer(num_frames);
            }
            let _ = client.Stop();
            stream.close();
        }
    });

    #[cfg(not(target_os = "windows"))]
    let _ = (stop, stream);
}

#[cfg(target_os = "windows")]
fn primary_display_size() -> (u32, u32) {
    use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSCREEN, SM_CYSCREEN};
    unsafe {
        let w = GetSystemMetrics(SM_CXSCREEN).max(1) as u32;
        let h = GetSystemMetrics(SM_CYSCREEN).max(1) as u32;
        (w, h)
    }
}

#[cfg(not(target_os = "windows"))]
fn primary_display_size() -> (u32, u32) {
    (1920, 1080)
}

#[cfg(target_os = "windows")]
fn capture_primary_screen_bgra() -> Option<(u32, u32, Vec<u8>)> {
    use windows::Win32::Graphics::Gdi::{
        BI_RGB, BITMAPINFO, BITMAPINFOHEADER, BitBlt, CreateCompatibleBitmap, CreateCompatibleDC,
        DIB_RGB_COLORS, DeleteDC, DeleteObject, GetDC, GetDIBits, HGDIOBJ, ReleaseDC, SRCCOPY,
        SelectObject,
    };

    let (w, h) = primary_display_size();
    unsafe {
        let hdc_screen = GetDC(None);
        if hdc_screen.is_invalid() {
            return None;
        }
        let hdc_mem = CreateCompatibleDC(Some(hdc_screen));
        if hdc_mem.is_invalid() {
            ReleaseDC(None, hdc_screen);
            return None;
        }
        let hbmp = CreateCompatibleBitmap(hdc_screen, w as i32, h as i32);
        if hbmp.is_invalid() {
            let _ = DeleteDC(hdc_mem);
            ReleaseDC(None, hdc_screen);
            return None;
        }
        let old = SelectObject(hdc_mem, HGDIOBJ(hbmp.0));
        let blt_ok = BitBlt(
            hdc_mem,
            0,
            0,
            w as i32,
            h as i32,
            Some(hdc_screen),
            0,
            0,
            SRCCOPY,
        )
        .is_ok();
        let mut buf = vec![0u8; (w as usize) * (h as usize) * 4];
        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w as i32,
                biHeight: -(h as i32),
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let scanlines = if blt_ok {
            GetDIBits(
                hdc_mem,
                hbmp,
                0,
                h,
                Some(buf.as_mut_ptr().cast()),
                &mut bmi,
                DIB_RGB_COLORS,
            )
        } else {
            0
        };
        SelectObject(hdc_mem, old);
        let _ = DeleteObject(HGDIOBJ(hbmp.0));
        let _ = DeleteDC(hdc_mem);
        ReleaseDC(None, hdc_screen);
        if scanlines > 0 {
            Some((w, h, buf))
        } else {
            None
        }
    }
}

fn start_pc_mirror_capture_task(
    app: AppHandle,
    state: BifrostState,
    node: Arc<Node>,
    peer: DeviceId,
) {
    let stop = Arc::new(AtomicBool::new(false));
    {
        let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(prev) = locked.pc_mirror_stop.take() {
            prev.store(true, Ordering::Release);
        }
        locked.pc_mirror_stop = Some(Arc::clone(&stop));
        locked.pc_mirror_peer = Some(peer);
    }
    node.set_pc_mirror_session_allowed(peer, true);
    let _ = app.emit(
        "pc-mirror-state",
        serde_json::json!({ "active": true, "deviceId": peer.to_string() }),
    );

    tauri::async_runtime::spawn(async move {
        let stream = match node.mirror_open(peer).await {
            Ok(s) => s,
            Err(e) => {
                let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
                locked.pc_mirror_stop = None;
                locked.pc_mirror_peer = None;
                let _ = app.emit(
                    "pc-mirror-state",
                    serde_json::json!({ "active": false, "error": e.to_string() }),
                );
                return;
            }
        };

        let (w, h) = primary_display_size();
        let cfg = MirrorConfig {
            codec: MIRROR_H264.into(),
            width: w,
            height: h,
            session: 0,
        };
        let _ = stream.send(PacketKind::Config, 0, cfg.to_cbor());

        let stop_thread = Arc::clone(&stop);
        let _ = tokio::task::spawn_blocking(move || {
            let start_inst = std::time::Instant::now();
            while !stop_thread.load(Ordering::Acquire) && !stream.is_closed() {
                #[cfg(target_os = "windows")]
                if let Some((_fw, _fh, bgra)) = capture_primary_screen_bgra() {
                    let ts = start_inst.elapsed().as_micros() as u64;
                    if matches!(stream.send(PacketKind::Frame, ts, bgra), MirrorSend::Closed) {
                        break;
                    }
                }
                std::thread::sleep(std::time::Duration::from_millis(33));
            }
            stream.close();
        })
        .await;

        node.set_pc_mirror_session_allowed(peer, false);
        {
            let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
            if locked.pc_mirror_peer == Some(peer) {
                locked.pc_mirror_stop = None;
                locked.pc_mirror_peer = None;
            }
        }
        let _ = app.emit(
            "pc-mirror-state",
            serde_json::json!({ "active": false, "deviceId": peer.to_string() }),
        );
    });
}

struct TauriCallAudioSink {
    app: AppHandle,
    state: BifrostState,
    peer: DeviceId,
}

impl MicSink for TauriCallAudioSink {
    fn config(&self, config: MirrorAudioConfig) {
        let player = Arc::new(WasapiAudioPlayer::start(config.rate, config.channels));
        let mut locked = self.state.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(prev) = locked.call_audio_player.replace(player) {
            prev.stop();
        }
    }

    fn audio(&self, _time_us: u64, data: Vec<u8>) {
        let player = self
            .state
            .inner
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .call_audio_player
            .clone();
        if let Some(p) = player {
            p.push(data);
        }
    }

    fn ended(&self) {
        {
            let mut locked = self.state.inner.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(prev) = locked.call_audio_player.take() {
                prev.stop();
            }
            if let Some(stop) = locked.call_audio_uplink_stop.take() {
                stop.store(true, Ordering::Release);
            }
            if locked.call_audio_peer == Some(self.peer) {
                locked.call_audio_enabled = false;
                locked.call_audio_peer = None;
            }
        }
        let _ = self.app.emit(
            "phone-call-audio-state",
            serde_json::json!({ "enabled": false, "deviceId": self.peer.to_string() }),
        );
    }
}

struct TauriMicSink {
    app: AppHandle,
    state: BifrostState,
    peer: DeviceId,
}

impl MicSink for TauriMicSink {
    fn config(&self, config: MirrorAudioConfig) {
        let player = Arc::new(WasapiAudioPlayer::start(config.rate, config.channels));
        let mut locked = self.state.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(prev) = locked.mic_player.replace(player) {
            prev.stop();
        }
        locked.mic_peer = Some(self.peer);
    }

    fn audio(&self, _time_us: u64, data: Vec<u8>) {
        let player = self
            .state
            .inner
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .mic_player
            .clone();
        if let Some(p) = player {
            p.push(data);
        }
    }

    fn ended(&self) {
        {
            let mut locked = self.state.inner.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(prev) = locked.mic_player.take() {
                prev.stop();
            }
            if locked.mic_peer == Some(self.peer) {
                locked.mic_peer = None;
            }
        }
        let _ = self.app.emit(
            "phone-mic-state",
            serde_json::json!({ "active": false, "deviceId": self.peer.to_string() }),
        );
    }
}

struct TauriWebcamSink {
    app: AppHandle,
    state: BifrostState,
    peer: DeviceId,
}

impl WebcamSink for TauriWebcamSink {
    fn config(&self, config: WebcamConfig) {
        let dto = WebcamConfigDto {
            codec: config.codec,
            width: config.width,
            height: config.height,
            camera: config.camera,
            fps: config.fps,
        };
        {
            let mut locked = self.state.inner.lock().unwrap_or_else(|e| e.into_inner());
            locked.webcam_peer = Some(self.peer);
            locked.webcam_config = Some(dto.clone());
        }
        let _ = self.app.emit("phone-webcam-config", &dto);
    }

    fn packet(&self, keyframe: bool, time_us: u64, data: Vec<u8>) {
        let b64 = base64::engine::general_purpose::STANDARD.encode(&data);
        let _ = self.app.emit(
            "phone-webcam-frame",
            serde_json::json!({
                "deviceId": self.peer.to_string(),
                "keyframe": keyframe,
                "timeUs": time_us,
                "data": b64,
            }),
        );
    }

    fn ended(&self) {
        {
            let mut locked = self.state.inner.lock().unwrap_or_else(|e| e.into_inner());
            if locked.webcam_peer == Some(self.peer) {
                locked.webcam_peer = None;
                locked.webcam_config = None;
            }
        }
        let _ = self.app.emit(
            "phone-webcam-ended",
            serde_json::json!({ "deviceId": self.peer.to_string() }),
        );
    }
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
            if let Some(player) = locked.mirror_audio_player.take() {
                player.stop();
            }
        }
        let _ = self.app.emit_to("mirror", "mirror-ended", ());
        let _ = self.app.emit("bifrost-state", self.state.snapshot());
    }

    fn audio_config(&self, config: MirrorAudioConfig) {
        let player = Arc::new(WasapiAudioPlayer::start(config.rate, config.channels));
        let mut locked = self.state.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(prev) = locked.mirror_audio_player.replace(player) {
            prev.stop();
        }
    }

    fn audio(&self, _time_us: u64, data: Vec<u8>) {
        let player = self
            .state
            .inner
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .mirror_audio_player
            .clone();
        if let Some(p) = player {
            p.push(data);
        }
    }

    fn audio_ended(&self) {
        let mut locked = self.state.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(player) = locked.mirror_audio_player.take() {
            player.stop();
        }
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

    fn mirror_displays(&self) -> Vec<MirrorDisplay> {
        let (width, height) = primary_display_size();
        vec![MirrorDisplay {
            id: 0,
            width,
            height,
            primary: true,
        }]
    }

    fn mirror_requested(&self, peer: &DeviceId, _options: &MirrorStart) -> Result<(), String> {
        let node = self.state.node_or_err()?;
        start_pc_mirror_capture_task(self.app.clone(), self.state.clone(), node, *peer);
        Ok(())
    }

    fn mirror_stop_requested(&self, peer: &DeviceId, _session: u32) {
        let mut locked = self.state.inner.lock().unwrap_or_else(|e| e.into_inner());
        if locked.pc_mirror_peer == Some(*peer)
            && let Some(stop) = locked.pc_mirror_stop.take()
        {
            stop.store(true, Ordering::Release);
            locked.pc_mirror_peer = None;
        }
    }

    fn call_audio_sink(&self, peer: &DeviceId) -> Option<Arc<dyn MicSink>> {
        let locked = self.state.inner.lock().unwrap_or_else(|e| e.into_inner());
        if locked.call_audio_enabled && locked.call_audio_peer == Some(*peer) {
            Some(Arc::new(TauriCallAudioSink {
                app: self.app.clone(),
                state: self.state.clone(),
                peer: *peer,
            }))
        } else {
            None
        }
    }

    fn webcam_sink(&self, peer: &DeviceId) -> Option<Arc<dyn WebcamSink>> {
        Some(Arc::new(TauriWebcamSink {
            app: self.app.clone(),
            state: self.state.clone(),
            peer: *peer,
        }))
    }

    fn mic_sink(&self, peer: &DeviceId) -> Option<Arc<dyn MicSink>> {
        Some(Arc::new(TauriMicSink {
            app: self.app.clone(),
            state: self.state.clone(),
            peer: *peer,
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
    let _ = app.emit("bifrost-state", state.snapshot());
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
            accent: Some(0xFF7C_5CBF),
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
            CALLS_SHOW,
            CALLS_CONTROL,
            CALLS_DIAL,
            CALLS_LOG,
            CALLS_AUDIO,
            CONTACTS_READ,
            CONTACTS_SHOW,
            "media.remote",
            "toggles.show",
            "links.open",
            PC_AUDIO,
            DECK_ACTIONS,
            INPUT_INJECT,
            MIRROR_VIEW,
            MIRROR_LISTEN,
            MIRROR_CAPTURE,
            MIRROR_VIRTUAL_DISPLAY,
            MIC_LISTEN,
            WEBCAM_VIRTUAL,
            CAMERA_CONTINUITY,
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
                controls: call.controls.map(|c| CallControlsDto {
                    muted: c.muted,
                    speaker: c.speaker,
                    held: c.held,
                    can_hold: c.can_hold,
                }),
            };
            let mut stopped_call_audio = false;
            {
                let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
                if call.state == "ended" {
                    locked.active_call = None;
                    if locked.call_audio_enabled && locked.call_audio_peer == Some(device) {
                        locked.call_audio_enabled = false;
                        locked.call_audio_peer = None;
                        if let Some(p) = locked.call_audio_player.take() {
                            p.stop();
                        }
                        if let Some(s) = locked.call_audio_uplink_stop.take() {
                            s.store(true, Ordering::Release);
                        }
                        stopped_call_audio = true;
                    }
                } else {
                    locked.active_call = Some(dto.clone());
                }
            }
            if stopped_call_audio {
                let _ = app.emit(
                    "phone-call-audio-state",
                    serde_json::json!({ "enabled": false, "deviceId": device.to_string() }),
                );
            }
            let _ = app.emit("phone-call-changed", &dto);
        }
        NodeEvent::CallLogChanged { device } => {
            if let Some(node) = state.node() {
                let app_c = app.clone();
                let state_c = state.clone();
                tauri::async_runtime::spawn(async move {
                    if let Ok(entries) = node.call_log(device, None, 100).await {
                        let dtos: Vec<CallLogEntryDto> =
                            entries.into_iter().map(call_log_to_dto).collect();
                        state_c
                            .inner
                            .lock()
                            .unwrap_or_else(|e| e.into_inner())
                            .call_logs_cache
                            .insert(device, dtos.clone());
                        let _ = app_c.emit(
                            "phone-call-logs-updated",
                            serde_json::json!({
                                "deviceId": device.to_string(),
                                "entries": dtos,
                            }),
                        );
                    }
                });
            }
        }
        NodeEvent::ContactsChanged { device } => {
            if let Some(node) = state.node() {
                let app_c = app.clone();
                let state_c = state.clone();
                tauri::async_runtime::spawn(async move {
                    if let Ok(items) = node.contacts(device, None, 0, 200).await {
                        let dtos: Vec<ContactDto> =
                            items.into_iter().map(contact_to_dto).collect();
                        state_c
                            .inner
                            .lock()
                            .unwrap_or_else(|e| e.into_inner())
                            .contacts_cache
                            .insert(device, dtos.clone());
                        let _ = app_c.emit(
                            "phone-contacts-updated",
                            serde_json::json!({
                                "deviceId": device.to_string(),
                                "contacts": dtos,
                            }),
                        );
                    }
                });
            }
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
            let mut ended_current = false;
            {
                let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
                if on {
                    locked.mirror_peer = Some(device);
                } else if locked.mirror_peer == Some(device) {
                    locked.mirror_peer = None;
                    locked.mirror_config = None;
                    locked.mirror_last_keyframe = None;
                    ended_current = true;
                }
            }
            if ended_current {
                let _ = app.emit_to("mirror", "mirror-ended", ());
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
        NodeEvent::PcMirrorRequested { device, options } => {
            let _ = app.emit(
                "pc-mirror-requested",
                serde_json::json!({
                    "deviceId": device.to_string(),
                    "fps": options.fps,
                    "maxSize": options.max_size,
                }),
            );
        }
        NodeEvent::Webcam { device, on } => {
            {
                let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
                if on {
                    locked.webcam_peer = Some(device);
                } else if locked.webcam_peer == Some(device) {
                    locked.webcam_peer = None;
                    locked.webcam_config = None;
                }
            }
            let _ = app.emit(
                "phone-webcam-state",
                serde_json::json!({ "active": on, "deviceId": device.to_string() }),
            );
        }
        NodeEvent::Mic { device, on } => {
            {
                let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
                if on {
                    locked.mic_peer = Some(device);
                } else if locked.mic_peer == Some(device) {
                    locked.mic_peer = None;
                    if let Some(p) = locked.mic_player.take() {
                        p.stop();
                    }
                }
            }
            let _ = app.emit(
                "phone-mic-state",
                serde_json::json!({ "active": on, "deviceId": device.to_string() }),
            );
        }
        NodeEvent::CameraCaptureReceived {
            device,
            request_id,
            mode,
            file_name,
            mime,
            width,
            height,
            data,
            saved_path,
        } => {
            let final_path = if let Some(p) = saved_path.filter(|p| p.exists()) {
                p
            } else {
                let dir = crate::win_share_shelf::downloads_dir();
                let clean = safe_file_name(&file_name);
                let mut candidate = dir.join(&clean);
                if candidate.exists() {
                    let ts = std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .map(|d| d.as_millis())
                        .unwrap_or(0);
                    candidate = dir.join(format!("{ts}_{clean}"));
                }
                if std::fs::write(&candidate, &data).is_ok() {
                    candidate
                } else {
                    candidate
                }
            };
            let path_str = final_path.to_string_lossy().into_owned();
            if final_path.exists() {
                crate::win_share_shelf::add_paths_internal(vec![path_str.clone()]);
                let _ = app.emit("shelf-updated", ());
            }
            let dto = DocScanReceivedDto {
                device_id: device.to_string(),
                request_id,
                mode: mode.as_str().to_string(),
                file_name,
                mime,
                width,
                height,
                path: path_str,
            };
            let _ = app.emit("phone-doc-scan-received", &dto);
        }
        NodeEvent::CameraCaptureCancelled {
            device,
            request_id,
            reason,
        } => {
            let _ = app.emit(
                "phone-doc-scan-cancelled",
                serde_json::json!({
                    "deviceId": device.to_string(),
                    "requestId": request_id,
                    "reason": reason,
                }),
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
    let generation = {
        let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        locked.mirror_generation = locked.mirror_generation.wrapping_add(1);
        locked.mirror_peer = Some(peer);
        locked.mirror_config = None;
        locked.mirror_last_keyframe = None;
        locked.mirror_generation
    };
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
            if locked.mirror_peer == Some(peer) && locked.mirror_generation == generation {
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
    let app_guard = app.clone();
    let state_guard = state.inner().clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(30)).await;
        let timed_out = {
            let mut locked = state_guard.inner.lock().unwrap_or_else(|e| e.into_inner());
            if locked.mirror_generation == generation
                && locked.mirror_peer == Some(peer)
                && locked.mirror_config.is_none()
            {
                locked.mirror_peer = None;
                locked.mirror_config = None;
                locked.mirror_last_keyframe = None;
                true
            } else {
                false
            }
        };
        if timed_out {
            if let Some(w) = app_guard.get_webview_window("mirror") {
                let _ = w.close();
            }
            let _ = app_guard.emit("bifrost-state", state_guard.snapshot());
        }
    });
    Ok(())
}

#[tauri::command]
pub async fn bifrost_stop_mirror(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    device_id: String,
) -> Result<(), String> {
    let peer: DeviceId = device_id.parse().map_err(|_| "Invalid device ID".to_string())?;
    let node = {
        let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        locked.mirror_peer = None;
        locked.mirror_config = None;
        locked.mirror_last_keyframe = None;
        locked.node.clone()
    };
    let _ = app.emit_to("mirror", "mirror-ended", ());
    if let Some(w) = app.get_webview_window("mirror") {
        let _ = w.close();
    }
    let _ = app.emit("bifrost-state", state.snapshot());
    if let Some(node) = node {
        node.mirror_stop(peer, 0).await;
    }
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

#[tauri::command]
pub async fn bifrost_mirror_keyframe(
    state: tauri::State<'_, BifrostState>,
    device_id: String,
) -> Result<(), String> {
    let node = state.node_or_err()?;
    let peer: DeviceId = device_id.parse().map_err(|_| "Invalid device ID".to_string())?;
    node.mirror_keyframe(peer, 0).await;
    Ok(())
}

#[tauri::command]
pub async fn bifrost_reconnect_peer(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    device_id: String,
) -> Result<(), String> {
    let node = state.node_or_err()?;
    let _peer: DeviceId = device_id.parse().map_err(|_| "Invalid device ID".to_string())?;
    node.set_discovery_fast(true);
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

fn contact_to_dto(c: Contact) -> ContactDto {
    ContactDto {
        id: c.id,
        name: c.name,
        numbers: c
            .numbers
            .into_iter()
            .map(|n| ContactNumberDto {
                number: n.number,
                label: n.label,
            })
            .collect(),
        starred: c.starred,
        photo_base64: c
            .photo
            .map(|bytes| base64::engine::general_purpose::STANDARD.encode(&bytes)),
    }
}

fn call_log_to_dto(e: CallLogEntry) -> CallLogEntryDto {
    CallLogEntryDto {
        id: e.id,
        number: e.number,
        name: e.name,
        direction: e.direction,
        date: e.date,
        duration: e.duration,
        photo_base64: e
            .photo
            .map(|bytes| base64::engine::general_purpose::STANDARD.encode(&bytes)),
    }
}

fn phone_app_to_dto(a: PhoneApp) -> PhoneAppWindowDto {
    PhoneAppWindowDto {
        pkg: a.pkg,
        label: a.label,
        icon_base64: a
            .icon
            .map(|bytes| base64::engine::general_purpose::STANDARD.encode(&bytes)),
    }
}

fn resolve_call_target(
    state: &BifrostState,
    device_id: Option<String>,
    call_id: Option<String>,
) -> Result<(Arc<Node>, DeviceId, String), String> {
    let node = state.node_or_err()?;
    if let (Some(did), Some(cid)) = (device_id.as_deref(), call_id.as_deref())
        && !did.trim().is_empty()
        && !cid.trim().is_empty()
    {
        let peer: DeviceId = did.trim().parse().map_err(|_| "Invalid device ID".to_string())?;
        return Ok((node, peer, cid.to_string()));
    }
    if let Some((peer, cid)) = state.active_call_target() {
        return Ok((node, peer, cid));
    }
    Err("No active phone call".to_string())
}

#[tauri::command]
pub async fn get_phone_contacts(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    device_id: Option<String>,
    query: Option<String>,
    offset: Option<u32>,
    limit: Option<u32>,
) -> Result<Vec<ContactDto>, String> {
    let (node, peer) = state.resolve_peer(device_id)?;
    let off = offset.unwrap_or(0);
    let lim = limit.unwrap_or(200);
    let is_full_head = query.as_deref().map(str::trim).unwrap_or("").is_empty() && off == 0;
    let items = node
        .contacts(peer, query, off, lim)
        .await
        .map_err(|e| e.to_string())?;
    let dtos: Vec<ContactDto> = items.into_iter().map(contact_to_dto).collect();
    if is_full_head {
        state
            .inner
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .contacts_cache
            .insert(peer, dtos.clone());
        let _ = app.emit(
            "phone-contacts-updated",
            serde_json::json!({ "deviceId": peer.to_string(), "contacts": dtos }),
        );
    }
    Ok(dtos)
}

#[tauri::command]
pub async fn get_phone_call_logs(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    device_id: Option<String>,
    before: Option<i64>,
    limit: Option<u32>,
) -> Result<Vec<CallLogEntryDto>, String> {
    let (node, peer) = state.resolve_peer(device_id)?;
    let lim = limit.unwrap_or(100);
    let entries = node
        .call_log(peer, before, lim)
        .await
        .map_err(|e| e.to_string())?;
    let dtos: Vec<CallLogEntryDto> = entries.into_iter().map(call_log_to_dto).collect();
    if before.is_none() {
        state
            .inner
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .call_logs_cache
            .insert(peer, dtos.clone());
        let _ = app.emit(
            "phone-call-logs-updated",
            serde_json::json!({ "deviceId": peer.to_string(), "entries": dtos }),
        );
    }
    Ok(dtos)
}

#[tauri::command]
pub async fn dial_phone_number(
    state: tauri::State<'_, BifrostState>,
    number: String,
    device_id: Option<String>,
    sim: Option<String>,
) -> Result<(), String> {
    let (node, peer) = state.resolve_peer(device_id)?;
    node.call_dial(peer, number, sim)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn answer_phone_call(
    state: tauri::State<'_, BifrostState>,
    device_id: Option<String>,
    call_id: Option<String>,
) -> Result<(), String> {
    let (node, peer, cid) = resolve_call_target(&state, device_id, call_id)?;
    node.call_command(peer, cid, CallCommand::Answer)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn reject_phone_call(
    state: tauri::State<'_, BifrostState>,
    device_id: Option<String>,
    call_id: Option<String>,
) -> Result<(), String> {
    let (node, peer, cid) = resolve_call_target(&state, device_id, call_id)?;
    node.call_command(peer, cid, CallCommand::Decline)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn end_phone_call(
    state: tauri::State<'_, BifrostState>,
    device_id: Option<String>,
    call_id: Option<String>,
) -> Result<(), String> {
    let (node, peer, cid) = resolve_call_target(&state, device_id, call_id)?;
    node.call_command(peer, cid, CallCommand::Decline)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_call_audio_on_pc(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    enabled: bool,
    device_id: Option<String>,
    call_id: Option<String>,
) -> Result<bool, String> {
    if enabled {
        let (node, peer, cid) = resolve_call_target(&state, device_id, call_id)?;
        {
            let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
            locked.call_audio_enabled = true;
            locked.call_audio_peer = Some(peer);
            if let Some(prev) = locked.call_audio_uplink_stop.take() {
                prev.store(true, Ordering::Release);
            }
        }
        if let Err(e) = node.call_audio_start(peer, cid).await {
            let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
            locked.call_audio_enabled = false;
            locked.call_audio_peer = None;
            let _ = app.emit(
                "phone-call-audio-state",
                serde_json::json!({ "enabled": false, "deviceId": peer.to_string() }),
            );
            return Err(e.to_string());
        }
        if let Ok(uplink_stream) = node.call_audio_open(peer, true).await {
            let stop = Arc::new(AtomicBool::new(false));
            state
                .inner
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .call_audio_uplink_stop = Some(Arc::clone(&stop));
            start_wasapi_mic_capture(stop, uplink_stream);
        }
        let _ = app.emit(
            "phone-call-audio-state",
            serde_json::json!({ "enabled": true, "deviceId": peer.to_string() }),
        );
        Ok(true)
    } else {
        let (node, peer_opt) = {
            let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
            locked.call_audio_enabled = false;
            let peer_opt = locked.call_audio_peer.take();
            if let Some(p) = locked.call_audio_player.take() {
                p.stop();
            }
            if let Some(s) = locked.call_audio_uplink_stop.take() {
                s.store(true, Ordering::Release);
            }
            (locked.node.clone(), peer_opt)
        };
        let target_peer = peer_opt.or_else(|| {
            device_id
                .as_deref()
                .and_then(|s| s.trim().parse::<DeviceId>().ok())
        });
        if let (Some(node), Some(peer)) = (node, target_peer) {
            node.call_audio_stop(peer).await;
        }
        let _ = app.emit(
            "phone-call-audio-state",
            serde_json::json!({
                "enabled": false,
                "deviceId": target_peer.map(|p| p.to_string()),
            }),
        );
        Ok(false)
    }
}

#[tauri::command]
pub async fn list_phone_app_windows(
    state: tauri::State<'_, BifrostState>,
    device_id: Option<String>,
) -> Result<Vec<PhoneAppWindowDto>, String> {
    let (node, peer) = state.resolve_peer(device_id)?;
    let apps = node.mirror_apps(peer).await.map_err(|e| e.to_string())?;
    let dtos: Vec<PhoneAppWindowDto> = apps.into_iter().map(phone_app_to_dto).collect();
    state
        .inner
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .app_windows_cache
        .insert(peer, dtos.clone());
    Ok(dtos)
}

#[tauri::command]
pub async fn start_app_window_mirror(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    package_name: String,
    with_audio: bool,
    device_id: Option<String>,
) -> Result<u32, String> {
    let (node, peer) = state.resolve_peer(device_id)?;
    let session = {
        let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        locked.next_app_mirror_session = locked.next_app_mirror_session.saturating_add(1).max(1);
        let s = locked.next_app_mirror_session;
        locked.app_mirror_sessions.insert(s, (peer, package_name.clone()));
        locked.mirror_peer = Some(peer);
        locked.mirror_config = None;
        locked.mirror_last_keyframe = None;
        s
    };
    open_or_focus_mirror_window(&app, peer);
    let opts = MirrorStart {
        max_size: 1280,
        fps: 60,
        bitrate: 8_000_000,
        audio: with_audio,
        session,
        app: Some(package_name),
        stay_awake: false,
        screen_off: false,
        watch: None,
        sound_only: false,
        display: None,
    };
    if let Err(e) = node.mirror_start(peer, opts).await {
        state
            .inner
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .app_mirror_sessions
            .remove(&session);
        return Err(e.to_string());
    }
    let _ = app.emit("bifrost-state", state.snapshot());
    Ok(session)
}

#[tauri::command]
pub async fn stop_app_window_mirror(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    session: Option<u32>,
    device_id: Option<String>,
) -> Result<(), String> {
    let (node, peer) = state.resolve_peer(device_id)?;
    let session_id = {
        let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(p) = locked.mirror_audio_player.take() {
            p.stop();
        }
        if let Some(s) = session {
            locked.app_mirror_sessions.remove(&s);
            s
        } else if let Some((&s, _)) = locked
            .app_mirror_sessions
            .iter()
            .find(|(_, (p, _))| *p == peer)
        {
            locked.app_mirror_sessions.remove(&s);
            s
        } else {
            1
        }
    };
    node.mirror_stop(peer, session_id).await;
    let _ = app.emit("bifrost-state", state.snapshot());
    Ok(())
}

#[tauri::command]
pub async fn start_pc_mirror_to_phone(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    device_id: Option<String>,
) -> Result<(), String> {
    let (node, peer) = state.resolve_peer(device_id)?;
    start_pc_mirror_capture_task(app, state.inner().clone(), node, peer);
    Ok(())
}

#[tauri::command]
pub async fn stop_pc_mirror_to_phone(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    device_id: Option<String>,
) -> Result<(), String> {
    let (node, peer_opt) = {
        let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(stop) = locked.pc_mirror_stop.take() {
            stop.store(true, Ordering::Release);
        }
        let peer_opt = locked.pc_mirror_peer.take();
        (locked.node.clone(), peer_opt)
    };
    let target_peer = peer_opt.or_else(|| {
        device_id
            .as_deref()
            .and_then(|s| s.trim().parse::<DeviceId>().ok())
    });
    if let (Some(node), Some(peer)) = (node, target_peer) {
        node.set_pc_mirror_session_allowed(peer, false);
        node.mirror_stop(peer, 0).await;
    }
    let _ = app.emit(
        "pc-mirror-state",
        serde_json::json!({
            "active": false,
            "deviceId": target_peer.map(|p| p.to_string()),
        }),
    );
    Ok(())
}

#[tauri::command]
pub async fn start_phone_as_speaker(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    device_id: Option<String>,
) -> Result<(), String> {
    let (node, peer) = state.resolve_peer(device_id)?;
    let stop = Arc::new(AtomicBool::new(false));
    {
        let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(prev) = locked.phone_speaker_stop.take() {
            prev.store(true, Ordering::Release);
        }
        locked.phone_speaker_stop = Some(Arc::clone(&stop));
        locked.phone_speaker_peer = Some(peer);
    }
    start_wasapi_loopback_capture(stop, node, peer);
    let _ = app.emit(
        "phone-speaker-state",
        serde_json::json!({ "active": true, "deviceId": peer.to_string() }),
    );
    Ok(())
}

#[tauri::command]
pub async fn stop_phone_as_speaker(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    device_id: Option<String>,
) -> Result<(), String> {
    let peer_opt = {
        let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(stop) = locked.phone_speaker_stop.take() {
            stop.store(true, Ordering::Release);
        }
        locked.phone_speaker_peer.take()
    };
    let target = peer_opt.or_else(|| {
        device_id
            .as_deref()
            .and_then(|s| s.trim().parse::<DeviceId>().ok())
    });
    let _ = app.emit(
        "phone-speaker-state",
        serde_json::json!({ "active": false, "deviceId": target.map(|p| p.to_string()) }),
    );
    Ok(())
}

#[tauri::command]
pub async fn start_phone_webcam(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    device_id: Option<String>,
    camera: Option<String>,
    max_height: Option<u32>,
    fps: Option<u32>,
) -> Result<(), String> {
    let (node, peer) = state.resolve_peer(device_id)?;
    let cam = match camera.as_deref() {
        Some("front") => WEBCAM_CAMERA_FRONT.to_string(),
        _ => WEBCAM_CAMERA_BACK.to_string(),
    };
    let (w, h) = match max_height.unwrap_or(1080) {
        2160 => (3840, 2160),
        720 => (1280, 720),
        _ => (1920, 1080),
    };
    let opts = WebcamStart {
        camera: cam,
        width: w,
        height: h,
        fps: fps.unwrap_or(30).clamp(1, 60),
        bitrate: 6_000_000,
    };
    node.webcam_start(peer, opts)
        .await
        .map_err(|e| e.to_string())?;
    let _ = app.emit(
        "phone-webcam-state",
        serde_json::json!({ "active": true, "deviceId": peer.to_string() }),
    );
    Ok(())
}

#[tauri::command]
pub async fn stop_phone_webcam(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    device_id: Option<String>,
) -> Result<(), String> {
    let (node, peer) = state.resolve_peer(device_id)?;
    node.webcam_stop(peer).await;
    {
        let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        if locked.webcam_peer == Some(peer) {
            locked.webcam_peer = None;
            locked.webcam_config = None;
        }
    }
    let _ = app.emit(
        "phone-webcam-state",
        serde_json::json!({ "active": false, "deviceId": peer.to_string() }),
    );
    Ok(())
}

#[tauri::command]
pub async fn start_phone_mic(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    device_id: Option<String>,
) -> Result<(), String> {
    let (node, peer) = state.resolve_peer(device_id)?;
    node.mic_start(peer).await.map_err(|e| e.to_string())?;
    let _ = app.emit(
        "phone-mic-state",
        serde_json::json!({ "active": true, "deviceId": peer.to_string() }),
    );
    Ok(())
}

#[tauri::command]
pub async fn stop_phone_mic(
    app: AppHandle,
    state: tauri::State<'_, BifrostState>,
    device_id: Option<String>,
) -> Result<(), String> {
    let (node, peer) = state.resolve_peer(device_id)?;
    node.mic_stop(peer).await;
    {
        let mut locked = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(p) = locked.mic_player.take() {
            p.stop();
        }
        if locked.mic_peer == Some(peer) {
            locked.mic_peer = None;
        }
    }
    let _ = app.emit(
        "phone-mic-state",
        serde_json::json!({ "active": false, "deviceId": peer.to_string() }),
    );
    Ok(())
}

#[tauri::command]
pub async fn trigger_phone_doc_scan(
    state: tauri::State<'_, BifrostState>,
    device_id: Option<String>,
    mode: Option<String>,
) -> Result<String, String> {
    let (node, peer) = state.resolve_peer(device_id)?;
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let request_id = format!("scan-{ts}");
    let capture_mode = match mode.as_deref() {
        Some("photo") => CameraCaptureMode::Photo,
        _ => CameraCaptureMode::Scan,
    };
    node.request_camera_capture(peer, request_id.clone(), capture_mode)
        .await
        .map_err(|e| e.to_string())?;
    Ok(request_id)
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
