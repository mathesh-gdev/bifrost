//! Real Windows clipboard listener (`AddClipboardFormatListener` on a hidden
//! `HWND_MESSAGE` window), clipboard OS read/write helpers, loop prevention, and
//! privacy pause controls wired to `nectarlink_core`.

use std::sync::{
    Mutex, OnceLock,
    atomic::{AtomicBool, AtomicU32, Ordering},
};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::bifrost_link::BifrostState;

static CLIP_SYNC_ENABLED: AtomicBool = AtomicBool::new(true);
static SUPPRESS_NEXT_SEQ: AtomicU32 = AtomicU32::new(0);
static LAST_PUSHED_HASH: OnceLock<Mutex<Option<u64>>> = OnceLock::new();

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardVaultItem {
    pub id: String,
    pub kind: String,
    pub text: String,
    pub mime: Option<String>,
    pub device_name: String,
    pub incoming: bool,
    pub timestamp: i64,
    pub pinned: bool,
}

fn fnv1a_hash(bytes: &[u8]) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325u64;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    h
}

fn last_hash_cell() -> &'static Mutex<Option<u64>> {
    LAST_PUSHED_HASH.get_or_init(|| Mutex::new(None))
}

#[derive(Clone)]
enum CapturedClip {
    Text(String),
    Image { mime: String, bytes: Vec<u8> },
}

