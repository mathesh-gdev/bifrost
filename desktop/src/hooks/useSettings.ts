import { useState, useEffect, useCallback, useRef } from "react";
import { tauriInvoke } from "../lib/tauri";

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
}

export interface TimerSettingsData {
  last_custom_label: string;
  last_custom_minutes: number;
}

export interface LayoutSettingsData {
  visible_tabs: {
    timer: boolean;
    media: boolean;
    notifications: boolean;
    link: boolean;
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
}

export interface AppSettings {
  appearance: AppearanceSettingsData;
  motion: MotionSettingsData;
  behavior: BehaviorSettingsData;
  timer: TimerSettingsData;
  layout: LayoutSettingsData;
}

export const SETTINGS_DEFAULTS: AppSettings = {
  appearance: {
    mode: "island",
    opacity: 94,
    accent_color: "#22D3EE",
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

export function useSettings(): UseSettingsReturn {
  const [settings, setSettings] = useState<AppSettings>(SETTINGS_DEFAULTS);
  const [isLoaded, setIsLoaded] = useState(false);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const load = useCallback(async () => {
    try {
      const loaded = await tauriInvoke<AppSettings>("load_settings");
      if (loaded) {
        const merged = deepMerge(SETTINGS_DEFAULTS, loaded as DeepPartial<AppSettings>);
        setSettings(merged);
      }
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
        setSettings(deepMerge(SETTINGS_DEFAULTS, detail as DeepPartial<AppSettings>));
      }
    };
    window.addEventListener("bifrost-settings-updated", onExternalUpdate);
    return () => {
      window.removeEventListener("bifrost-settings-updated", onExternalUpdate);
    };
  }, [load]);

  const update = useCallback(async (patch: DeepPartial<AppSettings>) => {
    const merged = deepMerge(settingsRef.current, patch);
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
