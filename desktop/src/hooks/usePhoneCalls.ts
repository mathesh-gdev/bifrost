import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { isTauriAvailable, tauriInvoke } from "../lib/tauri";
import type { CallCommandAction } from "./useBifrostLink";

export interface ContactNumberItem {
  number: string;
  kind?: string | null;
}

export interface ContactItem {
  id: string;
  name: string;
  numbers: ContactNumberItem[] | string[];
}

export interface CallLogItem {
  id: string;
  number: string;
  name?: string | null;
  direction: string;
  date: number;
  duration: number;
  photoBase64?: string | null;
}

interface CallAudioStatePayload {
  active?: boolean;
  enabled?: boolean;
}

export function extractPrimaryNumber(contact: ContactItem): string {
  const first = contact.numbers?.[0];
  if (!first) return "";
  return typeof first === "string" ? first : first.number;
}

export function usePhoneCalls(activePeerId: string | null) {
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [callLogs, setCallLogs] = useState<CallLogItem[]>([]);
  const [callAudioOnPc, setCallAudioOnPc] = useState(false);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchContacts = useCallback(
    async (query?: string) => {
      if (!isTauriAvailable() || !activePeerId) return;
      setLoadingContacts(true);
      setError(null);
      try {
        const res = await tauriInvoke<ContactItem[]>("get_phone_contacts", {
          deviceId: activePeerId,
          query: query?.trim() || null,
          offset: 0,
          limit: 150,
        });
        if (Array.isArray(res)) setContacts(res);
      } catch (e) {
        setError(String(e));
      } finally {
        setLoadingContacts(false);
      }
    },
    [activePeerId]
  );

  const fetchCallLogs = useCallback(async () => {
    if (!isTauriAvailable() || !activePeerId) return;
    setLoadingLogs(true);
    setError(null);
    try {
      const res = await tauriInvoke<CallLogItem[]>("get_phone_call_logs", {
        deviceId: activePeerId,
        before: null,
        limit: 80,
      });
      if (Array.isArray(res)) setCallLogs(res);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoadingLogs(false);
    }
  }, [activePeerId]);

  useEffect(() => {
    if (!isTauriAvailable()) return;
    let active = true;
    const unlisteners: Array<() => void> = [];

    listen<ContactItem[]>("phone-contacts-updated", (ev) => {
      if (active && Array.isArray(ev.payload)) setContacts(ev.payload);
    })
      .then((fn) => (active ? unlisteners.push(fn) : fn()))
      .catch(() => {});

    listen<CallLogItem[]>("phone-call-logs-updated", (ev) => {
      if (active && Array.isArray(ev.payload)) setCallLogs(ev.payload);
    })
      .then((fn) => (active ? unlisteners.push(fn) : fn()))
      .catch(() => {});

    listen<CallAudioStatePayload | boolean>("phone-call-audio-state", (ev) => {
      if (!active) return;
      if (typeof ev.payload === "boolean") {
        setCallAudioOnPc(ev.payload);
      } else if (ev.payload && typeof ev.payload === "object") {
        setCallAudioOnPc(Boolean(ev.payload.enabled ?? ev.payload.active));
      }
    })
      .then((fn) => (active ? unlisteners.push(fn) : fn()))
      .catch(() => {});

    return () => {
      active = false;
      unlisteners.forEach((fn) => fn());
    };
  }, []);

  const dial = useCallback(
    async (number: string) => {
      const clean = number.trim();
      if (!clean || !activePeerId) return;
      setError(null);
      try {
        await tauriInvoke("dial_phone_number", {
          number: clean,
          deviceId: activePeerId,
          sim: null,
        });
      } catch (e) {
        setError(String(e));
        throw e;
      }
    },
    [activePeerId]
  );

  const answerCall = useCallback(
    async (callId?: string) => {
      if (!activePeerId) return;
      await tauriInvoke("answer_phone_call", { deviceId: activePeerId, callId: callId ?? null });
    },
    [activePeerId]
  );

  const rejectCall = useCallback(
    async (callId?: string) => {
      if (!activePeerId) return;
      await tauriInvoke("reject_phone_call", { deviceId: activePeerId, callId: callId ?? null });
    },
    [activePeerId]
  );

  const endCall = useCallback(
    async (callId?: string) => {
      if (!activePeerId) return;
      await tauriInvoke("end_phone_call", { deviceId: activePeerId, callId: callId ?? null });
    },
    [activePeerId]
  );

  const sendCallCommand = useCallback(
    async (callId: string, action: CallCommandAction) => {
      if (!activePeerId) return;
      await tauriInvoke("bifrost_call_command", {
        deviceId: activePeerId,
        callId,
        action,
      });
    },
    [activePeerId]
  );

  const toggleCallAudioOnPc = useCallback(
    async (nextEnabled?: boolean) => {
      if (!activePeerId) return;
      const target = nextEnabled ?? !callAudioOnPc;
      try {
        await tauriInvoke("set_call_audio_on_pc", { enabled: target, deviceId: activePeerId });
        setCallAudioOnPc(target);
      } catch (e) {
        setError(String(e));
      }
    },
    [activePeerId, callAudioOnPc]
  );

  return {
    contacts,
    callLogs,
    callAudioOnPc,
    loadingContacts,
    loadingLogs,
    error,
    fetchContacts,
    fetchCallLogs,
    dial,
    answerCall,
    rejectCall,
    endCall,
    sendCallCommand,
    toggleCallAudioOnPc,
  };
}