#[cfg(target_os = "windows")]
mod win {
    use super::*;
    use std::ffi::c_void;
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::Graphics::Gdi::BITMAPINFOHEADER;
    use windows::Win32::System::DataExchange::{
        AddClipboardFormatListener, CloseClipboard, EmptyClipboard, GetClipboardData,
        GetClipboardSequenceNumber, IsClipboardFormatAvailable, OpenClipboard,
        RegisterClipboardFormatW, RemoveClipboardFormatListener, SetClipboardData,
    };
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::System::Memory::{GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock};
    use windows::Win32::System::Ole::{CF_DIB, CF_UNICODETEXT};
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, HWND_MESSAGE, MSG,
        RegisterClassW, TranslateMessage, WINDOW_EX_STYLE, WM_CLIPBOARDUPDATE, WNDCLASSW,
        WS_OVERLAPPED,
    };
    use windows::core::w;

    fn png_format_id() -> u32 {
        unsafe { RegisterClipboardFormatW(w!("PNG")) }
    }

    pub fn current_sequence() -> u32 {
        unsafe { GetClipboardSequenceNumber() }
    }

    pub fn write_text_to_os(text: &str) -> Result<(), String> {
        let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
        let bytes_len = wide.len() * 2;
        unsafe {
            OpenClipboard(None).map_err(|e| format!("OpenClipboard failed: {e}"))?;
            if let Err(e) = EmptyClipboard() {
                let _ = CloseClipboard();
                return Err(format!("EmptyClipboard failed: {e}"));
            }
            let hmem = match GlobalAlloc(GMEM_MOVEABLE, bytes_len) {
                Ok(h) => h,
                Err(e) => {
                    let _ = CloseClipboard();
                    return Err(format!("GlobalAlloc failed: {e}"));
                }
            };
            let ptr = GlobalLock(hmem);
            if ptr.is_null() {
                let _ = CloseClipboard();
                return Err("GlobalLock failed".into());
            }
            std::ptr::copy_nonoverlapping(wide.as_ptr() as *const u8, ptr as *mut u8, bytes_len);
            let _ = GlobalUnlock(hmem);

            *last_hash_cell().lock().unwrap_or_else(|e| e.into_inner()) =
                Some(fnv1a_hash(text.as_bytes()));

            let res = SetClipboardData(
                CF_UNICODETEXT.0 as u32,
                Some(windows::Win32::Foundation::HANDLE(hmem.0)),
            );
            let _ = CloseClipboard();
            SUPPRESS_NEXT_SEQ.store(current_sequence(), Ordering::SeqCst);
            res.map_err(|e| format!("SetClipboardData failed: {e}"))?;
        }
        Ok(())
    }

    pub fn write_image_to_os(mime: &str, bytes: &[u8]) -> Result<(), String> {
        if mime != "image/png" {
            return Err(format!("Unsupported clipboard image mime for Windows write: {mime}"));
        }
        let png_fmt = png_format_id();
        if png_fmt == 0 {
            return Err("RegisterClipboardFormatW(PNG) failed".into());
        }
        unsafe {
            OpenClipboard(None).map_err(|e| format!("OpenClipboard failed: {e}"))?;
            if let Err(e) = EmptyClipboard() {
                let _ = CloseClipboard();
                return Err(format!("EmptyClipboard failed: {e}"));
            }
            let hmem = match GlobalAlloc(GMEM_MOVEABLE, bytes.len()) {
                Ok(h) => h,
                Err(e) => {
                    let _ = CloseClipboard();
                    return Err(format!("GlobalAlloc failed: {e}"));
                }
            };
            let ptr = GlobalLock(hmem);
            if ptr.is_null() {
                let _ = CloseClipboard();
                return Err("GlobalLock failed".into());
            }
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), ptr as *mut u8, bytes.len());
            let _ = GlobalUnlock(hmem);

            *last_hash_cell().lock().unwrap_or_else(|e| e.into_inner()) = Some(fnv1a_hash(bytes));

            let res = SetClipboardData(
                png_fmt,
                Some(windows::Win32::Foundation::HANDLE(hmem.0)),
            );
            let _ = CloseClipboard();
            SUPPRESS_NEXT_SEQ.store(current_sequence(), Ordering::SeqCst);
            res.map_err(|e| format!("SetClipboardData(PNG) failed: {e}"))?;
        }
        Ok(())
    }

    fn read_clipboard_snapshot() -> Option<CapturedClip> {
        unsafe {
            if OpenClipboard(None).is_err() {
                return None;
            }
            let _guard = scopeguard_close();

            if IsClipboardFormatAvailable(CF_UNICODETEXT.0 as u32).is_ok() {
                if let Ok(handle) = GetClipboardData(CF_UNICODETEXT.0 as u32) {
                    let hglobal = windows::Win32::Foundation::HGLOBAL(handle.0 as *mut c_void);
                    let ptr = GlobalLock(hglobal);
                    if !ptr.is_null() {
                        let byte_len = GlobalSize(hglobal);
                        let u16_slice = std::slice::from_raw_parts(ptr as *const u16, byte_len / 2);
                        let nul_pos = u16_slice.iter().position(|&c| c == 0).unwrap_or(u16_slice.len());
                        let text = String::from_utf16_lossy(&u16_slice[..nul_pos]);
                        let _ = GlobalUnlock(hglobal);
                        if !text.is_empty() {
                            return Some(CapturedClip::Text(text));
                        }
                    }
                }
            }

            let png_fmt = png_format_id();
            if png_fmt != 0 && IsClipboardFormatAvailable(png_fmt).is_ok() {
                if let Ok(handle) = GetClipboardData(png_fmt) {
                    let hglobal = windows::Win32::Foundation::HGLOBAL(handle.0 as *mut c_void);
                    let ptr = GlobalLock(hglobal);
                    if !ptr.is_null() {
                        let len = GlobalSize(hglobal);
                        let bytes = std::slice::from_raw_parts(ptr as *const u8, len).to_vec();
                        let _ = GlobalUnlock(hglobal);
                        if !bytes.is_empty() {
                            return Some(CapturedClip::Image {
                                mime: "image/png".into(),
                                bytes,
                            });
                        }
                    }
                }
            }

            if IsClipboardFormatAvailable(CF_DIB.0 as u32).is_ok() {
                if let Ok(handle) = GetClipboardData(CF_DIB.0 as u32) {
                    let hglobal = windows::Win32::Foundation::HGLOBAL(handle.0 as *mut c_void);
                    let ptr = GlobalLock(hglobal);
                    if !ptr.is_null() {
                        let len = GlobalSize(hglobal);
                        let raw = std::slice::from_raw_parts(ptr as *const u8, len);
                        let png = convert_dib_to_png(raw);
                        let _ = GlobalUnlock(hglobal);
                        if let Some(bytes) = png {
                            return Some(CapturedClip::Image {
                                mime: "image/png".into(),
                                bytes,
                            });
                        }
                    }
                }
            }

            None
        }
    }

    struct ClipboardCloseGuard;
    impl Drop for ClipboardCloseGuard {
        fn drop(&mut self) {
            unsafe {
                let _ = CloseClipboard();
            }
        }
    }
    fn scopeguard_close() -> ClipboardCloseGuard {
        ClipboardCloseGuard
    }

    fn convert_dib_to_png(raw: &[u8]) -> Option<Vec<u8>> {
        if raw.len() < std::mem::size_of::<BITMAPINFOHEADER>() {
            return None;
        }
        let header = unsafe { &*(raw.as_ptr() as *const BITMAPINFOHEADER) };
        if header.biBitCount != 32 || header.biWidth <= 0 || header.biHeight == 0 {
            return None;
        }
        let width = header.biWidth as u32;
        let top_down = header.biHeight < 0;
        let height = header.biHeight.unsigned_abs();
        let header_size = header.biSize as usize;
        if raw.len() <= header_size {
            return None;
        }
        crate::win_png::bgra_to_png(width, height, &raw[header_size..], top_down)
    }

    static CLIP_APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if msg == WM_CLIPBOARDUPDATE {
            let seq = current_sequence();
            if seq != 0 && seq == SUPPRESS_NEXT_SEQ.load(Ordering::SeqCst) {
                return LRESULT(0);
            }
            if !CLIP_SYNC_ENABLED.load(Ordering::Relaxed) {
                return LRESULT(0);
            }
            if let Some(clip) = read_clipboard_snapshot() {
                if let Some(app) = CLIP_APP_HANDLE.get() {
                    dispatch_captured_clip(app.clone(), clip);
                }
            }
            return LRESULT(0);
        }
        unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
    }

    pub fn spawn_listener(app: AppHandle) {
        let _ = CLIP_APP_HANDLE.set(app);
        std::thread::Builder::new()
            .name("bifrost-clipboard-hook".into())
            .spawn(|| unsafe {
                let hinstance = GetModuleHandleW(None).unwrap_or_default();
                let class_name = w!("BifrostClipboardHook");
                let wc = WNDCLASSW {
                    lpfnWndProc: Some(wnd_proc),
                    hInstance: hinstance.into(),
                    lpszClassName: class_name,
                    ..Default::default()
                };
                RegisterClassW(&wc);

                let hwnd = match CreateWindowExW(
                    WINDOW_EX_STYLE(0),
                    class_name,
                    w!("BifrostClipboardHook"),
                    WS_OVERLAPPED,
                    0,
                    0,
                    0,
                    0,
                    Some(HWND_MESSAGE),
                    None,
                    Some(hinstance.into()),
                    None,
                ) {
                    Ok(h) => h,
                    Err(e) => {
                        eprintln!("[Bifrost] Failed to create clipboard listener window: {e}");
                        return;
                    }
                };

                if let Err(e) = AddClipboardFormatListener(hwnd) {
                    eprintln!("[Bifrost] AddClipboardFormatListener failed: {e}");
                    return;
                }

                let mut msg = MSG::default();
                while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                    let _ = TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }

                let _ = RemoveClipboardFormatListener(hwnd);
            })
            .ok();
    }
}

