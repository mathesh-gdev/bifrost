import { useState, useEffect, useCallback, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { tauriInvoke, isTauriAvailable } from "../lib/tauri";

// =============================================================================
// Types (mirrors Rust AppSettings)
// =============================================================================

export interface AppearanceSettingsData {
  mode: "island" | "notch";
  opacity: number;
  accent_color: string;
  use_album_accent: boolean;
}

export interface MotionSettingsData {
  animation_speed: number; // multiplier: 0.5, 0.75, 1.0, 1.5, 2.0
  reduced_motion_override: "system" | "on" | "off";
}

export interface BehaviorSettingsData {
  launch_at_startup: boolean;
  pause_other_sessions: boolean;
  show_in_fullscreen: boolean;
  time_format: "12h" | "24h";
  user_name: string;
  toggle_shortcut: string; // e.g. "Alt+B", "Ctrl+Shift+Space", "Alt+Space", "Off"
}

export interface TimerSettingsData {
  last_custom_label: string;
  last_custom_minutes: number;
}

export interface PinnedAppData {
  name: string;
  path: string;
  icon_data_url?: string | null;
}

export interface GamingOsdSettingsData {
  enabled: boolean;
  show_fps: boolean;
  show_frametime: boolean;
  show_cpu: boolean;
  show_gpu: boolean;
  show_ram: boolean;
  show_temps: boolean;
}

export interface LayoutSettingsData {
  visible_tabs: {
    timer: boolean;
    media: boolean;
    notifications: boolean;
    link: boolean;
    calls: boolean;
    clipboard: boolean;
    shelf: boolean;
    settings: boolean;
    productivity: boolean;
  };
  idle_indicators: {
    media: boolean;
    battery: boolean;
    notifications: boolean;
  };
  position_anchor: "left" | "center" | "right" | "custom";
  position_x_ratio: number;
  monitor_name: string | null;
  pinned_apps: PinnedAppData[];
}

export interface AppSettings {
  appearance: AppearanceSettingsData;
  motion: MotionSettingsData;
  behavior: BehaviorSettingsData;
  timer: TimerSettingsData;
  layout: LayoutSettingsData;
  gaming_osd: GamingOsdSettingsData;
}

export const SETTINGS_DEFAULTS: AppSettings = {
  appearance: {
    mode: "island",
    opacity: 94,
    accent_color: "#7C5CBF",
    use_album_accent: true,
  },
  motion: {
    animation_speed: 1.0,
    reduced_motion_override: "system",
  },
  behavior: {
    launch_at_startup: false,
    pause_other_sessions: false,
    show_in_fullscreen: false,
    time_format: "24h",
    user_name: "",
    toggle_shortcut: "Alt+B",
  },
  timer: {
    last_custom_label: "",
    last_custom_minutes: 25,
  },
  layout: {
    visible_tabs: {
      timer: true,
      media: true,
      notifications: true,
      link: true,
      calls: true,
      clipboard: true,
      shelf: true,
      settings: true,
      productivity: true,
    },
    idle_indicators: {
      media: true,
      battery: true,
      notifications: true,
    },
    position_anchor: "center",
    position_x_ratio: 0.5,
    monitor_name: null,
    pinned_apps: [],
  },
  gaming_osd: {
    enabled: false,
    show_fps: true,
    show_frametime: true,
    show_cpu: true,
    show_gpu: true,
    show_ram: true,
    show_temps: true,
  },
};

// =============================================================================
// Hook
// =============================================================================

interface UseSettingsReturn {
  settings: AppSettings;
  isLoaded: boolean;
  update: (patch: DeepPartial<AppSettings>) => Promise<void>;
  reload: () => Promise<void>;
}

export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function deepMerge<T>(base: T, patch: DeepPartial<T>): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) {
    return (patch as T) ?? base;
  }

  const result: Record<string, unknown> = { ...base as Record<string, unknown> };
  for (const key of Object.keys(patch)) {
    const patchValue = (patch as Record<string, unknown>)[key];
    if (patchValue === undefined) continue;
    const baseValue = (base as Record<string, unknown>)[key];
    if (isPlainObject(baseValue) && isPlainObject(patchValue)) {
      result[key] = deepMerge(baseValue, patchValue as DeepPartial<typeof baseValue>);
    } else {
      result[key] = patchValue;
    }
  }
  return result as T;
}

