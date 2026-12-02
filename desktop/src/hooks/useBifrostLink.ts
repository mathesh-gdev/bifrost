import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { isTauriAvailable, tauriInvoke } from "../lib/tauri";

export interface PeerSummary {
  id: string;
  name: string;
  model?: string | null;
  os: string;
  osVer: string;
  online: boolean;
  linkStatus: "online" | "connecting" | "offline";
  path?: string | null;
  rttMs?: number | null;
  batteryPercent?: number | null;
  batteryCharging?: boolean | null;
  remoteInputAllowed: boolean;
}

export interface DiscoveredSummary {
  id: string;
  name: string;
}

export interface PhoneNotificationAction {
  id: string;
  title: string;
  reply: boolean;
}

export interface PhoneNotificationItem {
  key: string;
  deviceId: string;
  app: string;
  appName: string;
  title: string;
  text: string;
  when: number;
  ongoing: boolean;
  actions: PhoneNotificationAction[];
}

export type CallCommandAction =
  | "answer"
  | "decline"
  | "silence"
  | "mute"
  | "unmute"
  | "speaker"
  | "earpiece"
  | "hold"
  | "unhold";

export interface CallControlsInfo {
  muted: boolean;
  speaker: boolean;
  held: boolean;
  canHold: boolean;
}

export interface ActiveCallInfo {
  deviceId: string;
  id: string;
  state: "ringing" | "active" | "ended" | string;
  incoming: boolean;
  number?: string | null;
  name?: string | null;
  since?: number | null;
  mediaAutoPaused: boolean;
  controls?: CallControlsInfo | null;
}

export interface PairingUiState {
  active: boolean;
  uri?: string | null;
  qrSvg?: string | null;
  sasCode?: string | null;
  sasPeer?: string | null;
  error?: string | null;
}

export interface TransferProgressItem {
  id: string;
  deviceId: string;
  direction: "outgoing" | "incoming";
  names: string[];
  files: number;
  total: number;
  done: number;
  status: string;
  savedPaths: string[];
}

export interface BifrostSnapshot {
  localDeviceId: string;
  localName: string;
  peers: PeerSummary[];
  discovered: DiscoveredSummary[];
  pairing: PairingUiState;
  activeCall: ActiveCallInfo | null;
  phoneNotifications: PhoneNotificationItem[];
  mirroring: boolean;
  mirrorPeer?: string | null;
  startupError?: string | null;
}

const EMPTY_SNAPSHOT: BifrostSnapshot = {
  localDeviceId: "",
  localName: "Windows-PC",
  peers: [],
  discovered: [],
  pairing: { active: false },
  activeCall: null,
  phoneNotifications: [],
  mirroring: false,
  mirrorPeer: null,
};

