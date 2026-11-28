import { useState, useEffect, useCallback } from "react";
import { tauriInvoke } from "../lib/tauri";

export interface RecentAppItem {
  id: string;
  name: string;
  title: string;
  exePath: string;
  hwnd: number;
  iconDataUrl: string | null;
}

export function useRecentApps(enabled: boolean) {
  const [apps, setApps] = useState<RecentAppItem[]>([]);

  const refresh = useCallback(async () => {
    const res = await tauriInvoke<RecentAppItem[]>("get_recent_apps");
    if (Array.isArray(res)) {
      setApps(res.slice(0, 5));
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let active = true;

    const load = async () => {
      const res = await tauriInvoke<RecentAppItem[]>("get_recent_apps");
      if (active && Array.isArray(res)) {
        setApps(res.slice(0, 5));
      }
    };

    void load();
    const timer = setInterval(() => {
      void load();
    }, 2500);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [enabled]);

  const focusApp = useCallback(async (app: RecentAppItem) => {
    await tauriInvoke<boolean>("focus_or_launch_recent_app", {
      exePath: app.exePath,
      hwnd: app.hwnd,
    });
  }, []);

  return {
    recentApps: apps,
    refreshRecentApps: refresh,
    focusRecentApp: focusApp,
  };
}
