//! Local-first Windows File Shelf (reference-only, zero file copies) + Native
//! Windows Share Sheet (`IDataTransferManagerInterop`) + Pinned `.exe` / URI
//! protocol targets (`ShellExecuteW`).

use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use base64::Engine;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShelfItem {
    pub id: String,
    pub path: String,
    pub name: String,
    pub size_bytes: u64,
    pub extension: String,
    pub is_dir: bool,
    pub icon_data_url: Option<String>,
    pub added_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShareTarget {
    pub id: String,
    pub label: String,
    /// `"exe"` for desktop executables (args = file paths) or `"uri"` for URI protocols.
    pub kind: String,
    /// Full `.exe` path or URI template such as `whatsapp://send?text={text}`.
    pub target: String,
}

static SHELF_ITEMS: OnceLock<Mutex<Vec<ShelfItem>>> = OnceLock::new();
static SHARE_TARGETS: OnceLock<Mutex<Vec<ShareTarget>>> = OnceLock::new();

fn app_data_dir() -> PathBuf {
    let base = dirs::data_dir().unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("Bifrost");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

fn shelf_store_path() -> PathBuf {
    app_data_dir().join("shelf.json")
}

fn targets_store_path() -> PathBuf {
    app_data_dir().join("share_targets.json")
}

fn default_targets() -> Vec<ShareTarget> {
    vec![
        ShareTarget {
            id: "whatsapp".into(),
            label: "WhatsApp".into(),
            kind: "uri".into(),
            target: "whatsapp://send?text={text}".into(),
        },
        ShareTarget {
            id: "telegram".into(),
            label: "Telegram".into(),
            kind: "uri".into(),
            target: "tg://msg?text={text}".into(),
        },
        ShareTarget {
            id: "mail".into(),
            label: "Mail".into(),
            kind: "uri".into(),
            target: "mailto:?subject=Shared%20via%20Bifrost&body={text}".into(),
        },
    ]
}

fn shelf_mutex() -> &'static Mutex<Vec<ShelfItem>> {
    SHELF_ITEMS.get_or_init(|| {
        let initial = std::fs::read_to_string(shelf_store_path())
            .ok()
            .and_then(|s| serde_json::from_str::<Vec<ShelfItem>>(&s).ok())
            .unwrap_or_default();
        Mutex::new(initial)
    })
}

fn targets_mutex() -> &'static Mutex<Vec<ShareTarget>> {
    SHARE_TARGETS.get_or_init(|| {
        let initial = std::fs::read_to_string(targets_store_path())
            .ok()
            .and_then(|s| serde_json::from_str::<Vec<ShareTarget>>(&s).ok())
            .filter(|v: &Vec<ShareTarget>| !v.is_empty())
            .unwrap_or_else(default_targets);
        Mutex::new(initial)
    })
}

fn persist_shelf(items: &[ShelfItem]) {
    if let Ok(json) = serde_json::to_string_pretty(items) {
        let _ = std::fs::write(shelf_store_path(), json);
    }
}

fn persist_targets(targets: &[ShareTarget]) {
    if let Ok(json) = serde_json::to_string_pretty(targets) {
        let _ = std::fs::write(targets_store_path(), json);
    }
}

fn now_unix_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[cfg(target_os = "windows")]
fn extract_shell_icon_png(path: &str) -> Option<String> {
    use windows::Win32::Graphics::Gdi::{
        BITMAP, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, DeleteDC, DeleteObject,
        GetDC, GetDIBits, GetObjectW, ReleaseDC, CreateCompatibleDC,
    };
    use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_NORMAL;
    use windows::Win32::UI::Shell::{SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON, SHGetFileInfoW};
    use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, GetIconInfo, ICONINFO};
    use windows::core::PCWSTR;

    let wide: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        let mut shfi = SHFILEINFOW::default();
        let res = SHGetFileInfoW(
            PCWSTR(wide.as_ptr()),
            FILE_ATTRIBUTE_NORMAL,
            Some(&mut shfi),
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON,
        );
        if res == 0 || shfi.hIcon.0.is_null() {
            return None;
        }
        let hicon = shfi.hIcon;
        let mut icon_info = ICONINFO::default();
        if GetIconInfo(hicon, &mut icon_info).is_err() {
            let _ = DestroyIcon(hicon);
            return None;
        }

        let mut bmp = BITMAP::default();
        let mut out_png = None;
        if !icon_info.hbmColor.0.is_null()
            && GetObjectW(
                icon_info.hbmColor.into(),
                std::mem::size_of::<BITMAP>() as i32,
                Some(&mut bmp as *mut _ as *mut _),
            ) != 0
        {
            let w = bmp.bmWidth.max(1) as u32;
            let h = bmp.bmHeight.max(1) as u32;
            let hdc_screen = GetDC(None);
            let hdc_mem = CreateCompatibleDC(Some(hdc_screen));
            let mut bi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: w as i32,
                    biHeight: -(h as i32), // top-down
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut pixels = vec![0u8; (w * h * 4) as usize];
            let got = GetDIBits(
                hdc_mem,
                icon_info.hbmColor,
                0,
                h,
                Some(pixels.as_mut_ptr() as *mut _),
                &mut bi,
                DIB_RGB_COLORS,
            );
            let _ = DeleteDC(hdc_mem);
            let _ = ReleaseDC(None, hdc_screen);

            if got != 0 {
                if let Some(png) = crate::win_png::bgra_to_png(w, h, &pixels, true) {
                    let b64 = base64::engine::general_purpose::STANDARD.encode(png);
                    out_png = Some(format!("data:image/png;base64,{b64}"));
                }
            }
        }

        if !icon_info.hbmColor.0.is_null() {
            let _ = DeleteObject(icon_info.hbmColor.into());
        }
        if !icon_info.hbmMask.0.is_null() {
            let _ = DeleteObject(icon_info.hbmMask.into());
        }
        let _ = DestroyIcon(hicon);
        out_png
    }
}

