import { useState, useEffect, useCallback, useRef } from "react";
import { platformApi } from "../lib/platform";
import { tauriInvoke, isTauriAvailable } from "../lib/tauri";
import { useAdaptivePolling } from "./useAdaptivePolling";
import { useGracefulDegradation } from "./useGracefulDegradation";

// =============================================================================
// Types
// =============================================================================

export interface MediaInfo {
  title: string;
  artist: string;
  album?: string;
  isPlaying: boolean;
  appName?: string;
  albumArtDataUrl?: string;
}

export interface MediaTimeline {
  positionMs: number;
  durationMs: number;
  canSeek: boolean;
}

export interface MediaPlaybackInfo {
  repeatMode: "none" | "track" | "list";
  isShuffle: boolean;
}

export interface InstalledMediaPlayer {
  id: string;
  name: string;
  exePath: string;
  iconDataUrl: string | null;
}

interface UseMediaSessionReturn {
  media: MediaInfo | null;
  recentSources: string[];
  timeline: MediaTimeline | null;
  playbackInfo: MediaPlaybackInfo | null;
  installedPlayers: InstalledMediaPlayer[];
  isScanningPlayers: boolean;
  isLoading: boolean;
  error: string | null;
  playPause: () => Promise<void>;
  next: () => Promise<void>;
  previous: () => Promise<void>;
  toggleRepeat: () => Promise<void>;
  toggleShuffle: () => Promise<void>;
  seekTo: (positionMs: number) => Promise<void>;
  pauseOtherSessions: () => Promise<void>;
  scanInstalledPlayers: () => Promise<void>;
  launchMediaPlayer: (exePath: string) => Promise<void>;
  refresh: () => Promise<void>;
}

// =============================================================================
// Hook
// =============================================================================

