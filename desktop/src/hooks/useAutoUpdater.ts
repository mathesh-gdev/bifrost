import { useState, useEffect, useCallback, useRef } from "react";
import { check, type Update, type DownloadEvent } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { isTauriAvailable, tauriInvoke } from "../lib/tauri";

export const APP_VERSION = "1.0.0";

export type UpdateStatus =
  | "idle"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "installing"
  | "ready"
  | "error";

export interface UpdateState {
  currentVersion: string;
  isStorePackage: boolean;
  status: UpdateStatus;
  availableVersion: string | null;
  releaseNotes: string | null;
  progress: number | null;
  error: string | null;
  dismissedPrompt: boolean;
  checkForUpdates: (options?: { silent?: boolean }) => Promise<void>;
  installUpdate: () => Promise<void>;
  dismissPrompt: () => void;
}

export function useAutoUpdater(): UpdateState {
  const [isStorePackage, setIsStorePackage] = useState(false);
  const [status, setStatus] = useState<UpdateStatus>("idle");
  const [availableVersion, setAvailableVersion] = useState<string | null>(null);
  const [releaseNotes, setReleaseNotes] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dismissedPrompt, setDismissedPrompt] = useState(false);

  const pendingUpdateRef = useRef<Update | null>(null);
  const isMountedRef = useRef(true);
  const isBusyRef = useRef(false);
  const isStoreRef = useRef(false);

  const closePendingUpdate = useCallback(() => {
    const existing = pendingUpdateRef.current;
    pendingUpdateRef.current = null;
    if (existing) {
      void existing.close().catch(() => {});
    }
  }, []);

  const checkForUpdates = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = options?.silent ?? false;
      if (!isTauriAvailable() || isStoreRef.current) {
        if (!silent && isMountedRef.current) {
          setStatus("up-to-date");
          setError(null);
        }
        return;
      }
      if (isBusyRef.current) return;

      isBusyRef.current = true;
      if (isMountedRef.current) {
        setStatus("checking");
        setError(null);
        setProgress(null);
      }

      try {
        const update = await check();
        if (!isMountedRef.current) {
          if (update) void update.close().catch(() => {});
          return;
        }

        closePendingUpdate();

        if (update) {
          pendingUpdateRef.current = update;
          setAvailableVersion(update.version);
          setReleaseNotes(update.body?.trim() || null);
          setDismissedPrompt(false);
          setStatus("available");
        } else {
          setAvailableVersion(null);
          setReleaseNotes(null);
          setStatus("up-to-date");
        }
      } catch (e) {
        if (!isMountedRef.current) return;
        const message =
          e instanceof Error && e.message.trim()
            ? e.message
            : "Could not check for updates. Check your internet connection.";
        if (silent) {
          setStatus("idle");
        } else {
          setError(message);
          setStatus("error");
        }
      } finally {
        isBusyRef.current = false;
      }
    },
    [closePendingUpdate]
  );

  const installUpdate = useCallback(async () => {
    if (!isTauriAvailable() || isStoreRef.current) return;
    if (isBusyRef.current) return;

    let update = pendingUpdateRef.current;
    isBusyRef.current = true;

    try {
      if (!update) {
        setStatus("checking");
        setError(null);
        update = await check();
        if (!isMountedRef.current) {
          if (update) void update.close().catch(() => {});
          return;
        }
        if (!update) {
          setStatus("up-to-date");
          return;
        }
        pendingUpdateRef.current = update;
      }

      setStatus("downloading");
      setError(null);
      setProgress(0);

      let totalBytes: number | null = null;
      let downloadedBytes = 0;

      await update.downloadAndInstall((event: DownloadEvent) => {
        if (!isMountedRef.current) return;
        if (event.event === "Started") {
          totalBytes = event.data.contentLength ?? null;
          downloadedBytes = 0;
          setProgress(totalBytes ? 0 : null);
        } else if (event.event === "Progress") {
          downloadedBytes += event.data.chunkLength;
          if (totalBytes && totalBytes > 0) {
            const pct = Math.min(100, Math.round((downloadedBytes / totalBytes) * 100));
            setProgress(pct);
          }
        } else if (event.event === "Finished") {
          setProgress(100);
          setStatus("installing");
        }
      });

      if (!isMountedRef.current) return;
      pendingUpdateRef.current = null;
      setStatus("ready");
      await relaunch();
    } catch (e) {
      if (!isMountedRef.current) return;
      const message =
        e instanceof Error && e.message.trim()
          ? e.message
          : "Update failed. Please try again later.";
      setError(message);
      setStatus("error");
    } finally {
      isBusyRef.current = false;
    }
  }, []);

  const dismissPrompt = useCallback(() => {
    setDismissedPrompt(true);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    if (!isTauriAvailable()) {
      return () => {
        isMountedRef.current = false;
      };
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    void tauriInvoke<boolean>("is_msix_packaged", undefined, { silent: true })
      .then((packaged) => {
        if (!isMountedRef.current) return;
        const store = Boolean(packaged);
        isStoreRef.current = store;
        setIsStorePackage(store);
        if (!store) {
          timer = setTimeout(() => {
            if (isMountedRef.current && !isStoreRef.current) {
              void checkForUpdates({ silent: true });
            }
          }, 3000);
        }
      })
      .catch(() => {
        if (!isMountedRef.current) return;
        timer = setTimeout(() => {
          if (isMountedRef.current) {
            void checkForUpdates({ silent: true });
          }
        }, 3000);
      });

    return () => {
      isMountedRef.current = false;
      if (timer) clearTimeout(timer);
      closePendingUpdate();
    };
  }, [checkForUpdates, closePendingUpdate]);

  return {
    currentVersion: APP_VERSION,
    isStorePackage,
    status,
    availableVersion,
    releaseNotes,
    progress,
    error,
    dismissedPrompt,
    checkForUpdates,
    installUpdate,
    dismissPrompt,
  };
}
