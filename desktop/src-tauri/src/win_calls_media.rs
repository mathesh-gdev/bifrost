//! Call integration on Windows:
//! - Automatic GSMTC pause on incoming/active call & resume (only sessions paused
//!   by us) when the call ends.
//! - Real Win32 global hotkeys (`Ctrl+Shift+A` answer, `Ctrl+Shift+X` decline).

use std::sync::{Mutex, OnceLock};

use bifrost_core::{CallCommand, CallState};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::bifrost_link::BifrostState;

static PAUSED_APP_IDS: OnceLock<Mutex<Vec<String>>> = OnceLock::new();

fn paused_ids() -> &'static Mutex<Vec<String>> {
    PAUSED_APP_IDS.get_or_init(|| Mutex::new(Vec::new()))
}

/// Returns `true` if Windows media playback is currently auto-paused for an active/ringing call.
pub fn handle_call_media_ducking(call: &CallState) -> bool {
    match call.state.as_str() {
        "ringing" | "active" => {
            let newly_paused = pause_playing_gsmtc_sessions();
            !newly_paused.is_empty() || !paused_ids().lock().unwrap_or_else(|e| e.into_inner()).is_empty()
        }
        "ended" => {
            resume_previously_paused_gsmtc_sessions();
            false
        }
        _ => !paused_ids().lock().unwrap_or_else(|e| e.into_inner()).is_empty(),
    }
}

#[cfg(target_os = "windows")]
fn pause_playing_gsmtc_sessions() -> Vec<String> {
    use windows::Media::Control::GlobalSystemMediaTransportControlsSessionPlaybackStatus;

    let Ok(manager) = crate::poll_session_manager() else {
        return Vec::new();
    };
    let Ok(sessions) = manager.GetSessions() else {
        return Vec::new();
    };
    let Ok(size) = sessions.Size() else {
        return Vec::new();
    };

    let mut locked = paused_ids().lock().unwrap_or_else(|e| e.into_inner());
    let mut newly = Vec::new();
    for i in 0..size {
        let Ok(session) = sessions.GetAt(i) else { continue };
        let Ok(info) = session.GetPlaybackInfo() else { continue };
        let Ok(status) = info.PlaybackStatus() else { continue };
        if status == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing {
            let app_id = session
                .SourceAppUserModelId()
                .map(|s| s.to_string())
                .unwrap_or_default();
            if !app_id.is_empty() {
                if let Ok(op) = session.TryPauseAsync() {
                    if crate::poll_bool_op(op).unwrap_or(false) && !locked.contains(&app_id) {
                        locked.push(app_id.clone());
                        newly.push(app_id);
                    }
                }
            }
        }
    }
    newly
}

#[cfg(not(target_os = "windows"))]
fn pause_playing_gsmtc_sessions() -> Vec<String> {
    Vec::new()
}

