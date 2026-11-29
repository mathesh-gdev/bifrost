import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { isTauriAvailable, tauriInvoke } from "../lib/tauri";

export interface ShelfItem {
  id: string;
  path: string;
  name: string;
  sizeBytes: number;
  extension: string;
  isDir: boolean;
  iconDataUrl?: string | null;
  addedAt: number;
}

export interface ShareTarget {
  id: string;
  label: string;
  kind: "exe" | "uri" | string;
  target: string;
}

export function useFileShelf(onFilesDropped?: (paths: string[]) => void) {
  const [items, setItems] = useState<ShelfItem[]>([]);
  const [targets, setTargets] = useState<ShareTarget[]>([]);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [lastDroppedPaths, setLastDroppedPaths] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const onFilesDroppedRef = useRef(onFilesDropped);
  onFilesDroppedRef.current = onFilesDropped;

  const load = useCallback(async () => {
    if (!isTauriAvailable()) return;
    try {
      const [loadedItems, loadedTargets] = await Promise.all([
        tauriInvoke<ShelfItem[]>("shelf_list"),
        tauriInvoke<ShareTarget[]>("shelf_get_targets"),
      ]);
      if (loadedItems) setItems(loadedItems);
      if (loadedTargets) setTargets(loadedTargets);
    } catch (e) {
      setError(String(e));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!isTauriAvailable()) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen("shelf-updated", () => {
          if (!cancelled) void load();
        })
      )
      .then((fn) => {
        if (cancelled) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [load]);

  const addPaths = useCallback(async (paths: string[]) => {
    if (paths.length === 0) return;
    try {
      const updated = await tauriInvoke<ShelfItem[]>("shelf_add_paths", { paths });
      if (updated) setItems(updated);
    } catch (e) {
      setError(String(e));
    }
  }, []);

  useEffect(() => {
    if (!isTauriAvailable()) return;
    let unlisten: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "enter" || event.payload.type === "over") {
          setIsDraggingFile(true);
        } else if (event.payload.type === "leave") {
          setIsDraggingFile(false);
        } else if (event.payload.type === "drop") {
          setIsDraggingFile(false);
          const dropped = event.payload.paths ?? [];
          if (dropped.length > 0) {
            setLastDroppedPaths(dropped);
            void addPaths(dropped);
            onFilesDroppedRef.current?.(dropped);
          }
        }
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});

    return () => {
      unlisten?.();
    };
  }, [addPaths]);

  const removeItem = useCallback(async (id: string) => {
    const removed = items.find((item) => item.id === id);
    const updated = await tauriInvoke<ShelfItem[]>("shelf_remove_item", { id });
    if (updated) setItems(updated);
    if (removed) {
      setLastDroppedPaths((prev) => prev.filter((p) => p !== removed.path));
    }
  }, [items]);

  const clearShelf = useCallback(async () => {
    const updated = await tauriInvoke<ShelfItem[]>("shelf_clear");
    if (updated) setItems(updated);
    setLastDroppedPaths([]);
  }, []);

  const clearLastDroppedPaths = useCallback(() => {
    setLastDroppedPaths([]);
  }, []);

  const shareNative = useCallback(async (paths: string[]) => {
    setError(null);
    try {
      await tauriInvoke("shelf_share_native", { paths });
    } catch (e) {
      setError(String(e));
    }
  }, []);

  const sendToTarget = useCallback(async (targetId: string, paths: string[]) => {
    setError(null);
    try {
      await tauriInvoke("shelf_send_to_target", { targetId, paths });
    } catch (e) {
      setError(String(e));
    }
  }, []);

  const saveTarget = useCallback(async (target: ShareTarget) => {
    const updated = await tauriInvoke<ShareTarget[]>("shelf_save_target", { target });
    if (updated) setTargets(updated);
  }, []);

  const removeTarget = useCallback(async (id: string) => {
    const updated = await tauriInvoke<ShareTarget[]>("shelf_remove_target", { id });
    if (updated) setTargets(updated);
  }, []);

  const openDownloads = useCallback(async () => {
    setError(null);
    try {
      await tauriInvoke("shelf_open_downloads");
    } catch (e) {
      setError(String(e));
    }
  }, []);

  return {
    items,
    targets,
    isDraggingFile,
    lastDroppedPaths,
    error,
    addPaths,
    removeItem,
    clearShelf,
    clearLastDroppedPaths,
    shareNative,
    sendToTarget,
    saveTarget,
    removeTarget,
    openDownloads,
    refresh: load,
  };
}
