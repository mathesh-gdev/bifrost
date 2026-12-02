use tauri::{Emitter, Manager};
#[cfg(desktop)]
use tauri::menu::{Menu, MenuItem};
#[cfg(desktop)]
use tauri::tray::TrayIconBuilder;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;
mod bifrost_link;
mod gaming_osd;
mod platform;
mod sync;
mod win_calls_media;
mod win_clipboard;
mod win_png;
mod win_share_shelf;
mod workflows;

/// Cached notification access status so we don't re-poll it on every get_notifications() call.
static NOTIFICATION_ACCESS_GRANTED: AtomicBool = AtomicBool::new(false);

// Windows-only imports (Android builds must not compile Win32 code)
#[cfg(target_os = "windows")]
use windows::Win32::UI::WindowsAndMessaging::{
    AllowSetForegroundWindow, GetForegroundWindow, GetWindowRect, GetWindowLongPtrW, GWL_STYLE, WS_POPUP, WS_CAPTION,
};
#[cfg(target_os = "windows")]
use windows::Win32::UI::WindowsAndMessaging::{ASFW_ANY, SW_SHOWNORMAL};
#[cfg(target_os = "windows")]
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSessionManager,
    GlobalSystemMediaTransportControlsSession,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus,
    GlobalSystemMediaTransportControlsSessionMediaProperties,
};
#[cfg(target_os = "windows")]
use windows::Media::MediaPlaybackAutoRepeatMode;
#[cfg(target_os = "windows")]
use windows_future::{AsyncStatus, IAsyncOperation};
#[cfg(target_os = "windows")]
use windows::Win32::Media::Audio::{
    eRender, eConsole, eMultimedia,
    Endpoints::IAudioEndpointVolume,
    IMMDeviceEnumerator, IMMDevice, IMMDeviceCollection, MMDeviceEnumerator,
    IAudioSessionManager2, IAudioSessionEnumerator, IAudioSessionControl, IAudioSessionControl2,
    ISimpleAudioVolume, AudioSessionState,
    DEVICE_STATE_ACTIVE,
};
#[cfg(target_os = "windows")]
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED, STGM_READ};
#[cfg(target_os = "windows")]
use windows::Win32::System::Com::StructuredStorage::PropVariantToStringAlloc;
#[cfg(target_os = "windows")]
use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
#[cfg(target_os = "windows")]
use windows::Win32::UI::Shell::ShellExecuteW;
#[cfg(target_os = "windows")]
use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
#[cfg(target_os = "windows")]
use windows::Win32::Devices::Display::{
    GetNumberOfPhysicalMonitorsFromHMONITOR, GetPhysicalMonitorsFromHMONITOR,
    GetMonitorBrightness, SetMonitorBrightness, DestroyPhysicalMonitor,
    PHYSICAL_MONITOR,
};
#[cfg(target_os = "windows")]
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromPoint, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTOPRIMARY,
};
#[cfg(target_os = "windows")]
use windows::core::{HSTRING, Interface};
#[cfg(target_os = "windows")]
use windows::Foundation::TypedEventHandler;
#[cfg(target_os = "windows")]
use windows::Storage::Streams::{DataReader, InputStreamOptions};
#[cfg(target_os = "windows")]
use windows::UI::Notifications::Management::{UserNotificationListener, UserNotificationListenerAccessStatus};
#[cfg(target_os = "windows")]
use windows::UI::Notifications::{UserNotification, UserNotificationChangedEventArgs, UserNotificationChangedKind};

#[cfg(target_os = "windows")]
use brightness::blocking::Brightness;


// =============================================================================
// Media Session Types
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaInfo {
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub is_playing: bool,
    pub app_name: Option<String>,
    #[serde(default)]
    pub album_art_data_url: Option<String>,
}

// =============================================================================
// Volume Types
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VolumeInfo {
    pub level: u32,      // 0-100
    pub is_muted: bool,
}

