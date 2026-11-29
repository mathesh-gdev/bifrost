//! Standalone Gaming OSD Telemetry Engine (RTSS / PresentMon-inspired).
//!
//! - FPS & Frametime: Real-time ETW session listening to `Microsoft-Windows-DXGI`
//!   and `Microsoft-Windows-D3D9` Present_Start events for the foreground window PID.
//!   Gracefully degrades to `None` if ETW requires elevation or no 3D app is presenting.
//! - GPU Telemetry: Dynamically loads `nvml.dll` via `LoadLibraryW` for NVIDIA
//!   temperature & utilization, with Windows PDH (`\GPU Engine(*)\Utilization Percentage`)
//!   fallback for AMD/Intel GPUs.
//! - CPU & RAM: Uses `sysinfo` for CPU usage, RAM used/total/percentage, and
//!   `sysinfo::Components` thermal zone fallback for CPU temperature.

use serde::{Deserialize, Serialize};
use std::sync::{Mutex, OnceLock};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GamingOsdStats {
    pub fps: Option<f32>,
    pub frametime_ms: Option<f32>,
    pub gpu_usage_pct: Option<f32>,
    pub gpu_temp_c: Option<f32>,
    pub cpu_usage_pct: f32,
    pub cpu_temp_c: Option<f32>,
    pub ram_used_gb: f32,
    pub ram_total_gb: f32,
    pub ram_usage_pct: f32,
    pub foreground_pid: u32,
    pub etw_active: bool,
}

static SYS_STATE: OnceLock<Mutex<sysinfo::System>> = OnceLock::new();
static COMPONENTS_STATE: OnceLock<Mutex<sysinfo::Components>> = OnceLock::new();

fn read_cpu_and_ram() -> (f32, Option<f32>, f32, f32, f32) {
    let sys_mutex = SYS_STATE.get_or_init(|| {
        let mut s = sysinfo::System::new();
        s.refresh_cpu_usage();
        s.refresh_memory();
        Mutex::new(s)
    });

    let (cpu_usage, ram_used_gb, ram_total_gb, ram_usage_pct) = match sys_mutex.lock() {
        Ok(mut sys) => {
            sys.refresh_cpu_usage();
            sys.refresh_memory();
            let cpu = sys.global_cpu_usage();
            let total_bytes = sys.total_memory() as f64;
            let used_bytes = sys.used_memory() as f64;
            let gb = 1024.0 * 1024.0 * 1024.0;
            let used_gb = (used_bytes / gb) as f32;
            let total_gb = (total_bytes / gb) as f32;
            let pct = if total_bytes > 0.0 {
                ((used_bytes / total_bytes) * 100.0) as f32
            } else {
                0.0
            };
            (cpu, used_gb, total_gb, pct)
        }
        Err(_) => (0.0, 0.0, 0.0, 0.0),
    };

    let comp_mutex = COMPONENTS_STATE
        .get_or_init(|| Mutex::new(sysinfo::Components::new_with_refreshed_list()));
    let cpu_temp_c = match comp_mutex.lock() {
        Ok(mut comps) => {
            comps.refresh(true);
            let mut best: Option<f32> = None;
            for comp in comps.iter() {
                if let Some(temp) = comp.temperature() {
                    if !temp.is_finite() || temp <= 0.0 || temp >= 150.0 {
                        continue;
                    }
                    let label = comp.label().to_ascii_lowercase();
                    if label.contains("cpu")
                        || label.contains("package")
                        || label.contains("tctl")
                        || label.contains("tdie")
                        || label.contains("core")
                    {
                        best = Some(temp);
                        break;
                    }
                    if best.is_none()
                        && (label.contains("acpi") || label.contains("thermal") || label.contains("tz"))
                    {
                        best = Some(temp);
                    }
                }
            }
            best
        }
        Err(_) => None,
    };

    (cpu_usage, cpu_temp_c, ram_used_gb, ram_total_gb, ram_usage_pct)
}