function enforceSettingsInvariants(settings: AppSettings): AppSettings {
  if (settings.layout.visible_tabs.settings) {
    return settings;
  }
  return {
    ...settings,
    layout: {
      ...settings.layout,
      visible_tabs: {
        ...settings.layout.visible_tabs,
        settings: true,
      },
    },
  };
}

export function useSettings(): UseSettingsReturn {
  const [settings, setSettings] = useState<AppSettings>(SETTINGS_DEFAULTS);
  const [isLoaded, setIsLoaded] = useState(false);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const load = useCallback(async () => {
    try {
      const loaded = await tauriInvoke<AppSettings>("load_settings");
      let merged = loaded
        ? enforceSettingsInvariants(deepMerge(SETTINGS_DEFAULTS, loaded as DeepPartial<AppSettings>))
        : enforceSettingsInvariants(SETTINGS_DEFAULTS);

      if (!merged.behavior.user_name.trim() && isTauriAvailable()) {
        try {
          const sysName = await tauriInvoke<string>("get_system_user_name", undefined, { silent: true });
          if (sysName && sysName.trim()) {
            merged = {
              ...merged,
              behavior: {
                ...merged.behavior,
                user_name: sysName.trim(),
              },
            };
          }
        } catch {
          // Optional command: leave user_name editable if unavailable
        }
      }

      setSettings(merged);
    } catch (e) {
      // Backend hiccup: degrade to defaults rather than leaving the UI stuck
      // on a skeleton forever.
      console.warn("[useSettings] Failed to load settings; using defaults", e);
    } finally {
      setIsLoaded(true);
    }
  }, []);

  useEffect(() => {
    load();
    const onExternalUpdate = (event: Event) => {
      const detail = (event as CustomEvent<AppSettings>).detail;
      if (detail) {
        setSettings(enforceSettingsInvariants(deepMerge(SETTINGS_DEFAULTS, detail as DeepPartial<AppSettings>)));
      }
    };
    window.addEventListener("bifrost-settings-updated", onExternalUpdate);

    let unlistenTauri: (() => void) | null = null;
    let active = true;
    if (isTauriAvailable()) {
      listen<AppSettings>("settings-changed", (ev) => {
        if (!active || !ev.payload) return;
        setSettings(enforceSettingsInvariants(deepMerge(SETTINGS_DEFAULTS, ev.payload as DeepPartial<AppSettings>)));
      })
        .then((fn) => {
          if (active) unlistenTauri = fn;
          else fn();
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      window.removeEventListener("bifrost-settings-updated", onExternalUpdate);
      if (unlistenTauri) unlistenTauri();
    };
  }, [load]);

  const update = useCallback(async (patch: DeepPartial<AppSettings>) => {
    const merged = enforceSettingsInvariants(deepMerge(settingsRef.current, patch));
    const previous = settingsRef.current;
    setSettings(merged);
    window.dispatchEvent(new CustomEvent("bifrost-settings-updated", { detail: merged }));
    try {
      await tauriInvoke("save_settings", { settings: merged });
    } catch (e) {
      // Persist failed: revert in-memory state so the UI doesn't claim a save
      // that will silently vanish on next launch.
      console.warn("[useSettings] Failed to save settings; reverting", e);
      setSettings(previous);
      window.dispatchEvent(new CustomEvent("bifrost-settings-updated", { detail: previous }));
      throw e;
    }
  }, []);

  return { settings, isLoaded, update, reload: load };
}
