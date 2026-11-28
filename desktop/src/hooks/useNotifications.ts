import { useState, useEffect, useCallback, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { platformApi } from "../lib/platform";
import { useAdaptivePolling } from "./useAdaptivePolling";
import { useGracefulDegradation } from "./useGracefulDegradation";

// =============================================================================
// Types
// =============================================================================

export interface SystemNotification {
  id: number;
  appName: string;
  title: string;
  body: string;
  timestamp: number;  // Unix timestamp in milliseconds
  aumid?: string;     // App User Model ID for direct activation
}

// Animation phase for notification flow
export type NotificationPhase = "idle" | "incoming" | "absorbing" | "showing";

interface UseNotificationsReturn {
  notifications: SystemNotification[];
  history: SystemNotification[];
  hasAccess: boolean;
  isLoading: boolean;
  latestNotification: SystemNotification | null;
  notificationPhase: NotificationPhase;
  isNewNotification: boolean;  // True when a new notification just arrived (for pulse animation)
  dismissNotification: (id: number) => Promise<void>;
  refresh: () => Promise<void>;
  clearLatest: () => void;
  clearHistory: () => void;
}

// =============================================================================
// Hook
// =============================================================================

/** Fallback poll interval (ms) when not using real-time events; only used if backend doesn't emit notification-changed. */
const FALLBACK_POLL_MS = 30_000;
const NOTIFICATION_HISTORY_KEY = "bifrost_notification_history_v1";
const MAX_NOTIFICATION_HISTORY = 200;

export function useNotifications(pollInterval = FALLBACK_POLL_MS): UseNotificationsReturn {
  const [notifications, setNotifications] = useState<SystemNotification[]>([]);
  const [history, setHistory] = useState<SystemNotification[]>([]);
  const [hasAccess, setHasAccess] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [latestNotification, setLatestNotification] = useState<SystemNotification | null>(null);
  const [notificationPhase, setNotificationPhase] = useState<NotificationPhase>("idle");
  const [isNewNotification, setIsNewNotification] = useState(false);
  
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isPendingRef = useRef(false);
  const seenIdsRef = useRef<Set<number>>(new Set());
  const hasSeededRef = useRef(false);
  const latestTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const phaseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const newNotificationTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notificationPhaseRef = useRef<NotificationPhase>(notificationPhase);
  notificationPhaseRef.current = notificationPhase;
  const isMountedRef = useRef(true);
  const { handleError, clearError } = useGracefulDegradation({
    maxRetries: 3,
    retryDelay: 1500,
  });

  const upsertHistory = useCallback((incoming: SystemNotification[]) => {
    if (incoming.length === 0) return;
    setHistory((prev) => {
      const map = new Map<number, SystemNotification>();
      incoming.forEach((n) => map.set(n.id, n));
      prev.forEach((n) => {
        if (!map.has(n.id)) map.set(n.id, n);
      });
      const merged = Array.from(map.values())
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, MAX_NOTIFICATION_HISTORY);
      return merged;
    });
  }, []);

  // Adaptive polling for reduced CPU usage (for fallback polling)
  const { activityLevel, isDeepSleep, triggerActivity, getCurrentInterval, resetIdleTimer } = useAdaptivePolling({
    baseInterval: pollInterval,
    activeInterval: Math.max(5000, pollInterval / 2),
    idleThreshold: 30000,
    deepSleepInterval: pollInterval * 3,
    deepSleepThreshold: 300000,
  });

  // Check notification access
  const checkAccess = useCallback(async () => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.notifications) {
        setHasAccess(false);
        return false;
      }
      const result = await platformApi.checkNotificationAccess();
      if (result !== null) {
        setHasAccess(result);
      }
      clearError("notification_access");
      return result ?? false;
    } catch (e) {
      handleError("notification_access", e instanceof Error ? e : "Failed to check notification access");
      return false;
    }
  }, [clearError, handleError]);

  // Trigger notification toast animation sequence for a new notification
  const triggerNotificationAnimation = useCallback((notification: SystemNotification) => {
    setLatestNotification(notification);
    setIsNewNotification(true);

    // Clear any existing timeouts
    if (latestTimeoutRef.current) clearTimeout(latestTimeoutRef.current);
    if (phaseTimeoutRef.current) clearTimeout(phaseTimeoutRef.current);
    if (newNotificationTimeoutRef.current) clearTimeout(newNotificationTimeoutRef.current);

    // Phase 1: Incoming - toast appears below pill (3.5 seconds for readability)
    setNotificationPhase("incoming");

    // Phase 2: Absorbing - toast shrinks and moves into pill badge (400ms)
    phaseTimeoutRef.current = setTimeout(() => {
      setNotificationPhase("absorbing");

      // Phase 3: Showing - badge visible in pill, toast fully gone
      phaseTimeoutRef.current = setTimeout(() => {
        setNotificationPhase("showing");
        setLatestNotification(null);  // Clear toast, badge stays
      }, 400);
    }, 3500);

    // Clear "new notification" pulse after full animation completes
    newNotificationTimeoutRef.current = setTimeout(() => {
      setIsNewNotification(false);
    }, 4200);

    seenIdsRef.current.add(notification.id);
    if (seenIdsRef.current.size > 500) {
      seenIdsRef.current.clear();
      seenIdsRef.current.add(notification.id);
    }
  }, []);

  const triggerAnimRef = useRef(triggerNotificationAnimation);
  triggerAnimRef.current = triggerNotificationAnimation;

  // Fetch notifications (with in-flight guard)
  const fetchNotifications = useCallback(async () => {
    if (!isMountedRef.current) return;
    if (isPendingRef.current) return; // Skip if previous request still in-flight

    if (!hasAccess) {
      const access = await checkAccess();
      if (!access) {
        setIsLoading(false);
        return;
      }
    }

    isPendingRef.current = true;
    try {
      const result = await platformApi.getNotifications();

      if (result) {
        const mapped = result
          .map(n => ({
            id: n.id,
            appName: n.app_name,
            title: n.title,
            body: n.body,
            timestamp: n.timestamp,
            aumid: n.aumid ?? undefined,
          }))
          .sort((a, b) => b.timestamp - a.timestamp || b.id - a.id);

        if (mapped.length > 0) {
          if (!hasSeededRef.current) {
            hasSeededRef.current = true;
            mapped.forEach(m => seenIdsRef.current.add(m.id));
            // Show toast on very first discovery if notifications already exist
            triggerAnimRef.current(mapped[0]);
          } else {
            const unseen = mapped.find(m => !seenIdsRef.current.has(m.id));
            mapped.forEach(m => seenIdsRef.current.add(m.id));
            if (unseen) {
              triggerAnimRef.current(unseen);
            }
          }
        } else {
          hasSeededRef.current = true;
        }

        // Update phase based on notification count
        if (mapped.length === 0 && notificationPhaseRef.current === "showing") {
          setNotificationPhase("idle");
        }

        setNotifications(mapped);
        upsertHistory(mapped);
      }
    } catch (e) {
      handleError("notifications_fetch", e instanceof Error ? e : "Failed to fetch notifications");
    } finally {
      isPendingRef.current = false;
      setIsLoading(false);
    }
  }, [hasAccess, checkAccess, handleError, upsertHistory]);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    await fetchNotifications();
  }, [fetchNotifications]);

  // Dismiss notification
  const dismissNotification = useCallback(async (id: number) => {
    // Mark user as active
    triggerActivity();
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.notifications) return;
      await platformApi.dismissNotification(id);
      clearError("notifications_dismiss");
    } catch (e) {
      handleError("notifications_dismiss", e instanceof Error ? e : "Failed to dismiss notification");
      // Backend refused or failed: leave the item in place so this list stays
      // in sync with Windows Action Center instead of the entry silently
      // resurrecting on the next poll.
      return;
    }
    setNotifications(prev => {
      const updated = prev.filter(n => n.id !== id);
      // If all notifications cleared, return to idle
      if (updated.length === 0) {
        setNotificationPhase("idle");
      }
      return updated;
    });
    if (latestNotification?.id === id) {
      setLatestNotification(null);
    }
  }, [clearError, handleError, latestNotification, triggerActivity]);

  // Clear latest notification (user dismissed toast early)
  const clearLatest = useCallback(() => {
    setLatestNotification(null);
    if (latestTimeoutRef.current) clearTimeout(latestTimeoutRef.current);
    if (phaseTimeoutRef.current) clearTimeout(phaseTimeoutRef.current);
    
    // Skip to showing phase (badge still visible)
    if (notificationPhase === "incoming" || notificationPhase === "absorbing") {
      setNotificationPhase("showing");
    }
  }, [notificationPhase]);

  // Initial access check
  useEffect(() => {
    checkAccess();
  }, [checkAccess]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(NOTIFICATION_HISTORY_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      // Validate per-item shape so a corrupt entry doesn't crash list rendering.
      const valid: SystemNotification[] = [];
      for (const item of parsed) {
        if (!item || typeof item !== "object") continue;
        const n = item as Record<string, unknown>;
        if (
          typeof n.id !== "number" ||
          typeof n.appName !== "string" ||
          typeof n.title !== "string" ||
          typeof n.body !== "string" ||
          typeof n.timestamp !== "number"
        ) continue;
        valid.push({
          id: n.id,
          appName: n.appName,
          title: n.title,
          body: n.body,
          timestamp: n.timestamp,
          aumid: typeof n.aumid === "string" ? n.aumid : undefined,
        });
      }
      setHistory(valid.slice(0, MAX_NOTIFICATION_HISTORY));
    } catch {
      // ignore malformed history cache
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(NOTIFICATION_HISTORY_KEY, JSON.stringify(history.slice(0, MAX_NOTIFICATION_HISTORY)));
    } catch {
      // ignore storage errors
    }
  }, [history]);

  const unlistenChangedRef = useRef<(() => void) | null>(null);
  const unlistenAddedRef = useRef<(() => void) | null>(null);

  // Start polling function
  const startPolling = useCallback(() => {
    if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    // Use adaptive polling interval
    const interval = getCurrentInterval();
    pollIntervalRef.current = setInterval(() => {
      if (isMountedRef.current) fetchNotifications();
    }, interval);
  }, [getCurrentInterval, fetchNotifications]);

  // Stop polling function
  const stopPolling = useCallback(() => {
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
  }, []);

  const fetchRef = useRef(fetchNotifications);
  fetchRef.current = fetchNotifications;
  const startPollingRef = useRef(startPolling);
  startPollingRef.current = startPolling;
  const stopPollingRef = useRef(stopPolling);
  stopPollingRef.current = stopPolling;
  const upsertHistoryRef = useRef(upsertHistory);
  upsertHistoryRef.current = upsertHistory;

  // Keep Tauri notification listeners mounted continuously for the entire hook lifetime
  // so adaptive polling transitions (after ~30s or ~5m deep sleep) never tear down
  // event listeners or active toast animations.
  useEffect(() => {
    isMountedRef.current = true;
    void fetchRef.current();
    startPollingRef.current();

    listen<{
      id: number;
      app_name: string;
      title: string;
      body: string;
      timestamp: number;
      aumid: string | null;
    }>("notification-added", (event) => {
      if (!isMountedRef.current) return;
      const n = event.payload;
      const mapped: SystemNotification = {
        id: n.id,
        appName: n.app_name,
        title: n.title,
        body: n.body,
        timestamp: n.timestamp,
        aumid: n.aumid ?? undefined,
      };

      setNotifications(prev => {
        if (prev.some(p => p.id === mapped.id)) return prev;
        return [mapped, ...prev].slice(0, 10);
      });
      upsertHistoryRef.current([mapped]);

      if (!seenIdsRef.current.has(mapped.id)) {
        seenIdsRef.current.add(mapped.id);
        hasSeededRef.current = true;
        triggerAnimRef.current(mapped);
      }
    }).then((fn) => {
      if (!isMountedRef.current) {
        fn();
        return;
      }
      unlistenAddedRef.current = fn;
    }).catch(() => {});

    listen("notification-changed", () => {
      if (!isMountedRef.current) return;
      void fetchRef.current();
    }).then((fn) => {
      if (!isMountedRef.current) {
        fn();
        return;
      }
      unlistenChangedRef.current = fn;
    }).catch(() => {});

    const onVisibilityChange = () => {
      if (!isMountedRef.current) return;

      if (document.hidden) {
        stopPollingRef.current();
      } else {
        resetIdleTimer();
        void fetchRef.current();
        startPollingRef.current();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      isMountedRef.current = false;
      stopPollingRef.current();
      if (latestTimeoutRef.current) clearTimeout(latestTimeoutRef.current);
      if (phaseTimeoutRef.current) clearTimeout(phaseTimeoutRef.current);
      if (newNotificationTimeoutRef.current) clearTimeout(newNotificationTimeoutRef.current);
      unlistenChangedRef.current?.();
      unlistenChangedRef.current = null;
      unlistenAddedRef.current?.();
      unlistenAddedRef.current = null;
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [resetIdleTimer]);

  // Restart polling when activity level or deep sleep state changes
  useEffect(() => {
    if (!document.hidden) {
      startPolling();
    }
  }, [activityLevel, isDeepSleep, startPolling]);

  const clearHistory = useCallback(() => {
    setHistory([]);
    try {
      localStorage.removeItem(NOTIFICATION_HISTORY_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  return {
    notifications,
    history,
    hasAccess,
    isLoading,
    latestNotification,
    notificationPhase,
    isNewNotification,
    dismissNotification,
    refresh,
    clearLatest,
    clearHistory,
  };
}