export function useBifrostLink() {
  const [snapshot, setSnapshot] = useState<BifrostSnapshot>(EMPTY_SNAPSHOT);
  const [latestPhoneNotification, setLatestPhoneNotification] =
    useState<PhoneNotificationItem | null>(null);
  const [latestTransfer, setLatestTransfer] =
    useState<TransferProgressItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshSnapshot = useCallback(async () => {
    if (!isTauriAvailable()) return;
    try {
      const next = await tauriInvoke<BifrostSnapshot>("bifrost_get_snapshot");
      if (next) setSnapshot(next);
    } catch (e) {
      setError(String(e));
    }
  }, []);

  useEffect(() => {
    if (!isTauriAvailable()) return;
    let active = true;
    refreshSnapshot();

    const cleanups: Array<() => void> = [];
    listen<BifrostSnapshot>("bifrost-state", (e) => {
      if (active && e.payload) setSnapshot(e.payload);
    }).then((unlisten) => cleanups.push(unlisten));

    listen<PhoneNotificationItem>("phone-notification-posted", (e) => {
      if (active && e.payload) setLatestPhoneNotification(e.payload);
    }).then((unlisten) => cleanups.push(unlisten));

    listen<ActiveCallInfo>("phone-call-changed", (e) => {
      if (!active || !e.payload) return;
      setSnapshot((prev) => ({
        ...prev,
        activeCall: e.payload.state === "ended" ? null : e.payload,
      }));
    }).then((unlisten) => cleanups.push(unlisten));

    listen<TransferProgressItem>("bifrost-transfer", (e) => {
      if (active && e.payload) setLatestTransfer(e.payload);
    }).then((unlisten) => cleanups.push(unlisten));

    return () => {
      active = false;
      cleanups.forEach((fn) => fn());
    };
  }, [refreshSnapshot]);

  const startQrPairing = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const pairing = await tauriInvoke<PairingUiState>("bifrost_start_qr_pairing");
      if (pairing) {
        setSnapshot((prev) => ({ ...prev, pairing }));
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const cancelPairing = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await tauriInvoke("bifrost_cancel_pairing");
      await refreshSnapshot();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }, [refreshSnapshot]);

  const pairNearby = useCallback(async (peerId: string) => {
    setBusy(true);
    setError(null);
    setSnapshot((prev) => ({
      ...prev,
      pairing: {
        active: true,
        uri: null,
        qrSvg: null,
        sasCode: null,
        sasPeer: peerId,
        error: null,
      },
    }));
    try {
      await tauriInvoke("bifrost_pair_nearby", { peerId });
    } catch (e) {
      setSnapshot((prev) => ({
        ...prev,
        pairing: {
          active: false,
          error: String(e),
        },
      }));
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const confirmSas = useCallback(async (codesMatch: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await tauriInvoke("bifrost_confirm_sas", { codesMatch });
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const unpair = useCallback(async (peerId: string) => {
    try {
      await tauriInvoke("bifrost_unpair", { peerId });
    } catch (e) {
      setError(String(e));
    }
  }, []);

  const refreshDevices = useCallback(async () => {
    try {
      await tauriInvoke("bifrost_refresh_devices");
      await refreshSnapshot();
    } catch (e) {
      setError(String(e));
    }
  }, [refreshSnapshot]);

  const dismissPhoneNotification = useCallback(async (deviceId: string, key: string) => {
    try {
      await tauriInvoke("bifrost_dismiss_phone_notification", { deviceId, key });
    } catch (e) {
      setError(String(e));
    }
  }, []);

  const runNotificationAction = useCallback(
    async (deviceId: string, key: string, actionId: string, reply?: string): Promise<boolean> => {
      setError(null);
      try {
        await tauriInvoke("bifrost_notification_action", {
          deviceId,
          key,
          actionId,
          reply: reply ?? null,
        });
        return true;
      } catch (e) {
        setError(String(e));
        return false;
      }
    },
    []
  );

  const callCommand = useCallback(
    async (deviceId: string, callId: string, action: CallCommandAction) => {
      try {
        await tauriInvoke("bifrost_call_command", { deviceId, callId, action });
      } catch (e) {
        setError(String(e));
      }
    },
    []
  );

  const quickSms = useCallback(async (deviceId: string, number: string, body: string) => {
    try {
      await tauriInvoke("bifrost_quick_sms", { deviceId, number, body });
    } catch (e) {
      setError(String(e));
    }
  }, []);

  const startMirror = useCallback(async (deviceId: string) => {
    setError(null);
    try {
      await tauriInvoke("bifrost_start_mirror", { deviceId });
    } catch (e) {
      setError(String(e));
    }
  }, []);

  const stopMirror = useCallback(
    async (deviceId: string) => {
      setError(null);
      try {
        setSnapshot((prev) => ({
          ...prev,
          mirroring: false,
          mirrorPeer: null,
        }));
        await tauriInvoke("bifrost_stop_mirror", { deviceId });
      } catch (e) {
        setError(String(e));
      } finally {
        await refreshSnapshot();
      }
    },
    [refreshSnapshot]
  );

  const reconnectPeer = useCallback(
    async (deviceId: string) => {
      setError(null);
      try {
        try {
          await tauriInvoke("bifrost_reconnect_peer", { deviceId }, { silent: true });
        } catch {
          await tauriInvoke("bifrost_refresh_devices");
        }
        await refreshSnapshot();
      } catch (e) {
        setError(String(e));
      }
    },
    [refreshSnapshot]
  );

  const setRemoteInput = useCallback(async (deviceId: string, enabled: boolean) => {
    setError(null);
    try {
      await tauriInvoke("bifrost_set_remote_input", { deviceId, enabled });
    } catch (e) {
      setError(String(e));
    }
  }, []);

  const sendFiles = useCallback(
    async (paths: string[], deviceId?: string) => {
      setError(null);
      try {
        await tauriInvoke<string>("bifrost_send_files", {
          deviceId: deviceId ?? null,
          paths,
        });
      } catch (e) {
        setError(String(e));
      }
    },
    []
  );

  const clearLatestPhoneNotification = useCallback(() => {
    setLatestPhoneNotification(null);
  }, []);

  const clearLatestTransfer = useCallback(() => {
    setLatestTransfer(null);
  }, []);

  return {
    snapshot,
    latestPhoneNotification,
    clearLatestPhoneNotification,
    latestTransfer,
    clearLatestTransfer,
    busy,
    error: error ?? snapshot.startupError ?? snapshot.pairing?.error ?? null,
    refreshSnapshot,
    startQrPairing,
    cancelPairing,
    pairNearby,
    confirmSas,
    unpair,
    refreshDevices,
    reconnectPeer,
    dismissPhoneNotification,
    runNotificationAction,
    callCommand,
    quickSms,
    startMirror,
    stopMirror,
    setRemoteInput,
    sendFiles,
  };
}