#[cfg(not(target_os = "windows"))]
mod win {
    use super::*;
    pub fn write_text_to_os(_text: &str) -> Result<(), String> {
        Err("Clipboard only supported on Windows".into())
    }
    pub fn write_image_to_os(_mime: &str, _bytes: &[u8]) -> Result<(), String> {
        Err("Clipboard only supported on Windows".into())
    }
    pub fn spawn_listener(_app: AppHandle) {}
}

pub fn spawn_clipboard_listener(app: AppHandle) {
    win::spawn_listener(app);
}

pub fn write_text_from_phone(text: &str) -> Result<(), String> {
    win::write_text_to_os(text)
}

pub fn write_image_from_phone(mime: &str, bytes: &[u8]) -> Result<(), String> {
    win::write_image_to_os(mime, bytes)
}

fn dispatch_captured_clip(app: AppHandle, clip: CapturedClip) {
    let hash = match &clip {
        CapturedClip::Text(t) => fnv1a_hash(t.as_bytes()),
        CapturedClip::Image { bytes, .. } => fnv1a_hash(bytes),
    };
    {
        let mut last = last_hash_cell().lock().unwrap_or_else(|e| e.into_inner());
        if *last == Some(hash) {
            return;
        }
        *last = Some(hash);
    }

    let state = app.state::<BifrostState>().inner().clone();
    tauri::async_runtime::spawn(async move {
        let Some(node) = state.node() else {
            return;
        };
        let peers = node.paired_devices().unwrap_or_default();
        for peer in peers {
            if !matches!(peer.link, nectarlink_core::LinkState::Online { .. }) {
                continue;
            }
            match &clip {
                CapturedClip::Text(text) => {
                    let _ = node.send_clipboard(peer.id, text.clone()).await;
                }
                CapturedClip::Image { mime, bytes } => {
                    let _ = node
                        .send_clipboard_image_live(peer.id, mime.clone(), bytes.clone())
                        .await;
                }
            }
        }
        let _ = app.emit("clipboard-updated", ());
    });
}

