import { useEffect, useRef, useState } from "react";
import { isTauriAvailable, tauriInvoke } from "../lib/tauri";

export interface PrivacyStatus {
  camera_active: boolean;
  camera_app: string | null;
  mic_active: boolean;
  mic_app: string | null;
}

const DEFAULT_PRIVACY: PrivacyStatus = {
  camera_active: false,
  camera_app: null,
  mic_active: false,
  mic_app: null,
};

export function usePrivacyStatus(enabled = true): PrivacyStatus {
  const [status, setStatus] = useState<PrivacyStatus>(DEFAULT_PRIVACY);
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (!enabled || !isTauriAvailable()) {
      setStatus(DEFAULT_PRIVACY);
      return;
    }

    let mounted = true;
    const poll = async () => {
      if (!mounted || inFlightRef.current) return;
      inFlightRef.current = true;
      try {
        const next = await tauriInvoke<PrivacyStatus>("get_privacy_status", undefined, { silent: true });
        if (mounted && next) setStatus(next);
      } catch {
        // Ignore transient registry poll failures
      } finally {
        inFlightRef.current = false;
      }
    };

    void poll();
    const id = setInterval(() => {
      void poll();
    }, 1500);

    return () => {
      mounted = false;
      clearInterval(id);
    };
  }, [enabled]);

  return status;
}