// =============================================================================
// Audio Device Types
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioDevice {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

// =============================================================================
// Audio Session Types (Per-App Volume)
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioSession {
    pub session_id: String,      // Unique session identifier
    pub app_name: String,        // Display name of the app
    pub process_id: u32,         // Windows process ID
    pub volume: f32,             // 0.0 - 1.0
    pub is_muted: bool,
    pub is_active: bool,         // Whether session is currently playing audio
}

// =============================================================================
// Notification Types
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SystemNotification {
    pub id: u32,
    pub app_name: String,
    pub title: String,
    pub body: String,
    pub timestamp: u64,          // Unix timestamp in milliseconds
    pub aumid: Option<String>,   // App User Model ID for activation after Windows dismissal
}

// =============================================================================
// Battery Types
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatteryInfo {
    pub percent: u32,           // 0-100
    pub is_charging: bool,
    pub is_battery_saver: bool,
    pub has_battery: bool,      // false on desktops without a battery
}

// =============================================================================
// Settings Persistence Types
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppearanceSettingsData {
    #[serde(default = "default_mode")]
    pub mode: String,
    #[serde(default = "default_opacity")]
    pub opacity: u32,
    #[serde(default = "default_accent_color")]
    pub accent_color: String,
    #[serde(default = "default_true")]
    pub use_album_accent: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MotionSettingsData {
    #[serde(default = "default_animation_speed")]
    pub animation_speed: f64,
    #[serde(default = "default_reduced_motion")]
    pub reduced_motion_override: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BehaviorSettingsData {
    #[serde(default)]
    pub launch_at_startup: bool,
    #[serde(default)]
    pub pause_other_sessions: bool,
    #[serde(default)]
    pub show_in_fullscreen: bool,
    #[serde(default = "default_time_format")]
    pub time_format: String,
    #[serde(default)]
    pub user_name: String,
    #[serde(default = "default_toggle_shortcut")]
    pub toggle_shortcut: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimerSettingsData {
    #[serde(default)]
    pub last_custom_label: String,
    #[serde(default = "default_custom_minutes")]
    pub last_custom_minutes: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LayoutVisibleTabsData {
    #[serde(default = "default_true")]
    pub timer: bool,
    #[serde(default = "default_true")]
    pub media: bool,
    #[serde(default = "default_true")]
    pub notifications: bool,
    #[serde(default = "default_true")]
    pub link: bool,
    #[serde(default = "default_true")]
    pub calls: bool,
    #[serde(default = "default_true")]
    pub clipboard: bool,
    #[serde(default = "default_true")]
    pub shelf: bool,
    #[serde(default = "default_true")]
    pub settings: bool,
    #[serde(default = "default_true")]
    pub productivity: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LayoutIdleIndicatorsData {
    #[serde(default = "default_true")]
    pub media: bool,
    #[serde(default = "default_true")]
    pub battery: bool,
    #[serde(default = "default_true")]
    pub notifications: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PinnedApp {
    pub name: String,
    pub path: String,
    #[serde(default)]
    pub icon_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LayoutSettingsData {
    #[serde(default)]
    pub visible_tabs: LayoutVisibleTabsData,
    #[serde(default)]
    pub idle_indicators: LayoutIdleIndicatorsData,
    #[serde(default = "default_position_anchor")]
    pub position_anchor: String,
    #[serde(default = "default_position_x_ratio")]
    pub position_x_ratio: f64,
    #[serde(default)]
    pub monitor_name: Option<String>,
    #[serde(default)]
    pub pinned_apps: Vec<PinnedApp>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GamingOsdSettingsData {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_true")]
    pub show_fps: bool,
    #[serde(default = "default_true")]
    pub show_frametime: bool,
    #[serde(default = "default_true")]
    pub show_cpu: bool,
    #[serde(default = "default_true")]
    pub show_gpu: bool,
    #[serde(default = "default_true")]
    pub show_ram: bool,
    #[serde(default = "default_true")]
    pub show_temps: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    #[serde(default)]
    pub appearance: AppearanceSettingsData,
    #[serde(default)]
    pub motion: MotionSettingsData,
    #[serde(default)]
    pub behavior: BehaviorSettingsData,
    #[serde(default)]
    pub timer: TimerSettingsData,
    #[serde(default)]
    pub layout: LayoutSettingsData,
    #[serde(default)]
    pub gaming_osd: GamingOsdSettingsData,
}

fn default_mode() -> String { "island".to_string() }
fn default_opacity() -> u32 { 94 }
fn default_accent_color() -> String { "#7C5CBF".to_string() }
fn default_animation_speed() -> f64 { 1.0 }
fn default_reduced_motion() -> String { "system".to_string() }
fn default_custom_minutes() -> u32 { 25 }
fn default_time_format() -> String { "24h".to_string() }
fn default_toggle_shortcut() -> String { "Alt+B".to_string() }
fn default_true() -> bool { true }
fn default_position_anchor() -> String { "center".to_string() }
fn default_position_x_ratio() -> f64 { 0.5 }

impl Default for AppearanceSettingsData {
    fn default() -> Self {
        Self { mode: default_mode(), opacity: default_opacity(), accent_color: default_accent_color(), use_album_accent: true }
    }
}
impl Default for MotionSettingsData {
    fn default() -> Self {
        Self { animation_speed: default_animation_speed(), reduced_motion_override: default_reduced_motion() }
    }
}
impl Default for BehaviorSettingsData {
    fn default() -> Self {
        Self {
            launch_at_startup: false,
            pause_other_sessions: false,
            show_in_fullscreen: false,
            time_format: default_time_format(),
            user_name: String::new(),
            toggle_shortcut: default_toggle_shortcut(),
        }
    }
}
impl Default for TimerSettingsData {
    fn default() -> Self {
        Self { last_custom_label: String::new(), last_custom_minutes: default_custom_minutes() }
    }
}
impl Default for LayoutVisibleTabsData {
    fn default() -> Self {
        Self {
            timer: true,
            media: true,
            notifications: true,
            link: true,
            calls: true,
            clipboard: true,
            shelf: true,
            settings: true,
            productivity: true,
        }
    }
}
impl Default for LayoutIdleIndicatorsData {
    fn default() -> Self {
        Self { media: true, battery: true, notifications: true }
    }
}
impl Default for LayoutSettingsData {
    fn default() -> Self {
        Self {
            visible_tabs: LayoutVisibleTabsData::default(),
            idle_indicators: LayoutIdleIndicatorsData::default(),
            position_anchor: default_position_anchor(),
            position_x_ratio: default_position_x_ratio(),
            monitor_name: None,
            pinned_apps: Vec::new(),
        }
    }
}
impl Default for GamingOsdSettingsData {
    fn default() -> Self {
        Self {
            enabled: false,
            show_fps: true,
            show_frametime: true,
            show_cpu: true,
            show_gpu: true,
            show_ram: true,
            show_temps: true,
        }
    }
}
impl Default for AppSettings {
    fn default() -> Self {
        Self {
            appearance: AppearanceSettingsData::default(),
            motion: MotionSettingsData::default(),
            behavior: BehaviorSettingsData::default(),
            timer: TimerSettingsData::default(),
            layout: LayoutSettingsData::default(),
            gaming_osd: GamingOsdSettingsData::default(),
        }
    }
}

fn settings_path() -> std::path::PathBuf {
    let app_data = std::env::var("APPDATA").unwrap_or_else(|_| ".".to_string());
    std::path::Path::new(&app_data).join("Bifrost").join("settings.json")
}

#[tauri::command]
fn load_settings() -> Result<AppSettings, String> {
    let path = settings_path();
    if !path.exists() {
        return Ok(AppSettings::default());
    }
    let content = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    match serde_json::from_str::<AppSettings>(&content) {
        Ok(mut settings) => {
            settings.layout.visible_tabs.settings = true;
            Ok(settings)
        }
        Err(e) => {
            // Preserve the corrupt file for diagnostics instead of silently
            // resetting on top of it; degrade to defaults so the UI still loads.
            let backup = path.with_extension("json.corrupt");
            eprintln!(
                "[Bifrost] settings.json is corrupt ({e}); preserved as {} and loading defaults",
                backup.display()
            );
            let _ = std::fs::rename(&path, &backup);
            Ok(AppSettings::default())
        }
    }
}

fn write_settings_atomic(settings: &AppSettings) -> Result<(), String> {
    let path = settings_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    // Write-then-rename so a crash mid-write can never truncate settings.json
    // (fs::rename replaces the destination atomically, incl. on Windows).
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, json).map_err(|e| e.to_string())?;
    if let Err(e) = std::fs::rename(&tmp, &path) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e.to_string());
    }
    Ok(())
}

#[tauri::command]
fn save_settings(app: tauri::AppHandle, mut settings: AppSettings) -> Result<(), String> {
    settings.layout.visible_tabs.settings = true;
    write_settings_atomic(&settings)?;
    let _ = app.emit("settings-changed", &settings);
    Ok(())
}

#[tauri::command]
fn update_appearance_settings(
    app: tauri::AppHandle,
    appearance: AppearanceSettingsData,
) -> Result<AppSettings, String> {
    let mut settings = load_settings().unwrap_or_default();
    settings.appearance = appearance;
    settings.layout.visible_tabs.settings = true;
    write_settings_atomic(&settings)?;
    let _ = app.emit("settings-changed", &settings);
    Ok(settings)
}

// =============================================================================
// Accent Color Extraction Types
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AccentColorResult {
    pub r: u8,
    pub g: u8,
    pub b: u8,
}

// =============================================================================
// Media Timeline & Playback Info Types
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaTimeline {
    pub position_ms: u64,
    pub duration_ms: u64,
    pub can_seek: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaPlaybackInfo {
    pub repeat_mode: String,
    pub is_shuffle: bool,
}

// =============================================================================
// Async Helpers - Poll Windows IAsyncOperation until complete
// =============================================================================

/// Max iterations for polling Windows async operations.
/// 30 iterations * 5ms = 150ms max block per operation (down from 100 * 10ms = 1s).
const POLL_MAX_ITERS: usize = 30;
const POLL_SLEEP_MS: u64 = 5;

/// Ensure COM is initialized on the current thread (multithreaded apartment).
/// Required because blocking commands run on runtime worker threads (not the
/// COM-initialized main thread). Safe to call repeatedly; a different existing
/// apartment mode (RPC_E_CHANGED_MODE) is ignored.
#[cfg(target_os = "windows")]
fn ensure_com_initialized() {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
}

#[cfg(not(target_os = "windows"))]
fn ensure_com_initialized() {}

#[cfg(target_os = "windows")]
pub(crate) fn poll_session_manager() -> Result<GlobalSystemMediaTransportControlsSessionManager, String> {
    ensure_com_initialized();
    let op = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
        .map_err(|e| format!("Failed to request session manager: {}", e))?;

    for _ in 0..POLL_MAX_ITERS {
        let status = op.Status().map_err(|e| format!("Failed to get status: {}", e))?;
        if status == AsyncStatus::Completed {
            return op.GetResults().map_err(|e| format!("Failed to get results: {}", e));
        }
        if status == AsyncStatus::Error {
            return Err("Async operation failed".to_string());
        }
        thread::sleep(Duration::from_millis(POLL_SLEEP_MS));
    }
    Err("Timeout waiting for session manager".to_string())
}

#[cfg(target_os = "windows")]
fn poll_media_properties(session: &GlobalSystemMediaTransportControlsSession)
    -> Result<GlobalSystemMediaTransportControlsSessionMediaProperties, String>
{
    let op = session.TryGetMediaPropertiesAsync()
        .map_err(|e| format!("Failed to request media properties: {}", e))?;

    for _ in 0..POLL_MAX_ITERS {
        let status = op.Status().map_err(|e| format!("Failed to get status: {}", e))?;
        if status == AsyncStatus::Completed {
            return op.GetResults().map_err(|e| format!("Failed to get results: {}", e));
        }
        if status == AsyncStatus::Error {
            return Err("Async operation failed".to_string());
        }
        thread::sleep(Duration::from_millis(POLL_SLEEP_MS));
    }
    Err("Timeout waiting for media properties".to_string())
}

#[cfg(target_os = "windows")]
pub(crate) fn poll_bool_op(op: IAsyncOperation<bool>) -> Result<bool, String> {
    for _ in 0..POLL_MAX_ITERS {
        let status = op.Status().map_err(|e| format!("Failed to get status: {}", e))?;
        if status == AsyncStatus::Completed {
            return op.GetResults().map_err(|e| format!("Failed to get results: {}", e));
        }
        if status == AsyncStatus::Error {
            return Err("Async operation failed".to_string());
        }
        thread::sleep(Duration::from_millis(POLL_SLEEP_MS));
    }
    Err("Timeout waiting for operation".to_string())
}

/// Set click-through mode for the window
/// When enabled, mouse events pass through the window to apps behind it
#[cfg(desktop)]
#[tauri::command]
fn set_click_through(window: tauri::Window, ignore: bool) -> Result<(), String> {
    window
        .set_ignore_cursor_events(ignore)
        .map_err(|e| format!("Failed to set click-through: {}", e))
}

#[cfg(not(desktop))]
#[tauri::command]
fn set_click_through(_window: tauri::Window, _ignore: bool) -> Result<(), String> {
    Err("Click-through not supported on mobile".to_string())
}

/// Resize window to specified dimensions
#[cfg(desktop)]
#[tauri::command]
fn resize_window(window: tauri::Window, width: f64, height: f64) -> Result<(), String> {
    if width <= 0.0 || height <= 0.0 {
        return Err("Invalid dimensions".to_string());
    }
    window
        .set_size(tauri::Size::Logical(tauri::LogicalSize { width, height }))
        .map_err(|e| format!("Failed to resize: {}", e))
}

#[cfg(not(desktop))]
#[tauri::command]
fn resize_window(_window: tauri::Window, _width: f64, _height: f64) -> Result<(), String> {
    Err("Window resize not supported on mobile".to_string())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfoDto {
    pub name: String,
    pub label: String,
    pub width: u32,
    pub height: u32,
    pub is_primary: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PillDragBounds {
    pub start_x: i32,
    pub y: i32,
    pub width: u32,
    pub scale_factor: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PillDragResult {
    pub monitor_name: Option<String>,
    pub x_ratio: f64,
}

#[cfg(desktop)]
fn effective_x_ratio(layout: &LayoutSettingsData) -> f64 {
    match layout.position_anchor.as_str() {
        "left" => 0.14,
        "right" => 0.86,
        "custom" => layout.position_x_ratio.clamp(0.0, 1.0),
        _ => 0.5,
    }
}

#[cfg(desktop)]
fn resolve_target_monitor(window: &tauri::Window, preferred_name: Option<&str>) -> Option<tauri::Monitor> {
    if let Some(target) = preferred_name.filter(|s| !s.is_empty())
        && let Ok(monitors) = window.available_monitors()
        && let Some(found) = monitors
            .into_iter()
            .find(|m| m.name().map(|n| n.as_str() == target).unwrap_or(false))
    {
        return Some(found);
    }
    window
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| window.current_monitor().ok().flatten())
}

#[cfg(desktop)]
fn apply_monitor_window_position(
    window: &tauri::Window,
    width_logical: f64,
    monitor_name: Option<&str>,
    x_ratio: f64,
) -> Result<(), String> {
    let monitor = resolve_target_monitor(window, monitor_name)
        .ok_or_else(|| "No monitor found".to_string())?;
    let mon_pos = monitor.position();
    let mon_size = monitor.size();
    let scale = monitor.scale_factor();
    let win_w_phys = (width_logical * scale).round() as i32;
    let mon_w = mon_size.width as i32;
    let desired_center = mon_pos.x as f64 + (mon_w as f64) * x_ratio.clamp(0.0, 1.0);
    let max_x = mon_pos.x + (mon_w - win_w_phys).max(0);
    let x = ((desired_center - (win_w_phys as f64) / 2.0).round() as i32).clamp(mon_pos.x, max_x);
    window
        .set_position(tauri::Position::Physical(tauri::PhysicalPosition { x, y: mon_pos.y }))
        .map_err(|e| format!("Failed to position: {}", e))
}

#[cfg(desktop)]
#[tauri::command]
fn list_monitors(window: tauri::Window) -> Vec<MonitorInfoDto> {
    let primary_name = window
        .primary_monitor()
        .ok()
        .flatten()
        .and_then(|m| m.name().cloned());
    let Ok(monitors) = window.available_monitors() else {
        return Vec::new();
    };
    monitors
        .into_iter()
        .enumerate()
        .map(|(idx, m)| {
            let name = m.name().cloned().unwrap_or_else(|| format!("display-{idx}"));
            let is_primary = primary_name.as_deref() == Some(name.as_str());
            let size = m.size();
            let scale = m.scale_factor();
            let lw = (size.width as f64 / scale).round() as u32;
            let lh = (size.height as f64 / scale).round() as u32;
            let label = if is_primary {
                format!("Display {} ({}x{}) · Primary", idx + 1, lw, lh)
            } else {
                format!("Display {} ({}x{})", idx + 1, lw, lh)
            };
            MonitorInfoDto {
                name,
                label,
                width: lw,
                height: lh,
                is_primary,
            }
        })
        .collect()
}

#[cfg(not(desktop))]
#[tauri::command]
fn list_monitors() -> Vec<MonitorInfoDto> {
    Vec::new()
}

#[cfg(desktop)]
#[tauri::command]
fn get_pill_drag_bounds(window: tauri::Window) -> Result<PillDragBounds, String> {
    let pos = window.outer_position().map_err(|e| format!("Failed to get window position: {e}"))?;
    let size = window.outer_size().map_err(|e| format!("Failed to get window size: {e}"))?;
    let scale = window
        .current_monitor()
        .ok()
        .flatten()
        .map(|m| m.scale_factor())
        .unwrap_or(1.0);
    Ok(PillDragBounds {
        start_x: pos.x,
        y: pos.y,
        width: size.width,
        scale_factor: scale,
    })
}

#[cfg(not(desktop))]
#[tauri::command]
fn get_pill_drag_bounds() -> Result<PillDragBounds, String> {
    Err("Not supported on mobile".to_string())
}

#[cfg(desktop)]
#[tauri::command]
fn move_pill_x(window: tauri::Window, physical_x: i32) -> Result<PillDragResult, String> {
    let size = window.outer_size().map_err(|e| format!("Failed to get window size: {e}"))?;
    let win_w = size.width as i32;
    let center_x = physical_x + win_w / 2;
    let monitors = window.available_monitors().map_err(|e| format!("Failed to list monitors: {e}"))?;
    let target = monitors
        .iter()
        .find(|m| {
            let p = m.position();
            let s = m.size();
            center_x >= p.x && center_x <= p.x + s.width as i32
        })
        .or_else(|| {
            monitors.iter().min_by_key(|m| {
                let p = m.position();
                let s = m.size();
                let mid = p.x + (s.width as i32) / 2;
                (center_x - mid).abs()
            })
        })
        .cloned()
        .ok_or_else(|| "No monitor found".to_string())?;

    let mon_pos = target.position();
    let mon_w = target.size().width as i32;
    let max_x = mon_pos.x + (mon_w - win_w).max(0);
    let clamped_x = physical_x.clamp(mon_pos.x, max_x);
    window
        .set_position(tauri::Position::Physical(tauri::PhysicalPosition {
            x: clamped_x,
            y: mon_pos.y,
        }))
        .map_err(|e| format!("Failed to move pill: {e}"))?;

    let clamped_center = clamped_x as f64 + (win_w as f64) / 2.0;
    let x_ratio = ((clamped_center - mon_pos.x as f64) / (mon_w.max(1) as f64)).clamp(0.0, 1.0);
    Ok(PillDragResult {
        monitor_name: target.name().cloned(),
        x_ratio,
    })
}

#[cfg(not(desktop))]
#[tauri::command]
fn move_pill_x() -> Result<PillDragResult, String> {
    Err("Not supported on mobile".to_string())
}

/// Position window according to saved monitor and horizontal anchor
#[cfg(desktop)]
#[tauri::command]
fn position_window(window: tauri::Window) -> Result<(), String> {
    let scale_factor = window
        .current_monitor()
        .ok()
        .flatten()
        .map(|m| m.scale_factor())
        .unwrap_or(1.0);
    let window_size = window
        .outer_size()
        .map_err(|e| format!("Failed to get window size: {}", e))?;
    let w = window_size.width as f64 / scale_factor;
    let saved = load_settings().unwrap_or_default();
    let ratio = effective_x_ratio(&saved.layout);
    apply_monitor_window_position(&window, w, saved.layout.monitor_name.as_deref(), ratio)
}

#[cfg(not(desktop))]
#[tauri::command]
fn position_window(_window: tauri::Window) -> Result<(), String> {
    Err("Window positioning not supported on mobile".to_string())
}

/// Check if the foreground window is "content" fullscreen (video/game), not just window fullscreen.
/// We want: YouTube/Netflix video fullscreen, games → true.
/// We don't want: browser F11 fullscreen, any app maximized/fullscreen → false.
/// Uses window style: WS_POPUP or borderless (no caption) = content fullscreen; normal caption = window fullscreen.
#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn is_foreground_fullscreen() -> Result<bool, String> {
    unsafe {
        // Get foreground window handle
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return Ok(false);
        }

        // Get window rectangle
        let mut rect = windows::Win32::Foundation::RECT::default();
        if GetWindowRect(hwnd, &mut rect).is_err() {
            return Ok(false);
        }

        let w = rect.right - rect.left;
        let h = rect.bottom - rect.top;

        // Compare against the primary monitor (where the pill lives)
        let origin = windows::Win32::Foundation::POINT { x: 0, y: 0 };
        let hmonitor = MonitorFromPoint(origin, MONITOR_DEFAULTTOPRIMARY);
        if hmonitor.is_invalid() {
            return Ok(false);
        }

        let mut info = MONITORINFO::default();
        info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        if !GetMonitorInfoW(hmonitor, &mut info).as_bool() {
            return Ok(false);
        }
        let mon_w = info.rcMonitor.right - info.rcMonitor.left;
        let mon_h = info.rcMonitor.bottom - info.rcMonitor.top;

        // Must cover 90%+ of monitor to be considered fullscreen at all
        let threshold_w = (mon_w * 90) / 100;
        let threshold_h = (mon_h * 90) / 100;
        if w < threshold_w || h < threshold_h {
            return Ok(false);
        }

        // Distinguish content fullscreen (video/game) from window fullscreen (browser F11, app maximized).
        // Content fullscreen: WS_POPUP (games, many video players) or borderless (no WS_CAPTION).
        // Window fullscreen: normal window with caption (browser F11, VS Code fullscreen, etc.).
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
        if style == 0 {
            return Ok(false);
        }
        let style = style as u32;

        let is_popup = (style & WS_POPUP.0) != 0;
        let has_caption = (style & WS_CAPTION.0) != 0;

        // Content fullscreen: popup style (common for games/video) or borderless (no title bar)
        let content_fullscreen = is_popup || !has_caption;
        Ok(content_fullscreen)
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
fn is_foreground_fullscreen() -> Result<bool, String> {
    Ok(false)
}

/// Foreground-app context for Prism. Carries ONLY the active window's title and
/// executable name — no screenshots, no content scraping, nothing persisted.
#[derive(serde::Serialize, Default)]
struct ForegroundApp {
    title: String,
    #[serde(rename = "processName")]
    process_name: String,
    available: bool,
}

/// Returns the foreground window's title + exe name so Prism can be context-aware
/// ("knows what you're working on") privately. Skips our own overlay implicitly —
/// the pill is a no-activate window, so it rarely becomes foreground.
#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn get_foreground_app() -> ForegroundApp {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::Foundation::CloseHandle;
    use windows::core::PWSTR;

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return ForegroundApp::default();
        }

        // Window title (truncated below for privacy/size).
        let len = GetWindowTextLengthW(hwnd);
        let mut title = String::new();
        if len > 0 {
            let mut buf = vec![0u16; (len + 1) as usize];
            let copied = GetWindowTextW(hwnd, &mut buf);
            if copied > 0 {
                title = String::from_utf16_lossy(&buf[..copied as usize]);
            }
        }

        // Executable name (basename) from the owning process.
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        let mut process_name = String::new();
        if pid != 0 {
            if let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                if !handle.is_invalid() {
                    let mut buf = vec![0u16; 260];
                    let mut size = buf.len() as u32;
                    if QueryFullProcessImageNameW(
                        handle,
                        PROCESS_NAME_WIN32,
                        PWSTR(buf.as_mut_ptr()),
                        &mut size,
                    )
                    .is_ok()
                        && size > 0
                    {
                        let full = String::from_utf16_lossy(&buf[..size as usize]);
                        process_name = full
                            .rsplit(|c| c == '\\' || c == '/')
                            .next()
                            .unwrap_or(&full)
                            .to_string();
                    }
                    let _ = CloseHandle(handle);
                }
            }
        }

        let title: String = title.chars().take(140).collect();
        ForegroundApp {
            title,
            process_name,
            available: true,
        }
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn get_foreground_app() -> ForegroundApp {
    ForegroundApp::default()
}

#[derive(Debug, Clone, serde::Serialize)]
struct RecentAppInfo {
    id: String,
    name: String,
    title: String,
    #[serde(rename = "exePath")]
    exe_path: String,
    hwnd: usize,
    #[serde(rename = "iconDataUrl")]
    icon_data_url: Option<String>,
}

static RECENT_APPS: once_cell::sync::Lazy<std::sync::Mutex<Vec<RecentAppInfo>>> =
    once_cell::sync::Lazy::new(|| std::sync::Mutex::new(Vec::new()));

#[cfg(target_os = "windows")]
static RECENT_APP_ICONS: once_cell::sync::Lazy<std::sync::Mutex<std::collections::HashMap<String, Option<String>>>> =
    once_cell::sync::Lazy::new(|| std::sync::Mutex::new(std::collections::HashMap::new()));

#[cfg(target_os = "windows")]
fn png_crc32(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &b in data {
        crc ^= b as u32;
        for _ in 0..8 {
            let mask = (crc & 1).wrapping_neg();
            crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
        }
    }
    !crc
}

#[cfg(target_os = "windows")]
fn append_png_chunk(out: &mut Vec<u8>, chunk_type: [u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    out.extend_from_slice(&chunk_type);
    out.extend_from_slice(data);
    let mut crc_buf = Vec::with_capacity(4 + data.len());
    crc_buf.extend_from_slice(&chunk_type);
    crc_buf.extend_from_slice(data);
    out.extend_from_slice(&png_crc32(&crc_buf).to_be_bytes());
}

#[cfg(target_os = "windows")]
fn encode_rgba_png(width: u32, height: u32, rgba: &[u8]) -> Option<Vec<u8>> {
    let expected_len = (width as usize).checked_mul(height as usize)?.checked_mul(4)?;
    if rgba.len() != expected_len || width == 0 || height == 0 {
        return None;
    }

    let row_bytes = width as usize * 4 + 1;
    let raw_len = row_bytes.checked_mul(height as usize)?;
    if raw_len > 65535 {
        return None;
    }

    let mut raw = Vec::with_capacity(raw_len);
    for row in 0..(height as usize) {
        raw.push(0); // PNG filter type: None
        let start = row * width as usize * 4;
        raw.extend_from_slice(&rgba[start..start + width as usize * 4]);
    }

    // Adler-32 over raw scanlines
    let mut s1: u32 = 1;
    let mut s2: u32 = 0;
    for &b in &raw {
        s1 = (s1 + b as u32) % 65521;
        s2 = (s2 + s1) % 65521;
    }
    let adler = (s2 << 16) | s1;

    // Valid zlib stream with single stored DEFLATE block
    let mut idat = Vec::with_capacity(raw.len() + 11);
    idat.push(0x78);
    idat.push(0x01);
    idat.push(0x01);
    let len_u16 = raw.len() as u16;
    idat.extend_from_slice(&len_u16.to_le_bytes());
    idat.extend_from_slice(&(!len_u16).to_le_bytes());
    idat.extend_from_slice(&raw);
    idat.extend_from_slice(&adler.to_be_bytes());

    let mut png = Vec::with_capacity(idat.len() + 64);
    png.extend_from_slice(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]);
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&width.to_be_bytes());
    ihdr.extend_from_slice(&height.to_be_bytes());
    ihdr.extend_from_slice(&[8, 6, 0, 0, 0]);
    append_png_chunk(&mut png, *b"IHDR", &ihdr);
    append_png_chunk(&mut png, *b"IDAT", &idat);
    append_png_chunk(&mut png, *b"IEND", &[]);
    Some(png)
}

#[cfg(target_os = "windows")]
fn extract_shell_app_metadata(exe_path: &str) -> (String, Option<String>) {
    use base64::Engine;
    use windows::core::PCWSTR;
    use windows::Win32::Graphics::Gdi::{
        DeleteObject, GetDC, GetDIBits, ReleaseDC, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
        DIB_RGB_COLORS, HGDIOBJ,
    };
    use windows::Win32::Storage::FileSystem::FILE_FLAGS_AND_ATTRIBUTES;
    use windows::Win32::UI::Shell::{
        SHGetFileInfoW, SHFILEINFOW, SHGFI_DISPLAYNAME, SHGFI_ICON, SHGFI_LARGEICON,
    };
    use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, GetIconInfo, ICONINFO};

    let fallback_name = std::path::Path::new(exe_path)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("App")
        .to_string();

    let wide_path: Vec<u16> = exe_path.encode_utf16().chain(std::iter::once(0)).collect();
    let mut shfi = SHFILEINFOW::default();

    let icon_data_url = unsafe {
        let ok = SHGetFileInfoW(
            PCWSTR(wide_path.as_ptr()),
            FILE_FLAGS_AND_ATTRIBUTES(0),
            Some(&mut shfi),
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON | SHGFI_DISPLAYNAME,
        );
        if ok == 0 {
            return (fallback_name, None);
        }

        let mut png_data_url = None;
        if !shfi.hIcon.is_invalid() {
            let mut icon_info = ICONINFO::default();
            if GetIconInfo(shfi.hIcon, &mut icon_info).is_ok() {
                if !icon_info.hbmColor.is_invalid() {
                    let hdc = GetDC(None);
                    if !hdc.is_invalid() {
                        const SIZE: i32 = 32;
                        let mut bmi = BITMAPINFO::default();
                        bmi.bmiHeader = BITMAPINFOHEADER {
                            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                            biWidth: SIZE,
                            biHeight: -SIZE,
                            biPlanes: 1,
                            biBitCount: 32,
                            biCompression: BI_RGB.0,
                            ..Default::default()
                        };
                        let mut bgra = vec![0u8; (SIZE * SIZE * 4) as usize];
                        let copied = GetDIBits(
                            hdc,
                            icon_info.hbmColor,
                            0,
                            SIZE as u32,
                            Some(bgra.as_mut_ptr() as *mut _),
                            &mut bmi,
                            DIB_RGB_COLORS,
                        );
                        if copied > 0 {
                            let has_alpha = bgra.chunks_exact(4).any(|px| px[3] != 0);
                            if !has_alpha && !icon_info.hbmMask.is_invalid() {
                                let mut mask_bgra = vec![0u8; (SIZE * SIZE * 4) as usize];
                                let mask_copied = GetDIBits(
                                    hdc,
                                    icon_info.hbmMask,
                                    0,
                                    SIZE as u32,
                                    Some(mask_bgra.as_mut_ptr() as *mut _),
                                    &mut bmi,
                                    DIB_RGB_COLORS,
                                );
                                if mask_copied > 0 {
                                    for (px, mpx) in bgra.chunks_exact_mut(4).zip(mask_bgra.chunks_exact(4)) {
                                        px[3] = if mpx[0] == 0 { 255 } else { 0 };
                                    }
                                }
                            } else if !has_alpha {
                                for px in bgra.chunks_exact_mut(4) {
                                    px[3] = if px[0] != 0 || px[1] != 0 || px[2] != 0 { 255 } else { 0 };
                                }
                            }

                            let mut rgba = vec![0u8; bgra.len()];
                            for (dst, src) in rgba.chunks_exact_mut(4).zip(bgra.chunks_exact(4)) {
                                dst[0] = src[2];
                                dst[1] = src[1];
                                dst[2] = src[0];
                                dst[3] = src[3];
                            }

                            if let Some(png) = encode_rgba_png(SIZE as u32, SIZE as u32, &rgba) {
                                let b64 = base64::engine::general_purpose::STANDARD.encode(&png);
                                png_data_url = Some(format!("data:image/png;base64,{}", b64));
                            }
                        }
                        let _ = ReleaseDC(None, hdc);
                    }
                }
                if !icon_info.hbmColor.is_invalid() {
                    let _ = DeleteObject(HGDIOBJ(icon_info.hbmColor.0));
                }
                if !icon_info.hbmMask.is_invalid() {
                    let _ = DeleteObject(HGDIOBJ(icon_info.hbmMask.0));
                }
            }
            let _ = DestroyIcon(shfi.hIcon);
        }

        let end = shfi
            .szDisplayName
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(shfi.szDisplayName.len());
        let display = String::from_utf16_lossy(&shfi.szDisplayName[..end]).trim().to_string();
        let cleaned = if let Some(stripped) = display.strip_suffix(".exe").or_else(|| display.strip_suffix(".EXE")) {
            stripped.trim().to_string()
        } else {
            display
        };
        let app_name = if cleaned.is_empty() { fallback_name } else { cleaned };
        return (app_name, png_data_url);
    };
    #[allow(unreachable_code)]
    (String::new(), icon_data_url)
}

#[cfg(target_os = "windows")]
fn extract_exe_icon_data_url(exe_path: &str) -> Option<String> {
    extract_shell_app_metadata(exe_path).1
}

#[cfg(not(target_os = "windows"))]
fn extract_exe_icon_data_url(_exe_path: &str) -> Option<String> {
    None
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledMediaPlayer {
    pub id: String,
    pub name: String,
    pub exe_path: String,
    pub icon_data_url: Option<String>,
}

#[cfg(target_os = "windows")]
fn find_exe_recursive(dir: &std::path::Path, target_exe: &str, depth: usize) -> Option<std::path::PathBuf> {
    let entries = std::fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() {
            if path
                .file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.eq_ignore_ascii_case(target_exe))
                .unwrap_or(false)
            {
                return Some(path);
            }
        } else if depth > 0 && path.is_dir() {
            if let Some(found) = find_exe_recursive(&path, target_exe, depth - 1) {
                return Some(found);
            }
        }
    }
    None
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn scan_installed_media_players() -> Result<Vec<InstalledMediaPlayer>, String> {
    use std::collections::HashSet;
    use std::path::PathBuf;

    struct KnownPlayer {
        id: &'static str,
        name: &'static str,
        exe_names: &'static [&'static str],
        relative_paths: &'static [&'static str],
    }

    const KNOWN_PLAYERS: &[KnownPlayer] = &[
        KnownPlayer {
            id: "spotify",
            name: "Spotify",
            exe_names: &["Spotify.exe"],
            relative_paths: &[
                "Spotify\\Spotify.exe",
                "Programs\\Spotify\\Spotify.exe",
                "Microsoft\\WindowsApps\\Spotify.exe",
            ],
        },
        KnownPlayer {
            id: "vlc",
            name: "VLC media player",
            exe_names: &["vlc.exe"],
            relative_paths: &[
                "VideoLAN\\VLC\\vlc.exe",
                "Programs\\VideoLAN\\VLC\\vlc.exe",
            ],
        },
        KnownPlayer {
            id: "foobar2000",
            name: "foobar2000",
            exe_names: &["foobar2000.exe"],
            relative_paths: &[
                "foobar2000\\foobar2000.exe",
                "Programs\\foobar2000\\foobar2000.exe",
            ],
        },
        KnownPlayer {
            id: "aimp",
            name: "AIMP",
            exe_names: &["AIMP.exe"],
            relative_paths: &[
                "AIMP\\AIMP.exe",
                "Programs\\AIMP\\AIMP.exe",
            ],
        },
        KnownPlayer {
            id: "musicbee",
            name: "MusicBee",
            exe_names: &["MusicBee.exe"],
            relative_paths: &[
                "MusicBee\\MusicBee.exe",
                "Programs\\MusicBee\\MusicBee.exe",
            ],
        },
        KnownPlayer {
            id: "potplayer",
            name: "PotPlayer",
            exe_names: &["PotPlayerMini64.exe", "PotPlayerMini.exe"],
            relative_paths: &[
                "DAUM\\PotPlayer\\PotPlayerMini64.exe",
                "DAUM\\PotPlayer\\PotPlayerMini.exe",
                "Programs\\DAUM\\PotPlayer\\PotPlayerMini64.exe",
            ],
        },
        KnownPlayer {
            id: "wmplayer",
            name: "Windows Media Player",
            exe_names: &["wmplayer.exe"],
            relative_paths: &[
                "Windows Media Player\\wmplayer.exe",
            ],
        },
    ];

    let roots: Vec<PathBuf> = [
        "ProgramFiles",
        "ProgramFiles(x86)",
        "LOCALAPPDATA",
        "APPDATA",
    ]
    .iter()
    .filter_map(|key| std::env::var_os(key))
    .map(PathBuf::from)
    .filter(|p| p.is_dir())
    .collect();

    let path_dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|v| std::env::split_paths(&v).filter(|p| p.is_dir()).collect())
        .unwrap_or_default();

    let mut seen_ids = HashSet::new();
    let mut seen_paths = HashSet::new();
    let mut players = Vec::new();

    for player in KNOWN_PLAYERS {
        let mut found_path: Option<PathBuf> = None;

        'search: for root in &roots {
            for rel in player.relative_paths {
                let candidate = root.join(rel);
                if candidate.is_file() {
                    found_path = Some(candidate);
                    break 'search;
                }
            }
        }

        if found_path.is_none() {
            'path_search: for dir in &path_dirs {
                for exe in player.exe_names {
                    let candidate = dir.join(exe);
                    if candidate.is_file() {
                        found_path = Some(candidate);
                        break 'path_search;
                    }
                }
            }
        }

        if found_path.is_none() {
            'shallow: for root in &roots {
                let scan_root = if root
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(|n| n.eq_ignore_ascii_case("Local"))
                    .unwrap_or(false)
                {
                    let programs = root.join("Programs");
                    if programs.is_dir() { programs } else { root.clone() }
                } else {
                    root.clone()
                };
                for exe in player.exe_names {
                    if let Some(found) = find_exe_recursive(&scan_root, exe, 1) {
                        found_path = Some(found);
                        break 'shallow;
                    }
                }
            }
        }

        if let Some(path) = found_path {
            let exe_str = path.to_string_lossy().into_owned();
            let norm_path = exe_str.to_ascii_lowercase();
            if seen_ids.insert(player.id.to_string()) && seen_paths.insert(norm_path) {
                let icon_data_url = extract_exe_icon_data_url(&exe_str);
                players.push(InstalledMediaPlayer {
                    id: player.id.to_string(),
                    name: player.name.to_string(),
                    exe_path: exe_str,
                    icon_data_url,
                });
            }
        }
    }

    Ok(players)
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
fn scan_installed_media_players() -> Result<Vec<InstalledMediaPlayer>, String> {
    Ok(Vec::new())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn launch_media_player(exe_path: String) -> Result<(), String> {
    let trimmed = exe_path.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err("Invalid executable path".to_string());
    }
    let path = std::path::Path::new(trimmed);
    let is_exe = path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.eq_ignore_ascii_case("exe"))
        .unwrap_or(false);
    if !is_exe || !path.is_absolute() || !path.is_file() {
        return Err("Media player executable not found".to_string());
    }
    std::process::Command::new(path)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Failed to launch media player: {e}"))
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
fn launch_media_player(_exe_path: String) -> Result<(), String> {
    Err("Launching media players is only supported on Windows".to_string())
}