export function useMediaSession(
  pollInterval = 600,
  onMediaChange?: (media: MediaInfo | null) => void
): UseMediaSessionReturn {
  const [media, setMedia] = useState<MediaInfo | null>(null);
  const [recentSources, setRecentSources] = useState<string[]>([]);
  const [timeline, setTimeline] = useState<MediaTimeline | null>(null);
  const [playbackInfo, setPlaybackInfo] = useState<MediaPlaybackInfo | null>(null);
  const [installedPlayers, setInstalledPlayers] = useState<InstalledMediaPlayer[]>([]);
  const [isScanningPlayers, setIsScanningPlayers] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isPendingRef = useRef(false);
  const isScanningRef = useRef(false);
  const isMountedRef = useRef(true);
  const timelineSyncRef = useRef<{
    basePositionMs: number;
    durationMs: number;
    syncedAtMs: number;
  } | null>(null);
  // Tracks setTimeout handles for the "fetch shortly after a media action" refreshes.
  // We need to clear these on unmount so they don't fire a setState after the component is gone.
  const pendingActionTimeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const onMediaChangeRef = useRef(onMediaChange);
  onMediaChangeRef.current = onMediaChange;
  const { handleError, clearError } = useGracefulDegradation({
    maxRetries: 3,
    retryDelay: 1500,
  });
  
  // Adaptive polling for reduced CPU usage
  const { isDeepSleep, triggerActivity, getCurrentInterval, resetIdleTimer } = useAdaptivePolling({
    baseInterval: pollInterval,
    activeInterval: Math.max(500, pollInterval / 3),
    idleThreshold: 30000,
    deepSleepInterval: pollInterval * 4,
    deepSleepThreshold: 300000,
  });

  // Fetch media session info (with in-flight guard to prevent overlapping requests)
  const fetchMedia = useCallback(async () => {
    if (!isMountedRef.current) return;
    if (isPendingRef.current) return; // Skip if previous request still in-flight
    isPendingRef.current = true;
    try {
      const caps = await platformApi.getCapabilities();
      if (!isMountedRef.current) return;
      if (!caps.mediaSession) {
        setMedia(null);
        setTimeline(null);
        setPlaybackInfo(null);
        setError(null);
        return;
      }
      const result = await platformApi.getMediaSession();
      if (!isMountedRef.current) return;

      // Transform snake_case to camelCase
      const transformed = result
        ? {
            title: result.title || "",
            artist: result.artist || "",
            album: result.album || undefined,
            isPlaying: result.is_playing || false,
            appName: result.app_name || undefined,
            albumArtDataUrl: result.album_art_data_url || undefined,
          }
        : null;

      setMedia(transformed);
      setError(null);
      if (transformed?.appName) {
        setRecentSources((prev) => {
          const deduped = [transformed.appName!, ...prev.filter((s) => s !== transformed.appName)];
          return deduped.slice(0, 5);
        });
      }

      if (onMediaChangeRef.current) {
        onMediaChangeRef.current(transformed);
      }

      // Fetch timeline and playback info when media exists
      if (transformed) {
        const rawTimeline = await platformApi.getMediaTimeline();
        if (rawTimeline) {
          timelineSyncRef.current = {
            basePositionMs: rawTimeline.position_ms,
            durationMs: rawTimeline.duration_ms,
            syncedAtMs: Date.now(),
          };
          setTimeline({
            positionMs: rawTimeline.position_ms,
            durationMs: rawTimeline.duration_ms,
            canSeek: rawTimeline.can_seek,
          });
        } else {
          timelineSyncRef.current = null;
          setTimeline(null);
        }

        const rawPlayback = await platformApi.getMediaPlaybackInfo();
        if (rawPlayback) {
          setPlaybackInfo({
            repeatMode: rawPlayback.repeat_mode as "none" | "track" | "list",
            isShuffle: rawPlayback.is_shuffle,
          });
        } else {
          setPlaybackInfo(null);
        }
      } else {
        timelineSyncRef.current = null;
        setTimeline(null);
        setPlaybackInfo(null);
      }
    } catch (e) {
      handleError("media_session", e instanceof Error ? e : "Media session fetch failed");
      setError(e instanceof Error ? e.message : "Failed to get media session");
    } finally {
      isPendingRef.current = false;
    }
  }, []);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    await fetchMedia();
    if (isMountedRef.current) setIsLoading(false);
  }, [fetchMedia]);

  // Schedule a tracked refetch after a media-control action so we don't leak setTimeouts on unmount.
  const scheduleActionRefetch = useCallback((delayMs: number) => {
    const handle = setTimeout(() => {
      pendingActionTimeoutsRef.current.delete(handle);
      if (isMountedRef.current) fetchMedia();
    }, delayMs);
    pendingActionTimeoutsRef.current.add(handle);
  }, [fetchMedia]);

  // Media controls
  const playPause = useCallback(async () => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      await platformApi.mediaPlayPause();
      clearError("media_controls");
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to toggle play/pause");
    }
    scheduleActionRefetch(100);
    triggerActivity(); // Mark user as active
  }, [clearError, handleError, scheduleActionRefetch, triggerActivity]);

  const next = useCallback(async () => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      await platformApi.mediaNext();
      clearError("media_controls");
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to skip next");
    }
    scheduleActionRefetch(100);
    triggerActivity(); // Mark user as active
  }, [clearError, handleError, scheduleActionRefetch, triggerActivity]);

  const previous = useCallback(async () => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      await platformApi.mediaPrevious();
      clearError("media_controls");
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to go previous");
    }
    scheduleActionRefetch(100);
    triggerActivity(); // Mark user as active
  }, [clearError, handleError, scheduleActionRefetch, triggerActivity]);

  const toggleRepeat = useCallback(async () => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      await platformApi.mediaToggleRepeat();
      clearError("media_controls");
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to toggle repeat");
    }
    scheduleActionRefetch(100);
    triggerActivity(); // Mark user as active
  }, [clearError, handleError, scheduleActionRefetch, triggerActivity]);

  const toggleShuffle = useCallback(async () => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      await platformApi.mediaToggleShuffle();
      clearError("media_controls");
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to toggle shuffle");
    }
    scheduleActionRefetch(100);
    triggerActivity(); // Mark user as active
  }, [clearError, handleError, scheduleActionRefetch, triggerActivity]);

  const seekTo = useCallback(async (positionMs: number) => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      await platformApi.seekMedia(Math.round(positionMs));
      clearError("media_controls");
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to seek media");
    }
    scheduleActionRefetch(150);
    triggerActivity(); // Mark user as active
  }, [clearError, handleError, scheduleActionRefetch, triggerActivity]);

  const pauseOtherSessions = useCallback(async () => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      await platformApi.pauseOtherSessions();
      clearError("media_controls");
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to pause other sessions");
    }
    triggerActivity(); // Mark user as active
  }, [clearError, handleError, triggerActivity]);

  const scanInstalledPlayers = useCallback(async () => {
    if (!isTauriAvailable() || isScanningRef.current) return;
    isScanningRef.current = true;
    setIsScanningPlayers(true);
    try {
      const found = await tauriInvoke<InstalledMediaPlayer[]>("scan_installed_media_players");
      if (isMountedRef.current && Array.isArray(found)) {
        setInstalledPlayers(found);
      }
    } catch (e) {
      handleError("media_players_scan", e instanceof Error ? e : "Failed to scan media players");
    } finally {
      isScanningRef.current = false;
      if (isMountedRef.current) {
        setIsScanningPlayers(false);
      }
    }
  }, [handleError]);

  const launchMediaPlayer = useCallback(async (exePath: string) => {
    if (!isTauriAvailable() || !exePath.trim()) return;
    try {
      await tauriInvoke("launch_media_player", { exePath });
      clearError("media_players_launch");
      scheduleActionRefetch(1200);
    } catch (e) {
      handleError("media_players_launch", e instanceof Error ? e : "Failed to open media player");
    }
    triggerActivity();
  }, [clearError, handleError, scheduleActionRefetch, triggerActivity]);

  // Smoothly tick displayed timeline while playing so adaptive polling never causes skipped seconds
  const hasDuration = Boolean(timeline && timeline.durationMs > 0);
  const isPlayingMedia = Boolean(media?.isPlaying);
  useEffect(() => {
    if (!isPlayingMedia || !hasDuration) return;
    const tick = setInterval(() => {
      const sync = timelineSyncRef.current;
      if (!sync || sync.durationMs <= 0) return;
      const nextPos = Math.min(sync.durationMs, sync.basePositionMs + (Date.now() - sync.syncedAtMs));
      setTimeline((prev) => {
        if (!prev || prev.durationMs <= 0) return prev;
        if (Math.abs(nextPos - prev.positionMs) < 400 && nextPos !== sync.durationMs) return prev;
        return { ...prev, positionMs: nextPos };
      });
    }, 500);
    return () => clearInterval(tick);
  }, [isPlayingMedia, hasDuration]);

  // Start polling when mounted
  useEffect(() => {
    // Re-arm on every effect setup so a previous cleanup doesn't keep the hook dead.
    isMountedRef.current = true;

    const startPolling = () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
      const interval = getCurrentInterval();
      pollIntervalRef.current = setInterval(() => {
        if (isMountedRef.current) fetchMedia();
      }, interval);
    };

    const stopPolling = () => {
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
    };

    const onVisibilityChange = () => {
      if (!isMountedRef.current) return;
      if (document.hidden) {
        stopPolling();
      } else {
        fetchMedia();
        resetIdleTimer();
        startPolling();
      }
    };

    fetchMedia();
    startPolling();
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      isMountedRef.current = false;
      stopPolling();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      // Cancel any pending action-refetch timeouts so they don't fire post-unmount.
      pendingActionTimeoutsRef.current.forEach((handle) => clearTimeout(handle));
      pendingActionTimeoutsRef.current.clear();
    };
  }, [fetchMedia, getCurrentInterval, isDeepSleep, resetIdleTimer]);

  return {
    media,
    recentSources,
    timeline,
    playbackInfo,
    installedPlayers,
    isScanningPlayers,
    isLoading,
    error,
    playPause,
    next,
    previous,
    toggleRepeat,
    toggleShuffle,
    seekTo,
    pauseOtherSessions,
    scanInstalledPlayers,
    launchMediaPlayer,
    refresh,
  };
}