#[tauri::command]
pub fn get_clipboard_history(
    state: tauri::State<'_, BifrostState>,
    query: Option<String>,
) -> Vec<ClipboardVaultItem> {
    let Some(node) = state.node() else {
        return Vec::new();
    };
    node.clipboard_history(query.as_deref())
        .into_iter()
        .map(|entry| ClipboardVaultItem {
            id: entry.id,
            kind: match entry.kind {
                nectarlink_core::ClipboardItemKind::Text => "text".to_string(),
                nectarlink_core::ClipboardItemKind::Image => "image".to_string(),
            },
            text: entry.text,
            mime: entry.mime,
            device_name: entry.device_name,
            incoming: entry.incoming,
            timestamp: entry.timestamp,
            pinned: entry.pinned,
        })
        .collect()
}

#[tauri::command]
pub fn copy_clipboard_item(state: tauri::State<'_, BifrostState>, id: String) -> Result<(), String> {
    let node = state.node().ok_or_else(|| "Bifrost link not started".to_string())?;
    node.copy_clipboard_history(&id).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn push_clipboard_to_phone(
    state: tauri::State<'_, BifrostState>,
    text: String,
    peer_id: Option<String>,
) -> Result<(), String> {
    let node = state.node().ok_or_else(|| "Bifrost link not started".to_string())?;
    if let Some(pid) = peer_id {
        let device: nectarlink_core::DeviceId =
            pid.parse().map_err(|_| "Invalid device ID".to_string())?;
        node.send_clipboard(device, text).await.map_err(|e| e.to_string())?;
    } else {
        let peers = node.paired_devices().map_err(|e| e.to_string())?;
        let mut sent = false;
        for peer in peers {
            if matches!(peer.link, nectarlink_core::LinkState::Online { .. }) {
                node.send_clipboard(peer.id, text.clone())
                    .await
                    .map_err(|e| e.to_string())?;
                sent = true;
            }
        }
        if !sent {
            return Err("No online phone paired".into());
        }
    }
    Ok(())
}

#[tauri::command]
pub fn toggle_clipboard_sync(
    state: tauri::State<'_, BifrostState>,
    enabled: bool,
) -> Result<bool, String> {
    CLIP_SYNC_ENABLED.store(enabled, Ordering::SeqCst);
    if let Some(node) = state.node() {
        let _ = node.set_clipboard_history_enabled(enabled);
    }
    Ok(enabled)
}

#[tauri::command]
pub fn get_clipboard_sync_enabled() -> bool {
    CLIP_SYNC_ENABLED.load(Ordering::SeqCst)
}

#[tauri::command]
pub fn pin_clipboard_item(
    state: tauri::State<'_, BifrostState>,
    id: String,
    pinned: bool,
) -> bool {
    let Some(node) = state.node() else {
        return false;
    };
    node.pin_clipboard_history(&id, pinned)
}

#[tauri::command]
pub fn delete_clipboard_item(state: tauri::State<'_, BifrostState>, id: String) -> bool {
    let Some(node) = state.node() else {
        return false;
    };
    node.delete_clipboard_history(&id)
}

#[tauri::command]
pub fn clear_clipboard_history(state: tauri::State<'_, BifrostState>) -> Result<(), String> {
    let node = state.node().ok_or_else(|| "Bifrost link not started".to_string())?;
    node.clear_clipboard_history().map_err(|e| e.to_string())
}