#[cfg(target_os = "windows")]
fn resume_previously_paused_gsmtc_sessions() {
    let to_resume = {
        let mut locked = paused_ids().lock().unwrap_or_else(|e| e.into_inner());
        std::mem::take(&mut *locked)
    };
    if to_resume.is_empty() {
        return;
    }

    let Ok(manager) = crate::poll_session_manager() else {
        return;
    };
    let Ok(sessions) = manager.GetSessions() else {
        return;
    };
    let Ok(size) = sessions.Size() else {
        return;
    };

    for i in 0..size {
        let Ok(session) = sessions.GetAt(i) else { continue };
        let app_id = session
            .SourceAppUserModelId()
            .map(|s| s.to_string())
            .unwrap_or_default();
        if to_resume.iter().any(|id| id == &app_id) {
            if let Ok(op) = session.TryPlayAsync() {
                let _ = crate::poll_bool_op(op);
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn resume_previously_paused_gsmtc_sessions() {}

#[cfg(target_os = "windows")]
pub fn spawn_call_hotkeys(app: AppHandle) {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        HOT_KEY_MODIFIERS, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT, RegisterHotKey, UnregisterHotKey,
    };
    use windows::Win32::UI::WindowsAndMessaging::{GetMessageW, MSG, WM_HOTKEY};

    const HOTKEY_ANSWER_ID: i32 = 0xBF01;
    const HOTKEY_DECLINE_ID: i32 = 0xBF02;
    const VK_A: u32 = 0x41;
    const VK_X: u32 = 0x58;

    std::thread::Builder::new()
        .name("bifrost-call-hotkeys".into())
        .spawn(move || unsafe {
            let mods: HOT_KEY_MODIFIERS = MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT;
            if let Err(e) = RegisterHotKey(None, HOTKEY_ANSWER_ID, mods, VK_A) {
                eprintln!("[Bifrost] Failed to register Ctrl+Shift+A hotkey: {e}");
            }
            if let Err(e) = RegisterHotKey(None, HOTKEY_DECLINE_ID, mods, VK_X) {
                eprintln!("[Bifrost] Failed to register Ctrl+Shift+X hotkey: {e}");
            }

            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                if msg.message == WM_HOTKEY {
                    let cmd = match msg.wParam.0 as i32 {
                        HOTKEY_ANSWER_ID => Some(CallCommand::Answer),
                        HOTKEY_DECLINE_ID => Some(CallCommand::Decline),
                        _ => None,
                    };
                    if let Some(command) = cmd {
                        trigger_call_hotkey(&app, command);
                    }
                }
            }

            let _ = UnregisterHotKey(None, HOTKEY_ANSWER_ID);
            let _ = UnregisterHotKey(None, HOTKEY_DECLINE_ID);
        })
        .ok();
}

#[cfg(not(target_os = "windows"))]
pub fn spawn_call_hotkeys(_app: AppHandle) {}

fn trigger_call_hotkey(app: &AppHandle, command: CallCommand) {
    let state = app.state::<BifrostState>().inner().clone();
    let app_clone = app.clone();
    tauri::async_runtime::spawn(async move {
        let Some((peer_id, call_id)) = state.active_call_target() else {
            return;
        };
        if let Some(node) = state.node() {
            if node.call_command(peer_id, call_id.clone(), command).await.is_ok() {
                let _ = app_clone.emit(
                    "bifrost-hotkey-call",
                    serde_json::json!({
                        "command": command.as_str(),
                        "callId": call_id,
                    }),
                );
            }
        }
    });
}

// =============================================================================
// Rich Media: SMTC Thumbnail, Web Player Detection & Lyrics
// =============================================================================

static THUMBNAIL_CACHE: OnceLock<Mutex<(String, Option<String>)>> = OnceLock::new();

/// Resolves a friendly player name from Windows SMTC `SourceAppUserModelId`.
/// Tags web players (`Spotify Web`, `YouTube Music`, `SoundCloud`, `Apple Music`)
/// when the active source is a browser.
pub fn resolve_smtc_app_name(raw_aumid: &str, title: &str, artist: &str) -> Option<String> {
    let trimmed = raw_aumid.trim();
    if trimmed.is_empty() {
        return None;
    }

    let lower = trimmed.to_ascii_lowercase();
    let is_browser = lower.contains("chrome")
        || lower.contains("msedge")
        || lower.contains("brave")
        || lower.contains("arc")
        || lower.contains("firefox")
        || lower.contains("opera");

    if is_browser {
        let combined = format!("{} {} {}", lower, title.to_ascii_lowercase(), artist.to_ascii_lowercase());
        if combined.contains("youtube music") || combined.contains("music.youtube") {
            return Some("YouTube Music".to_string());
        }
        if combined.contains("spotify") {
            return Some("Spotify Web".to_string());
        }
        if combined.contains("soundcloud") {
            return Some("SoundCloud".to_string());
        }
        if combined.contains("apple music") || combined.contains("music.apple") {
            return Some("Apple Music".to_string());
        }
        if lower.contains("chrome") {
            return Some("Chrome".to_string());
        }
        if lower.contains("msedge") {
            return Some("Edge".to_string());
        }
        if lower.contains("brave") {
            return Some("Brave".to_string());
        }
        if lower.contains("arc") {
            return Some("Arc".to_string());
        }
        if lower.contains("firefox") {
            return Some("Firefox".to_string());
        }
        if lower.contains("opera") {
            return Some("Opera".to_string());
        }
    }

    let extracted = trimmed
        .split('\\')
        .last()
        .map(|n| n.trim_end_matches(".exe").trim_end_matches(".EXE").to_string())
        .unwrap_or_else(|| trimmed.to_string());

    if extracted.is_empty() {
        None
    } else {
        Some(extracted)
    }
}

/// Reads `MediaProperties.Thumbnail` into a base64 `data:image/...;base64,...` URL.
/// Caches by `(title, artist)` to avoid re-reading identical artwork on every poll.
#[cfg(target_os = "windows")]
pub fn read_smtc_thumbnail_data_url(
    props: &windows::Media::Control::GlobalSystemMediaTransportControlsSessionMediaProperties,
    title: &str,
    artist: &str,
) -> Option<String> {
    use base64::Engine as _;
    use std::time::Duration;
    use windows::Storage::Streams::{DataReader, InputStreamOptions};
    use windows_future::AsyncStatus;

    let cache_key = format!("{title}\0{artist}");
    let cache = THUMBNAIL_CACHE.get_or_init(|| Mutex::new((String::new(), None)));
    if let Ok(guard) = cache.lock() {
        if guard.0 == cache_key && guard.1.is_some() {
            return guard.1.clone();
        }
    }

    let thumbnail_ref = props.Thumbnail().ok()?;
    let stream_op = thumbnail_ref.OpenReadAsync().ok()?;

    let mut attempts = 0;
    loop {
        let status = stream_op.Status().ok()?;
        if status == AsyncStatus::Completed {
            break;
        }
        if status == AsyncStatus::Error || status == AsyncStatus::Canceled || attempts > 50 {
            return None;
        }
        attempts += 1;
        std::thread::sleep(Duration::from_millis(10));
    }

    let stream = stream_op.GetResults().ok()?;
    let size = stream.Size().ok()? as u32;
    if size == 0 || size > 8 * 1024 * 1024 {
        return None;
    }

    let reader = DataReader::CreateDataReader(&stream).ok()?;
    let _ = reader.SetInputStreamOptions(InputStreamOptions::ReadAhead);
    let load_op = reader.LoadAsync(size).ok()?;

    let mut attempts = 0;
    loop {
        let status = load_op.Status().ok()?;
        if status == AsyncStatus::Completed {
            break;
        }
        if status == AsyncStatus::Error || status == AsyncStatus::Canceled || attempts > 50 {
            return None;
        }
        attempts += 1;
        std::thread::sleep(Duration::from_millis(10));
    }

    let bytes_loaded = load_op.GetResults().ok()?;
    if bytes_loaded == 0 {
        return None;
    }

    let mut buf = vec![0u8; bytes_loaded as usize];
    reader.ReadBytes(&mut buf).ok()?;

    let mime = if buf.starts_with(&[0x89, 0x50, 0x4E, 0x47]) {
        "image/png"
    } else if buf.starts_with(&[0xFF, 0xD8, 0xFF]) {
        "image/jpeg"
    } else if buf.len() >= 12 && &buf[0..4] == b"RIFF" && &buf[8..12] == b"WEBP" {
        "image/webp"
    } else {
        "image/png"
    };

    let b64 = base64::engine::general_purpose::STANDARD.encode(&buf);
    let data_url = format!("data:{mime};base64,{b64}");

    if let Ok(mut guard) = cache.lock() {
        *guard = (cache_key, Some(data_url.clone()));
    }

    Some(data_url)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LyricsResponse {
    pub synced_lyrics: Option<String>,
    pub plain_lyrics: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LrcLibApiResponse {
    synced_lyrics: Option<String>,
    plain_lyrics: Option<String>,
}

#[tauri::command(async)]
pub async fn fetch_media_lyrics(
    artist: String,
    title: String,
    duration_secs: Option<u64>,
) -> Result<Option<LyricsResponse>, String> {
    let artist_trimmed = artist.trim();
    let title_trimmed = title.trim();
    if artist_trimmed.is_empty() || title_trimmed.is_empty() {
        return Ok(None);
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .user_agent("Bifrost/0.1.8 (https://github.com/mathesh-gdev/bifrost)")
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {e}"))?;

    let mut params: Vec<(&str, String)> = vec![
        ("artist_name", artist_trimmed.to_string()),
        ("track_name", title_trimmed.to_string()),
    ];
    if let Some(secs) = duration_secs.filter(|&d| d > 0) {
        params.push(("duration", secs.to_string()));
    }

    let resp = client
        .get("https://lrclib.net/api/get")
        .query(&params)
        .send()
        .await
        .map_err(|e| format!("Lyrics request failed: {e}"))?;

    if resp.status().as_u16() == 404 {
        return Ok(None);
    }
    if !resp.status().is_success() {
        return Err(format!("Lyrics API returned HTTP {}", resp.status()));
    }

    let body = resp
        .text()
        .await
        .map_err(|e| format!("Failed to read lyrics body: {e}"))?;
    let parsed: LrcLibApiResponse =
        serde_json::from_str(&body).map_err(|e| format!("Failed to parse lyrics JSON: {e}"))?;

    if parsed.synced_lyrics.as_deref().unwrap_or("").is_empty()
        && parsed.plain_lyrics.as_deref().unwrap_or("").is_empty()
    {
        return Ok(None);
    }

    Ok(Some(LyricsResponse {
        synced_lyrics: parsed.synced_lyrics.filter(|s| !s.trim().is_empty()),
        plain_lyrics: parsed.plain_lyrics.filter(|s| !s.trim().is_empty()),
    }))
}
