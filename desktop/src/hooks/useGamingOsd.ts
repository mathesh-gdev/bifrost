import { useEffect, useRef, useState } from "react";
import { isTauriAvailable, tauriInvoke } from "../lib/tauri";

export interface GamingOsdStats {
  fps: number | null;
  frametime_ms: number | null;
  gpu_usage_pct: number | null;
  gpu_temp_c: number | null;
  cpu_usage_pct: number;
  cpu_temp_c: number | null;
  ram_used_gb: number;
  ram_total_gb: number;
  ram_usage_pct: number;
  foreground_pid: number;
  etw_active: boolean;
}

export function useGamingOsd(enabled: boolean): { stats: GamingOsdStats | null } {
  const [stats, setStats] = useState<GamingOsdStats | null>(null);
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (!enabled || !isTauriAvailable()) {
      setStats(null);
      return;
    }

    let mounted = true;
    const poll = async () => {
      if (!mounted || inFlightRef.current) return;
      inFlightRef.current = true;
      try {
        const res = await tauriInvoke<GamingOsdStats>("get_gaming_osd_stats", undefined, { silent: true });
        if (mounted && res) setStats(res);
      } catch {
        // Keep last valid telemetry frame if a tick drops
      } finally {
        inFlightRef.current = false;
      }
    };

    void poll();
    const id = setInterval(() => {
      void poll();
    }, 750);

    return () => {
      mounted = false;
      clearInterval(id);
    };
  }, [enabled]);

  return { stats };
}