#[tauri::command]
fn get_system_user_name() -> String {
    std::env::var("USERNAME")
        .or_else(|_| std::env::var("USER"))
        .unwrap_or_default()
        .trim()
        .to_string()
}

#[cfg(target_os = "windows")]
fn query_pid_exe_path(pid: u32) -> Option<String> {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };

    if pid == 0 {
        return None;
    }
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        if handle.is_invalid() {
            return None;
        }
        let mut buf = vec![0u16; 520];
        let mut size = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            PWSTR(buf.as_mut_ptr()),
            &mut size,
        )
        .is_ok();
        let _ = CloseHandle(handle);
        if ok && size > 0 {
            Some(String::from_utf16_lossy(&buf[..size as usize]))
        } else {
            None
        }
    }
}

#[cfg(target_os = "windows")]
fn spawn_recent_apps_tracker() {
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumChildWindows, GetClassNameW, GetForegroundWindow, GetWindowTextLengthW,
        GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible,
    };

    struct ChildPidSearch {
        host_pid: u32,
        child_pid: u32,
    }

    unsafe extern "system" fn find_child_pid(hwnd: HWND, lparam: LPARAM) -> BOOL {
        unsafe {
            let ctx = &mut *(lparam.0 as *mut ChildPidSearch);
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid != 0 && pid != ctx.host_pid {
                ctx.child_pid = pid;
                return BOOL(0);
            }
            BOOL(1)
        }
    }

    std::thread::spawn(move || {
        let self_pid = std::process::id();
        loop {
            std::thread::sleep(std::time::Duration::from_millis(750));

            let sample = unsafe {
                let hwnd = GetForegroundWindow();
                if hwnd.0.is_null() || !IsWindowVisible(hwnd).as_bool() {
                    continue;
                }

                let mut class_buf = [0u16; 128];
                let class_len = GetClassNameW(hwnd, &mut class_buf);
                let class_name = if class_len > 0 {
                    String::from_utf16_lossy(&class_buf[..class_len as usize])
                } else {
                    String::new()
                };
                if matches!(
                    class_name.as_str(),
                    "Shell_TrayWnd" | "Shell_SecondaryTrayWnd" | "Progman" | "WorkerW"
                ) {
                    continue;
                }

                let mut pid: u32 = 0;
                GetWindowThreadProcessId(hwnd, Some(&mut pid));
                if pid == 0 || pid == self_pid {
                    continue;
                }

                let Some(mut exe_path) = query_pid_exe_path(pid) else {
                    continue;
                };

                if exe_path
                    .rsplit(|c| c == '\\' || c == '/')
                    .next()
                    .map(|f| f.eq_ignore_ascii_case("ApplicationFrameHost.exe"))
                    .unwrap_or(false)
                {
                    let mut search = ChildPidSearch {
                        host_pid: pid,
                        child_pid: 0,
                    };
                    let _ = EnumChildWindows(
                        Some(hwnd),
                        Some(find_child_pid),
                        LPARAM(&mut search as *mut _ as isize),
                    );
                    if search.child_pid != 0 {
                        if let Some(child_exe) = query_pid_exe_path(search.child_pid) {
                            exe_path = child_exe;
                        }
                    }
                }

                let exe_base = exe_path.rsplit(|c| c == '\\' || c == '/').next().unwrap_or("");
                if matches!(
                    exe_base.to_ascii_lowercase().as_str(),
                    "bifrost-desktop.exe"
                        | "searchhost.exe"
                        | "startmenuexperiencehost.exe"
                        | "shellexperiencehost.exe"
                        | "lockapp.exe"
                        | "textinputhost.exe"
                ) {
                    continue;
                }

                let len = GetWindowTextLengthW(hwnd);
                let mut title = String::new();
                if len > 0 {
                    let mut buf = vec![0u16; (len + 1) as usize];
                    let copied = GetWindowTextW(hwnd, &mut buf);
                    if copied > 0 {
                        title = String::from_utf16_lossy(&buf[..copied as usize]);
                    }
                }
                let title: String = title.trim().chars().take(80).collect();
                if title.is_empty() {
                    continue;
                }

                Some((hwnd.0 as usize, exe_path, title))
            };

            let Some((hwnd_usize, exe_path, title)) = sample else {
                continue;
            };

            let key = exe_path.to_ascii_lowercase();
            let cached_icon = RECENT_APP_ICONS
                .lock()
                .ok()
                .and_then(|cache| cache.get(&key).cloned());

            let (app_name, icon_data_url) = if let Some(cached) = cached_icon {
                let name_guess = std::path::Path::new(&exe_path)
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("App")
                    .to_string();
                let existing_name = RECENT_APPS
                    .lock()
                    .ok()
                    .and_then(|list| list.iter().find(|a| a.id == key).map(|a| a.name.clone()));
                (existing_name.unwrap_or(name_guess), cached)
            } else {
                let (friendly_name, icon) = extract_shell_app_metadata(&exe_path);
                if let Ok(mut cache) = RECENT_APP_ICONS.lock() {
                    if cache.len() > 64 {
                        cache.clear();
                    }
                    cache.insert(key.clone(), icon.clone());
                }
                (friendly_name, icon)
            };

            if let Ok(mut list) = RECENT_APPS.lock() {
                if let Some(pos) = list.iter().position(|a| a.id == key) {
                    let mut item = list.remove(pos);
                    item.title = title;
                    item.hwnd = hwnd_usize;
                    if item.icon_data_url.is_none() {
                        item.icon_data_url = icon_data_url;
                    }
                    list.insert(0, item);
                } else {
                    list.insert(
                        0,
                        RecentAppInfo {
                            id: key,
                            name: app_name,
                            title,
                            exe_path,
                            hwnd: hwnd_usize,
                            icon_data_url,
                        },
                    );
                    if list.len() > 5 {
                        list.truncate(5);
                    }
                }
            }
        }
    });
}

#[cfg(not(target_os = "windows"))]
fn spawn_recent_apps_tracker() {}

#[tauri::command(async)]
fn get_recent_apps() -> Vec<RecentAppInfo> {
    let mut apps = RECENT_APPS
        .lock()
        .map(|list| list.clone())
        .unwrap_or_default();

    let pinned = load_settings()
        .map(|s| s.layout.pinned_apps)
        .unwrap_or_default();

    for pin in pinned {
        if pin.path.trim().is_empty() {
            continue;
        }
        let already_present = apps
            .iter()
            .any(|a| a.exe_path.eq_ignore_ascii_case(&pin.path));
        if !already_present {
            apps.push(RecentAppInfo {
                id: format!("pinned:{}", pin.path.to_ascii_lowercase()),
                name: pin.name,
                title: "Pinned shortcut".to_string(),
                exe_path: pin.path,
                hwnd: 0,
                icon_data_url: pin.icon_data_url,
            });
        }
    }

    apps
}