#[cfg(target_os = "windows")]
mod win_impl {
    use super::*;
    use std::collections::VecDeque;
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
    use std::time::{Duration, Instant};

    use windows::core::{GUID, PCSTR, PCWSTR, PWSTR};
    use windows::Win32::Foundation::{ERROR_ACCESS_DENIED, ERROR_ALREADY_EXISTS, HMODULE};
    use windows::Win32::System::Diagnostics::Etw::{
        CloseTrace, ControlTraceW, EnableTraceEx2, OpenTraceW, ProcessTrace, StartTraceW,
        CONTROLTRACE_HANDLE, EVENT_CONTROL_CODE_ENABLE_PROVIDER, EVENT_RECORD,
        EVENT_TRACE_CONTROL_STOP, EVENT_TRACE_LOGFILEW, EVENT_TRACE_PROPERTIES,
        EVENT_TRACE_REAL_TIME_MODE, PROCESSTRACE_HANDLE, PROCESS_TRACE_MODE_EVENT_RECORD,
        PROCESS_TRACE_MODE_REAL_TIME, TRACE_LEVEL_INFORMATION, WNODE_FLAG_TRACED_GUID,
    };
    use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
    use windows::Win32::System::Performance::{
        PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW,
        PdhOpenQueryW, PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_HCOUNTER, PDH_HQUERY,
    };
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

    // Microsoft-Windows-DXGI: {CA11C036-0102-4A2D-A6AD-F03CFED5D3C9}
    const DXGI_PROVIDER_GUID: GUID = GUID::from_u128(0xCA11C036_0102_4A2D_A6AD_F03CFED5D3C9);
    // Microsoft-Windows-D3D9: {783ACA0A-790E-4D7F-8451-AA850511C6B9}
    const D3D9_PROVIDER_GUID: GUID = GUID::from_u128(0x783ACA0A_790E_4D7F_8451_AA850511C6B9);
    // Unique session GUID for Bifrost Gaming OSD ETW
    const SESSION_GUID: GUID = GUID::from_u128(0xB1F50571_6A31_4E88_9F1A_2D3C4E5F6A7B);

    const ETW_SESSION_NAME: &str = "BifrostGamingOsdEtw";
    const INVALID_PROCESSTRACE_HANDLE_VALUE: u64 = u64::MAX;

    static FOREGROUND_PID: AtomicU32 = AtomicU32::new(0);
    static ETW_ACTIVE: AtomicBool = AtomicBool::new(false);
    static ETW_STARTED: OnceLock<()> = OnceLock::new();
    static FRAME_TIMESTAMPS: OnceLock<Mutex<VecDeque<Instant>>> = OnceLock::new();

