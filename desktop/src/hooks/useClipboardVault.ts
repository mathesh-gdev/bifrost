import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { isTauriAvailable, tauriInvoke } from "../lib/tauri";

export interface ClipboardVaultItem {
  id: string;
  kind: "text" | "image";
  text: string;
  mime?: string | null;
  deviceName: string;
  incoming: boolean;
  timestamp: number;
  pinned: boolean;
}

export function useClipboardVault() {
  const [items, setItems] = useState<ClipboardVaultItem[]>([]);
  const [syncEnabled, setSyncEnabled] = useState(true);
  const [query, setQuery] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const load = useCallback(async (search = query) => {
    if (!isTauriAvailable()) return;
    try {
      const [history, enabled] = await Promise.all([
        tauriInvoke<ClipboardVaultItem[]>("get_clipboard_history", {
          query: search.trim() ? search : null,
        }),
        tauriInvoke<boolean>("get_clipboard_sync_enabled"),
      ]);
      if (history) setItems(history);
      if (typeof enabled === "boolean") setSyncEnabled(enabled);
    } catch {
      /* ignore */
    }
  }, [query]);

  useEffect(() => {
    load(query);
  }, [load, query]);

  useEffect(() => {
    if (!isTauriAvailable()) return;
    let unlisten: (() => void) | undefined;
    listen("clipboard-updated", () => {
      load(query);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [load, query]);

  const flash = (msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 2000);
  };

  const toggleSync = useCallback(async () => {
    const next = !syncEnabled;
    const res = await tauriInvoke<boolean>("toggle_clipboard_sync", { enabled: next });
    if (typeof res === "boolean") {
      setSyncEnabled(res);
      flash(res ? "Clipboard sync active" : "Clipboard privacy pause on");
    }
  }, [syncEnabled]);

  const copyItem = useCallback(async (id: string) => {
    await tauriInvoke("copy_clipboard_item", { id });
    flash("Copied to Windows clipboard");
  }, []);

  const pushTextToPhone = useCallback(async (text: string) => {
    await tauriInvoke("push_clipboard_to_phone", { text, peerId: null });
    flash("Sent to phone clipboard");
    await load(query);
  }, [load, query]);

  const pinItem = useCallback(async (id: string, pinned: boolean) => {
    await tauriInvoke("pin_clipboard_item", { id, pinned });
    await load(query);
  }, [load, query]);

  const deleteItem = useCallback(async (id: string) => {
    await tauriInvoke("delete_clipboard_item", { id });
    await load(query);
  }, [load, query]);

  const clearHistory = useCallback(async () => {
    await tauriInvoke("clear_clipboard_history");
    setItems([]);
    flash("Clipboard history cleared");
  }, []);

  return {
    items,
    syncEnabled,
    query,
    setQuery,
    statusMessage,
    toggleSync,
    copyItem,
    pushTextToPhone,
    pinItem,
    deleteItem,
    clearHistory,
    refresh: () => load(query),
  };
}