#[cfg(desktop)]
#[tauri::command(async)]
fn open_settings_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("settings") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }
    let url = tauri::WebviewUrl::App("index.html?window=settings".into());
    let win = tauri::WebviewWindowBuilder::new(&app, "settings", url)
        .title("Bifrost Settings")
        .inner_size(940.0, 660.0)
        .min_inner_size(740.0, 520.0)
        .resizable(true)
        .decorations(true)
        .transparent(false)
        .center()
        .build()
        .map_err(|e| format!("Failed to open settings window: {e}"))?;
    let _ = win.show();
    let _ = win.set_focus();
    Ok(())
}

#[cfg(not(desktop))]
#[tauri::command(async)]
fn open_settings_window(_app: tauri::AppHandle) -> Result<(), String> {
    Ok(())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn close_recent_app(hwnd: isize) -> Result<bool, String> {
    let closed = platform::windows::close_window_by_hwnd(hwnd)?;
    if closed {
        if let Ok(mut list) = RECENT_APPS.lock() {
            list.retain(|item| item.hwnd as isize != hwnd);
        }
    }
    Ok(closed)
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
fn close_recent_app(_hwnd: isize) -> Result<bool, String> {
    Ok(false)
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn focus_or_launch_recent_app(exe_path: String, hwnd: usize) -> Result<bool, String> {
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowThreadProcessId, IsIconic, IsWindow, IsWindowVisible,
        SetForegroundWindow, ShowWindow, SW_RESTORE, SW_SHOW,
    };

    let target_key = exe_path.to_ascii_lowercase();
    let target_hwnd = HWND(hwnd as *mut core::ffi::c_void);

    unsafe {
        if !target_hwnd.0.is_null() && IsWindow(Some(target_hwnd)).as_bool() {
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(target_hwnd, Some(&mut pid));
            let same_app = query_pid_exe_path(pid)
                .map(|p| p.eq_ignore_ascii_case(&target_key))
                .unwrap_or(false);
            if same_app {
                if IsIconic(target_hwnd).as_bool() {
                    let _ = ShowWindow(target_hwnd, SW_RESTORE);
                } else {
                    let _ = ShowWindow(target_hwnd, SW_SHOW);
                }
                let _ = SetForegroundWindow(target_hwnd);
                return Ok(true);
            }
        }

        struct FindWindowCtx {
            exe_key: String,
            found: HWND,
        }

        unsafe extern "system" fn enum_matching_window(w: HWND, lparam: LPARAM) -> BOOL {
            unsafe {
                if !IsWindowVisible(w).as_bool() {
                    return BOOL(1);
                }
                let ctx = &mut *(lparam.0 as *mut FindWindowCtx);
                let mut pid: u32 = 0;
                GetWindowThreadProcessId(w, Some(&mut pid));
                if let Some(p) = query_pid_exe_path(pid) {
                    if p.eq_ignore_ascii_case(&ctx.exe_key) {
                        ctx.found = w;
                        return BOOL(0);
                    }
                }
                BOOL(1)
            }
        }

        let mut ctx = FindWindowCtx {
            exe_key: target_key,
            found: HWND::default(),
        };
        let _ = EnumWindows(Some(enum_matching_window), LPARAM(&mut ctx as *mut _ as isize));
        if !ctx.found.0.is_null() {
            if IsIconic(ctx.found).as_bool() {
                let _ = ShowWindow(ctx.found, SW_RESTORE);
            } else {
                let _ = ShowWindow(ctx.found, SW_SHOW);
            }
            let _ = SetForegroundWindow(ctx.found);
            return Ok(true);
        }
    }

    if !exe_path.is_empty() && std::path::Path::new(&exe_path).exists() {
        std::process::Command::new(&exe_path)
            .spawn()
            .map_err(|e| format!("Failed to launch {}: {}", exe_path, e))?;
        return Ok(true);
    }

    Ok(false)
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
fn focus_or_launch_recent_app(_exe_path: String, _hwnd: usize) -> Result<bool, String> {
    Ok(false)
}

// System monitor: a single shared sysinfo::System kept alive across calls so CPU
// usage is a valid delta between refreshes (the frontend polls every ~2.5s).
static SYSTEM_MONITOR: once_cell::sync::Lazy<std::sync::Mutex<sysinfo::System>> =
    once_cell::sync::Lazy::new(|| std::sync::Mutex::new(sysinfo::System::new()));

#[derive(serde::Serialize, Default)]
struct SystemStats {
    #[serde(rename = "cpuPercent")]
    cpu_percent: f32,
    #[serde(rename = "memUsedMb")]
    mem_used_mb: u64,
    #[serde(rename = "memTotalMb")]
    mem_total_mb: u64,
    #[serde(rename = "memPercent")]
    mem_percent: f32,
}

/// Returns current CPU% (system-wide) and RAM usage. CPU is the delta since the
/// previous call, so the first reading after launch reads ~0 until the next poll.
#[tauri::command(async)]
fn get_system_stats() -> SystemStats {
    let mut sys = match SYSTEM_MONITOR.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    sys.refresh_cpu_usage();
    sys.refresh_memory();

    let cpu_percent = sys.global_cpu_usage();
    let total = sys.total_memory(); // bytes
    let used = sys.used_memory(); // bytes
    let mem_percent = if total > 0 {
        (used as f64 / total as f64 * 100.0) as f32
    } else {
        0.0
    };

    SystemStats {
        cpu_percent,
        mem_used_mb: used / 1024 / 1024,
        mem_total_mb: total / 1024 / 1024,
        mem_percent,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrivacyStatus {
    pub camera_active: bool,
    pub camera_app: Option<String>,
    pub mic_active: bool,
    pub mic_app: Option<String>,
}

#[cfg(target_os = "windows")]
fn extract_consent_app_name(subkey_name: &str, is_non_packaged: bool) -> String {
    if is_non_packaged {
        let normalized = subkey_name.replace('#', "\\");
        let file = normalized
            .rsplit('\\')
            .next()
            .unwrap_or(&normalized);
        file.trim_end_matches(".exe")
            .trim_end_matches(".EXE")
            .to_string()
    } else {
        let base = subkey_name.split('_').next().unwrap_or(subkey_name);
        base.rsplit('.').next().unwrap_or(base).to_string()
    }
}

#[cfg(target_os = "windows")]
fn query_reg_qword(hkey: windows::Win32::System::Registry::HKEY, value_name: &str) -> Option<u64> {
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{RegQueryValueExW, REG_QWORD, REG_VALUE_TYPE};

    let wide: Vec<u16> = value_name.encode_utf16().chain(std::iter::once(0)).collect();
    let mut reg_type = REG_VALUE_TYPE::default();
    let mut data: u64 = 0;
    let mut size: u32 = std::mem::size_of::<u64>() as u32;
    let status = unsafe {
        RegQueryValueExW(
            hkey,
            PCWSTR(wide.as_ptr()),
            None,
            Some(&mut reg_type),
            Some(&mut data as *mut u64 as *mut u8),
            Some(&mut size),
        )
    };
    if status.is_ok() && reg_type == REG_QWORD && size == 8 {
        Some(data)
    } else {
        None
    }
}

#[cfg(target_os = "windows")]
fn check_consent_store_active(subpath: &str) -> (bool, Option<String>) {
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, KEY_READ,
    };

    fn scan_key(parent: HKEY, is_non_packaged: bool) -> Option<String> {
        let mut idx: u32 = 0;
        let mut name_buf = [0u16; 512];
        loop {
            let mut name_len: u32 = name_buf.len() as u32;
            let status = unsafe {
                RegEnumKeyExW(
                    parent,
                    idx,
                    Some(PWSTR(name_buf.as_mut_ptr())),
                    &mut name_len,
                    None,
                    None,
                    None,
                    None,
                )
            };
            if status.is_err() {
                break;
            }
            idx += 1;

            let subkey_name = String::from_utf16_lossy(&name_buf[..name_len as usize]);
            let wide_sub: Vec<u16> = subkey_name.encode_utf16().chain(std::iter::once(0)).collect();
            let mut child = HKEY::default();
            if unsafe { RegOpenKeyExW(parent, PCWSTR(wide_sub.as_ptr()), Some(0), KEY_READ, &mut child) }.is_ok() {
                if !is_non_packaged && subkey_name.eq_ignore_ascii_case("NonPackaged") {
                    let found = scan_key(child, true);
                    let _ = unsafe { RegCloseKey(child) };
                    if found.is_some() {
                        return found;
                    }
                    continue;
                }

                let start = query_reg_qword(child, "LastUsedTimeStart").unwrap_or(0);
                let stop = query_reg_qword(child, "LastUsedTimeStop");
                let _ = unsafe { RegCloseKey(child) };

                if start > 0 && stop == Some(0) {
                    return Some(extract_consent_app_name(&subkey_name, is_non_packaged));
                }
            }
        }
        None
    }

    let wide_path: Vec<u16> = subpath.encode_utf16().chain(std::iter::once(0)).collect();
    let mut root = HKEY::default();
    if unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(wide_path.as_ptr()), Some(0), KEY_READ, &mut root) }.is_err() {
        return (false, None);
    }
    let active_app = scan_key(root, false);
    let _ = unsafe { RegCloseKey(root) };
    (active_app.is_some(), active_app)
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn get_privacy_status() -> PrivacyStatus {
    let (camera_active, camera_app) = check_consent_store_active(
        r"SOFTWARE\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\webcam",
    );
    let (mic_active, mic_app) = check_consent_store_active(
        r"SOFTWARE\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone",
    );
    PrivacyStatus {
        camera_active,
        camera_app,
        mic_active,
        mic_app,
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
fn get_privacy_status() -> PrivacyStatus {
    PrivacyStatus {
        camera_active: false,
        camera_app: None,
        mic_active: false,
        mic_app: None,
    }
}

/// Resize window and re-center in a single atomic operation
/// Prevents visual glitches from separate resize + position calls
#[cfg(desktop)]
#[tauri::command]
fn resize_and_center(
    window: tauri::Window,
    width: f64,
    height: f64,
    monitor_name: Option<String>,
    x_ratio: Option<f64>,
) -> Result<(), String> {
    if width <= 0.0 || height <= 0.0 {
        return Err("Invalid dimensions".to_string());
    }

    // Resize first
    window
        .set_size(tauri::Size::Logical(tauri::LogicalSize { width, height }))
        .map_err(|e| format!("Failed to resize: {}", e))?;

    let (target_monitor, ratio) = match x_ratio {
        Some(r) => (monitor_name, r),
        None => {
            let saved = load_settings().unwrap_or_default();
            (
                monitor_name.or(saved.layout.monitor_name.clone()),
                effective_x_ratio(&saved.layout),
            )
        }
    };
    apply_monitor_window_position(&window, width, target_monitor.as_deref(), ratio)?;

    Ok(())
}

#[cfg(not(desktop))]
#[tauri::command]
fn resize_and_center(_window: tauri::Window, _width: f64, _height: f64) -> Result<(), String> {
    Err("Resize/center not supported on mobile".to_string())
}

/// Get current monitor scale factor for DPI-aware calculations
#[tauri::command]
fn get_scale_factor(window: tauri::Window) -> Result<f64, String> {
    let monitor = window
        .primary_monitor()
        .map_err(|e| format!("Failed to get monitor: {}", e))?
        .ok_or_else(|| "No primary monitor".to_string())?;
    
    Ok(monitor.scale_factor())
}

// =============================================================================
// Media Session Commands
// =============================================================================

/// Helper to get the current media session
#[cfg(target_os = "windows")]
fn get_current_session() -> Result<GlobalSystemMediaTransportControlsSession, String> {
    let manager = poll_session_manager()?;
    manager.GetCurrentSession()
        .map_err(|e| format!("No active media session: {}", e))
}

#[cfg(target_os = "windows")]
fn repeat_mode_to_string(mode: MediaPlaybackAutoRepeatMode) -> String {
    if mode == MediaPlaybackAutoRepeatMode::Track {
        "track".to_string()
    } else if mode == MediaPlaybackAutoRepeatMode::List {
        "list".to_string()
    } else {
        "none".to_string()
    }
}

// =============================================================================
// Media Timeline, Repeat, Shuffle, Pause-Other Commands
// =============================================================================

#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn get_media_timeline() -> Result<MediaTimeline, String> {
    const WINDOWS_TO_UNIX_EPOCH_TICKS: i64 = 116_444_736_000_000_000;
    const TICKS_PER_MS: i64 = 10_000;

    let session = get_current_session()?;
    let timeline = session.GetTimelineProperties()
        .map_err(|e| format!("Failed to get timeline properties: {}", e))?;
    let start_ticks = timeline.StartTime().map(|t| t.Duration).unwrap_or(0).max(0);
    let end_ticks = timeline.EndTime().map(|t| t.Duration).unwrap_or(0).max(0);
    let mut pos_ticks = timeline.Position().map(|t| t.Duration)
        .map_err(|e| format!("Failed to get position: {}", e))?;

    let playback_info = session.GetPlaybackInfo()
        .map_err(|e| format!("Failed to get playback info: {}", e))?;
    let is_playing = playback_info.PlaybackStatus().ok()
        == Some(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing);

    // SMTC Position() is a snapshot from LastUpdatedTime() and stays frozen (often 0:00)
    // during playback until pause/seek/track change, so extrapolate live elapsed time while playing.
    if is_playing {
        if let Ok(last_updated) = timeline.LastUpdatedTime() {
            if last_updated.UniversalTime > WINDOWS_TO_UNIX_EPOCH_TICKS {
                if let Ok(unix_now) = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH) {
                    let now_universal = WINDOWS_TO_UNIX_EPOCH_TICKS
                        .saturating_add((unix_now.as_secs() as i64).saturating_mul(10_000_000))
                        .saturating_add((unix_now.subsec_nanos() as i64) / 100);
                    if now_universal > last_updated.UniversalTime {
                        let elapsed_ticks = now_universal - last_updated.UniversalTime;
                        let playback_rate = playback_info
                            .PlaybackRate()
                            .ok()
                            .and_then(|v| v.Value().ok())
                            .filter(|r| r.is_finite() && *r > 0.0)
                            .unwrap_or(1.0);
                        let advanced_ticks = ((elapsed_ticks as f64) * playback_rate).round() as i64;
                        pos_ticks = pos_ticks.saturating_add(advanced_ticks);
                    }
                }
            }
        }
    }

    let (clamped_pos_ticks, duration_ticks) = if end_ticks > start_ticks {
        (pos_ticks.clamp(start_ticks, end_ticks) - start_ticks, end_ticks - start_ticks)
    } else {
        (pos_ticks.max(0), end_ticks)
    };

    let position_ms = (clamped_pos_ticks / TICKS_PER_MS) as u64;
    let duration_ms = (duration_ticks / TICKS_PER_MS) as u64;
    let can_seek = playback_info
        .Controls()
        .ok()
        .and_then(|c| c.IsPlaybackPositionEnabled().ok())
        .unwrap_or(false);
    Ok(MediaTimeline { position_ms, duration_ms, can_seek })
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn get_media_timeline() -> Result<MediaTimeline, String> {
    Err("Media controls not supported on this platform".to_string())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn seek_media(position_ms: u64) -> Result<(), String> {
    let session = get_current_session()?;
    let start_ticks = session
        .GetTimelineProperties()
        .ok()
        .and_then(|t| t.StartTime().ok())
        .map(|t| t.Duration.max(0))
        .unwrap_or(0);
    let max_position_ms = (i64::MAX - start_ticks) as u64 / 10_000;
    if position_ms > max_position_ms {
        return Err("Playback position is too large".to_string());
    }
    let requested_position = start_ticks + (position_ms as i64) * 10_000;
    let op = session.TryChangePlaybackPositionAsync(requested_position)
        .map_err(|e| format!("Failed to seek: {}", e))?;
    let _success = poll_bool_op(op)?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
fn seek_media(_position_ms: u64) -> Result<(), String> {
    Err("Media controls not supported on this platform".to_string())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn get_media_playback_info() -> Result<MediaPlaybackInfo, String> {
    let session = get_current_session()?;
    let playback_info = session.GetPlaybackInfo()
        .map_err(|e| format!("Failed to get playback info: {}", e))?;
    let repeat_mode = playback_info.AutoRepeatMode().ok()
        .and_then(|v| v.Value().ok())
        .map(repeat_mode_to_string)
        .unwrap_or_else(|| "none".to_string());
    let is_shuffle = playback_info.IsShuffleActive().ok()
        .and_then(|v| v.Value().ok())
        .unwrap_or(false);
    Ok(MediaPlaybackInfo { repeat_mode, is_shuffle })
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
fn get_media_playback_info() -> Result<MediaPlaybackInfo, String> {
    Err("Media controls not supported on this platform".to_string())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn media_toggle_repeat() -> Result<(), String> {
    let session = get_current_session()?;
    let playback_info = session.GetPlaybackInfo()
        .map_err(|e| format!("Failed to get playback info: {}", e))?;
    let current_mode = playback_info.AutoRepeatMode().ok()
        .and_then(|v| v.Value().ok())
        .unwrap_or(MediaPlaybackAutoRepeatMode::None);
    let next_mode = if current_mode == MediaPlaybackAutoRepeatMode::None {
        MediaPlaybackAutoRepeatMode::List
    } else if current_mode == MediaPlaybackAutoRepeatMode::List {
        MediaPlaybackAutoRepeatMode::Track
    } else {
        MediaPlaybackAutoRepeatMode::None
    };
    let op = session.TryChangeAutoRepeatModeAsync(next_mode)
        .map_err(|e| format!("Failed to change repeat mode: {}", e))?;
    let _success = poll_bool_op(op)?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
fn media_toggle_repeat() -> Result<(), String> {
    Err("Media controls not supported on this platform".to_string())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn media_toggle_shuffle() -> Result<(), String> {
    let session = get_current_session()?;
    let playback_info = session.GetPlaybackInfo()
        .map_err(|e| format!("Failed to get playback info: {}", e))?;
    let current_shuffle = playback_info.IsShuffleActive().ok()
        .and_then(|v| v.Value().ok())
        .unwrap_or(false);
    let op = session.TryChangeShuffleActiveAsync(!current_shuffle)
        .map_err(|e| format!("Failed to toggle shuffle: {}", e))?;
    let _success = poll_bool_op(op)?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
fn media_toggle_shuffle() -> Result<(), String> {
    Err("Media controls not supported on this platform".to_string())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn pause_other_sessions() -> Result<(), String> {
    let manager = poll_session_manager()?;
    let current_session = manager.GetCurrentSession()
        .map_err(|e| format!("No active media session: {}", e))?;
    let sessions = manager.GetSessions()
        .map_err(|e| format!("Failed to get sessions: {}", e))?;
    let count = sessions.Size()
        .map_err(|e| format!("Failed to get session count: {}", e))?;
    for index in 0..count {
        let session = sessions.GetAt(index)
            .map_err(|e| format!("Failed to get session: {}", e))?;
        if session == current_session { continue; }
        let playback_info = session.GetPlaybackInfo()
            .map_err(|e| format!("Failed to get playback info: {}", e))?;
        let playback_status = playback_info.PlaybackStatus()
            .map_err(|e| format!("Failed to get playback status: {}", e))?;
        if playback_status == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing {
            let op = session.TryPauseAsync()
                .map_err(|e| format!("Failed to pause session: {}", e))?;
            let _success = poll_bool_op(op)?;
        }
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
fn pause_other_sessions() -> Result<(), String> {
    Err("Media controls not supported on this platform".to_string())
}

// =============================================================================
// Album Art Accent Color Extraction
// =============================================================================

#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn extract_accent_color() -> Result<AccentColorResult, String> {
    let session = get_current_session()?;

    // Get media properties (async)
    let props_op = session.TryGetMediaPropertiesAsync()
        .map_err(|e| format!("Failed to get media properties: {}", e))?;

    // Poll until complete
    let mut attempts = 0;
    loop {
        let status = props_op.Status().map_err(|e| format!("Status check failed: {}", e))?;
        if status == AsyncStatus::Completed { break; }
        if status == AsyncStatus::Error {
            return Err("Failed to get media properties".to_string());
        }
        attempts += 1;
        if attempts > 100 { return Err("Timeout getting media properties".to_string()); }
        thread::sleep(Duration::from_millis(20));
    }

    let props = props_op.GetResults()
        .map_err(|e| format!("Failed to get properties result: {}", e))?;

    let thumbnail_ref = props.Thumbnail()
        .map_err(|e| format!("No thumbnail available: {}", e))?;

    // Open the thumbnail stream
    let stream_op = thumbnail_ref.OpenReadAsync()
        .map_err(|e| format!("Failed to open thumbnail stream: {}", e))?;

    let mut attempts = 0;
    loop {
        let status = stream_op.Status().map_err(|e| format!("Stream status failed: {}", e))?;
        if status == AsyncStatus::Completed { break; }
        if status == AsyncStatus::Error {
            return Err("Failed to open thumbnail stream".to_string());
        }
        attempts += 1;
        if attempts > 100 { return Err("Timeout opening thumbnail".to_string()); }
        thread::sleep(Duration::from_millis(20));
    }

    let stream = stream_op.GetResults()
        .map_err(|e| format!("Failed to get stream: {}", e))?;

    let size = stream.Size().map_err(|e| format!("Failed to get stream size: {}", e))? as u32;
    if size == 0 {
        return Err("Thumbnail is empty".to_string());
    }

    // Read all bytes
    let reader = DataReader::CreateDataReader(&stream)
        .map_err(|e| format!("Failed to create data reader: {}", e))?;
    reader.SetInputStreamOptions(InputStreamOptions::ReadAhead)
        .map_err(|e| format!("Failed to set stream options: {}", e))?;

    let load_op = reader.LoadAsync(size)
        .map_err(|e| format!("Failed to load bytes: {}", e))?;

    let mut attempts = 0;
    loop {
        let status = load_op.Status().map_err(|e| format!("Load status failed: {}", e))?;
        if status == AsyncStatus::Completed { break; }
        if status == AsyncStatus::Error {
            return Err("Failed to load thumbnail bytes".to_string());
        }
        attempts += 1;
        if attempts > 100 { return Err("Timeout reading thumbnail".to_string()); }
        thread::sleep(Duration::from_millis(20));
    }

    let bytes_loaded = load_op.GetResults()
        .map_err(|e| format!("Failed to get loaded byte count: {}", e))?;

    let mut buf = vec![0u8; bytes_loaded as usize];
    reader.ReadBytes(&mut buf)
        .map_err(|e| format!("Failed to read bytes: {}", e))?;

    // Average color from raw bytes — sample every 4-byte BGRA group
    // Skip first 100 bytes (potential image header) and sample every 16th pixel for speed
    let mut r_sum: u64 = 0;
    let mut g_sum: u64 = 0;
    let mut b_sum: u64 = 0;
    let mut count: u64 = 0;
    let start = 100.min(buf.len());
    let step = 64; // sample every 16th pixel (16*4 bytes)

    let mut i = start;
    while i + 3 < buf.len() {
        let b = buf[i] as u64;
        let g = buf[i + 1] as u64;
        let r = buf[i + 2] as u64;
        // Skip very dark and very bright pixels
        if (r + g + b) > 60 && (r + g + b) < 700 {
            r_sum += r;
            g_sum += g;
            b_sum += b;
            count += 1;
        }
        i += step;
    }

    if count == 0 {
        return Ok(AccentColorResult { r: 128, g: 128, b: 128 });
    }

    Ok(AccentColorResult {
        r: (r_sum / count) as u8,
        g: (g_sum / count) as u8,
        b: (b_sum / count) as u8,
    })
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
fn extract_accent_color() -> Result<AccentColorResult, String> {
    Err("Accent color extraction not supported on this platform".to_string())
}

/// Get current media session info (now playing)
#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn get_media_session() -> Result<Option<MediaInfo>, String> {
    // Get session manager
    let manager = poll_session_manager()?;

    // Get the current session
    let session = match manager.GetCurrentSession() {
        Ok(s) => s,
        Err(_) => {
            return Ok(None); // No active media session
        },
    };
    
    // Get playback info
    let playback_info = session.GetPlaybackInfo()
        .map_err(|e| format!("Failed to get playback info: {}", e))?;
    
    let playback_status = playback_info.PlaybackStatus()
        .map_err(|e| format!("Failed to get playback status: {}", e))?;
    
    let is_playing = playback_status == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing;
    
    // Get media properties
    let properties = poll_media_properties(&session)?;
    
    let title = properties.Title()
        .map(|s: HSTRING| s.to_string())
        .unwrap_or_default();
    
    let artist = properties.Artist()
        .map(|s: HSTRING| s.to_string())
        .unwrap_or_default();
    
    let album = properties.AlbumTitle()
        .map(|s: HSTRING| s.to_string())
        .ok()
        .filter(|s| !s.is_empty());
    
    let album_art_data_url = win_calls_media::read_smtc_thumbnail_data_url(&properties, &title, &artist);

    // Get app name (with expanded web player detection for browsers)
    let app_name = session
        .SourceAppUserModelId()
        .ok()
        .and_then(|s: HSTRING| win_calls_media::resolve_smtc_app_name(&s.to_string(), &title, &artist));

    Ok(Some(MediaInfo {
        title,
        artist,
        album,
        is_playing,
        app_name,
        album_art_data_url,
    }))
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
fn get_media_session() -> Result<Option<MediaInfo>, String> {
    Ok(None)
}

/// Play/pause media
#[cfg(target_os = "windows")]
pub(crate) fn media_play_pause_sync() -> Result<(), String> {
    let session = get_current_session()?;
    
    let op = session.TryTogglePlayPauseAsync()
        .map_err(|e| format!("Failed to toggle play/pause: {}", e))?;
    
    let _success = poll_bool_op(op)?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn media_play_pause_sync() -> Result<(), String> {
    Err("Media controls not supported on this platform".to_string())
}

#[tauri::command(async)]
fn media_play_pause() -> Result<(), String> {
    media_play_pause_sync()
}

/// Skip to next track
#[cfg(target_os = "windows")]
pub(crate) fn media_next_sync() -> Result<(), String> {
    let session = get_current_session()?;
    
    let op = session.TrySkipNextAsync()
        .map_err(|e| format!("Failed to skip next: {}", e))?;
    
    let _success = poll_bool_op(op)?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn media_next_sync() -> Result<(), String> {
    Err("Media controls not supported on this platform".to_string())
}

#[tauri::command(async)]
fn media_next() -> Result<(), String> {
    media_next_sync()
}

/// Skip to previous track
#[cfg(target_os = "windows")]
pub(crate) fn media_previous_sync() -> Result<(), String> {
    let session = get_current_session()?;
    
    let op = session.TrySkipPreviousAsync()
        .map_err(|e| format!("Failed to skip previous: {}", e))?;
    
    let _success = poll_bool_op(op)?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn media_previous_sync() -> Result<(), String> {
    Err("Media controls not supported on this platform".to_string())
}

#[tauri::command(async)]
fn media_previous() -> Result<(), String> {
    media_previous_sync()
}

// =============================================================================
// Volume Control Commands
// =============================================================================

/// Get system volume
#[cfg(target_os = "windows")]
pub(crate) fn get_system_volume_sync() -> Result<VolumeInfo, String> {
    ensure_com_initialized();
    unsafe {
        // Get device enumerator
        let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            .map_err(|e| format!("Failed to create device enumerator: {}", e))?;
        
        // Get default audio endpoint
        let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole)
            .map_err(|e| format!("Failed to get audio endpoint: {}", e))?;
        
        // Get volume interface
        let volume: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None)
            .map_err(|e| format!("Failed to get volume interface: {}", e))?;
        
        // Get volume level (0.0 - 1.0)
        let level = volume.GetMasterVolumeLevelScalar()
            .map_err(|e| format!("Failed to get volume level: {}", e))?;
        
        // Get mute state
        let is_muted = volume.GetMute()
            .map_err(|e| format!("Failed to get mute state: {}", e))?
            .as_bool();
        
        Ok(VolumeInfo {
            level: (level * 100.0).round() as u32,
            is_muted,
        })
    }
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn get_system_volume_sync() -> Result<VolumeInfo, String> {
    Ok(VolumeInfo { level: 0, is_muted: false })
}

#[tauri::command(async)]
fn get_system_volume() -> Result<VolumeInfo, String> {
    get_system_volume_sync()
}

/// Set system volume (0-100)
#[cfg(target_os = "windows")]
pub(crate) fn set_system_volume_sync(level: u32) -> Result<(), String> {
    if level > 100 {
        return Err("Volume level must be 0-100".to_string());
    }

    ensure_com_initialized();
    unsafe {
        let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            .map_err(|e| format!("Failed to create device enumerator: {}", e))?;
        
        let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole)
            .map_err(|e| format!("Failed to get audio endpoint: {}", e))?;
        
        let volume: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None)
            .map_err(|e| format!("Failed to get volume interface: {}", e))?;
        
        volume.SetMasterVolumeLevelScalar(level as f32 / 100.0, std::ptr::null())
            .map_err(|e| format!("Failed to set volume: {}", e))?;
        
        Ok(())
    }
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn set_system_volume_sync(_level: u32) -> Result<(), String> {
    Err("Volume control not supported on this platform".to_string())
}

#[tauri::command(async)]
fn set_system_volume(level: u32) -> Result<(), String> {
    set_system_volume_sync(level)
}

#[cfg(target_os = "windows")]
pub(crate) fn set_system_mute(muted: bool) -> Result<(), String> {
    ensure_com_initialized();
    unsafe {
        let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            .map_err(|e| format!("Failed to create device enumerator: {}", e))?;
        let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole)
            .map_err(|e| format!("Failed to get audio endpoint: {}", e))?;
        let volume: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None)
            .map_err(|e| format!("Failed to get volume interface: {}", e))?;
        volume.SetMute(muted, std::ptr::null())
            .map_err(|e| format!("Failed to set mute state: {}", e))?;
        Ok(())
    }
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn set_system_mute(_muted: bool) -> Result<(), String> {
    Err("Volume control not supported on this platform".to_string())
}

/// Toggle mute
#[cfg(target_os = "windows")]
pub(crate) fn toggle_mute_sync() -> Result<bool, String> {
    ensure_com_initialized();
    unsafe {
        let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            .map_err(|e| format!("Failed to create device enumerator: {}", e))?;
        
        let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole)
            .map_err(|e| format!("Failed to get audio endpoint: {}", e))?;
        
        let volume: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None)
            .map_err(|e| format!("Failed to get volume interface: {}", e))?;
        
        let is_muted = volume.GetMute()
            .map_err(|e| format!("Failed to get mute state: {}", e))?
            .as_bool();
        
        volume.SetMute(!is_muted, std::ptr::null())
            .map_err(|e| format!("Failed to toggle mute: {}", e))?;
        
        Ok(!is_muted)
    }
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn toggle_mute_sync() -> Result<bool, String> {
    Err("Volume control not supported on this platform".to_string())
}

#[tauri::command(async)]
fn toggle_mute() -> Result<bool, String> {
    toggle_mute_sync()
}

// =============================================================================
// Audio Device Commands
// =============================================================================

/// Helper to get device friendly name from IMMDevice using Windows Property Store
#[cfg(target_os = "windows")]
fn get_device_name(device: &IMMDevice) -> Result<String, String> {
    unsafe {
        // Open the property store for read access
        let store: IPropertyStore = device.OpenPropertyStore(STGM_READ)
            .map_err(|e| format!("Failed to open property store: {}", e))?;
        
        // Get the friendly name property
        let value = store.GetValue(&PKEY_Device_FriendlyName)
            .map_err(|e| format!("Failed to get device name property: {}", e))?;
        
        // Extract string from PROPVARIANT using Windows API (allocates; we must free)
        if let Ok(pwstr) = PropVariantToStringAlloc(&value) {
            if !pwstr.0.is_null() {
                let len = (0..).take_while(|&i| *pwstr.0.add(i) != 0).count();
                let slice = std::slice::from_raw_parts(pwstr.0, len);
                let name = String::from_utf16_lossy(slice);
                CoTaskMemFree(Some(pwstr.0 as *const _));
                if !name.is_empty() {
                    return Ok(name);
                }
            }
        }
        
        // Fallback: try to get a name from the device ID
        let id = get_device_id(device)?;
        let short_id = if id.len() > 8 { &id[id.len()-8..] } else { &id };
        Ok(format!("Audio Device {}", short_id))
    }
}

/// Helper to get device ID from IMMDevice
#[cfg(target_os = "windows")]
fn get_device_id(device: &IMMDevice) -> Result<String, String> {
    unsafe {
        let id = device.GetId()
            .map_err(|e| format!("Failed to get device ID: {}", e))?;
        
        // Convert PWSTR to String
        let len = (0..).take_while(|&i| *id.0.add(i) != 0).count();
        let slice = std::slice::from_raw_parts(id.0, len);
        let id_str = String::from_utf16_lossy(slice);
        
        // Free the string
        windows::Win32::System::Com::CoTaskMemFree(Some(id.0 as *const _));
        
        Ok(id_str)
    }
}

/// List all audio output devices
#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn list_audio_devices() -> Result<Vec<AudioDevice>, String> {
    ensure_com_initialized();
    unsafe {
        let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            .map_err(|e| format!("Failed to create device enumerator: {}", e))?;
        
        // Get default device ID for comparison
        let default_device = enumerator.GetDefaultAudioEndpoint(eRender, eMultimedia)
            .map_err(|e| format!("Failed to get default device: {}", e))?;
        let default_id = get_device_id(&default_device)?;
        
        // Enumerate all active render devices
        let collection: IMMDeviceCollection = enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)
            .map_err(|e| format!("Failed to enumerate devices: {}", e))?;
        
        let count = collection.GetCount()
            .map_err(|e| format!("Failed to get device count: {}", e))?;
        
        let mut devices = Vec::new();
        
        for i in 0..count {
            let device = collection.Item(i)
                .map_err(|e| format!("Failed to get device {}: {}", i, e))?;
            
            let id = get_device_id(&device)?;
            let name = get_device_name(&device).unwrap_or_else(|_| format!("Audio Device {}", i + 1));
            let is_default = id == default_id;
            
            devices.push(AudioDevice {
                id,
                name,
                is_default,
            });
        }
        
        Ok(devices)
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn list_audio_devices() -> Result<Vec<AudioDevice>, String> {
    Ok(Vec::new())
}

/// Get the default audio device
#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn get_default_audio_device() -> Result<AudioDevice, String> {
    ensure_com_initialized();
    unsafe {
        let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            .map_err(|e| format!("Failed to create device enumerator: {}", e))?;
        
        let device = enumerator.GetDefaultAudioEndpoint(eRender, eMultimedia)
            .map_err(|e| format!("Failed to get default device: {}", e))?;
        
        let id = get_device_id(&device)?;
        let name = get_device_name(&device)?;
        
        Ok(AudioDevice {
            id,
            name,
            is_default: true,
        })
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn get_default_audio_device() -> Result<AudioDevice, String> {
    Err("Audio devices not supported on this platform".to_string())
}

// =============================================================================
// Per-App Volume Commands
// =============================================================================

/// List all audio sessions (apps playing audio)
#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn list_audio_sessions() -> Result<Vec<AudioSession>, String> {
    ensure_com_initialized();
    unsafe {
        let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            .map_err(|e| format!("Failed to create device enumerator: {}", e))?;
        
        let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole)
            .map_err(|e| format!("Failed to get default audio endpoint: {}", e))?;
        
        // Get audio session manager
        let session_manager: IAudioSessionManager2 = device.Activate(CLSCTX_ALL, None)
            .map_err(|e| format!("Failed to get session manager: {}", e))?;
        
        // Get session enumerator
        let session_enum: IAudioSessionEnumerator = session_manager.GetSessionEnumerator()
            .map_err(|e| format!("Failed to get session enumerator: {}", e))?;
        
        let count = session_enum.GetCount()
            .map_err(|e| format!("Failed to get session count: {}", e))?;
        
        let mut sessions = Vec::new();
        
        for i in 0..count {
            let session: IAudioSessionControl = match session_enum.GetSession(i) {
                Ok(s) => s,
                Err(_) => continue,
            };
            
            // Get session control2 for more info
            let session2: IAudioSessionControl2 = match session.cast() {
                Ok(s) => s,
                Err(_) => continue,
            };
            
            // Get process ID
            let process_id = match session2.GetProcessId() {
                Ok(pid) => pid,
                Err(_) => continue,
            };
            
            // Skip system sounds (process ID 0)
            if process_id == 0 {
                continue;
            }
            
            // Get session state
            let state = session.GetState().unwrap_or(AudioSessionState(0));
            let is_active = state == AudioSessionState(1); // AudioSessionStateActive = 1
            
            // Get display name (or process name as fallback)
            let display_name = session.GetDisplayName()
                .map(|s| {
                    let len = (0..).take_while(|&i| *s.0.add(i) != 0).count();
                    let slice = std::slice::from_raw_parts(s.0, len);
                    let name = String::from_utf16_lossy(slice);
                    windows::Win32::System::Com::CoTaskMemFree(Some(s.0 as *const _));
                    name
                })
                .unwrap_or_default();
            
            // Get app name from session identifier if display name is empty
            let app_name = if display_name.is_empty() || display_name.starts_with("@{") {
                // Try to get from session identifier
                session2.GetSessionIdentifier()
                    .map(|s| {
                        let len = (0..).take_while(|&i| *s.0.add(i) != 0).count();
                        let slice = std::slice::from_raw_parts(s.0, len);
                        let id = String::from_utf16_lossy(slice);
                        windows::Win32::System::Com::CoTaskMemFree(Some(s.0 as *const _));
                        // Extract app name from session ID (usually contains exe path)
                        id.split('\\')
                            .last()
                            .map(|n| n.split('|').next().unwrap_or(n))
                            .map(|n| n.trim_end_matches(".exe").to_string())
                            .unwrap_or_else(|| format!("App {}", process_id))
                    })
                    .unwrap_or_else(|_| format!("App {}", process_id))
            } else {
                display_name
            };
            
            // Get volume interface
            let volume: ISimpleAudioVolume = match session.cast() {
                Ok(v) => v,
                Err(_) => continue,
            };
            
            let level = volume.GetMasterVolume().unwrap_or(1.0);
            let is_muted = volume.GetMute().map(|m| m.as_bool()).unwrap_or(false);
            
            sessions.push(AudioSession {
                session_id: format!("{}", process_id),
                app_name,
                process_id,
                volume: level,
                is_muted,
                is_active,
            });
        }
        
        // Sort by active status (active first), then by name
        sessions.sort_by(|a, b| {
            match (a.is_active, b.is_active) {
                (true, false) => std::cmp::Ordering::Less,
                (false, true) => std::cmp::Ordering::Greater,
                _ => a.app_name.to_lowercase().cmp(&b.app_name.to_lowercase()),
            }
        });
        
        Ok(sessions)
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn list_audio_sessions() -> Result<Vec<AudioSession>, String> {
    Ok(Vec::new())
}

/// Set volume for a specific audio session
#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn set_session_volume(process_id: u32, level: f32) -> Result<(), String> {
    if level < 0.0 || level > 1.0 {
        return Err("Volume level must be 0.0 to 1.0".to_string());
    }

    ensure_com_initialized();
    unsafe {
        let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            .map_err(|e| format!("Failed to create device enumerator: {}", e))?;
        
        let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole)
            .map_err(|e| format!("Failed to get default audio endpoint: {}", e))?;
        
        let session_manager: IAudioSessionManager2 = device.Activate(CLSCTX_ALL, None)
            .map_err(|e| format!("Failed to get session manager: {}", e))?;
        
        let session_enum: IAudioSessionEnumerator = session_manager.GetSessionEnumerator()
            .map_err(|e| format!("Failed to get session enumerator: {}", e))?;
        
        let count = session_enum.GetCount()
            .map_err(|e| format!("Failed to get session count: {}", e))?;
        
        for i in 0..count {
            let session: IAudioSessionControl = match session_enum.GetSession(i) {
                Ok(s) => s,
                Err(_) => continue,
            };
            
            let session2: IAudioSessionControl2 = match session.cast() {
                Ok(s) => s,
                Err(_) => continue,
            };
            
            let pid = match session2.GetProcessId() {
                Ok(p) => p,
                Err(_) => continue,
            };
            
            if pid == process_id {
                let volume: ISimpleAudioVolume = session.cast()
                    .map_err(|e| format!("Failed to get volume interface: {}", e))?;
                
                volume.SetMasterVolume(level, std::ptr::null())
                    .map_err(|e| format!("Failed to set volume: {}", e))?;
                
                return Ok(());
            }
        }
        
        Err(format!("Session not found for process ID {}", process_id))
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn set_session_volume(_process_id: u32, _level: f32) -> Result<(), String> {
    Err("Per-app volume not supported on this platform".to_string())
}

/// Mute/unmute a specific audio session
#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn set_session_mute(process_id: u32, muted: bool) -> Result<(), String> {
    ensure_com_initialized();
    unsafe {
        let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            .map_err(|e| format!("Failed to create device enumerator: {}", e))?;
        
        let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole)
            .map_err(|e| format!("Failed to get default audio endpoint: {}", e))?;
        
        let session_manager: IAudioSessionManager2 = device.Activate(CLSCTX_ALL, None)
            .map_err(|e| format!("Failed to get session manager: {}", e))?;
        
        let session_enum: IAudioSessionEnumerator = session_manager.GetSessionEnumerator()
            .map_err(|e| format!("Failed to get session enumerator: {}", e))?;
        
        let count = session_enum.GetCount()
            .map_err(|e| format!("Failed to get session count: {}", e))?;
        
        for i in 0..count {
            let session: IAudioSessionControl = match session_enum.GetSession(i) {
                Ok(s) => s,
                Err(_) => continue,
            };
            
            let session2: IAudioSessionControl2 = match session.cast() {
                Ok(s) => s,
                Err(_) => continue,
            };
            
            let pid = match session2.GetProcessId() {
                Ok(p) => p,
                Err(_) => continue,
            };
            
            if pid == process_id {
                let volume: ISimpleAudioVolume = session.cast()
                    .map_err(|e| format!("Failed to get volume interface: {}", e))?;
                
                volume.SetMute(muted, std::ptr::null())
                    .map_err(|e| format!("Failed to set mute: {}", e))?;
                
                return Ok(());
            }
        }
        
        Err(format!("Session not found for process ID {}", process_id))
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn set_session_mute(_process_id: u32, _muted: bool) -> Result<(), String> {
    Err("Per-app mute not supported on this platform".to_string())
}

// =============================================================================
// Brightness Control Types
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BrightnessInfo {
    pub level: u32,       // 0-100
    pub min: u32,         // minimum brightness level
    pub max: u32,         // maximum brightness level
    pub is_supported: bool,
}

// =============================================================================
// Brightness Control Commands
// =============================================================================

/// Helper to get physical monitor handle
#[cfg(target_os = "windows")]
fn get_primary_physical_monitor() -> Result<PHYSICAL_MONITOR, String> {
    unsafe {
        // Get the primary monitor
        let hwnd = GetForegroundWindow();
        let hmonitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTOPRIMARY);
        
        // Get number of physical monitors
        let mut num_monitors: u32 = 0;
        GetNumberOfPhysicalMonitorsFromHMONITOR(hmonitor, &mut num_monitors)
            .map_err(|e| format!("Failed to get monitor count: {}", e))?;
        
        if num_monitors == 0 {
            return Err("No physical monitors found".to_string());
        }
        
        // Get physical monitor handles; destroy every handle we don't return so
        // repeated polling can't leak them.
        let mut monitors = vec![PHYSICAL_MONITOR::default(); num_monitors as usize];
        GetPhysicalMonitorsFromHMONITOR(hmonitor, &mut monitors)
            .map_err(|e| format!("Failed to get physical monitors: {}", e))?;

        let primary = monitors[0];
        for extra in monitors.iter().skip(1) {
            let _ = DestroyPhysicalMonitor(extra.hPhysicalMonitor);
        }
        Ok(primary)
    }
}

/// Get system brightness: try WMI (laptops) first via brightness crate, then DDC/CI (external monitors)
#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn get_system_brightness() -> Result<BrightnessInfo, String> {
    ensure_com_initialized();
    // 1. Try brightness crate first (WMI - works on laptop internal panels)
    for device_result in brightness::blocking::brightness_devices() {
        if let Ok(device) = device_result {
            if let Ok(level) = device.get() {
                return Ok(BrightnessInfo {
                    level: level.min(100),
                    min: 0,
                    max: 100,
                    is_supported: true,
                });
            }
        }
    }

    // 2. Fallback: DDC/CI for external monitors
    unsafe {
        let monitor = match get_primary_physical_monitor() {
            Ok(m) => m,
            Err(_) => {
                return Ok(BrightnessInfo {
                    level: 100,
                    min: 0,
                    max: 100,
                    is_supported: false,
                });
            }
        };

        let mut min_brightness: u32 = 0;
        let mut current_brightness: u32 = 0;
        let mut max_brightness: u32 = 0;

        let result = GetMonitorBrightness(
            monitor.hPhysicalMonitor,
            &mut min_brightness,
            &mut current_brightness,
            &mut max_brightness,
        );

        let _ = DestroyPhysicalMonitor(monitor.hPhysicalMonitor);

        if result != 0 {
            let range = max_brightness - min_brightness;
            let normalized = if range > 0 {
                ((current_brightness - min_brightness) * 100) / range
            } else {
                100
            };

            Ok(BrightnessInfo {
                level: normalized,
                min: min_brightness,
                max: max_brightness,
                is_supported: true,
            })
        } else {
            Ok(BrightnessInfo {
                level: 100,
                min: 0,
                max: 100,
                is_supported: false,
            })
        }
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
fn get_system_brightness() -> Result<BrightnessInfo, String> {
    Ok(BrightnessInfo {
        level: 100,
        min: 0,
        max: 100,
        is_supported: false,
    })
}

/// Set system brightness (0-100): try WMI (laptops) first, then DDC/CI (external monitors)
#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn set_system_brightness(level: u32) -> Result<(), String> {
    ensure_com_initialized();
    let level = level.min(100);

    // 1. Try brightness crate first (WMI - works on laptop internal panels)
    for device_result in brightness::blocking::brightness_devices() {
        if let Ok(device) = device_result {
            if device.set(level).is_ok() {
                return Ok(());
            }
        }
    }

    // 2. Fallback: DDC/CI for external monitors
    unsafe {
        let monitor = get_primary_physical_monitor()?;

        // Never write a brightness we couldn't validate: if the range query fails
        // or reports an empty range, bailing out here avoids slamming the panel to
        // its hardware minimum (near-black screen).
        let outcome: Result<(), String> = (|| {
            let mut min_brightness: u32 = 0;
            let mut current_brightness: u32 = 0;
            let mut max_brightness: u32 = 0;

            let range_ok = GetMonitorBrightness(
                monitor.hPhysicalMonitor,
                &mut min_brightness,
                &mut current_brightness,
                &mut max_brightness,
            ) != 0;
            if !range_ok {
                return Err("Failed to read brightness range - DDC/CI may not be supported".to_string());
            }

            if max_brightness <= min_brightness {
                return Err("Monitor reported an invalid brightness range".to_string());
            }

            let actual_level = min_brightness + (level * (max_brightness - min_brightness)) / 100;

            if SetMonitorBrightness(monitor.hPhysicalMonitor, actual_level) == 0 {
                return Err("Failed to set brightness - DDC/CI may not be supported".to_string());
            }
            Ok(())
        })();

        let _ = DestroyPhysicalMonitor(monitor.hPhysicalMonitor);

        outcome
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn set_system_brightness(_level: u32) -> Result<(), String> {
    Err("Brightness control not supported on this platform".to_string())
}

// =============================================================================
// Notification Commands
// =============================================================================

/// Helper to poll notification listener access.
/// Updates the global cache on success.
#[cfg(target_os = "windows")]
fn poll_notification_access() -> Result<UserNotificationListenerAccessStatus, String> {
    let listener = UserNotificationListener::Current()
        .map_err(|e| format!("Failed to get notification listener: {}", e))?;

    let op = listener.RequestAccessAsync()
        .map_err(|e| format!("Failed to request notification access: {}", e))?;

    for _ in 0..POLL_MAX_ITERS {
        let status = op.Status().map_err(|e| format!("Failed to get status: {}", e))?;
        if status == AsyncStatus::Completed {
            let result = op.GetResults().map_err(|e| format!("Failed to get results: {}", e))?;
            NOTIFICATION_ACCESS_GRANTED.store(
                result == UserNotificationListenerAccessStatus::Allowed,
                Ordering::Relaxed,
            );
            return Ok(result);
        }
        if status == AsyncStatus::Error {
            return Err("Async operation failed".to_string());
        }
        thread::sleep(Duration::from_millis(POLL_SLEEP_MS));
    }
    Err("Timeout waiting for notification access".to_string())
}

#[cfg(not(target_os = "windows"))]
fn poll_notification_access() -> Result<(), String> {
    Err("Notifications not supported on this platform".to_string())
}

/// Helper to poll notifications list
#[cfg(target_os = "windows")]
fn poll_notifications_list(listener: &UserNotificationListener) -> Result<Vec<UserNotification>, String> {
    let op = listener.GetNotificationsAsync(windows::UI::Notifications::NotificationKinds::Toast)
        .map_err(|e| format!("Failed to get notifications: {}", e))?;

    for _ in 0..POLL_MAX_ITERS {
        let status = op.Status().map_err(|e| format!("Failed to get status: {}", e))?;
        if status == AsyncStatus::Completed {
            let notifs = op.GetResults()
                .map_err(|e| format!("Failed to get results: {}", e))?;

            let mut result = Vec::new();
            let count = notifs.Size().unwrap_or(0);
            for i in 0..count {
                if let Ok(n) = notifs.GetAt(i) {
                    result.push(n);
                }
            }
            return Ok(result);
        }
        if status == AsyncStatus::Error {
            return Err("Async operation failed".to_string());
        }
        thread::sleep(Duration::from_millis(POLL_SLEEP_MS));
    }
    Err("Timeout waiting for notifications".to_string())
}

#[cfg(not(target_os = "windows"))]
fn poll_notifications_list(_listener: &()) -> Result<Vec<()>, String> {
    Err("Notifications not supported on this platform".to_string())
}

/// Subscribe to Windows NotificationChanged with retry for transient startup races.
/// Some systems return HRESULT 0x80070490 (Element not found) even when polling works.
#[cfg(target_os = "windows")]
fn subscribe_notification_changed(
    listener: &UserNotificationListener,
    app_handle: &tauri::AppHandle,
) -> bool {
    const RETRIES: usize = 3;
    const RETRY_DELAY_MS: u64 = 500;
    const E_ELEMENT_NOT_FOUND: i32 = 0x80070490u32 as i32;

    for attempt in 1..=RETRIES {
        let handle_for_event = app_handle.clone();
        let handler = TypedEventHandler::new(
            move |_listener: windows::core::Ref<UserNotificationListener>,
                  args: windows::core::Ref<UserNotificationChangedEventArgs>| {
                use tauri::Emitter;

                // Try to intercept new notifications: read content, dismiss from Windows, emit to frontend
                if let Some(args) = args.as_ref() {
                    if let Ok(UserNotificationChangedKind::Added) = args.ChangeKind() {
                        if let Ok(notif_id) = args.UserNotificationId() {
                            if let Ok(listener) = UserNotificationListener::Current() {
                                if let Ok(notifications) = poll_notifications_list(&listener) {
                                    if let Some(notif) = notifications.iter().find(|n| n.Id().unwrap_or(0) == notif_id) {
                                        if let Some(sn) = extract_notification(notif, 0) {
                                            crate::bifrost_link::forward_windows_notification_to_phones(
                                                &handle_for_event,
                                                sn.id,
                                                sn.app_name.clone(),
                                                sn.title.clone(),
                                                sn.body.clone(),
                                                sn.timestamp as i64,
                                            );
                                            let _ = handle_for_event.emit("notification-added", &sn);
                                            // Dismiss from Windows to suppress native toast banner
                                            let _ = listener.RemoveNotification(notif_id);
                                            return Ok(());
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                // Fallback: emit generic change event (removed notifications, or failed to read)
                let _ = handle_for_event.emit("notification-changed", ());
                Ok(())
            },
        );

        match listener.NotificationChanged(&handler) {
            Ok(_) => {
                if attempt > 1 {
                    eprintln!(
                        "[BIFROST] Subscribed to NotificationChanged after retry {}",
                        attempt
                    );
                } else {
                    eprintln!("[BIFROST] Successfully subscribed to NotificationChanged");
                }
                return true;
            }
            Err(e) => {
                let code = e.code().0;
                let is_not_found = code == E_ELEMENT_NOT_FOUND;

                // Retry only for the common startup race case.
                if is_not_found && attempt < RETRIES {
                    thread::sleep(Duration::from_millis(RETRY_DELAY_MS));
                    continue;
                }

                if is_not_found {
                    eprintln!(
                        "[BIFROST] NotificationChanged not available on this system; using polling fallback"
                    );
                } else {
                    eprintln!("[BIFROST] Failed to subscribe to NotificationChanged: {:?}", e);
                    eprintln!("[BIFROST] Notifications will still work via polling fallback");
                }
                return false;
            }
        }
    }

    false
}

/// Request notification access and check if granted.
/// Also updates the cached access flag used by get_notifications().
#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn check_notification_access() -> Result<bool, String> {
    ensure_com_initialized();
    let status = poll_notification_access()?;
    let allowed = status == UserNotificationListenerAccessStatus::Allowed;
    NOTIFICATION_ACCESS_GRANTED.store(allowed, Ordering::Relaxed);
    Ok(allowed)
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn check_notification_access() -> Result<bool, String> {
    Ok(false)
}

/// Extract a SystemNotification from a Windows UserNotification.
/// Returns None if the notification has no meaningful content.
#[cfg(target_os = "windows")]
fn extract_notification(notif: &UserNotification, idx: usize) -> Option<SystemNotification> {
    let id = notif.Id().unwrap_or(idx as u32);

    let app_name = notif
        .AppInfo()
        .ok()
        .and_then(|app_info| app_info.DisplayInfo().ok())
        .and_then(|display_info| display_info.DisplayName().ok())
        .map(|h| h.to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Windows App".to_string());

    let aumid = notif
        .AppInfo()
        .ok()
        .and_then(|app_info| app_info.AppUserModelId().ok())
        .map(|h| h.to_string())
        .filter(|s| !s.is_empty());

    let notification = notif.Notification().ok()?;
    let visual = notification.Visual().ok()?;

    let mut title = String::new();
    let mut body = String::new();

    if let Ok(bindings) = visual.Bindings() {
        if let Ok(count) = bindings.Size() {
            for i in 0..count {
                if let Ok(binding) = bindings.GetAt(i) {
                    if let Ok(elements) = binding.GetTextElements() {
                        if let Ok(elem_count) = elements.Size() {
                            for j in 0..elem_count {
                                if let Ok(elem) = elements.GetAt(j) {
                                    if let Ok(text) = elem.Text() {
                                        let text_str = text.to_string();
                                        if title.is_empty() {
                                            title = text_str;
                                        } else if body.is_empty() {
                                            body = text_str;
                                        } else {
                                            body.push('\n');
                                            body.push_str(&text_str);
                                        }
                                    }
                                }
                            }
                        }
                    }
                    break; // Only process first binding
                }
            }
        }
    }

    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    let timestamp = notif
        .CreationTime()
        .ok()
        .map(|dt| {
            let ticks: i64 = dt.UniversalTime;
            const EPOCH_OFFSET_100NS: i64 = 11644473600 * 10_000_000;
            let unix_ms = ((ticks - EPOCH_OFFSET_100NS) / 10_000) as u64;
            unix_ms
        })
        .filter(|&t| t > 0 && t < now + 86400_000)
        .unwrap_or_else(|| now.saturating_sub(idx as u64 * 60000));

    if title.is_empty() && body.is_empty() {
        return None;
    }

    Some(SystemNotification {
        id,
        app_name,
        title,
        body,
        timestamp,
        aumid,
    })
}

/// Get recent notifications.
/// Uses cached access status to avoid re-polling access on every call.
#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn get_notifications(app_handle: tauri::AppHandle) -> Result<Vec<SystemNotification>, String> {
    ensure_com_initialized();
    if !NOTIFICATION_ACCESS_GRANTED.load(Ordering::Relaxed) {
        return Ok(Vec::new());
    }

    let listener = UserNotificationListener::Current()
        .map_err(|e| format!("Failed to get notification listener: {}", e))?;

    let notifications = poll_notifications_list(&listener)?;

    let mut result: Vec<SystemNotification> = notifications
        .iter()
        .enumerate()
        .filter_map(|(idx, notif)| extract_notification(notif, idx))
        .collect();
    result.sort_by(|a, b| b.timestamp.cmp(&a.timestamp).then_with(|| b.id.cmp(&a.id)));
    result.truncate(10);

    for sn in &result {
        crate::bifrost_link::forward_windows_notification_to_phones(
            &app_handle,
            sn.id,
            sn.app_name.clone(),
            sn.title.clone(),
            sn.body.clone(),
            sn.timestamp as i64,
        );
    }

    Ok(result)
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn get_notifications() -> Result<Vec<SystemNotification>, String> {
    Ok(Vec::new())
}

/// Activate (bring to foreground) the app that created the notification with the given ID.
/// Uses the same mechanism as Windows Action Center: the app is identified by its
/// AppUserModelId (AUMID); we launch it via the shell (explorer shell:AppsFolder\AUMID)
/// so both UWP and desktop apps (e.g. WhatsApp) are activated correctly.
#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn activate_notification(id: u32) -> Result<(), String> {
    ensure_com_initialized();
    let listener = UserNotificationListener::Current()
        .map_err(|e| format!("Failed to get notification listener: {}", e))?;

    let access = poll_notification_access()?;
    if access != UserNotificationListenerAccessStatus::Allowed {
        return Err("Notification access not granted".to_string());
    }

    let notifications = poll_notifications_list(&listener)?;
    let notif = notifications
        .iter()
        .find(|n| n.Id().unwrap_or(0) == id)
        .ok_or_else(|| format!("Notification {} not found", id))?;

    let app_info = notif
        .AppInfo()
        .map_err(|e| format!("Failed to get app info: {}", e))?;

    let aumid = app_info
        .AppUserModelId()
        .map_err(|e| format!("AppUserModelId not available: {}", e))?
        .to_string();
    if aumid.is_empty() {
        return Err("AppUserModelId is empty".to_string());
    }

    // Allow the activated app to take foreground (same as when user clicks in Action Center).
    unsafe {
        let _ = AllowSetForegroundWindow(ASFW_ANY);
    }

    // Activate via shell:AppsFolder\{AUMID}. Try two methods:
    // 1) Open the shell path directly (lpFile = "shell:AppsFolder\AUMID")
    // 2) If that fails, run explorer.exe with the path as argument (for desktop apps)
    let shell_path = HSTRING::from(format!("shell:AppsFolder\\{}", aumid));
    let result = unsafe {
        ShellExecuteW(
            None,
            &HSTRING::from("open"),
            &shell_path,
            None,
            None,
            SW_SHOWNORMAL,
        )
    };
    if result.0 as isize > 32 {
        return Ok(());
    }
    // Fallback: explorer.exe shell:AppsFolder\AUMID (some apps need this)
    let explorer = HSTRING::from("explorer.exe");
    let params = HSTRING::from(format!("shell:AppsFolder\\{}", aumid));
    let result2 = unsafe {
        ShellExecuteW(
            None,
            &HSTRING::from("open"),
            &explorer,
            &params,
            None,
            SW_SHOWNORMAL,
        )
    };
    if result2.0 as isize <= 32 {
        return Err(format!(
            "Failed to activate app (ShellExecute returned {})",
            result2.0 as isize
        ));
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn activate_notification(_id: u32) -> Result<(), String> {
    Err("Notification activation not supported on this platform".to_string())
}

/// Activate an app by its AUMID directly (used when notification was already dismissed from Windows).
#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn activate_app_by_aumid(aumid: String) -> Result<(), String> {
    ensure_com_initialized();
    if aumid.is_empty() {
        return Err("AUMID is empty".to_string());
    }

    unsafe {
        let _ = AllowSetForegroundWindow(ASFW_ANY);
    }

    let shell_path = HSTRING::from(format!("shell:AppsFolder\\{}", aumid));
    let result = unsafe {
        ShellExecuteW(
            None,
            &HSTRING::from("open"),
            &shell_path,
            None,
            None,
            SW_SHOWNORMAL,
        )
    };
    if result.0 as isize > 32 {
        return Ok(());
    }

    let explorer = HSTRING::from("explorer.exe");
    let params = HSTRING::from(format!("shell:AppsFolder\\{}", aumid));
    let result2 = unsafe {
        ShellExecuteW(
            None,
            &HSTRING::from("open"),
            &explorer,
            &params,
            None,
            SW_SHOWNORMAL,
        )
    };
    if result2.0 as isize <= 32 {
        return Err(format!(
            "Failed to activate app (ShellExecute returned {})",
            result2.0 as isize
        ));
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn activate_app_by_aumid(_aumid: String) -> Result<(), String> {
    Err("Not supported on this platform".to_string())
}

/// Dismiss a notification by ID
#[cfg(target_os = "windows")]
#[tauri::command(async)]
fn dismiss_notification(id: u32) -> Result<(), String> {
    ensure_com_initialized();
    let listener = UserNotificationListener::Current()
        .map_err(|e| format!("Failed to get notification listener: {}", e))?;
    
    listener.RemoveNotification(id)
        .map_err(|e| format!("Failed to dismiss notification: {}", e))
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn dismiss_notification(_id: u32) -> Result<(), String> {
    Err("Notifications not supported on this platform".to_string())
}
// =============================================================================
// Auto-Start Commands
// =============================================================================

/// Check if auto-start is enabled
#[tauri::command]
fn check_autostart_enabled(app: tauri::AppHandle) -> Result<bool, String> {
    #[cfg(desktop)]
    {
        use tauri_plugin_autostart::ManagerExt;
        app.autolaunch()
            .is_enabled()
            .map_err(|e| format!("Failed to check autostart status: {}", e))
    }
    #[cfg(not(desktop))]
    {
        Ok(false)
    }
}

/// Enable or disable auto-start
#[tauri::command]
fn set_autostart_enabled(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    #[cfg(desktop)]
    {
        use tauri_plugin_autostart::ManagerExt;
        let autostart = app.autolaunch();
        if enabled {
            autostart.enable()
                .map_err(|e| format!("Failed to enable autostart: {}", e))
        } else {
            autostart.disable()
                .map_err(|e| format!("Failed to disable autostart: {}", e))
        }
    }
    #[cfg(not(desktop))]
    {
        Ok(())
    }
}

// =============================================================================
// Battery Commands
// =============================================================================

/// Get battery status using Win32 GetSystemPowerStatus (no WinRT, no apartment init needed)
#[cfg(target_os = "windows")]
#[tauri::command]
fn get_battery_info() -> Result<BatteryInfo, String> {
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};

    unsafe {
        let mut sps = SYSTEM_POWER_STATUS::default();
        GetSystemPowerStatus(&mut sps)
            .map_err(|e| format!("Failed to get power status: {}", e))?;

        // BatteryFlag bit 128 = no system battery present
        let has_battery = (sps.BatteryFlag & 128) == 0;

        if !has_battery {
            return Ok(BatteryInfo {
                percent: 0,
                is_charging: false,
                is_battery_saver: false,
                has_battery: false,
            });
        }

        // BatteryLifePercent: 0–100, or 255 when unknown
        let percent = if sps.BatteryLifePercent == 255 {
            0
        } else {
            sps.BatteryLifePercent as u32
        };

        // BATTERY_FLAG_CHARGING (0x08) = battery is actively receiving charge.
        // Do NOT use ACLineStatus == 1 ("cord connected") — laptops with battery
        // conservation modes (e.g. ASUS capped at 80%) are plugged in but NOT charging,
        // so ACLineStatus=1 even though no current is flowing into the battery.
        let is_charging = (sps.BatteryFlag & 0x08) != 0;

        // SystemStatusFlag bit 1 = battery saver on
        let is_battery_saver = (sps.SystemStatusFlag & 1) != 0;

        Ok(BatteryInfo {
            percent,
            is_charging,
            is_battery_saver,
            has_battery: true,
        })
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn get_battery_info() -> Result<BatteryInfo, String> {
    Ok(BatteryInfo {
        percent: 0,
        is_charging: false,
        is_battery_saver: false,
        has_battery: false,
    })
}

#[tauri::command]
fn get_platform_capabilities() -> platform::PlatformCapabilities {
    platform::current_capabilities()
}

#[tauri::command]
fn is_msix_packaged() -> bool {
    platform::is_packaged_store_app()
}

fn productivity_backup_path() -> std::path::PathBuf {
    let app_data = std::env::var("APPDATA").unwrap_or_else(|_| ".".to_string());
    std::path::Path::new(&app_data)
        .join("Bifrost")
        .join("productivity-backup.json")
}

fn parse_workflow_action_id(id: &str) -> Option<workflows::WorkflowActionId> {
    match id {
        "toggle_expand" => Some(workflows::WorkflowActionId::ToggleExpand),
        "open_timer_tab" => Some(workflows::WorkflowActionId::OpenTimerTab),
        "open_media_tab" => Some(workflows::WorkflowActionId::OpenMediaTab),
        "open_notifications_tab" => Some(workflows::WorkflowActionId::OpenNotificationsTab),
        "open_link_tab" => Some(workflows::WorkflowActionId::OpenLinkTab),
        "open_clipboard_tab" => Some(workflows::WorkflowActionId::OpenClipboardTab),
        "open_shelf_tab" => Some(workflows::WorkflowActionId::OpenShelfTab),
        "open_settings_tab" => Some(workflows::WorkflowActionId::OpenSettingsTab),
        "open_productivity_tab" => Some(workflows::WorkflowActionId::OpenProductivityTab),
        "quick_add_task" => Some(workflows::WorkflowActionId::QuickAddTask),
        _ => None,
    }
}

#[cfg(desktop)]
fn apply_toggle_shortcut(app: &tauri::AppHandle, shortcut: &str) -> Result<(), String> {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;

    let manager = app.global_shortcut();
    let _ = manager.unregister_all();

    let trimmed = shortcut.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("off") {
        return Ok(());
    }

    manager
        .register(trimmed)
        .map_err(|e| format!("Failed to register shortcut '{}': {}", trimmed, e))
}

#[cfg(desktop)]
fn register_global_shortcuts(app: &tauri::AppHandle) {
    // Call answer/decline hotkeys (Ctrl+Shift+A / Ctrl+Shift+X) are registered
    // natively via Win32 RegisterHotKey inside `win_calls_media::spawn_call_hotkeys`.
    let saved = load_settings().unwrap_or_default();
    if let Err(err) = apply_toggle_shortcut(app, &saved.behavior.toggle_shortcut) {
        eprintln!("[Bifrost] {err}");
    }
}

#[cfg(not(desktop))]
fn register_global_shortcuts(_app: &tauri::AppHandle) {}

#[cfg(desktop)]
#[tauri::command]
fn update_toggle_shortcut(app: tauri::AppHandle, shortcut: String) -> Result<(), String> {
    apply_toggle_shortcut(&app, &shortcut)
}

#[cfg(not(desktop))]
#[tauri::command]
fn update_toggle_shortcut(_app: tauri::AppHandle, _shortcut: String) -> Result<(), String> {
    Err("Global shortcuts are not supported on mobile".to_string())
}

fn validate_snapshot_internal(snapshot: &sync::ProductivitySnapshotEnvelope) -> sync::SyncValidationResult {
    let adapter = sync::StubSyncAdapter;
    sync::SyncAdapter::validate_snapshot(&adapter, snapshot)
}

#[tauri::command]
fn validate_productivity_snapshot(
    snapshot: sync::ProductivitySnapshotEnvelope,
) -> Result<sync::SyncValidationResult, String> {
    Ok(validate_snapshot_internal(&snapshot))
}

#[tauri::command]
fn export_productivity_backup(
    snapshot: sync::ProductivitySnapshotEnvelope,
) -> Result<sync::SyncValidationResult, String> {
    let validation = validate_snapshot_internal(&snapshot);
    if !validation.valid {
        return Ok(validation);
    }

    let path = productivity_backup_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(&snapshot).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| e.to_string())?;
    Ok(validation)
}

#[tauri::command]
fn import_productivity_backup(apply: bool) -> Result<sync::ImportBackupResult, String> {
    let path = productivity_backup_path();
    if !path.exists() {
        return Ok(sync::ImportBackupResult {
            validation: sync::SyncValidationResult {
                valid: false,
                conflicts: vec![sync::SyncConflictInfo {
                    reason: "validation_error".to_string(),
                    message: "No productivity backup file found.".to_string(),
                }],
            },
            snapshot: None,
        });
    }

    let content = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let snapshot: sync::ProductivitySnapshotEnvelope =
        serde_json::from_str(&content).map_err(|e| e.to_string())?;
    let validation = validate_snapshot_internal(&snapshot);
    if !validation.valid {
        return Ok(sync::ImportBackupResult {
            validation,
            snapshot: None,
        });
    }

    Ok(sync::ImportBackupResult {
        validation,
        snapshot: if apply { Some(snapshot) } else { None },
    })
}

#[tauri::command]
fn dispatch_workflow_action(
    app: tauri::AppHandle,
    action_id: String,
    args: Option<serde_json::Value>,
) -> Result<(), String> {
    let id = parse_workflow_action_id(&action_id)
        .ok_or_else(|| format!("Unknown workflow action: {}", action_id))?;
    workflows::emit_action(&app, id, "ui", args);
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default()
        .manage(bifrost_link::BifrostState::default());

    #[cfg(desktop)]
    {
        use tauri::Emitter;
        if !platform::is_packaged_store_app() {
            builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
        }
        builder = builder
            .plugin(tauri_plugin_process::init())
            .plugin(
                tauri_plugin_global_shortcut::Builder::new()
                    .with_handler(|app, _shortcut, event| {
                        if event.state() == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                            let _ = app.emit("bifrost-toggle-visibility", ());
                        }
                    })
                    .build(),
            );
    }

    #[cfg(target_os = "windows")]
    {
        builder = builder.plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ));
    }

    builder
        .invoke_handler(tauri::generate_handler![
            set_click_through,
            resize_window,
            position_window,
            resize_and_center,
            list_monitors,
            get_pill_drag_bounds,
            move_pill_x,
            is_foreground_fullscreen,
            get_foreground_app,
            get_recent_apps,
            close_recent_app,
            focus_or_launch_recent_app,
            get_system_stats,
            gaming_osd::get_gaming_osd_stats,
            get_privacy_status,
            get_scale_factor,
            // Media session
            get_media_session,
            win_calls_media::fetch_media_lyrics,
            media_play_pause,
            media_next,
            media_previous,
            // Volume control
            get_system_volume,
            set_system_volume,
            toggle_mute,
            // Audio devices
            list_audio_devices,
            get_default_audio_device,
            // Per-app volume
            list_audio_sessions,
            set_session_volume,
            set_session_mute,
            // Brightness control
            get_system_brightness,
            set_system_brightness,
            // Notifications
            check_notification_access,
            get_notifications,
            dismiss_notification,
            activate_notification,
            activate_app_by_aumid,
            // Auto-start
            check_autostart_enabled,
            set_autostart_enabled,
            // Battery
            get_battery_info,
            // Platform capabilities
            get_platform_capabilities,
            is_msix_packaged,
            // Settings persistence
            load_settings,
            save_settings,
            update_appearance_settings,
            open_settings_window,
            update_toggle_shortcut,
            get_system_user_name,
            // Installed media players
            scan_installed_media_players,
            launch_media_player,
            // Productivity backup/sync skeleton
            validate_productivity_snapshot,
            export_productivity_backup,
            import_productivity_backup,
            // Workflow dispatch
            dispatch_workflow_action,
            // Album art accent color
            extract_accent_color,
            // Media timeline & controls
            get_media_timeline,
            seek_media,
            get_media_playback_info,
            media_toggle_repeat,
            media_toggle_shuffle,
            pause_other_sessions,
            // Bifrost Phone Link, Mirror & Calls
            bifrost_link::bifrost_get_snapshot,
            bifrost_link::bifrost_start_qr_pairing,
            bifrost_link::bifrost_cancel_pairing,
            bifrost_link::bifrost_pair_nearby,
            bifrost_link::bifrost_confirm_sas,
            bifrost_link::bifrost_unpair,
            bifrost_link::bifrost_refresh_devices,
            bifrost_link::bifrost_reconnect_peer,
            bifrost_link::bifrost_dismiss_phone_notification,
            bifrost_link::bifrost_notification_action,
            bifrost_link::bifrost_call_command,
            bifrost_link::bifrost_quick_sms,
            bifrost_link::bifrost_start_mirror,
            bifrost_link::bifrost_stop_mirror,
            bifrost_link::bifrost_get_mirror_state,
            bifrost_link::bifrost_mirror_input,
            bifrost_link::bifrost_mirror_keyframe,
            bifrost_link::bifrost_mirror_power,
            bifrost_link::bifrost_mirror_rotate,
            bifrost_link::bifrost_set_remote_input,
            bifrost_link::bifrost_send_files,
            bifrost_link::get_phone_contacts,
            bifrost_link::get_phone_call_logs,
            bifrost_link::dial_phone_number,
            bifrost_link::answer_phone_call,
            bifrost_link::reject_phone_call,
            bifrost_link::end_phone_call,
            bifrost_link::set_call_audio_on_pc,
            bifrost_link::list_phone_app_windows,
            bifrost_link::start_app_window_mirror,
            bifrost_link::stop_app_window_mirror,
            bifrost_link::start_pc_mirror_to_phone,
            bifrost_link::stop_pc_mirror_to_phone,
            bifrost_link::start_phone_as_speaker,
            bifrost_link::stop_phone_as_speaker,
            bifrost_link::start_phone_webcam,
            bifrost_link::stop_phone_webcam,
            bifrost_link::start_phone_mic,
            bifrost_link::stop_phone_mic,
            bifrost_link::trigger_phone_doc_scan,
            // Bifrost Clipboard Vault & Sync
            win_clipboard::get_clipboard_history,
            win_clipboard::copy_clipboard_item,
            win_clipboard::push_clipboard_to_phone,
            win_clipboard::toggle_clipboard_sync,
            win_clipboard::get_clipboard_sync_enabled,
            win_clipboard::pin_clipboard_item,
            win_clipboard::delete_clipboard_item,
            win_clipboard::clear_clipboard_history,
            // Bifrost Local File Shelf & Native Share Sheet
            win_share_shelf::shelf_list,
            win_share_shelf::shelf_add_paths,
            win_share_shelf::shelf_remove_item,
            win_share_shelf::shelf_clear,
            win_share_shelf::shelf_share_native,
            win_share_shelf::shelf_get_targets,
            win_share_shelf::shelf_save_target,
            win_share_shelf::shelf_remove_target,
            win_share_shelf::shelf_send_to_target,
            win_share_shelf::shelf_open_downloads,
        ])
        .setup(|app| {
            // Desktop-only UX (tray icon / window positioning). Mobile builds should skip this.
            #[cfg(desktop)]
            {
                use tauri::Emitter;
                use tauri::menu::PredefinedMenuItem;

                let toggle_vis_i = MenuItem::with_id(app, "tray_toggle_visibility", "Show / Hide Island", true, None::<&str>)
                    .map_err(|e| e.to_string())?;
                let expand_i = MenuItem::with_id(app, "workflow_toggle_expand", "Toggle Expand", true, None::<&str>)
                    .map_err(|e| e.to_string())?;
                let tuck_i = MenuItem::with_id(app, "tray_tuck_5s", "Tuck for 5s", true, None::<&str>)
                    .map_err(|e| e.to_string())?;
                let recenter_i = MenuItem::with_id(app, "tray_recenter", "Recenter Island", true, None::<&str>)
                    .map_err(|e| e.to_string())?;
                let sep1 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
                let open_link_i = MenuItem::with_id(app, "workflow_open_link", "Phone Link & Mirror", true, None::<&str>)
                    .map_err(|e| e.to_string())?;
                let open_clip_i = MenuItem::with_id(app, "workflow_open_clipboard", "Clipboard Vault", true, None::<&str>)
                    .map_err(|e| e.to_string())?;
                let open_shelf_i = MenuItem::with_id(app, "workflow_open_shelf", "File Shelf & Share", true, None::<&str>)
                    .map_err(|e| e.to_string())?;
                let open_prod_i = MenuItem::with_id(app, "workflow_open_productivity", "Productivity", true, None::<&str>)
                    .map_err(|e| e.to_string())?;
                let quick_task_i = MenuItem::with_id(app, "workflow_quick_task", "Quick Add Task", true, None::<&str>)
                    .map_err(|e| e.to_string())?;
                let sep2 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
                let open_settings_i = MenuItem::with_id(app, "workflow_open_settings", "Open Settings", true, None::<&str>)
                    .map_err(|e| e.to_string())?;
                let is_store = platform::is_packaged_store_app();
                let check_updates_i = if is_store {
                    None
                } else {
                    Some(
                        MenuItem::with_id(app, "tray_check_updates", "Check for Updates", true, None::<&str>)
                            .map_err(|e| e.to_string())?,
                    )
                };
                let sep3 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
                let quit_i = MenuItem::with_id(app, "quit", "Quit Bifrost", true, None::<&str>)
                    .map_err(|e| e.to_string())?;
                let mut tray_items: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = vec![
                    &toggle_vis_i,
                    &expand_i,
                    &tuck_i,
                    &recenter_i,
                    &sep1,
                    &open_link_i,
                    &open_clip_i,
                    &open_shelf_i,
                    &open_prod_i,
                    &quick_task_i,
                    &sep2,
                    &open_settings_i,
                ];
                if let Some(ref item) = check_updates_i {
                    tray_items.push(item);
                }
                tray_items.push(&sep3);
                tray_items.push(&quit_i);
                let menu = Menu::with_items(app, &tray_items).map_err(|e| e.to_string())?;
                let mut tray_builder = TrayIconBuilder::new()
                    .menu(&menu)
                    .show_menu_on_left_click(true)
                    .on_menu_event(move |app, event| {
                        match event.id.as_ref() {
                            "tray_toggle_visibility" => {
                                let _ = app.emit("bifrost-toggle-visibility", ());
                            }
                            "tray_tuck_5s" => {
                                let _ = app.emit("bifrost-tuck-5s", ());
                            }
                            "tray_recenter" => {
                                let mut saved = load_settings().unwrap_or_default();
                                saved.layout.position_anchor = "center".to_string();
                                saved.layout.position_x_ratio = 0.5;
                                saved.layout.monitor_name = None;
                                let _ = save_settings(app.clone(), saved);
                                if let Some(window) = app.get_webview_window("main") {
                                    let raw_window: tauri::Window = window.as_ref().window();
                                    let width_logical = raw_window
                                        .outer_size()
                                        .ok()
                                        .zip(raw_window.current_monitor().ok().flatten())
                                        .map(|(sz, mon)| sz.width as f64 / mon.scale_factor().max(1.0))
                                        .unwrap_or(480.0);
                                    let _ = apply_monitor_window_position(&raw_window, width_logical, None, 0.5);
                                }
                                let _ = app.emit("bifrost-settings-updated", ());
                            }
                            "tray_check_updates" => {
                                let _ = app.emit("bifrost-check-updates", ());
                            }
                            "workflow_toggle_expand" => {
                                workflows::emit_action(
                                    app,
                                    workflows::WorkflowActionId::ToggleExpand,
                                    "tray",
                                    None,
                                );
                            }
                            "workflow_open_link" => {
                                workflows::emit_action(
                                    app,
                                    workflows::WorkflowActionId::OpenLinkTab,
                                    "tray",
                                    None,
                                );
                            }
                            "workflow_open_clipboard" => {
                                workflows::emit_action(
                                    app,
                                    workflows::WorkflowActionId::OpenClipboardTab,
                                    "tray",
                                    None,
                                );
                            }
                            "workflow_open_shelf" => {
                                workflows::emit_action(
                                    app,
                                    workflows::WorkflowActionId::OpenShelfTab,
                                    "tray",
                                    None,
                                );
                            }
                            "workflow_open_productivity" => {
                                workflows::emit_action(
                                    app,
                                    workflows::WorkflowActionId::OpenProductivityTab,
                                    "tray",
                                    None,
                                );
                            }
                            "workflow_open_settings" => {
                                workflows::emit_action(
                                    app,
                                    workflows::WorkflowActionId::OpenSettingsTab,
                                    "tray",
                                    None,
                                );
                            }
                            "workflow_quick_task" => {
                                workflows::emit_action(
                                    app,
                                    workflows::WorkflowActionId::QuickAddTask,
                                    "tray",
                                    Some(serde_json::json!({ "title": "Tray quick task" })),
                                );
                            }
                            "quit" => {
                                app.exit(0);
                            }
                            _ => {}
                        }
                    });

                if let Some(icon) = app.default_window_icon() {
                    tray_builder = tray_builder.icon(icon.clone());
                }

                let _tray = tray_builder
                    .build(app)
                    .map_err(|e| e.to_string())?;

                register_global_shortcuts(&app.handle());

                // Window positioning is a desktop API; ignore failures.
                if let Some(window) = app.get_webview_window("main") {
                    let saved = load_settings().unwrap_or_default();
                    let ratio = effective_x_ratio(&saved.layout);
                    let raw_window: tauri::Window = window.as_ref().window();
                    let _ = apply_monitor_window_position(
                        &raw_window,
                        480.0,
                        saved.layout.monitor_name.as_deref(),
                        ratio,
                    );
                }
            }

            // Start Bifrost core link node, clipboard hook, and call hotkeys.
            let bifrost_state = app.state::<bifrost_link::BifrostState>().inner().clone();
            bifrost_link::init_and_spawn(app.handle().clone(), bifrost_state);
            win_clipboard::spawn_clipboard_listener(app.handle().clone());
            win_calls_media::spawn_call_hotkeys(app.handle().clone());
            spawn_recent_apps_tracker();

            #[cfg(target_os = "windows")]
            {
                match UserNotificationListener::Current() {
                    Ok(listener) => {
                        match poll_notification_access() {
                            Ok(UserNotificationListenerAccessStatus::Allowed) => {
                                NOTIFICATION_ACCESS_GRANTED.store(true, Ordering::Relaxed);
                                let app_handle = app.handle().clone();
                                if subscribe_notification_changed(&listener, &app_handle) {
                                    // Keep COM listener alive for the process lifetime so WinRT
                                    // does not drop NotificationChanged callbacks after idle.
                                    std::mem::forget(listener);
                                }
                            }
                            Ok(status) => {
                                eprintln!("[Bifrost] Notification access not granted: {:?}", status);
                                eprintln!("[Bifrost] Enable notification access in Windows Settings > Privacy > Notifications");
                            }
                            Err(e) => {
                                eprintln!("[Bifrost] Failed to check notification access: {}", e);
                            }
                        }
                    }
                    Err(e) => {
                        eprintln!("[Bifrost] Failed to get UserNotificationListener: {:?}", e);
                        eprintln!("[Bifrost] Notifications will still work via polling fallback");
                    }
                }
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
