//! Call integration on Windows:
//! - Automatic GSMTC pause on incoming/active call & resume (only sessions paused
//!   by us) when the call ends.
//! - Real Win32 global hotkeys (`Ctrl+Shift+A` answer, `Ctrl+Shift+X` decline).

use std::sync::{Mutex, OnceLock};

use nectarlink_core::{CallCommand, CallState};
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
