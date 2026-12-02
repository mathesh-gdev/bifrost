use super::PlatformCapabilities;

pub fn capabilities() -> PlatformCapabilities {
    PlatformCapabilities {
        platform: "windows".to_string(),
        media_session: true,
        media_controls: true,
        notifications: true,
        audio_devices: true,
        per_app_mixer: true,
        battery: true,
        brightness: true,
    }
}

/// Posts `WM_CLOSE` to a top-level window handle to gracefully close a recent app.
#[cfg(target_os = "windows")]
pub fn close_window_by_hwnd(hwnd: isize) -> Result<bool, String> {
    use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{IsWindow, PostMessageW, WM_CLOSE};

    if hwnd == 0 {
        return Ok(false);
    }

    let target = HWND(hwnd as *mut core::ffi::c_void);
    unsafe {
        if !IsWindow(Some(target)).as_bool() {
            return Ok(false);
        }
        PostMessageW(Some(target), WM_CLOSE, WPARAM(0), LPARAM(0))
            .map(|_| true)
            .map_err(|e| format!("Failed to close window: {e}"))
    }
}

/// Returns `true` when running inside a Windows MSIX / Microsoft Store package.
#[cfg(target_os = "windows")]
pub fn is_packaged_store_app() -> bool {
    use windows::Win32::Foundation::{APPMODEL_ERROR_NO_PACKAGE, ERROR_INSUFFICIENT_BUFFER};
    use windows::Win32::Storage::Packaging::Appx::GetCurrentPackageFullName;

    let mut len = 0u32;
    let err = unsafe { GetCurrentPackageFullName(&mut len, None) };
    err != APPMODEL_ERROR_NO_PACKAGE && (err == ERROR_INSUFFICIENT_BUFFER || len > 0)
}