#[cfg(not(target_os = "windows"))]
fn extract_shell_icon_png(_path: &str) -> Option<String> {
    None
}

#[tauri::command]
pub fn shelf_list() -> Vec<ShelfItem> {
    let mut locked = shelf_mutex().lock().unwrap_or_else(|e| e.into_inner());
    // Drop entries whose underlying path no longer exists
    let prev_len = locked.len();
    locked.retain(|item| Path::new(&item.path).exists());
    if locked.len() != prev_len {
        persist_shelf(&locked);
    }
    locked.clone()
}

pub fn downloads_dir() -> PathBuf {
    let dir = dirs::download_dir()
        .unwrap_or_else(app_data_dir)
        .join("Bifrost");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

#[cfg(target_os = "windows")]
#[tauri::command]
pub fn shelf_open_downloads() -> Result<(), String> {
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    use windows::core::HSTRING;

    let dir = downloads_dir();
    let path_str = dir.to_string_lossy().into_owned();
    unsafe {
        ShellExecuteW(
            None,
            &HSTRING::from("explore"),
            &HSTRING::from(path_str.as_str()),
            None,
            None,
            SW_SHOWNORMAL,
        );
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub fn shelf_open_downloads() -> Result<(), String> {
    Err("Only supported on Windows".into())
}

#[tauri::command]
pub fn shelf_add_paths(paths: Vec<String>) -> Vec<ShelfItem> {
    add_paths_internal(paths)
}

pub fn add_paths_internal(paths: Vec<String>) -> Vec<ShelfItem> {
    let mut locked = shelf_mutex().lock().unwrap_or_else(|e| e.into_inner());
    let now = now_unix_secs();
    for raw in paths {
        let p = Path::new(&raw);
        if !p.exists() {
            continue;
        }
        let canonical = raw.clone();
        locked.retain(|existing| existing.path != canonical);

        let meta = std::fs::metadata(p).ok();
        let is_dir = meta.as_ref().map(|m| m.is_dir()).unwrap_or(false);
        let size_bytes = if is_dir {
            0
        } else {
            meta.as_ref().map(|m| m.len()).unwrap_or(0)
        };
        let name = p
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(&canonical)
            .to_string();
        let extension = p
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let icon_data_url = extract_shell_icon_png(&canonical);

        let item_id = format!("shelf-{}-{}", now, locked.len());
        locked.insert(
            0,
            ShelfItem {
                id: item_id,
                path: canonical,
                name,
                size_bytes,
                extension,
                is_dir,
                icon_data_url,
                added_at: now,
            },
        );
    }
    locked.truncate(32);
    persist_shelf(&locked);
    locked.clone()
}

#[tauri::command]
pub fn shelf_remove_item(id: String) -> Vec<ShelfItem> {
    let mut locked = shelf_mutex().lock().unwrap_or_else(|e| e.into_inner());
    locked.retain(|i| i.id != id);
    persist_shelf(&locked);
    locked.clone()
}

#[tauri::command]
pub fn shelf_clear() -> Vec<ShelfItem> {
    let mut locked = shelf_mutex().lock().unwrap_or_else(|e| e.into_inner());
    locked.clear();
    persist_shelf(&locked);
    Vec::new()
}

#[tauri::command]
pub fn shelf_get_targets() -> Vec<ShareTarget> {
    targets_mutex().lock().unwrap_or_else(|e| e.into_inner()).clone()
}

#[tauri::command]
pub fn shelf_save_target(target: ShareTarget) -> Vec<ShareTarget> {
    let mut locked = targets_mutex().lock().unwrap_or_else(|e| e.into_inner());
    if let Some(existing) = locked.iter_mut().find(|t| t.id == target.id) {
        *existing = target;
    } else {
        locked.push(target);
    }
    persist_targets(&locked);
    locked.clone()
}

#[tauri::command]
pub fn shelf_remove_target(id: String) -> Vec<ShareTarget> {
    let mut locked = targets_mutex().lock().unwrap_or_else(|e| e.into_inner());
    locked.retain(|t| t.id != id);
    persist_targets(&locked);
    locked.clone()
}

/// Triggers the native Windows Share Sheet (`IDataTransferManagerInterop`) for the
/// selected shelf file paths.
#[cfg(target_os = "windows")]
#[tauri::command]
pub async fn shelf_share_native(app: AppHandle, paths: Vec<String>) -> Result<(), String> {
    use windows::ApplicationModel::DataTransfer::{
        DataRequestedEventArgs, DataTransferManager,
    };
    use windows::Foundation::TypedEventHandler;
    use windows::Storage::{IStorageItem, StorageFile};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Shell::IDataTransferManagerInterop;
    use windows::core::{HSTRING, Interface};
    use windows_future::AsyncStatus;

    let valid_paths: Vec<String> = paths
        .into_iter()
        .filter(|p| Path::new(p).is_file())
        .collect();
    if valid_paths.is_empty() {
        return Err("Select at least one existing file to share.".into());
    }

    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window not available".to_string())?;
    let raw_hwnd = window.hwnd().map_err(|e| format!("HWND error: {e}"))?;
    let hwnd_val = raw_hwnd.0 as isize;

    let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
    let run_res = app.run_on_main_thread(move || {
        let result = unsafe {
            let hwnd = HWND(hwnd_val as *mut std::ffi::c_void);
            let interop: IDataTransferManagerInterop =
                match windows::core::factory::<DataTransferManager, IDataTransferManagerInterop>() {
                    Ok(i) => i,
                    Err(e) => {
                        let _ = tx.send(Err(format!("IDataTransferManagerInterop failed: {e}")));
                        return;
                    }
                };
            let dtm: DataTransferManager = match interop.GetForWindow(hwnd) {
                Ok(d) => d,
                Err(e) => {
                    let _ = tx.send(Err(format!("GetForWindow failed: {e}")));
                    return;
                }
            };
            let paths_for_cb = valid_paths.clone();
            let handler = TypedEventHandler::new(
                move |_sender: windows::core::Ref<DataTransferManager>,
                      args: windows::core::Ref<DataRequestedEventArgs>| {
                    if let Some(args) = args.as_ref() {
                        let req = args.Request()?;
                        let pkg = req.Data()?;
                        let props = pkg.Properties()?;
                        props.SetTitle(&HSTRING::from("Share via Bifrost"))?;

                        let mut storage_items: Vec<Option<IStorageItem>> =
                            Vec::with_capacity(paths_for_cb.len());
                        for p in &paths_for_cb {
                            let op = StorageFile::GetFileFromPathAsync(&HSTRING::from(p.as_str()))?;
                            let mut waited = 0;
                            loop {
                                let status = op.Status()?;
                                if status == AsyncStatus::Completed {
                                    let file = op.GetResults()?;
                                    let item: IStorageItem = file.cast()?;
                                    storage_items.push(Some(item));
                                    break;
                                }
                                if status == AsyncStatus::Error || waited > 100 {
                                    break;
                                }
                                waited += 1;
                                std::thread::sleep(std::time::Duration::from_millis(5));
                            }
                        }

                        if !storage_items.is_empty() {
                            let iterable =
                                windows_collections::IIterable::<IStorageItem>::from(storage_items);
                            pkg.SetStorageItemsReadOnly(&iterable)?;
                        }
                    }
                    Ok(())
                },
            );
            let _token = dtm.DataRequested(&handler);
            interop
                .ShowShareUIForWindow(hwnd)
                .map_err(|e| format!("ShowShareUIForWindow failed: {e}"))
        };
        let _ = tx.send(result);
    });

    if let Err(e) = run_res {
        return Err(format!("Failed to schedule Windows Share UI: {e}"));
    }
    rx.await.unwrap_or_else(|_| Err("Share UI channel closed".into()))
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub async fn shelf_share_native(_app: AppHandle, _paths: Vec<String>) -> Result<(), String> {
    Err("Windows Share Sheet only available on Windows".into())
}

#[cfg(target_os = "windows")]
#[tauri::command]
pub fn shelf_send_to_target(target_id: String, paths: Vec<String>) -> Result<(), String> {
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    use windows::core::HSTRING;

    let target = targets_mutex()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .find(|t| t.id == target_id)
        .cloned()
        .ok_or_else(|| "Share target not found".to_string())?;

    if target.kind == "exe" {
        let args = paths
            .iter()
            .map(|p| format!("\"{}\"", p.replace('"', "\\\"")))
            .collect::<Vec<_>>()
            .join(" ");
        unsafe {
            ShellExecuteW(
                None,
                &HSTRING::from("open"),
                &HSTRING::from(target.target.as_str()),
                &HSTRING::from(args.as_str()),
                None,
                SW_SHOWNORMAL,
            );
        }
    } else {
        let joined = paths.join("\n");
        let encoded: String = joined
            .bytes()
            .map(|b| match b {
                b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                    (b as char).to_string()
                }
                _ => format!("%{:02X}", b),
            })
            .collect();
        let url = target.target.replace("{text}", &encoded);
        unsafe {
            ShellExecuteW(
                None,
                &HSTRING::from("open"),
                &HSTRING::from(url.as_str()),
                None,
                None,
                SW_SHOWNORMAL,
            );
        }
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub fn shelf_send_to_target(_target_id: String, _paths: Vec<String>) -> Result<(), String> {
    Err("Only supported on Windows".into())
}
