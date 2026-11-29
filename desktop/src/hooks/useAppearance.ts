import { useState, useCallback, useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { isTauriAvailable, tauriInvoke } from "../lib/tauri";
import type { AppSettings } from "./useSettings";

export type PillMode = "island" | "notch";

export interface AppearanceSettings {
  mode: PillMode;
  opacity: number;
  accentColor: string;
  useAlbumAccent: boolean;
}

export const APPEARANCE_DEFAULTS: AppearanceSettings = {
  mode: "island",
  opacity: 94,
  accentColor: "#22D3EE",
  useAlbumAccent: true,
};

export const ACCENT_PRESETS = [
  { name: "Cyan", value: "#22D3EE" },
  { name: "Amber", value: "#F59E0B" },
  { name: "Violet", value: "#A78BFA" },
  { name: "Blue", value: "#3B82F6" },
  { name: "Rose", value: "#F43F5E" },
  { name: "Orange", value: "#F97316" },
  { name: "White", value: "#FAFAFA" },
];

export function hexToRgba(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// Migrate old localStorage settings to Rust backend on first load
async function migrateLocalStorage(): Promise<Partial<AppearanceSettings> | null> {
  try {
    const stored = localStorage.getItem("bifrost-appearance");
    if (stored) {
      const parsed = JSON.parse(stored);
      localStorage.removeItem("bifrost-appearance");
      localStorage.removeItem("bifrost-pill-mode");
      return parsed;
    }
    const oldMode = localStorage.getItem("bifrost-pill-mode");
    if (oldMode === "island" || oldMode === "notch") {
      localStorage.removeItem("bifrost-pill-mode");
      return { mode: oldMode };
    }
  } catch { /* ignore */ }
  return null;
}

export function useAppearance() {
  const [saved, setSaved] = useState<AppearanceSettings>(APPEARANCE_DEFAULTS);
  const [draft, setDraft] = useState<AppearanceSettings | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);

  // Load from Rust backend on mount
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        // First check if there's old localStorage data to migrate
        const migrated = await migrateLocalStorage();

        const loaded = await tauriInvoke<AppSettings>("load_settings");
        if (!mounted) return;

        const fromBackend: AppearanceSettings = loaded
          ? {
              mode: (loaded.appearance.mode as PillMode) || APPEARANCE_DEFAULTS.mode,
              opacity: loaded.appearance.opacity ?? APPEARANCE_DEFAULTS.opacity,
              accentColor: loaded.appearance.accent_color || APPEARANCE_DEFAULTS.accentColor,
              useAlbumAccent: loaded.appearance.use_album_accent ?? true,
            }
          : APPEARANCE_DEFAULTS;

        // If we migrated localStorage data, merge it and save
        if (migrated) {
          const merged = { ...fromBackend, ...migrated };
          setSaved(merged);
          // Save migrated data to Rust backend
          const fullSettings = loaded || {
            appearance: { mode: "island", opacity: 94, accent_color: "#22D3EE", use_album_accent: true },
            motion: { animation_speed: 1.0, reduced_motion_override: "system" },
            behavior: { launch_at_startup: false, pause_other_sessions: false },
            timer: { last_custom_label: "", last_custom_minutes: 25 },
            layout: {
              visible_tabs: { timer: true, media: true, notifications: true, link: true, clipboard: true, shelf: true, settings: true, productivity: true },
              idle_indicators: { media: true, battery: true, notifications: true },
            },
          };
          fullSettings.appearance = {
            mode: merged.mode,
            opacity: merged.opacity,
            accent_color: merged.accentColor,
            use_album_accent: merged.useAlbumAccent,
          };
          await tauriInvoke("save_settings", { settings: fullSettings });
        } else {
          setSaved(fromBackend);
        }
      } catch (e) {
        // Backend hiccup: degrade to defaults instead of a permanent skeleton.
        console.warn("[useAppearance] Failed to load appearance settings", e);
      } finally {
        if (mounted) setIsLoaded(true);
      }
    })();
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | null = null;

    const applyFromSettings = (incoming: AppSettings | undefined) => {
      if (!incoming?.appearance || !active) return;
      setSaved({
        mode: (incoming.appearance.mode as PillMode) || APPEARANCE_DEFAULTS.mode,
        opacity: incoming.appearance.opacity ?? APPEARANCE_DEFAULTS.opacity,
        accentColor: incoming.appearance.accent_color || APPEARANCE_DEFAULTS.accentColor,
        useAlbumAccent: incoming.appearance.use_album_accent ?? true,
      });
    };

    const onLocalUpdate = (ev: Event) => {
      applyFromSettings((ev as CustomEvent<AppSettings>).detail);
    };
    window.addEventListener("bifrost-settings-updated", onLocalUpdate);

    if (isTauriAvailable()) {
      listen<AppSettings>("settings-changed", (ev) => {
        applyFromSettings(ev.payload);
      })
        .then((fn) => {
          if (active) unlisten = fn;
          else fn();
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      window.removeEventListener("bifrost-settings-updated", onLocalUpdate);
      if (unlisten) unlisten();
    };
  }, []);

  const isEditing = draft !== null;
  const active = draft ?? saved;

  const startEditing = useCallback(() => {
    setDraft({ ...saved });
  }, [saved]);

  const updateDraft = useCallback((changes: Partial<AppearanceSettings>) => {
    setDraft((prev) => (prev ? { ...prev, ...changes } : null));
  }, []);

  const save = useCallback(async () => {
    if (draft) {
      const previous = saved;
      setSaved(draft);
      setDraft(null);
      try {
        await tauriInvoke<AppSettings>("update_appearance_settings", {
          appearance: {
            mode: draft.mode,
            opacity: draft.opacity,
            accent_color: draft.accentColor,
            use_album_accent: draft.useAlbumAccent,
          },
        });
      } catch (e) {
        console.warn("[useAppearance] Failed to save appearance", e);
        setSaved(previous);
        setDraft(draft);
        throw e;
      }
    }
  }, [draft, saved]);

  const reset = useCallback(async () => {
    const defaults = { ...APPEARANCE_DEFAULTS };
    const previous = saved;
    setSaved(defaults);
    setDraft(null);
    try {
      await tauriInvoke<AppSettings>("update_appearance_settings", {
        appearance: {
          mode: defaults.mode,
          opacity: defaults.opacity,
          accent_color: defaults.accentColor,
          use_album_accent: defaults.useAlbumAccent,
        },
      });
    } catch (e) {
      console.warn("[useAppearance] Failed to reset appearance", e);
      setSaved(previous);
      throw e;
    }
  }, [saved]);

  const discard = useCallback(() => {
    setDraft(null);
  }, []);

  return { active, isEditing, isLoaded, startEditing, updateDraft, save, reset, discard };
}