    fn frame_queue() -> &'static Mutex<VecDeque<Instant>> {
        FRAME_TIMESTAMPS.get_or_init(|| Mutex::new(VecDeque::with_capacity(256)))
    }

    pub fn update_foreground_pid() -> u32 {
        let pid = unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd.0.is_null() {
                0
            } else {
                let mut pid: u32 = 0;
                GetWindowThreadProcessId(hwnd, Some(&mut pid));
                pid
            }
        };
        let prev = FOREGROUND_PID.swap(pid, Ordering::Relaxed);
        if prev != pid {
            if let Ok(mut q) = frame_queue().lock() {
                q.clear();
            }
        }
        pid
    }

    unsafe extern "system" fn etw_event_callback(record: *mut EVENT_RECORD) {
        if record.is_null() {
            return;
        }
        let rec = unsafe { &*record };
        let fg_pid = FOREGROUND_PID.load(Ordering::Relaxed);
        if fg_pid == 0 || rec.EventHeader.ProcessId != fg_pid {
            return;
        }

        let provider = rec.EventHeader.ProviderId;
        let id = rec.EventHeader.EventDescriptor.Id;
        let opcode = rec.EventHeader.EventDescriptor.Opcode;

        let is_present_start = (provider == DXGI_PROVIDER_GUID && (id == 42 || id == 52) && opcode == 1)
            || (provider == D3D9_PROVIDER_GUID && id == 1 && opcode == 1);

        if is_present_start {
            if let Ok(mut q) = frame_queue().lock() {
                let now = Instant::now();
                q.push_back(now);
                while q.len() > 240 {
                    q.pop_front();
                }
            }
        }
    }

    fn build_etw_properties(session_name_utf16: &[u16]) -> Vec<u8> {
        let props_size = std::mem::size_of::<EVENT_TRACE_PROPERTIES>();
        let name_bytes = session_name_utf16.len() * 2;
        let total_size = props_size + name_bytes;
        let mut buf = vec![0u8; total_size];

        unsafe {
            let props = &mut *(buf.as_mut_ptr() as *mut EVENT_TRACE_PROPERTIES);
            props.Wnode.BufferSize = total_size as u32;
            props.Wnode.Flags = WNODE_FLAG_TRACED_GUID;
            props.Wnode.ClientContext = 1; // QPC
            props.Wnode.Guid = SESSION_GUID;
            props.LogFileMode = EVENT_TRACE_REAL_TIME_MODE;
            props.BufferSize = 64;
            props.MinimumBuffers = 4;
            props.MaximumBuffers = 64;
            props.LoggerNameOffset = props_size as u32;

            let name_dst = buf.as_mut_ptr().add(props_size) as *mut u16;
            std::ptr::copy_nonoverlapping(session_name_utf16.as_ptr(), name_dst, session_name_utf16.len());
        }

        buf
    }

    pub fn ensure_etw_session() {
        ETW_STARTED.get_or_init(|| {
            std::thread::Builder::new()
                .name("bifrost-etw-fps".into())
                .spawn(|| unsafe {
                    let mut session_name_utf16: Vec<u16> = ETW_SESSION_NAME.encode_utf16().collect();
                    session_name_utf16.push(0);

                    // Stop any stale session from a previous run
                    let mut stop_buf = build_etw_properties(&session_name_utf16);
                    let _ = ControlTraceW(
                        CONTROLTRACE_HANDLE::default(),
                        PCWSTR(session_name_utf16.as_ptr()),
                        stop_buf.as_mut_ptr() as *mut EVENT_TRACE_PROPERTIES,
                        EVENT_TRACE_CONTROL_STOP,
                    );

                    let mut start_buf = build_etw_properties(&session_name_utf16);
                    let mut trace_handle = CONTROLTRACE_HANDLE::default();
                    let status = StartTraceW(
                        &mut trace_handle,
                        PCWSTR(session_name_utf16.as_ptr()),
                        start_buf.as_mut_ptr() as *mut EVENT_TRACE_PROPERTIES,
                    );

                    if status == ERROR_ALREADY_EXISTS {
                        let _ = ControlTraceW(
                            CONTROLTRACE_HANDLE::default(),
                            PCWSTR(session_name_utf16.as_ptr()),
                            stop_buf.as_mut_ptr() as *mut EVENT_TRACE_PROPERTIES,
                            EVENT_TRACE_CONTROL_STOP,
                        );
                        let mut retry_buf = build_etw_properties(&session_name_utf16);
                        let retry = StartTraceW(
                            &mut trace_handle,
                            PCWSTR(session_name_utf16.as_ptr()),
                            retry_buf.as_mut_ptr() as *mut EVENT_TRACE_PROPERTIES,
                        );
                        if retry.is_err() {
                            ETW_ACTIVE.store(false, Ordering::Relaxed);
                            return;
                        }
                    } else if status == ERROR_ACCESS_DENIED || status.is_err() {
                        ETW_ACTIVE.store(false, Ordering::Relaxed);
                        return;
                    }

                    let _ = EnableTraceEx2(
                        trace_handle,
                        &DXGI_PROVIDER_GUID,
                        EVENT_CONTROL_CODE_ENABLE_PROVIDER.0,
                        TRACE_LEVEL_INFORMATION as u8,
                        0,
                        0,
                        0,
                        None,
                    );
                    let _ = EnableTraceEx2(
                        trace_handle,
                        &D3D9_PROVIDER_GUID,
                        EVENT_CONTROL_CODE_ENABLE_PROVIDER.0,
                        TRACE_LEVEL_INFORMATION as u8,
                        0,
                        0,
                        0,
                        None,
                    );

                    let mut logfile = EVENT_TRACE_LOGFILEW::default();
                    logfile.LoggerName = PWSTR(session_name_utf16.as_mut_ptr());
                    logfile.Anonymous1.ProcessTraceMode =
                        PROCESS_TRACE_MODE_REAL_TIME | PROCESS_TRACE_MODE_EVENT_RECORD;
                    logfile.Anonymous2.EventRecordCallback = Some(etw_event_callback);

                    let consumer_handle: PROCESSTRACE_HANDLE = OpenTraceW(&mut logfile);
                    if consumer_handle.Value == INVALID_PROCESSTRACE_HANDLE_VALUE {
                        ETW_ACTIVE.store(false, Ordering::Relaxed);
                        let _ = ControlTraceW(
                            trace_handle,
                            PCWSTR::null(),
                            stop_buf.as_mut_ptr() as *mut EVENT_TRACE_PROPERTIES,
                            EVENT_TRACE_CONTROL_STOP,
                        );
                        return;
                    }

                    ETW_ACTIVE.store(true, Ordering::Relaxed);
                    let handles = [consumer_handle];
                    let _ = ProcessTrace(&handles, None, None);

                    ETW_ACTIVE.store(false, Ordering::Relaxed);
                    let _ = CloseTrace(consumer_handle);
                    let _ = ControlTraceW(
                        trace_handle,
                        PCWSTR::null(),
                        stop_buf.as_mut_ptr() as *mut EVENT_TRACE_PROPERTIES,
                        EVENT_TRACE_CONTROL_STOP,
                    );
                })
                .ok();
        });
    }

    pub fn compute_fps_and_frametime() -> (Option<f32>, Option<f32>, bool) {
        let active = ETW_ACTIVE.load(Ordering::Relaxed);
        if !active {
            return (None, None, false);
        }

        let Ok(mut q) = frame_queue().lock() else {
            return (None, None, active);
        };

        let now = Instant::now();
        let window = Duration::from_millis(1200);
        while let Some(&front) = q.front() {
            if now.duration_since(front) > window {
                q.pop_front();
            } else {
                break;
            }
        }

        if q.len() < 2 {
            return (None, None, active);
        }

        let first = q.front().copied();
        let last = q.back().copied();
        if let (Some(first_t), Some(last_t)) = (first, last) {
            if now.duration_since(last_t) > Duration::from_millis(1000) {
                return (None, None, active);
            }
            let span = last_t.duration_since(first_t).as_secs_f32();
            if span <= 0.05 {
                return (None, None, active);
            }
            let fps = (q.len() - 1) as f32 / span;

            // Smooth frametime over last up to 8 intervals
            let n = q.len();
            let start_idx = n.saturating_sub(9);
            let frametime_ms = if let (Some(a), Some(b)) = (q.get(start_idx), q.back()) {
                let intervals = (n - 1 - start_idx) as f32;
                if intervals > 0.0 {
                    (b.duration_since(*a).as_secs_f32() * 1000.0) / intervals
                } else {
                    1000.0 / fps.max(1.0)
                }
            } else {
                1000.0 / fps.max(1.0)
            };

            (Some((fps * 10.0).round() / 10.0), Some((frametime_ms * 10.0).round() / 10.0), active)
        } else {
            (None, None, active)
        }
    }

    // -------------------------------------------------------------------------
    // NVML Dynamic Loader
    // -------------------------------------------------------------------------

    #[repr(C)]
    struct NvmlUtilization {
        gpu: u32,
        memory: u32,
    }

    type NvmlInitFn = unsafe extern "C" fn() -> i32;
    type NvmlGetHandleFn = unsafe extern "C" fn(u32, *mut *mut c_void) -> i32;
    type NvmlGetTempFn = unsafe extern "C" fn(*mut c_void, u32, *mut u32) -> i32;
    type NvmlGetUtilFn = unsafe extern "C" fn(*mut c_void, *mut NvmlUtilization) -> i32;

    struct NvmlApi {
        _module: HMODULE,
        get_handle: NvmlGetHandleFn,
        get_temp: NvmlGetTempFn,
        get_util: NvmlGetUtilFn,
    }

    unsafe impl Send for NvmlApi {}
    unsafe impl Sync for NvmlApi {}

    static NVML_API: OnceLock<Option<NvmlApi>> = OnceLock::new();

    fn load_nvml() -> Option<&'static NvmlApi> {
        NVML_API
            .get_or_init(|| unsafe {
                let candidates = [
                    "nvml.dll",
                    r"C:\Program Files\NVIDIA Corporation\NVSMI\nvml.dll",
                ];
                let mut module = HMODULE::default();
                for path in candidates {
                    let wide: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
                    if let Ok(m) = LoadLibraryW(PCWSTR(wide.as_ptr())) {
                        if !m.is_invalid() {
                            module = m;
                            break;
                        }
                    }
                }
                if module.is_invalid() || module.0.is_null() {
                    return None;
                }

                let init_sym = GetProcAddress(module, PCSTR(b"nvmlInit_v2\0".as_ptr()))?;
                let handle_sym =
                    GetProcAddress(module, PCSTR(b"nvmlDeviceGetHandleByIndex_v2\0".as_ptr()))?;
                let temp_sym =
                    GetProcAddress(module, PCSTR(b"nvmlDeviceGetTemperature\0".as_ptr()))?;
                let util_sym =
                    GetProcAddress(module, PCSTR(b"nvmlDeviceGetUtilizationRates\0".as_ptr()))?;

                let init_fn: NvmlInitFn = std::mem::transmute(init_sym);
                if init_fn() != 0 {
                    return None;
                }

                Some(NvmlApi {
                    _module: module,
                    get_handle: std::mem::transmute(handle_sym),
                    get_temp: std::mem::transmute(temp_sym),
                    get_util: std::mem::transmute(util_sym),
                })
            })
            .as_ref()
    }

    fn read_nvml_gpu() -> (Option<f32>, Option<f32>) {
        let Some(nvml) = load_nvml() else {
            return (None, None);
        };
        unsafe {
            let mut dev: *mut c_void = std::ptr::null_mut();
            if (nvml.get_handle)(0, &mut dev) != 0 || dev.is_null() {
                return (None, None);
            }
            let mut temp: u32 = 0;
            let temp_c = if (nvml.get_temp)(dev, 0, &mut temp) == 0 {
                Some(temp as f32)
            } else {
                None
            };
            let mut util = NvmlUtilization { gpu: 0, memory: 0 };
            let usage_pct = if (nvml.get_util)(dev, &mut util) == 0 {
                Some((util.gpu as f32).clamp(0.0, 100.0))
            } else {
                None
            };
            (usage_pct, temp_c)
        }
    }

    // -------------------------------------------------------------------------
    // PDH GPU Engine Fallback (AMD / Intel)
    // -------------------------------------------------------------------------

    struct PdhGpuState {
        query: PDH_HQUERY,
        counter: PDH_HCOUNTER,
        primed: bool,
    }

    unsafe impl Send for PdhGpuState {}

    static PDH_GPU: OnceLock<Mutex<Option<PdhGpuState>>> = OnceLock::new();

    fn read_pdh_gpu_usage() -> Option<f32> {
        let mutex = PDH_GPU.get_or_init(|| {
            let mut query = PDH_HQUERY::default();
            let mut counter = PDH_HCOUNTER::default();
            unsafe {
                if PdhOpenQueryW(PCWSTR::null(), 0, &mut query) != 0 {
                    return Mutex::new(None);
                }
                let path: Vec<u16> = r"\GPU Engine(*)\Utilization Percentage"
                    .encode_utf16()
                    .chain(std::iter::once(0))
                    .collect();
                if PdhAddEnglishCounterW(query, PCWSTR(path.as_ptr()), 0, &mut counter) != 0 {
                    let _ = PdhCloseQuery(query);
                    return Mutex::new(None);
                }
                let _ = PdhCollectQueryData(query);
                Mutex::new(Some(PdhGpuState {
                    query,
                    counter,
                    primed: false,
                }))
            }
        });

        let Ok(mut guard) = mutex.lock() else {
            return None;
        };
        let state = guard.as_mut()?;

        unsafe {
            if PdhCollectQueryData(state.query) != 0 {
                return None;
            }
            if !state.primed {
                state.primed = true;
                return None;
            }

            let mut buf_size: u32 = 0;
            let mut item_count: u32 = 0;
            let _ = PdhGetFormattedCounterArrayW(
                state.counter,
                PDH_FMT_DOUBLE,
                &mut buf_size,
                &mut item_count,
                None,
            );
            if buf_size == 0 {
                return None;
            }

            let mut buf = vec![0u8; buf_size as usize];
            let status = PdhGetFormattedCounterArrayW(
                state.counter,
                PDH_FMT_DOUBLE,
                &mut buf_size,
                &mut item_count,
                Some(buf.as_mut_ptr() as *mut PDH_FMT_COUNTERVALUE_ITEM_W),
            );
            if status != 0 || item_count == 0 {
                return None;
            }

            let items = std::slice::from_raw_parts(
                buf.as_ptr() as *const PDH_FMT_COUNTERVALUE_ITEM_W,
                item_count as usize,
            );
            let mut total = 0.0f64;
            for item in items {
                let val = item.FmtValue.Anonymous.doubleValue;
                if val.is_finite() && val > 0.0 {
                    total += val;
                }
            }
            Some((total as f32).clamp(0.0, 100.0))
        }
    }

    pub fn read_gpu_stats() -> (Option<f32>, Option<f32>) {
        let (nvml_usage, nvml_temp) = read_nvml_gpu();
        if nvml_usage.is_some() || nvml_temp.is_some() {
            return (nvml_usage, nvml_temp);
        }
        (read_pdh_gpu_usage(), None)
    }
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn get_gaming_osd_stats() -> GamingOsdStats {
    win_impl::ensure_etw_session();
    let foreground_pid = win_impl::update_foreground_pid();
    let (fps, frametime_ms, etw_active) = win_impl::compute_fps_and_frametime();
    let (gpu_usage_pct, gpu_temp_c) = win_impl::read_gpu_stats();
    let (cpu_usage_pct, cpu_temp_c, ram_used_gb, ram_total_gb, ram_usage_pct) = read_cpu_and_ram();

    GamingOsdStats {
        fps,
        frametime_ms,
        gpu_usage_pct,
        gpu_temp_c,
        cpu_usage_pct,
        cpu_temp_c,
        ram_used_gb,
        ram_total_gb,
        ram_usage_pct,
        foreground_pid,
        etw_active,
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
pub fn get_gaming_osd_stats() -> GamingOsdStats {
    let (cpu_usage_pct, cpu_temp_c, ram_used_gb, ram_total_gb, ram_usage_pct) = read_cpu_and_ram();
    GamingOsdStats {
        fps: None,
        frametime_ms: None,
        gpu_usage_pct: None,
        gpu_temp_c: None,
        cpu_usage_pct,
        cpu_temp_c,
        ram_used_gb,
        ram_total_gb,
        ram_usage_pct,
        foreground_pid: 0,
        etw_active: false,
    }
}
