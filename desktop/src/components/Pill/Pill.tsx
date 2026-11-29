import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, useSpring, useTransform, AnimatePresence } from "motion/react";
import { listen } from "@tauri-apps/api/event";
import { usePillState } from "../../hooks/usePillState";
import { useTimer } from "../../hooks/useTimer";
import { useMediaSession } from "../../hooks/useMediaSession";
import { useVolume } from "../../hooks/useVolume";
import { useAutoStart } from "../../hooks/useAutoStart";
import { useAutoUpdater } from "../../hooks/useAutoUpdater";
import { useBrightness } from "../../hooks/useBrightness";
import { useAudioDevices } from "../../hooks/useAudioDevices";
import { usePerAppMixer } from "../../hooks/usePerAppMixer";
import {
  AppWindow,
  Bell,
  Camera,
  CheckSquare,
  ChevronUp,
  Clipboard,
  Download,
  Folder,
  Mic,
  Music,
  Phone,
  PhoneOff,
  Pin,
  Settings,
  Smartphone,
  Timer,
  VolumeX,
  X,
} from "lucide-react";
import { useNotifications } from "../../hooks/useNotifications";
import { useBattery } from "../../hooks/useBattery";
import { useBifrostLink } from "../../hooks/useBifrostLink";
import { useClipboardVault } from "../../hooks/useClipboardVault";
import { useFileShelf } from "../../hooks/useFileShelf";
import { useProductivity } from "../../hooks/useProductivity";
import { useAppearance, hexToRgba } from "../../hooks/useAppearance";
import { useSettings } from "../../hooks/useSettings";
import { useRecentApps, type RecentAppItem } from "../../hooks/useRecentApps";
import { useGamingOsd } from "../../hooks/useGamingOsd";
import { usePrivacyStatus } from "../../hooks/usePrivacyStatus";
import { useAdaptivePolling } from "../../hooks/useAdaptivePolling";
import { useScreenReader, useAnnounceListChange, ScreenReaderLiveRegions } from "../../hooks/useScreenReader";
import { useDesktopGestures } from "../../hooks/useDesktopGestures";
import { useWorkflowEvents } from "../../hooks/useWorkflowEvents";
import { NotificationToast, NotificationsList, NotificationIndicator } from "./modules/NotificationModule";
import { BatteryIndicator } from "./modules/BatteryModule";
import { springConfig, pillDimensions, bootAnimationDuration, idleSlotAnimations, getPillTargetStyle, type PillVisualState, PILL_DURATION_FAST, microInteractions } from "./animations";
import { TimerExpanded } from "./modules/TimerModule";
import { MediaExpanded, MediaIndicator } from "./modules/MediaModule";
import { QuickSettings } from "./modules/VolumeModule";
import { LinkMirrorModule } from "./modules/LinkMirrorModule";
import { CallsModule } from "./modules/CallsModule";
import { ClipboardModule } from "./modules/ClipboardModule";
import { FileShelfModule } from "./modules/FileShelfModule";
import { ProductivityModule } from "./modules/ProductivityModule";
import { SystemMonitor } from "./modules/SystemMonitor";
import { StateIndicators, TimerMiniProgress } from "./indicators/StateIndicators";
import { createFocusTrap } from "../../utils/focusTrap";
import { isTauriAvailable, tauriInvoke } from "../../lib/tauri";
import { fireAndForget } from "../../lib/fireAndForget";
import { platformApi } from "../../lib/platform";
import type { WorkflowActionEnvelope } from "../../types/workflows";
import { createPillThemeTokens, resolveReducedMotion } from "./themeTokens";

const TIMER_NOTIFICATION_TITLE = "Bifrost Timer Complete";

// Tab type for expanded view
type ExpandedTab =
  | "timer"
  | "media"
  | "notifications"
  | "link"
  | "calls"
  | "clipboard"
  | "shelf"
  | "settings"
  | "productivity";
const EXPANDED_TAB_CONFIG: Array<{
  id: ExpandedTab;
  label: string;
  Icon: typeof Timer;
  ariaLabel: string;
  hasBadge?: boolean;
}> = [
  { id: "timer", label: "Timer", Icon: Timer, ariaLabel: "Timer module" },
  { id: "media", label: "Media", Icon: Music, ariaLabel: "Media controls" },
  { id: "notifications", label: "Notifs", Icon: Bell, ariaLabel: "Notifications", hasBadge: true },
  { id: "link", label: "Link", Icon: Smartphone, ariaLabel: "Phone Link and Screen Mirror" },
  { id: "calls", label: "Calls", Icon: Phone, ariaLabel: "Phone Calls and Dialer" },
  { id: "clipboard", label: "Clip", Icon: Clipboard, ariaLabel: "Clipboard Vault" },
  { id: "shelf", label: "Shelf", Icon: Folder, ariaLabel: "Desktop File Shelf and Share" },
  { id: "productivity", label: "Focus", Icon: CheckSquare, ariaLabel: "Productivity module" },
  { id: "settings", label: "Prefs", Icon: Settings, ariaLabel: "Settings" },
];

// Helper to get current time string + optional 12h AM/PM period
const getClockParts = (use12h: boolean): { time: string; period: string } => {
  const now = new Date();
  if (!use12h) {
    return {
      time: now.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false }),
      period: "",
    };
  }
  const h = now.getHours();
  const h12 = h % 12 || 12;
  const mins = now.getMinutes().toString().padStart(2, "0");
  return {
    time: `${h12}:${mins}`,
    period: h >= 12 ? "PM" : "AM",
  };
};

const getDateString = () => {
  return new Date().toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
};

const getSecondsString = () => {
  return new Date().getSeconds().toString().padStart(2, "0");
};

// Summarize backup/import conflicts into an actionable sentence (count + first
// human-readable reason) instead of a dead-end "needs attention" message.
function describeBackupConflicts(
  result: { conflicts?: Array<{ message?: string }> } | null | undefined
): string {
  const conflicts = result?.conflicts ?? [];
  if (conflicts.length === 0) return " Check your network or storage and try again.";
  const first = conflicts[0]?.message;
  return ` ${conflicts.length} conflict${conflicts.length === 1 ? "" : "s"}.${first ? ` ${first}` : ""} Review before applying.`;
}

// True when focus is on an editable field inside the panel that holds unsaved
// (non-empty) text. Used to avoid collapsing the panel mid-edit, which would
// unmount the module and silently discard the user's typed task/note/event.
function panelHasUnsavedDraft(container: HTMLElement | null): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el || !container || !container.contains(el)) return false;
  const editable =
    el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable;
  if (!editable) return false;
  const value = (el as HTMLInputElement).value ?? el.textContent ?? "";
  return value.trim().length > 0;
}

export function Pill({ isHidden = false }: { isHidden?: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const {
    isBooting,
    isIdle,
    isHovering,
    isExpanded,
    handleMouseEnter,
    handleMouseLeave,
    handleClick,
    handleClickOutside,
    expand: expandPill,
    completeBootAnimation,
    // Content state API
    backgroundStates,
    setTimerState,
    setTimerAlert,
  } = usePillState({
    shouldPreventCollapse: () => panelHasUnsavedDraft(containerRef.current),
  });
  
  // Adaptive polling for reduced CPU usage
  const { triggerActivity } = useAdaptivePolling({
    baseInterval: 5000,
    activeInterval: 1000,
    idleThreshold: 30000,
    deepSleepInterval: 15000,
    deepSleepThreshold: 300000,
  });

  // Screen reader support. The live regions are rendered by THIS component (see
  // the top of the return) so they reflect the same instance that announce() drives.
  // (Previously App.tsx rendered the regions against a separate, never-announced instance.)
  const { announce, politeAnnouncement, assertiveAnnouncement } = useScreenReader({
    defaultPriority: "polite",
    announcementDelay: 100,
    deduplicate: true,
    deduplicationWindow: 5000,
  });
  const announceListChange = useAnnounceListChange(announce);

  // Timer hook
  const {
    timer,
    stats: timerStats,
    categories: timerCategories,
    selectedCategory: selectedTimerCategory,
    setSelectedCategory: setSelectedTimerCategory,
    presets,
    startTimer,
    pauseTimer,
    resumeTimer,
    stopTimer,
    dismissAlert,
    formatTime,
    progress: timerProgress,
  } = useTimer(
    // On timer update - sync to content state
    (timerState) => {
      if (timerState.isActive) {
        setTimerState({
          label: timerState.label,
          totalSeconds: timerState.totalSeconds,
          remainingSeconds: timerState.remainingSeconds,
          isPaused: timerState.isPaused,
        });
      } else if (!timerState.isComplete) {
        setTimerState(null);
      }
    },
    // On timer complete - show alert
    (label) => {
      setTimerState(null);
      setTimerAlert({ label, completedAt: Date.now() });
      void sendTimerCompletionNotification(label);
    }
  );

  const ensureTimerNotificationPermission = useCallback(async (): Promise<NotificationPermission | "unsupported"> => {
    if (typeof window === "undefined" || typeof Notification === "undefined") {
      return "unsupported";
    }
    if (Notification.permission === "granted" || Notification.permission === "denied") {
      return Notification.permission;
    }
    try {
      return await Notification.requestPermission();
    } catch {
      return "denied";
    }
  }, []);

  const sendTimerCompletionNotification = useCallback(
    async (label: string) => {
      const permission = await ensureTimerNotificationPermission();
      if (permission !== "granted") return;

      const desktopNotification = new Notification(TIMER_NOTIFICATION_TITLE, {
        body: `${label} finished. Time's up.`,
        tag: `bifrost-timer-${label.toLowerCase().replace(/\s+/g, "-")}`,
        requireInteraction: true,
      });

      desktopNotification.onclick = () => {
        window.focus();
        desktopNotification.close();
      };

      window.setTimeout(() => {
        desktopNotification.close();
      }, 15000);
    },
    [ensureTimerNotificationPermission]
  );

  const startTimerWithNotification = useCallback(
    (preset: Parameters<typeof startTimer>[0]) => {
      // Don't request OS notification permission here — popping the permission
      // dialog the instant a timer starts is intrusive. It's requested lazily on
      // first completion (sendTimerCompletionNotification). The in-app "Done!"
      // alert fires regardless, so denying notifications never loses the signal.
      startTimer(preset);
    },
    [startTimer]
  );

  // Dismiss timer alert
  const handleDismissAlert = () => {
    dismissAlert();
    setTimerAlert(null);
  };

  // Media session hook
  const {
    media,
    recentSources,
    timeline,
    playbackInfo,
    installedPlayers,
    isScanningPlayers,
    playPause,
    next: mediaNext,
    previous: mediaPrevious,
    toggleRepeat,
    toggleShuffle,
    seekTo,
    pauseOtherSessions,
    scanInstalledPlayers,
    launchMediaPlayer,
  } = useMediaSession(1500); // Poll every 1.5s (reduced from 600ms to avoid saturating backend)

  // Auto-updater hook
  const updater = useAutoUpdater();

  // Volume hook
  const {
    volume,
    setVolume,
    toggleMute,
  } = useVolume(5000); // Poll every 5 seconds

  // Auto-start hook
  const {
    isEnabled: autoStartEnabled,
    setEnabled: setAutoStartEnabled,
  } = useAutoStart();

  // Brightness hook
  const {
    brightness,
    setBrightness,
  } = useBrightness(10000); // Poll every 10 seconds

  // Audio devices hook
  const {
    devices: audioDevices,
    defaultDevice: defaultAudioDevice,
  } = useAudioDevices(15000); // Poll every 15s (devices rarely change; reduced from 5s)

  // Per-app mixer hook
  const {
    sessions: audioSessions,
    setSessionVolume,
    setSessionMute,
  } = usePerAppMixer(8000); // Poll every 8s (heavy COM operation; reduced from 3s)

  // Notifications hook
  const {
    notifications,
    history: notificationHistory,
    hasAccess: hasNotificationAccess,
    latestNotification,
    notificationPhase,
    isNewNotification,
    dismissNotification,
    clearLatest: clearLatestNotification,
    clearHistory: clearNotificationHistory,
  } = useNotifications(); // Real-time via Windows NotificationChanged event; fallback poll every 30s

  // Battery hook
  const {
    battery,
    isLow: isBatteryLow,
    isCritical: isBatteryCritical,
  } = useBattery(60000); // Poll every 60s (battery changes slowly)

  const {
    state: productivity,
    addTask,
    toggleTask,
    removeTask,
    addNote,
    updateNote,
    removeNote,
    addAgendaEvent,
    clearCompletedTasks,
    exportBackup,
    importBackup,
  } = useProductivity();

  // Appearance settings (mode, opacity, accent color)
  const appearance = useAppearance();
  const isNotch = appearance.active.mode === "notch";

  // Centralized settings (motion, behavior, timer persistence)
  const { settings: appSettings, update: updateSettings, reload: reloadSettings } = useSettings();
  const use12hClock = appSettings.behavior.time_format === "12h";
  const [systemUserName, setSystemUserName] = useState("");
  useEffect(() => {
    if (!isTauriAvailable()) return;
    let active = true;
    void tauriInvoke<string>("get_system_user_name")
      .then((name) => {
        if (active && typeof name === "string" && name.trim()) {
          setSystemUserName(name.trim());
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const greetingName = appSettings.behavior.user_name.trim() || systemUserName;
  const greetingText = greetingName ? `Hey, ${greetingName}` : "Hey!";

  // Album art accent color polling
  const [albumAccentColor, setAlbumAccentColor] = useState<string | null>(null);
  useEffect(() => {
    if (!appearance.active.useAlbumAccent || !media) {
      setAlbumAccentColor(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const result = await tauriInvoke<{ r: number; g: number; b: number }>("extract_accent_color");
        if (!cancelled && result) {
          const hex = `#${result.r.toString(16).padStart(2, "0")}${result.g.toString(16).padStart(2, "0")}${result.b.toString(16).padStart(2, "0")}`;
          setAlbumAccentColor(hex);
        }
      } catch {
        // extract_accent_color not available or failed — ignore
      }
    })();
    return () => { cancelled = true; };
  }, [appearance.active.useAlbumAccent, media?.title, media?.artist]);

  // Effective accent color: album art override or user setting
  const effectiveAccentColor = (appearance.active.useAlbumAccent && albumAccentColor) ? albumAccentColor : appearance.active.accentColor;

  // Auto-pause other sessions when a new session starts playing
  const prevMediaTitleRef = useRef<string | null>(null);
  useEffect(() => {
    if (!appSettings.behavior.pause_other_sessions || !media?.isPlaying) return;
    const currentTitle = media.title;
    if (prevMediaTitleRef.current !== null && prevMediaTitleRef.current !== currentTitle) {
      platformApi.pauseOtherSessions().catch(() => {});
    }
    prevMediaTitleRef.current = currentTitle;
  }, [media?.title, media?.isPlaying, appSettings.behavior.pause_other_sessions]);

  const bifrost = useBifrostLink();
  const clipboardVault = useClipboardVault();
  const fileShelf = useFileShelf(() => {
    expandPill();
    setActiveTab("shelf");
  });
  const [quickSmsOpen, setQuickSmsOpen] = useState(false);
  const [quickSmsBody, setQuickSmsBody] = useState("On my way — calling you shortly.");
  const [toastHovered, setToastHovered] = useState(false);
  const [notifReplyTarget, setNotifReplyTarget] = useState<{
    deviceId: string;
    key: string;
    actionId: string;
  } | null>(null);
  const [notifReplyText, setNotifReplyText] = useState("");
  const [notifActionBusy, setNotifActionBusy] = useState(false);

  // Whether to show notification badge in the pill (PC + Phone)
  const totalNotificationsCount = notifications.length + bifrost.snapshot.phoneNotifications.length;
  const hasNotificationBadge =
    appSettings.layout.idle_indicators.notifications &&
    totalNotificationsCount > 0 &&
    (bifrost.snapshot.phoneNotifications.length > 0 ||
      notificationPhase === "showing" ||
      notificationPhase === "idle");
  const themeTokens = createPillThemeTokens({ ...appearance.active, accentColor: effectiveAccentColor });
  const reducedMotion = resolveReducedMotion(appSettings.motion.reduced_motion_override);
  const visibleTabs = EXPANDED_TAB_CONFIG.filter((tab) => appSettings.layout.visible_tabs[tab.id]);
  const safeTabs = visibleTabs.length > 0 ? visibleTabs : EXPANDED_TAB_CONFIG;

  const expandedContentRef = useRef<HTMLDivElement>(null);
  const pillToggleRef = useRef<HTMLDivElement>(null);
  const [isTucked, setIsTucked] = useState(false);
  const { recentApps, refreshRecentApps, focusRecentApp } = useRecentApps(
    !isBooting && !isExpanded && !isTucked
  );
  const isGamingOsd = Boolean(appSettings.gaming_osd?.enabled);
  const { stats: gamingStats } = useGamingOsd(isGamingOsd);
  const privacy = usePrivacyStatus(true);
  const [ctrlClickThrough, setCtrlClickThrough] = useState(false);
  const [appMenuState, setAppMenuState] = useState<{
    app: RecentAppItem;
    x: number;
    y: number;
  } | null>(null);
  const [isDraggingPill, setIsDraggingPill] = useState(false);
  const isDraggingPillRef = useRef(false);
  const suppressNextClickRef = useRef(false);
  const tuckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [bootPhase, setBootPhase] = useState<"dot" | "morph" | "greet" | "complete">("dot");
  const greetPillWidth = Math.min(280, Math.max(230, 88 + greetingText.length * 10));
  const [activeTab, setActiveTab] = useState<ExpandedTab>("timer");
  const [notificationsView, setNotificationsView] = useState<"live" | "history">("live");
  const [time, setTime] = useState(() => getClockParts(use12hClock).time);
  const [timePeriod, setTimePeriod] = useState(() => getClockParts(use12hClock).period);
  const [dateStr, setDateStr] = useState(getDateString);
  const [seconds, setSeconds] = useState(getSecondsString);
  const panelTransitionDuration = reducedMotion ? 0.08 : PILL_DURATION_FAST;

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--bifrost-surface-primary", themeTokens.surfacePrimary);
    root.style.setProperty("--bifrost-surface-secondary", themeTokens.surfaceSecondary);
    root.style.setProperty("--bifrost-border", themeTokens.borderColor);
    root.style.setProperty("--bifrost-text", themeTokens.textPrimary);
    root.style.setProperty("--bifrost-text-muted", themeTokens.textMuted);
    root.style.setProperty("--bifrost-accent", themeTokens.accent);
    root.style.setProperty("--bifrost-shadow", themeTokens.shadow);
  }, [themeTokens]);

  // Clock ticks whenever pill is shown (after boot) so time is always correct
  // Pause only when document is hidden (window minimized) to save CPU
  const shouldTickClock = !isBooting;

  useEffect(() => {
    if (!shouldTickClock) return;

    const tick = () => {
      // setTime/setDateStr are no-ops via React's same-value bailout when the
      // minute/day hasn't changed, so collapsed ticks don't re-render. Seconds,
      // however, change every tick AND are only shown in the expanded header — so
      // only update them while expanded. This stops a full per-second re-render of
      // the whole Pill while it sits collapsed (the common state).
      const parts = getClockParts(use12hClock);
      setTime(parts.time);
      setTimePeriod(parts.period);
      setDateStr(getDateString());
      if (isExpanded) setSeconds(getSecondsString());
    };

    // Initial sync
    tick();

    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [shouldTickClock, isExpanded, use12hClock]);

  // When app becomes visible again, sync time immediately
  useEffect(() => {
    if (!shouldTickClock) return;
    const onVisibilityChange = () => {
      if (!document.hidden) {
        const parts = getClockParts(use12hClock);
        setTime(parts.time);
        setTimePeriod(parts.period);
        setDateStr(getDateString());
        setSeconds(getSecondsString());
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [shouldTickClock, use12hClock]);

  // Determine what to show based on active content state
  const hasTimerActive = timer.isActive || timer.isComplete;
  const hasTimerAlert = timer.isComplete;
  const hasMediaPlaying = media?.isPlaying ?? false;
  const showMediaInIdle = hasMediaPlaying && !isExpanded && appSettings.layout.idle_indicators.media;

  // Whether to show battery indicator in the idle pill
  const showBatteryInIdle = battery.hasBattery && appSettings.layout.idle_indicators.battery;

  const collapsedAriaLabel = useMemo(() => {
    const parts = [`Bifrost. ${time}.`];
    if (timer.isComplete) parts.push("Timer finished.");
    else if (timer.isActive) parts.push(`Timer ${formatTime(timer.remainingSeconds)} remaining.`);
    if (totalNotificationsCount > 0) parts.push(`${totalNotificationsCount} notification${totalNotificationsCount === 1 ? "" : "s"}.`);
    if (battery.hasBattery) parts.push(`Battery ${battery.percent}%${battery.isCharging ? ", charging" : ""}.`);
    return parts.join(" ");
  }, [time, timer.isComplete, timer.isActive, timer.remainingSeconds, formatTime, totalNotificationsCount, battery.hasBattery, battery.percent, battery.isCharging]);

  useEffect(() => {
    if (!safeTabs.some((t) => t.id === activeTab)) {
      setActiveTab(safeTabs[0].id);
    }
  }, [activeTab, safeTabs]);

  const goToTab = useCallback((direction: -1 | 1) => {
    const ids = safeTabs.map((tab) => tab.id);
    const currentIndex = ids.indexOf(activeTab);
    const startIndex = currentIndex >= 0 ? currentIndex : 0;
    const nextIndex = direction === 1
      ? (startIndex + 1) % ids.length
      : (startIndex - 1 + ids.length) % ids.length;
    setActiveTab(ids[nextIndex]);
  }, [activeTab, safeTabs]);

  const { handlers: gestureHandlers, contextMenu, closeContextMenu } = useDesktopGestures({
    enabled: true,
    reducedMotion,
    onSwipeLeft: () => {
      if (isExpanded) goToTab(1);
    },
    onSwipeRight: () => {
      if (isExpanded) goToTab(-1);
    },
    onLongPress: () => {
      if (!isExpanded && !isDraggingPillRef.current && (isHovering || isIdle)) {
        handleClick();
      }
    },
  });

  // Snappy spring so hover-in and unhover-out feel the same. When reduced motion is
  // requested, use a near-instant spring so the pill resize snaps without a bouncy morph.
  const pillSpring = reducedMotion ? { stiffness: 1000, damping: 100, mass: 0.1 } : springConfig.snappy;
  const width = useSpring(pillDimensions.boot.width, pillSpring);
  const height = useSpring(pillDimensions.boot.height, pillSpring);
  const borderRadiusTop = useSpring(pillDimensions.boot.borderRadius, pillSpring);
  const borderRadiusBottom = useSpring(pillDimensions.boot.borderRadius, pillSpring);
  const shadowOpacity = useSpring(0.2, pillSpring);

  // Combined borderRadius: top-left top-right bottom-right bottom-left
  const borderRadius = useTransform(
    [borderRadiusTop, borderRadiusBottom],
    ([t, b]: number[]) => `${t}px ${t}px ${b}px ${b}px`
  );

  // Static blur: animating the backdrop-filter radius forced a full-rect Gaussian
  // blur recompute every spring frame on the always-on-top layered window. The
  // idle↔hover delta (10↔14px) is imperceptible, so a constant blur is used.
  const backdropFilter = "blur(12px)";
  const boxShadow = useTransform(
    shadowOpacity,
    (v) =>
      `0 4px 24px rgba(0, 0, 0, ${v}), 0 8px 48px rgba(0, 0, 0, ${v * 0.5}), inset 0 1px 1px rgba(255, 255, 255, 0.1)`
  );

  // Boot animation sequence
  useEffect(() => {
    if (!isBooting) return;

    // Reduced motion: skip the ~1.15s dot→morph→zoom flourish that gates all
    // interaction at launch. Snap straight to idle so the pill is usable immediately.
    if (reducedMotion) {
      width.set(pillDimensions.idle.width);
      height.set(pillDimensions.idle.height);
      borderRadiusBottom.set(pillDimensions.idle.borderRadius);
      borderRadiusTop.set(isNotch ? 0 : pillDimensions.idle.borderRadius);
      setBootPhase("complete");
      completeBootAnimation();
      return;
    }

    let cancelled = false;
    const sequence = async () => {
      // Phase 1: Dot appears
      await new Promise((r) => setTimeout(r, bootAnimationDuration.dotAppear));
      if (cancelled) return;

      // Phase 2: Morph to pill (idle size)
      setBootPhase("morph");
      width.set(pillDimensions.idle.width);
      height.set(pillDimensions.idle.height);
      borderRadiusBottom.set(pillDimensions.idle.borderRadius);
      borderRadiusTop.set(isNotch ? 0 : pillDimensions.idle.borderRadius);

      await new Promise((r) => setTimeout(r, 320));
      if (cancelled) return;

      // Phase 3: Greeting flourish
      setBootPhase("greet");
      width.set(greetPillWidth);
      height.set(pillDimensions.hover.height);
      borderRadiusBottom.set(pillDimensions.hover.borderRadius);
      borderRadiusTop.set(isNotch ? 0 : pillDimensions.hover.borderRadius);
      shadowOpacity.set(0.25);

      await new Promise((r) => setTimeout(r, 850));
      if (cancelled) return;

      // Complete → settles back to idle size
      setBootPhase("complete");
      completeBootAnimation();
    };

    sequence();
    return () => {
      cancelled = true;
    };
  }, [isBooting, width, height, borderRadiusTop, borderRadiusBottom, isNotch, shadowOpacity, completeBootAnimation, reducedMotion, greetPillWidth]);

  // Single place for hover/expanded/unhover: one visual state → one target style
  const visualState: PillVisualState = isExpanded ? "expanded" : isHovering ? "hover" : "idle";

  // Keep window receiving clicks normally, and switch to click-through while tucked or hidden.
  useEffect(() => {
    let active = true;
    const applyClickThrough = async (ignore: boolean) => {
      const ok = await tauriInvoke("set_click_through", { ignore });
      if (active && ok === null) {
        console.error("Failed to set click through");
      }
    };
    applyClickThrough(isTucked || isHidden);
    return () => {
      active = false;
    };
  }, [isTucked, isHidden]);

  useEffect(() => {
    return () => {
      if (tuckTimerRef.current) {
        clearTimeout(tuckTimerRef.current);
      }
      void tauriInvoke("set_click_through", { ignore: false });
    };
  }, []);

  const tuckForFiveSeconds = useCallback(() => {
    if (isExpanded) {
      handleClickOutside();
    }
    setIsTucked(true);
    if (tuckTimerRef.current) {
      clearTimeout(tuckTimerRef.current);
    }
    tuckTimerRef.current = setTimeout(() => {
      tuckTimerRef.current = null;
      setIsTucked(false);
    }, 5000);
  }, [handleClickOutside, isExpanded]);

  const resolveLayoutXRatio = useCallback(() => {
    const layout = appSettings.layout;
    if (layout.position_anchor === "left") return 0.14;
    if (layout.position_anchor === "right") return 0.86;
    if (layout.position_anchor === "custom") return Math.max(0, Math.min(1, layout.position_x_ratio));
    return 0.5;
  }, [appSettings.layout]);

  const handleIdleDragPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (isExpanded || isTucked || e.button !== 0) return;

      const startScreenX = e.screenX;
      let basePhysicalX: number | null = null;
      let scaleFactor = 1;
      let latestScreenX = startScreenX;
      let hasDragged = false;
      let rafId: number | null = null;
      let lastResult: { monitorName: string | null; xRatio: number } | null = null;
      let finished = false;

      void tauriInvoke<{ startX: number; y: number; width: number; scaleFactor: number }>(
        "get_pill_drag_bounds"
      ).then((bounds) => {
        if (finished || !bounds) return;
        basePhysicalX = bounds.startX;
        scaleFactor = bounds.scaleFactor || 1;
        if (hasDragged) {
          const targetX = Math.round(basePhysicalX + (latestScreenX - startScreenX) * scaleFactor);
          void tauriInvoke<{ monitorName: string | null; xRatio: number }>("move_pill_x", {
            physicalX: targetX,
          }).then((res) => {
            if (res) lastResult = res;
          });
        }
      });

      const flushMove = () => {
        rafId = null;
        if (finished || basePhysicalX === null) return;
        const targetX = Math.round(basePhysicalX + (latestScreenX - startScreenX) * scaleFactor);
        void tauriInvoke<{ monitorName: string | null; xRatio: number }>("move_pill_x", {
          physicalX: targetX,
        }).then((res) => {
          if (res) lastResult = res;
        });
      };

      const onMove = (ev: PointerEvent) => {
        latestScreenX = ev.screenX;
        const dx = ev.screenX - startScreenX;
        if (!hasDragged && Math.abs(dx) >= 6) {
          hasDragged = true;
          isDraggingPillRef.current = true;
          setIsDraggingPill(true);
        }
        if (hasDragged && basePhysicalX !== null && rafId === null) {
          rafId = window.requestAnimationFrame(flushMove);
        }
      };

      const cleanup = () => {
        finished = true;
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
        }
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
      };

      const onUp = (ev: PointerEvent) => {
        cleanup();
        if (!hasDragged) return;

        isDraggingPillRef.current = false;
        setIsDraggingPill(false);
        suppressNextClickRef.current = true;
        setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 140);

        const persistPosition = (res: { monitorName: string | null; xRatio: number } | null) => {
          if (!res) return;
          void updateSettings({
            layout: {
              position_anchor: "custom",
              position_x_ratio: Number(res.xRatio.toFixed(4)),
              monitor_name: res.monitorName ?? null,
            },
          });
        };

        if (basePhysicalX !== null) {
          const finalX = Math.round(basePhysicalX + (ev.screenX - startScreenX) * scaleFactor);
          void tauriInvoke<{ monitorName: string | null; xRatio: number }>("move_pill_x", {
            physicalX: finalX,
          }).then((res) => persistPosition(res ?? lastResult));
        } else {
          persistPosition(lastResult);
        }
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [isExpanded, isTucked, updateSettings]
  );

  // Resize and position window when expanded or when call/notification/transfer/update toast is showing
  // Mutually exclude collapsed banners by priority: activeCall > notification > transfer > update
  const hasActiveCallBanner = !isExpanded && !!bifrost.snapshot.activeCall;
  const hasNotificationBanner =
    !isExpanded &&
    !hasActiveCallBanner &&
    (((notificationPhase === "incoming" || notificationPhase === "absorbing") && !!latestNotification) ||
      !!bifrost.latestPhoneNotification);
  const hasTransferBanner =
    !isExpanded &&
    !hasActiveCallBanner &&
    !hasNotificationBanner &&
    !!bifrost.latestTransfer;
  const hasUpdateBanner =
    !isExpanded &&
    !hasActiveCallBanner &&
    !hasNotificationBanner &&
    !hasTransferBanner &&
    updater.status === "available" &&
    !updater.dismissedPrompt;
  const showCollapsedToast =
    hasActiveCallBanner || hasNotificationBanner || hasTransferBanner || hasUpdateBanner;
  const showRecentAppsDock =
    isHovering &&
    !isExpanded &&
    !isTucked &&
    !isDraggingPill &&
    !showCollapsedToast &&
    recentApps.length > 0;

  const hasPrivacyAlert = privacy.camera_active || privacy.mic_active;
  const showSplitPill =
    !isBooting &&
    !isExpanded &&
    !isHovering &&
    !isTucked &&
    !isGamingOsd &&
    showMediaInIdle &&
    (hasNotificationBadge || hasPrivacyAlert);

  // Update dimensions from current visual state (keeps animations smooth, logic simple)
  useEffect(() => {
    if (isBooting) return;
    const target = getPillTargetStyle(visualState, {
      hasMedia: showMediaInIdle,
      hasBattery: showBatteryInIdle,
      hasNotifications: showSplitPill ? false : hasNotificationBadge,
      is12hClock: use12hClock,
      showRecentAppsDock,
      activeTab,
      isGamingOsd: isGamingOsd && !isExpanded && !isHovering,
      hasPrivacyDots: !showSplitPill && hasPrivacyAlert,
    });
    width.set(target.width);
    height.set(target.height);
    borderRadiusBottom.set(target.borderRadius);
    borderRadiusTop.set(isNotch ? 0 : target.borderRadius);
    shadowOpacity.set(target.shadow);
  }, [
    isBooting,
    visualState,
    isNotch,
    showMediaInIdle,
    showBatteryInIdle,
    hasNotificationBadge,
    showSplitPill,
    use12hClock,
    showRecentAppsDock,
    activeTab,
    isGamingOsd,
    isExpanded,
    isHovering,
    hasPrivacyAlert,
    width,
    height,
    borderRadiusTop,
    borderRadiusBottom,
    shadowOpacity,
  ]);

  // Compute actual collapsed/hover pill target based on active indicators (matches getPillTargetStyle logic)
  const expandedTargetStyle = getPillTargetStyle("expanded", { activeTab });
  const collapsedTargetStyle = getPillTargetStyle(isHovering ? "hover" : "idle", {
    hasMedia: showMediaInIdle,
    hasBattery: showBatteryInIdle,
    hasNotifications: showSplitPill ? false : hasNotificationBadge,
    is12hClock: use12hClock,
    showRecentAppsDock,
    isGamingOsd: isGamingOsd && !isHovering,
    hasPrivacyDots: !showSplitPill && hasPrivacyAlert,
  });
  const isGreetingBoot = isBooting && bootPhase === "greet";
  const idlePillWidth = isExpanded
    ? expandedTargetStyle.width
    : isGreetingBoot
      ? greetPillWidth
      : collapsedTargetStyle.width;
  useEffect(() => {
    if (isDraggingPill) return;
    const resizeAndCenter = async () => {
      const pillWidth = isExpanded ? expandedTargetStyle.width : idlePillWidth;
      const pillHeight = isExpanded
        ? expandedTargetStyle.height
        : isGreetingBoot
          ? pillDimensions.hover.height
          : showRecentAppsDock
            ? collapsedTargetStyle.height
            : collapsedTargetStyle.height;
      // Toast is 300-380px wide, so the window must be wide enough to contain it
      const splitPad = showSplitPill ? 120 : 0;
      const w = showCollapsedToast
        ? Math.max(pillWidth + 60 + splitPad, 420)
        : pillWidth + 60 + splitPad;
      // Toast needs: 10px gap + ~120px toast height + 20px breathing room = ~150px below pill
      // When collapsed with no popup (including when recent apps dock is inside the pill), extraHeight is 0
      const extraHeight = isExpanded
        ? 100
        : hasActiveCallBanner
          ? 180
          : showCollapsedToast
            ? 160
            : 0;
      const h = pillHeight + extraHeight;
      const ok = await tauriInvoke("resize_and_center", {
        width: w,
        height: h,
        monitorName: appSettings.layout.monitor_name,
        xRatio: resolveLayoutXRatio(),
      });
      if (ok === null) {
        console.error("Failed to resize/position window");
      }
    };

    resizeAndCenter();
  }, [
    isExpanded,
    isHovering,
    isGreetingBoot,
    greetPillWidth,
    hasActiveCallBanner,
    showCollapsedToast,
    showRecentAppsDock,
    showSplitPill,
    expandedTargetStyle.width,
    expandedTargetStyle.height,
    collapsedTargetStyle.height,
    idlePillWidth,
    isDraggingPill,
    appSettings.layout.monitor_name,
    resolveLayoutXRatio,
  ]);

  // Focus trap for expanded state
  useEffect(() => {
    if (!isExpanded || !expandedContentRef.current) return;

    const cleanup = createFocusTrap({
      container: expandedContentRef.current,
      restoreFocus: pillToggleRef.current,
      initialFocus: true,
    });

    return cleanup;
  }, [isExpanded]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Escape: close expanded view — but if the user is mid-edit with unsaved
      // text, first blur the field (which would lose nothing) instead of collapsing
      // and discarding their draft. A second Escape then closes.
      if (e.key === "Escape" && isExpanded) {
        if (panelHasUnsavedDraft(containerRef.current)) {
          (document.activeElement as HTMLElement | null)?.blur();
        } else {
          handleClickOutside();
        }
        return;
      }

      // Ctrl+Shift+Space: toggle expand/collapse. Use force-expand (expandPill),
      // NOT handleClick — handleClick only expands from the mouse-set "hover" state
      // and no-ops from idle, so the shortcut was previously dead from a resting pill.
      if (e.key === " " && e.ctrlKey && e.shiftKey) {
        e.preventDefault();
        if (isExpanded) {
          handleClickOutside();
        } else {
          expandPill();
        }
        triggerActivity(); // Mark user as active
        return;
      }

      // Tab-strip navigation keys must NOT hijack caret movement inside text fields
      // (Prism chat, productivity inputs). If focus is in an editable element, let
      // the browser handle Arrow/Home/End natively.
      const target = e.target as HTMLElement | null;
      const isEditingText = !!target?.closest("input, textarea, [contenteditable]");

      // Arrow keys: navigate the tab strip (only when expanded, not while editing text)
      if (isExpanded && !isEditingText && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        const tabs = safeTabs.map((tab) => tab.id);
        const currentIndex = tabs.indexOf(activeTab);
        const nextIndex =
          e.key === "ArrowLeft"
            ? (currentIndex > 0 ? currentIndex - 1 : tabs.length - 1)
            : (currentIndex < tabs.length - 1 ? currentIndex + 1 : 0);
        setActiveTab(tabs[nextIndex]);
        triggerActivity();
        return;
      }

      // Home/End: jump to first/last tab (only when expanded, not while editing text)
      if (isExpanded && !isEditingText && (e.key === "Home" || e.key === "End")) {
        e.preventDefault();
        const tabs = safeTabs.map((tab) => tab.id);
        setActiveTab(e.key === "Home" ? tabs[0] : tabs[tabs.length - 1]);
        triggerActivity();
        return;
      }

      // NOTE: Tab / Shift+Tab is intentionally NOT handled here. It must perform
      // normal DOM focus traversal so keyboard users can reach the controls inside
      // the active panel (Start/Pause/Stop, sliders, Prism input, productivity
      // fields). The tab STRIP is reachable via Arrow + Home/End above plus its
      // roving tabindex, per the WAI-ARIA tabs pattern. A previous Tab branch here
      // preventDefault'd every Tab and trapped focus on the tab strip.
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isExpanded, activeTab, handleClickOutside, expandPill, safeTabs, triggerActivity]);

  // Screen reader announcements for key state changes
  const prevTimerStateRef = useRef(timer);
  const prevMediaStateRef = useRef(media);
  const prevNotificationsRef = useRef(notifications);
  const prevActiveTabRef = useRef(activeTab);
  const prevVolumeRef = useRef(volume);

  // Announce timer state changes
  useEffect(() => {
    const prev = prevTimerStateRef.current;
    if (prev.isActive !== timer.isActive) {
      if (timer.isActive) {
        announce(`Timer started: ${timer.label}`);
      } else if (timer.isComplete) {
        announce(`Timer completed: ${timer.label}`, "assertive");
      } else if (prev.isActive && !timer.isActive && !timer.isPaused) {
        announce("Timer stopped");
      }
    }
    if (prev.isPaused !== timer.isPaused && timer.isPaused) {
      announce("Timer paused");
    }
    if (prev.isPaused !== timer.isPaused && !timer.isPaused && timer.isActive) {
      announce("Timer resumed");
    }
    prevTimerStateRef.current = timer;
  }, [timer, announce]);

  // Announce media state changes
  useEffect(() => {
    const prev = prevMediaStateRef.current;
    if (prev?.title !== media?.title && media?.title) {
      announce(`Now playing: ${media.title} by ${media.artist || "Unknown Artist"}`);
    }
    if (prev?.isPlaying !== media?.isPlaying) {
      if (media?.isPlaying) {
        announce("Media playing");
      } else {
        announce("Media paused");
      }
    }
    prevMediaStateRef.current = media;
  }, [media, announce]);

  // Announce notification changes
  useEffect(() => {
    const prev = prevNotificationsRef.current;
    announceListChange(notifications, prev, "notification", "notifications", "notifications");
    prevNotificationsRef.current = notifications;
  }, [notifications, announceListChange]);

  // Announce tab changes
  useEffect(() => {
    const prev = prevActiveTabRef.current;
    if (prev !== activeTab) {
      const tabNames: Record<ExpandedTab, string> = {
        timer: "Timer",
        media: "Media",
        notifications: "Notifications",
        link: "Phone Link and Mirror",
        calls: "Phone Calls and Dialer",
        clipboard: "Clipboard Vault",
        shelf: "Desktop File Shelf",
        settings: "Settings",
        productivity: "Productivity",
      };
      announce(`Switched to ${tabNames[activeTab]} tab`);
    }
    prevActiveTabRef.current = activeTab;
  }, [activeTab, announce]);

  // Announce volume changes
  useEffect(() => {
    const prev = prevVolumeRef.current;
    if (prev?.level !== volume?.level && volume?.level !== undefined) {
      announce(`Volume: ${Math.round(volume.level * 100)}%`);
    }
    if (prev?.isMuted !== volume?.isMuted) {
      announce(volume?.isMuted ? "Muted" : "Unmuted");
    }
    prevVolumeRef.current = volume;
  }, [volume, announce]);

  const clearLatestPhoneNotification = bifrost.clearLatestPhoneNotification;
  const clearLatestTransfer = bifrost.clearLatestTransfer;

  // Auto-collapse incoming Phone notification banner after 5s unless hovered.
  useEffect(() => {
    if (!bifrost.latestPhoneNotification || toastHovered) return;
    const t = window.setTimeout(() => {
      clearLatestPhoneNotification();
    }, 5000);
    return () => window.clearTimeout(t);
  }, [bifrost.latestPhoneNotification, toastHovered, clearLatestPhoneNotification]);

  // Auto-clear finished (or 100%-complete) file transfer toast.
  useEffect(() => {
    const tr = bifrost.latestTransfer;
    if (!tr) return;
    const isFinished = tr.status === "done" || tr.status === "failed" || tr.status === "cancelled";
    const isAt100 = tr.total > 0 && tr.done >= tr.total;
    if (!isFinished && !isAt100) return;
    const t = window.setTimeout(() => {
      clearLatestTransfer();
    }, isFinished ? 3500 : 8000);
    return () => window.clearTimeout(t);
  }, [bifrost.latestTransfer, clearLatestTransfer]);

  const executeWorkflowAction = useCallback((action: WorkflowActionEnvelope) => {
    const tabActionMap: Record<string, ExpandedTab> = {
      open_timer_tab: "timer",
      open_media_tab: "media",
      open_notifications_tab: "notifications",
      open_link_tab: "link",
      open_clipboard_tab: "clipboard",
      open_shelf_tab: "shelf",
      open_settings_tab: "settings",
      open_productivity_tab: "productivity",
    };

    // Tray / global-shortcut / workflow callers don't pass through hover, so we
    // must use expandPill() (force expand) instead of handleClick() which is
    // hover-gated and would silently no-op from idle.
    if (action.id === "toggle_expand") {
      if (isExpanded) {
        handleClickOutside();
      } else {
        expandPill();
      }
      return;
    }

    if (action.id === "quick_add_task") {
      const rawTitle = typeof action.args?.title === "string" ? action.args.title : "Quick task";
      const title = rawTitle.trim().slice(0, 120);
      if (title) addTask(title);
      expandPill();
      setActiveTab("productivity");
      return;
    }

    const targetTab = tabActionMap[action.id];
    if (!targetTab) return;
    expandPill();
    setActiveTab(targetTab);
  }, [addTask, expandPill, handleClickOutside, isExpanded]);

  useWorkflowEvents(executeWorkflowAction);

  // Backend tray/menu events: tuck 5s, settings updated (e.g. Recenter Island), check updates
  const checkForUpdatesRef = useRef(updater.checkForUpdates);
  checkForUpdatesRef.current = updater.checkForUpdates;
  useEffect(() => {
    if (!isTauriAvailable()) return;
    let active = true;
    const cleanups: Array<() => void> = [];

    listen("bifrost-tuck-5s", () => {
      if (active) tuckForFiveSeconds();
    }).then((unlisten) => {
      if (active) cleanups.push(unlisten);
      else unlisten();
    }).catch(() => {});

    listen("bifrost-settings-updated", () => {
      if (active) void reloadSettings();
    }).then((unlisten) => {
      if (active) cleanups.push(unlisten);
      else unlisten();
    }).catch(() => {});

    listen("bifrost-check-updates", () => {
      if (!active) return;
      expandPill();
      setActiveTab("settings");
      void checkForUpdatesRef.current();
    }).then((unlisten) => {
      if (active) cleanups.push(unlisten);
      else unlisten();
    }).catch(() => {});

    return () => {
      active = false;
      cleanups.forEach((fn) => fn());
    };
  }, [tuckForFiveSeconds, reloadSettings, expandPill]);

  const triggerWorkflowAction = useCallback(async (id: WorkflowActionEnvelope["id"], args?: Record<string, unknown>) => {
    const envelope: WorkflowActionEnvelope = {
      id,
      args,
      source: "ui",
      timestamp: Date.now(),
    };
    try {
      const dispatched = await platformApi.dispatchWorkflowAction(id, args);
      if (dispatched === null) {
        executeWorkflowAction(envelope);
      }
    } catch {
      executeWorkflowAction(envelope);
    }
  }, [executeWorkflowAction]);

  // Handle click outside
  useEffect(() => {
    if (!isExpanded) return;

    const handleGlobalClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        // Don't collapse (and unmount the module, losing the draft) while the user
        // is mid-edit with unsaved text in a panel field.
        if (panelHasUnsavedDraft(containerRef.current)) return;
        handleClickOutside();
      }
    };

    // Add slight delay to prevent immediate close
    const timeoutId = setTimeout(() => {
      document.addEventListener("click", handleGlobalClick);
    }, 100);

    return () => {
      clearTimeout(timeoutId);
      document.removeEventListener("click", handleGlobalClick);
    };
  }, [isExpanded, handleClickOutside]);

  // Ctrl + Hover instant click-through so underlying buttons are always clickable
  useEffect(() => {
    if (!isTauriAvailable()) return;
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Control" && ctrlClickThrough) {
        setCtrlClickThrough(false);
        void tauriInvoke("set_click_through", { ignore: false }, { silent: true });
      }
    };
    const onBlur = () => {
      if (ctrlClickThrough) {
        setCtrlClickThrough(false);
        void tauriInvoke("set_click_through", { ignore: false }, { silent: true });
      }
    };
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    // Safety fallback: auto-restore click-through once user stops holding Ctrl or after brief delay
    let restoreTimer: ReturnType<typeof setTimeout> | null = null;
    if (ctrlClickThrough) {
      void tauriInvoke("set_click_through", { ignore: true }, { silent: true });
      restoreTimer = setTimeout(() => {
        setCtrlClickThrough(false);
        void tauriInvoke("set_click_through", { ignore: false }, { silent: true });
      }, 2200);
    } else {
      void tauriInvoke("set_click_through", { ignore: false }, { silent: true });
    }

    return () => {
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      if (restoreTimer) clearTimeout(restoreTimer);
    };
  }, [ctrlClickThrough]);

  const activeLinkedPeerId =
    bifrost.snapshot.peers.find((p) => p.online)?.id ??
    bifrost.snapshot.peers[0]?.id ??
    null;

  const isTransparentOsd = isGamingOsd && !isExpanded && !isHovering && !isBooting;

  return (
    <>
      {/* Live regions render here (Pill's own useScreenReader instance) so every
          announce() call below is actually spoken. Kept outside the pill body so
          they stay mounted whether collapsed or expanded. */}
      <ScreenReaderLiveRegions polite={politeAnnouncement} assertive={assertiveAnnouncement} />
    <motion.div
      ref={containerRef}
      className="relative cursor-pointer"
      role={isExpanded ? "dialog" : "button"}
      aria-label={isExpanded ? "Bifrost Dynamic Island - Expanded" : collapsedAriaLabel}
      aria-modal={isExpanded ? "true" : undefined}
      aria-expanded={isExpanded ? "true" : "false"}
      tabIndex={isExpanded ? -1 : 0}
      style={{
        width,
        height,
        borderRadius,
        backdropFilter: isTransparentOsd ? "none" : backdropFilter,
        WebkitBackdropFilter: isTransparentOsd ? "none" : backdropFilter,
        boxShadow: isTransparentOsd ? "none" : boxShadow,
        overflow: "visible",
        pointerEvents: isTucked || ctrlClickThrough ? "none" : "auto",
        background: isTransparentOsd
          ? "transparent"
          : isBooting && bootPhase === "dot"
          ? "radial-gradient(circle, rgba(255,255,255,0.8) 0%, rgba(200,200,200,0.6) 100%)"
          : `linear-gradient(135deg, var(--bifrost-surface-primary) 0%, var(--bifrost-surface-secondary) 60%, rgba(15, 15, 18, 0.95) 100%)`,
        border: isTransparentOsd ? "1px solid transparent" : `1px solid ${themeTokens.borderColor}`,
      }}
      initial={{ opacity: 0, scale: 0, y: 0 }}
      animate={{ 
        opacity: isTucked ? 0 : ctrlClickThrough ? 0.25 : 1, 
        scale: 1,
        y: isTucked ? -44 : 0,
      }}
      transition={reducedMotion ? { duration: 0.1, ease: "easeOut" } : springConfig.bouncy}
      onMouseEnter={(e) => {
        if (e.ctrlKey) {
          setCtrlClickThrough(true);
          return;
        }
        void refreshRecentApps();
        handleMouseEnter();
      }}
      onMouseMove={(e) => {
        if (e.ctrlKey && !ctrlClickThrough) {
          setCtrlClickThrough(true);
        }
      }}
      onMouseLeave={() => {
        setAppMenuState(null);
        if (isDraggingPillRef.current) return;
        handleMouseLeave();
      }}
      onPointerDown={(e) => {
        gestureHandlers.onPointerDown(e);
        handleIdleDragPointerDown(e);
      }}
      onPointerMove={gestureHandlers.onPointerMove}
      onPointerUp={gestureHandlers.onPointerUp}
      onContextMenu={(e) => {
        if (!isExpanded) {
          e.preventDefault();
          tuckForFiveSeconds();
          return;
        }
        gestureHandlers.onContextMenu(e);
      }}
      onClickCapture={(e) => {
        if (suppressNextClickRef.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      onClick={() => {
        if (suppressNextClickRef.current) return;
        handleClick();
        triggerActivity(); // Mark user as active
      }}
      onKeyDown={(e) => {
        if (!isExpanded && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          // Force-expand: handleClick only expands from the mouse-set "hover" state,
          // so a keyboard user who Tab-focuses the idle pill could not open it.
          expandPill();
          triggerActivity(); // Mark user as active
        }
      }}
    >
      {/* Glass overlay for depth */}
      {!isTransparentOsd && (
        <>
          <motion.div
            className="absolute inset-0 rounded-[inherit] pointer-events-none"
            style={{
              background: "linear-gradient(180deg, rgba(255,255,255,0.08) 0%, rgba(255,255,255,0) 50%)",
              borderRadius,
            }}
          />

          {/* Subtle border */}
          <motion.div
            className="absolute inset-0 rounded-[inherit] pointer-events-none"
            style={{
              border: fileShelf.isDraggingFile
                ? "1px solid rgba(34, 211, 238, 0.75)"
                : "1px solid rgba(255, 255, 255, 0.08)",
              borderRadius,
            }}
          />

          {/* Inner glow on top edge */}
          <motion.div
            className="absolute inset-x-0 top-0 h-[1px] rounded-t-[inherit] pointer-events-none"
            style={{
              background: "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.15) 50%, transparent 100%)",
              borderRadius,
            }}
          />
        </>
      )}

      {/* Split-Pill Secondary Capsule (when media plays alongside notification / privacy alert) */}
      <AnimatePresence>
        {showSplitPill && (
          <motion.button
            key="split-pill-capsule"
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (hasNotificationBadge) setActiveTab("notifications");
              expandPill();
            }}
            initial={{ opacity: 0, x: -12, scale: 0.85 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -10, scale: 0.85 }}
            transition={springConfig.snappy}
            className="absolute top-0 h-[36px] px-2.5 rounded-full bg-[#0D0E12]/95 border border-white/15 flex items-center gap-1.5 shadow-md pointer-events-auto"
            style={{ left: "calc(100% + 8px)" }}
            title="Open alert details"
          >
            {privacy.camera_active && (
              <span className="w-2 h-2 rounded-full bg-emerald-400" title={`Camera active: ${privacy.camera_app ?? "App"}`} />
            )}
            {privacy.mic_active && (
              <span className="w-2 h-2 rounded-full bg-amber-400" title={`Mic active: ${privacy.mic_app ?? "App"}`} />
            )}
            {hasNotificationBadge && totalNotificationsCount > 0 && (
              <NotificationIndicator
                count={totalNotificationsCount}
                appName={
                  notifications[0]?.appName ||
                  bifrost.snapshot.phoneNotifications[0]?.appName ||
                  "Phone"
                }
                isNew={isNewNotification}
                layoutId={undefined}
              />
            )}
          </motion.button>
        )}
      </AnimatePresence>

      {/* Timer progress ring around outer border (idle, hover, and expanded across Island & Notch) */}
      {hasTimerActive && (
        <TimerMiniProgress
          progress={timerProgress}
          width={width}
          height={height}
          borderRadius={borderRadiusBottom}
          isNotch={isNotch}
          isPaused={timer.isPaused}
          accentColor={effectiveAccentColor}
        />
      )}

      {/* Background state indicators */}
      {backgroundStates.length > 0 && !isExpanded && !isBooting && (
        <StateIndicators
          states={backgroundStates}
          position="right"
          compactTop={showRecentAppsDock}
        />
      )}

      {/* Boot Greeting Content */}
      <AnimatePresence>
        {isBooting && bootPhase === "greet" && (
          <motion.div
            key="boot-greeting"
            className="absolute inset-0 flex items-center justify-center px-4 pointer-events-none select-none overflow-hidden"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 5, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -5, scale: 0.96 }}
            transition={{ duration: reducedMotion ? 0.08 : 0.22, ease: "easeOut" }}
          >
            <span className="text-[14px] font-semibold tracking-tight text-white truncate max-w-full">
              {greetingName ? (
                <>
                  Hey,{" "}
                  <span style={{ color: effectiveAccentColor }}>{greetingName}</span>
                </>
              ) : (
                "Hey!"
              )}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Incoming/Active Phone Call Dynamic Island Banner */}
      {hasActiveCallBanner && bifrost.snapshot.activeCall && (
        <div
          className="absolute left-1/2 -translate-x-1/2 z-[105] w-[360px] rounded-xl border border-cyan-400/40 bg-[#09090B]/95 p-3 shadow-xl"
          style={{ top: "calc(100% + 10px)" }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="px-1.5 py-0.5 rounded bg-cyan-400/20 text-cyan-300 text-[9px] font-semibold uppercase tracking-wider">
                  {bifrost.snapshot.activeCall.state === "ringing" ? "Incoming Call" : "On Call"}
                </span>
                {bifrost.snapshot.activeCall.mediaAutoPaused && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-400/15 text-amber-300 text-[9px]">
                    Media paused
                  </span>
                )}
              </div>
              <div className="text-[13px] font-semibold text-white truncate mt-1">
                {bifrost.snapshot.activeCall.name || bifrost.snapshot.activeCall.number || "Unknown Caller"}
              </div>
              {bifrost.snapshot.activeCall.number && (
                <div className="text-[11px] text-zinc-400 tabular-nums">
                  {bifrost.snapshot.activeCall.number}
                </div>
              )}
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              {bifrost.snapshot.activeCall.state === "ringing" && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      bifrost.callCommand(
                        bifrost.snapshot.activeCall!.deviceId,
                        bifrost.snapshot.activeCall!.id,
                        "answer"
                      )
                    }
                    className="h-8 px-2.5 rounded-md bg-cyan-400/20 border border-cyan-400/50 text-cyan-200 hover:bg-cyan-400/30 text-[11px] font-medium flex items-center gap-1"
                    title="Answer (Ctrl+Shift+A)"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    Answer
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      bifrost.callCommand(
                        bifrost.snapshot.activeCall!.deviceId,
                        bifrost.snapshot.activeCall!.id,
                        "silence"
                      )
                    }
                    className="h-8 px-2 rounded-md border border-white/10 bg-[#121216] text-zinc-300 hover:bg-white/10"
                    title="Silence"
                  >
                    <VolumeX className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() =>
                  bifrost.callCommand(
                    bifrost.snapshot.activeCall!.deviceId,
                    bifrost.snapshot.activeCall!.id,
                    "decline"
                  )
                }
                className="h-8 px-2.5 rounded-md bg-red-500/20 border border-red-500/40 text-red-300 hover:bg-red-500/30 text-[11px] font-medium flex items-center gap-1"
                title="Decline / Hang up (Ctrl+Shift+X)"
              >
                <PhoneOff className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {bifrost.snapshot.activeCall.number && (
            <div className="mt-2 pt-2 border-t border-white/10">
              {!quickSmsOpen ? (
                <button
                  type="button"
                  onClick={() => setQuickSmsOpen(true)}
                  className="text-[10px] text-cyan-400 hover:text-cyan-300"
                >
                  Reply with Quick SMS...
                </button>
              ) : (
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={quickSmsBody}
                    onChange={(e) => setQuickSmsBody(e.target.value)}
                    className="flex-1 h-7 px-2 rounded bg-[#121216] border border-white/10 text-[11px] text-zinc-100"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const call = bifrost.snapshot.activeCall;
                      if (call?.number) {
                        bifrost.quickSms(call.deviceId, call.number, quickSmsBody);
                        setQuickSmsOpen(false);
                      }
                    }}
                    className="h-7 px-2.5 rounded bg-cyan-400/20 border border-cyan-400/40 text-cyan-300 text-[11px]"
                  >
                    Send
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Notification toast (appears BELOW pill, supports PC + Phone unified queue). */}
      {hasNotificationBanner && (
        <div
          className="absolute left-1/2 -translate-x-1/2 z-[100]"
          style={{ top: "calc(100% + 10px)" }}
        >
          <NotificationToast
            notification={
              bifrost.latestPhoneNotification
                ? {
                    id: -1,
                    appName: bifrost.latestPhoneNotification.appName,
                    title: bifrost.latestPhoneNotification.title,
                    body: bifrost.latestPhoneNotification.text,
                    timestamp: bifrost.latestPhoneNotification.when,
                  }
                : latestNotification
            }
            source={bifrost.latestPhoneNotification ? "Phone" : "PC"}
            phoneActions={bifrost.latestPhoneNotification?.actions}
            onPhoneAction={
              bifrost.latestPhoneNotification
                ? (actionId, reply) =>
                    bifrost.runNotificationAction(
                      bifrost.latestPhoneNotification!.deviceId,
                      bifrost.latestPhoneNotification!.key,
                      actionId,
                      reply
                    )
                : undefined
            }
            onHoverChange={setToastHovered}
            onDismiss={() => {
              if (bifrost.latestPhoneNotification) {
                bifrost.clearLatestPhoneNotification();
              } else {
                clearLatestNotification();
              }
            }}
            onActivate={async (id) => {
              if (bifrost.latestPhoneNotification) {
                expandPill();
                setActiveTab("notifications");
                return;
              }
              try {
                const caps = await platformApi.getCapabilities();
                if (!caps.notifications) return;
                const notif = notifications.find(n => n.id === id);
                if (notif?.aumid) {
                  await platformApi.activateAppByAumid(notif.aumid);
                } else {
                  await platformApi.activateNotification(id);
                }
              } catch {
                // Best-effort activation; ignore failures so the toast still dismisses cleanly.
              }
            }}
            phase={bifrost.latestPhoneNotification ? "incoming" : notificationPhase}
          />
        </div>
      )}

      {/* Push-only File Transfer Toast (Send to Phone / Incoming from Phone) */}
      {hasTransferBanner && bifrost.latestTransfer && (
        <div
          onClick={() => clearLatestTransfer()}
          title="Click to dismiss"
          className="absolute left-1/2 -translate-x-1/2 z-[95] w-[320px] rounded-lg border bg-[#09090B]/95 backdrop-blur-md px-3 py-2 cursor-pointer"
          style={{
            top: "calc(100% + 10px)",
            borderColor: "color-mix(in srgb, var(--bifrost-accent, #22D3EE) 40%, transparent)",
          }}
        >
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span
              className="font-display uppercase tracking-wider"
              style={{ color: "var(--bifrost-accent, #22D3EE)" }}
            >
              {bifrost.latestTransfer.direction === "outgoing"
                ? bifrost.latestTransfer.status === "done"
                  ? "Sent to Phone"
                  : "Sending to Phone"
                : bifrost.latestTransfer.status === "done"
                  ? "Received from Phone"
                  : "Receiving from Phone"}
            </span>
            <span className="tabular-nums text-zinc-400">
              {bifrost.latestTransfer.total > 0
                ? `${Math.min(100, Math.round((bifrost.latestTransfer.done / bifrost.latestTransfer.total) * 100))}%`
                : bifrost.latestTransfer.status}
            </span>
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-200 truncate">
            {bifrost.latestTransfer.names[0] ?? `${bifrost.latestTransfer.files} file(s)`}
            {bifrost.latestTransfer.names.length > 1 ? ` (+${bifrost.latestTransfer.names.length - 1})` : ""}
          </div>
          <div className="mt-1.5 h-1 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full transition-all duration-150"
              style={{
                backgroundColor: "var(--bifrost-accent, #22D3EE)",
                width: `${
                  bifrost.latestTransfer.total > 0
                    ? Math.min(100, Math.round((bifrost.latestTransfer.done / bifrost.latestTransfer.total) * 100))
                    : bifrost.latestTransfer.status === "done"
                    ? 100
                    : 20
                }%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Auto-Updater Prompt Banner (below pill) */}
      <AnimatePresence>
        {hasUpdateBanner && updater.availableVersion && (
          <motion.div
            key="update-prompt-banner"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.96 }}
            transition={reducedMotion ? { duration: 0.08 } : springConfig.snappy}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute left-1/2 -translate-x-1/2 z-[95] w-[320px] rounded-lg border bg-[#09090B]/95 backdrop-blur-md px-3 py-2.5"
            style={{
              top: "calc(100% + 10px)",
              borderColor: "color-mix(in srgb, var(--bifrost-accent, #22D3EE) 40%, transparent)",
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white tabular-nums">
                  <Download
                    className="w-3.5 h-3.5 flex-shrink-0"
                    style={{ color: effectiveAccentColor }}
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    Bifrost v{updater.availableVersion} is available
                  </span>
                </div>
                {updater.releaseNotes && (
                  <p className="mt-0.5 text-[10px] text-zinc-400 line-clamp-1">
                    {updater.releaseNotes}
                  </p>
                )}
              </div>
            </div>
            <div className="mt-2 flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  updater.dismissPrompt();
                }}
                className="h-7 px-2.5 rounded-md border border-white/10 bg-white/5 hover:bg-white/10 text-[10px] text-zinc-300 font-medium transition-colors"
              >
                Later
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void updater.installUpdate();
                }}
                style={{
                  backgroundColor: effectiveAccentColor,
                  color: "#09090B",
                }}
                className="h-7 px-2.5 rounded-md text-[10px] font-semibold hover:opacity-90 transition-opacity"
              >
                Update &amp; Restart
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Idle/Hover Content */}
      {!isBooting && !isExpanded && (
        <div
          ref={pillToggleRef}
          className="absolute inset-0 flex flex-col justify-start rounded-[inherit] overflow-hidden pointer-events-none select-none"
        >
          {/* Top bar: clock, timer, media & indicators (always 36-40px height) */}
          <div
            className={`w-full flex items-center px-4 flex-shrink-0 ${
              isHovering ? "h-[40px]" : "h-[36px]"
            }`}
            style={{
              fontVariantNumeric: "tabular-nums",
              fontSize: "18px",
              fontWeight: 600,
              letterSpacing: "0.02em",
            }}
          >
            {fileShelf.isDraggingFile ? (
              <div className="flex items-center justify-center w-full text-[12px] font-semibold text-cyan-300 tracking-wide">
                Drop → Send to Phone / Shelf
              </div>
            ) : isTransparentOsd ? (
              <div
                className="flex items-center justify-center gap-3 w-full text-[11px] font-semibold tabular-nums whitespace-nowrap"
                style={{ textShadow: "0 1px 3px rgba(0, 0, 0, 0.95)" }}
              >
                {appSettings.gaming_osd.show_fps && (
                  <span style={{ color: effectiveAccentColor }}>
                    {gamingStats?.fps != null ? `${Math.round(gamingStats.fps)} FPS` : "-- FPS"}
                  </span>
                )}
                {appSettings.gaming_osd.show_frametime && gamingStats?.frametime_ms != null && (
                  <span className="text-zinc-200">{gamingStats.frametime_ms.toFixed(1)}ms</span>
                )}
                {appSettings.gaming_osd.show_gpu && (
                  <span className="text-emerald-300">
                    GPU {gamingStats?.gpu_usage_pct != null ? `${Math.round(gamingStats.gpu_usage_pct)}%` : "--"}
                    {appSettings.gaming_osd.show_temps && gamingStats?.gpu_temp_c != null
                      ? ` ${Math.round(gamingStats.gpu_temp_c)}°`
                      : ""}
                  </span>
                )}
                {appSettings.gaming_osd.show_cpu && (
                  <span className="text-sky-300">
                    CPU {gamingStats ? `${Math.round(gamingStats.cpu_usage_pct)}%` : "--"}
                    {appSettings.gaming_osd.show_temps && gamingStats?.cpu_temp_c != null
                      ? ` ${Math.round(gamingStats.cpu_temp_c)}°`
                      : ""}
                  </span>
                )}
                {appSettings.gaming_osd.show_ram && gamingStats && (
                  <span className="text-amber-200">
                    {gamingStats.ram_used_gb.toFixed(1)}G
                  </span>
                )}
              </div>
            ) : (
              <>
            {/* Left side: Media indicator — click waveform to open Music tab directly */}
            <motion.div
              className="flex items-center flex-shrink-0 min-w-0 overflow-hidden"
              animate={{ width: showMediaInIdle ? 32 : 0 }}
              transition={idleSlotAnimations.transition}
            >
              <AnimatePresence mode="wait">
                {showMediaInIdle && (
                  <motion.div
                    key="media"
                    className="flex items-center flex-shrink-0"
                    initial={idleSlotAnimations.left.initial}
                    animate={idleSlotAnimations.left.animate}
                    exit={idleSlotAnimations.left.exit}
                    transition={idleSlotAnimations.transition}
                  >
                    <button
                      type="button"
                      aria-label="Open Media tab"
                      title={media?.title ? `Now playing: ${media.title}` : "Open Media controls"}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveTab("media");
                        expandPill();
                        triggerActivity();
                      }}
                      className="pointer-events-auto cursor-pointer p-1 -m-1 rounded hover:bg-white/10 transition-colors flex items-center"
                    >
                      <MediaIndicator isPlaying={true} />
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>

            {/* Center: Time and timer — layout so position animates when left/right slots appear or disappear */}
            <motion.div
              layout
              className="flex items-center justify-center gap-1.5 flex-1 min-w-0 overflow-hidden"
              transition={idleSlotAnimations.transition}
            >
              <AnimatePresence mode="wait">
                {hasTimerActive && !hasTimerAlert && (
                  <motion.div
                    key="timer"
                    className="flex items-center justify-center gap-1.5 min-w-0"
                    initial={idleSlotAnimations.center.initial}
                    animate={idleSlotAnimations.center.animate}
                    exit={idleSlotAnimations.center.exit}
                    transition={idleSlotAnimations.transition}
                  >
                    <span
                      className="tabular-nums flex-shrink-0"
                      style={{
                        color: effectiveAccentColor,
                        textShadow: `0 0 8px ${hexToRgba(effectiveAccentColor, 0.4)}`,
                      }}
                    >
                      {formatTime(timer.remainingSeconds)}
                    </span>
                    {isHovering && showMediaInIdle && media?.title && (
                      <span
                        className="text-[10px] font-medium text-white/65 truncate max-w-[68px]"
                        title={media.title}
                      >
                        · {media.title}
                      </span>
                    )}
                  </motion.div>
                )}
                {hasTimerAlert && (
                  <motion.span
                    key="alert"
                    className="text-red-400"
                    style={{ textShadow: "0 0 8px rgba(239, 68, 68, 0.5)" }}
                    initial={idleSlotAnimations.center.initial}
                    animate={{
                      ...idleSlotAnimations.center.animate,
                      // Steady opacity under reduced motion — no perpetual blink.
                      opacity: reducedMotion ? 1 : [1, 0.5, 1],
                    }}
                    exit={idleSlotAnimations.center.exit}
                    transition={{
                      ...idleSlotAnimations.transition,
                      ...(reducedMotion ? {} : { opacity: { duration: 1, repeat: Infinity } }),
                    }}
                  >
                    Done!
                  </motion.span>
                )}
                {!hasTimerActive && !hasTimerAlert && (
                  <motion.span
                    key="time"
                    className="inline-flex items-baseline"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                    initial={idleSlotAnimations.center.initial}
                    animate={idleSlotAnimations.center.animate}
                    exit={idleSlotAnimations.center.exit}
                    transition={idleSlotAnimations.transition}
                  >
                    {time.length > 0 ? (
                      <>
                        <span style={{ color: effectiveAccentColor, textShadow: `0 0 10px ${hexToRgba(effectiveAccentColor, 0.5)}` }}>
                          {time[0]}
                        </span>
                        <span style={{ color: "#ffffff", textShadow: "0 1px 2px rgba(0,0,0,0.3)" }}>
                          {time.slice(1)}
                        </span>
                        {timePeriod && (
                          <span className="text-[8px] font-semibold tracking-wide text-white/65 ml-0.5 self-center">
                            {timePeriod}
                          </span>
                        )}
                      </>
                    ) : (
                      <span style={{ color: "#ffffff" }}>{time}</span>
                    )}
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.div>

            {/* Right side: Privacy dots + Battery + Notification badge */}
            <motion.div
              className="flex items-center justify-end flex-shrink-0 overflow-hidden gap-1"
              animate={{
                width:
                  (hasPrivacyAlert && !showSplitPill ? 20 : 0) +
                  (showBatteryInIdle && hasNotificationBadge && !showSplitPill ? (isHovering ? 74 : 48) :
                  showBatteryInIdle ? (isHovering ? 48 : 22) :
                  hasNotificationBadge && !showSplitPill ? 28 :
                  0),
              }}
              transition={idleSlotAnimations.transition}
            >
              {hasPrivacyAlert && !showSplitPill && (
                <div className="flex items-center gap-1" title={`${privacy.camera_active ? "Camera" : ""}${privacy.camera_active && privacy.mic_active ? " & " : ""}${privacy.mic_active ? "Mic" : ""} in use`}>
                  {privacy.camera_active && (
                    <Camera className="w-3 h-3 text-emerald-400" strokeWidth={2} />
                  )}
                  {privacy.mic_active && (
                    <Mic className="w-3 h-3 text-amber-400" strokeWidth={2} />
                  )}
                </div>
              )}
              <AnimatePresence mode="wait">
                {showBatteryInIdle && (
                  <BatteryIndicator
                    key="battery"
                    battery={battery}
                    isLow={isBatteryLow}
                    isCritical={isBatteryCritical}
                    showPercent={isHovering}
                  />
                )}
              </AnimatePresence>
              <AnimatePresence mode="wait">
                {hasNotificationBadge && !showSplitPill && totalNotificationsCount > 0 && (
                  <NotificationIndicator
                    key="notification-badge"
                    count={totalNotificationsCount}
                    appName={
                      notifications[0]?.appName ||
                      bifrost.snapshot.phoneNotifications[0]?.appName ||
                      "Phone"
                    }
                    isNew={isNewNotification}
                    layoutId={undefined}
                  />
                )}
              </AnimatePresence>
            </motion.div>
              </>
            )}
          </div>

          {/* Recent 5 apps quick-switch row INSIDE the pill container under the time */}
          <AnimatePresence>
            {showRecentAppsDock && !fileShelf.isDraggingFile && (
              <motion.div
                key="recent-apps-inside-dock"
                className="w-full flex items-center justify-center gap-2 px-3 pb-2 pt-0.5 pointer-events-auto"
                initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.96 }}
                transition={reducedMotion ? { duration: 0.08 } : springConfig.snappy}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                {recentApps.map((app) => {
                  const isPinned = appSettings.layout.pinned_apps.some(
                    (p) => p.path.toLowerCase() === app.exePath.toLowerCase()
                  );
                  return (
                    <motion.button
                      key={app.id}
                      type="button"
                      title={`${app.name}${app.title ? ` — ${app.title}` : ""} (Right-click for options)`}
                      aria-label={`Switch to ${app.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setAppMenuState(null);
                        void focusRecentApp(app);
                        handleMouseLeave();
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setAppMenuState({ app, x: e.clientX, y: e.clientY });
                      }}
                      whileHover={reducedMotion ? undefined : { scale: 1.08 }}
                      whileTap={reducedMotion ? undefined : { scale: 0.94 }}
                      transition={springConfig.snappy}
                      className="relative w-8 h-8 rounded-lg bg-white/[0.07] hover:bg-white/[0.16] border border-white/10 hover:border-white/25 flex items-center justify-center transition-colors flex-shrink-0"
                    >
                      {app.iconDataUrl ? (
                        <img
                          src={app.iconDataUrl}
                          alt={app.name}
                          className="w-4 h-4 object-contain pointer-events-none select-none"
                          draggable={false}
                        />
                      ) : (
                        <AppWindow className="w-4 h-4 text-white/80" strokeWidth={1.75} />
                      )}
                      {isPinned && (
                        <span
                          className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full border border-[#09090B]"
                          style={{ backgroundColor: effectiveAccentColor }}
                        />
                      )}
                    </motion.button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* Content area - only show when expanded */}
      <AnimatePresence>
        {isExpanded && (
          <motion.div
            ref={expandedContentRef}
            className="absolute inset-0 flex flex-col p-2.5"
            role="region"
            aria-label="Bifrost expanded content"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: panelTransitionDuration }}
          >
            {/* Header row with time - time as single unit */}
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-pill-md">
                <img
                  src="/bifrost-192.png"
                  alt="Bifrost"
                  className="w-6 h-6 rounded-md object-cover border border-white/15 flex-shrink-0"
                />
                <span className="text-white font-display text-pill-md font-semibold tracking-wider">BIFROST</span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={tuckForFiveSeconds}
                  title="Tuck island for 5s to click behind it"
                  aria-label="Tuck island for 5 seconds"
                  className="w-5 h-5 rounded-md bg-white/5 hover:bg-white/15 text-zinc-400 hover:text-white flex items-center justify-center transition-colors"
                >
                  <ChevronUp className="w-3.5 h-3.5" strokeWidth={1.75} />
                </button>
                <span
                  className="text-pill-md font-medium text-white tabular-nums"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {time}:{seconds}
                  {timePeriod ? ` ${timePeriod}` : ""}
                </span>
              </div>
            </div>

            {/* Tab Navigation */}
            <div 
              className="flex gap-pill-xs mb-1.5 p-pill-xs bg-[#121216] border border-white/10 rounded-pill-md"
              role="tablist"
              aria-label="Bifrost modules"
            >
              {safeTabs.map(tab => {
                const TabIcon = tab.Icon;
                const totalNotifs = notifications.length + bifrost.snapshot.phoneNotifications.length;
                return (
                <motion.button
                  key={tab.id}
                  id={`tab-${tab.id}`}
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  aria-controls={`panel-${tab.id}`}
                  aria-label={tab.id === "notifications" && totalNotifs > 0 ? `Notifications (${totalNotifs} unread)` : tab.ariaLabel}
                  tabIndex={activeTab === tab.id ? 0 : -1}
                  className={`relative flex-1 py-1 px-0.5 rounded-md text-[11px] font-medium transition-colors flex items-center justify-center gap-1 border ${
                    activeTab === tab.id
                      ? ""
                      : "text-zinc-400 hover:text-white border-transparent"
                  }`}
                  style={
                    activeTab === tab.id
                      ? {
                          backgroundColor: `color-mix(in srgb, ${effectiveAccentColor} 16%, transparent)`,
                          color: effectiveAccentColor,
                          borderColor: `color-mix(in srgb, ${effectiveAccentColor} 35%, transparent)`,
                        }
                      : undefined
                  }
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setActiveTab(tab.id);
                    }
                  }}
                  {...microInteractions.button}
                >
                  <TabIcon className="w-3 h-3 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span className="hidden sm:inline truncate">{tab.label}</span>
                  {tab.hasBadge && totalNotifs > 0 && (
                    <span 
                      className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full text-[9px] font-bold flex items-center justify-center tabular-nums"
                      style={{
                        backgroundColor: effectiveAccentColor,
                        color: "#09090B",
                      }}
                      aria-label={`${totalNotifs} notifications`}
                    >
                      {totalNotifs > 9 ? "9+" : totalNotifs}
                    </span>
                  )}
                </motion.button>
              );
              })}
            </div>

            {/* Main content area - Tabbed modules */}
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden w-full">
              <AnimatePresence mode="wait">
                {activeTab === "timer" && (
                  <motion.div
                    key="timer"
                    id="panel-timer"
                    role="tabpanel"
                    aria-labelledby="tab-timer"
                    className="overflow-y-auto flex-1 min-h-0"
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 20 }}
                    transition={{ duration: panelTransitionDuration }}
                  >
                    <TimerExpanded
                      timer={timer}
                      stats={timerStats}
                      categories={timerCategories}
                      selectedCategory={selectedTimerCategory}
                      onSelectCategory={setSelectedTimerCategory}
                      presets={presets}
                      formatTime={formatTime}
                      progress={timerProgress}
                      onStart={startTimerWithNotification}
                      onPause={pauseTimer}
                      onResume={resumeTimer}
                      onStop={stopTimer}
                      onDismiss={handleDismissAlert}
                    />
                  </motion.div>
                )}

                {activeTab === "media" && (
                  <motion.div
                    key="media"
                    id="panel-media"
                    role="tabpanel"
                    aria-labelledby="tab-media"
                    className="overflow-y-auto flex-1 min-h-0"
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 20 }}
                    transition={{ duration: panelTransitionDuration }}
                  >
                    <MediaExpanded
                      media={media}
                      recentSources={recentSources}
                      timeline={timeline}
                      playbackInfo={playbackInfo}
                      accentColor={effectiveAccentColor}
                      installedPlayers={installedPlayers}
                      isScanningPlayers={isScanningPlayers}
                      onScanPlayers={scanInstalledPlayers}
                      onLaunchPlayer={launchMediaPlayer}
                      onPlayPause={playPause}
                      onNext={mediaNext}
                      onPrevious={mediaPrevious}
                      onToggleRepeat={toggleRepeat}
                      onToggleShuffle={toggleShuffle}
                      onPauseOthers={pauseOtherSessions}
                      onSeek={seekTo}
                    />
                  </motion.div>
                )}

                {activeTab === "notifications" && (
                  <motion.div
                    key="notifications"
                    id="panel-notifications"
                    role="tabpanel"
                    aria-labelledby="tab-notifications"
                    className="overflow-y-auto flex-1 min-h-0"
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 20 }}
                    transition={{ duration: panelTransitionDuration }}
                  >
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <h2 className="text-white/90 text-[13px] font-medium uppercase tracking-wider">
                          {notificationsView === "live" ? "Recent Notifications" : "Notification History"}
                        </h2>
                        <div className="flex items-center gap-1.5">
                          <div className="rounded bg-white/10 p-[2px] flex items-center">
                            <button
                              type="button"
                              className={`px-1.5 py-0.5 text-[10px] rounded ${notificationsView === "live" ? "bg-white/20 text-white" : "text-white/70"}`}
                              aria-label="Show live notifications"
                              aria-pressed={notificationsView === "live"}
                              onClick={() => setNotificationsView("live")}
                            >
                              Live
                            </button>
                            <button
                              type="button"
                              className={`px-1.5 py-0.5 text-[10px] rounded ${notificationsView === "history" ? "bg-white/20 text-white" : "text-white/70"}`}
                              aria-label="Show notification history"
                              aria-pressed={notificationsView === "history"}
                              onClick={() => setNotificationsView("history")}
                            >
                              History
                            </button>
                          </div>
                          {(notificationsView === "live"
                            ? notifications.length +
                              bifrost.snapshot.phoneNotifications.filter((pn) => !pn.ongoing).length
                            : notificationHistory.length) > 0 && (
                          <motion.button
                            type="button"
                            className="px-2 py-0.5 rounded text-[10px] bg-white/10 text-white/70 hover:text-white/90 hover:bg-white/15 transition-colors"
                            onClick={() => {
                              if (notificationsView === "live") {
                                notifications.slice(0, 30).forEach((n) => dismissNotification(n.id));
                                bifrost.snapshot.phoneNotifications
                                  .filter((pn) => !pn.ongoing)
                                  .forEach((pn) => {
                                    void bifrost.dismissPhoneNotification(pn.deviceId, pn.key);
                                  });
                              } else {
                                clearNotificationHistory();
                              }
                            }}
                            {...microInteractions.button}
                          >
                            {notificationsView === "live" ? "Clear all" : "Clear history"}
                          </motion.button>
                        )}
                        </div>
                      </div>
                      {bifrost.snapshot.phoneNotifications.length > 0 && notificationsView === "live" && (
                        <div className="flex flex-col gap-1 mb-2">
                          <span
                            className="text-[10px] uppercase tracking-wider"
                            style={{ color: effectiveAccentColor }}
                          >
                            From Phone ({bifrost.snapshot.phoneNotifications.length})
                          </span>
                          {bifrost.snapshot.phoneNotifications.map((pn) => {
                            const replyOpen =
                              notifReplyTarget?.deviceId === pn.deviceId &&
                              notifReplyTarget?.key === pn.key;
                            return (
                              <motion.div
                                key={`${pn.deviceId}:${pn.key}`}
                                drag={pn.ongoing ? false : "x"}
                                dragConstraints={{ left: -120, right: 120 }}
                                dragElastic={0.25}
                                dragSnapToOrigin
                                onPointerDown={(e) => e.stopPropagation()}
                                onDragEnd={(_, info) => {
                                  if (!pn.ongoing && (Math.abs(info.offset.x) > 65 || Math.abs(info.velocity.x) > 320)) {
                                    void bifrost.dismissPhoneNotification(pn.deviceId, pn.key);
                                  }
                                }}
                                className="rounded-lg border bg-[#121216] p-2 flex flex-col gap-1.5"
                                style={{
                                  borderColor: `color-mix(in srgb, ${effectiveAccentColor} 28%, transparent)`,
                                }}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5">
                                      <span
                                        className="px-1 py-0.5 rounded text-[9px] font-semibold uppercase"
                                        style={{
                                          backgroundColor: `color-mix(in srgb, ${effectiveAccentColor} 16%, transparent)`,
                                          color: effectiveAccentColor,
                                        }}
                                      >
                                        Phone
                                      </span>
                                      <span className="text-[11px] font-semibold text-white truncate">
                                        {pn.appName}
                                      </span>
                                    </div>
                                    {pn.title && (
                                      <div className="text-[11px] text-zinc-200 truncate mt-0.5">{pn.title}</div>
                                    )}
                                    {pn.text && (
                                      <div className="text-[10px] text-zinc-400 line-clamp-2">{pn.text}</div>
                                    )}
                                  </div>
                                  {!pn.ongoing && (
                                    <button
                                      type="button"
                                      onClick={() => bifrost.dismissPhoneNotification(pn.deviceId, pn.key)}
                                      className="px-1.5 py-0.5 rounded text-[10px] text-zinc-400 hover:text-white hover:bg-white/10"
                                    >
                                      Dismiss
                                    </button>
                                  )}
                                </div>

                                {pn.actions.length > 0 && (
                                  <div className="flex flex-wrap gap-1">
                                    {pn.actions.map((act) => (
                                      <button
                                        key={act.id}
                                        type="button"
                                        disabled={notifActionBusy}
                                        onClick={() => {
                                          if (act.reply) {
                                            if (replyOpen && notifReplyTarget?.actionId === act.id) {
                                              setNotifReplyTarget(null);
                                            } else {
                                              setNotifReplyTarget({
                                                deviceId: pn.deviceId,
                                                key: pn.key,
                                                actionId: act.id,
                                              });
                                              setNotifReplyText("");
                                            }
                                          } else {
                                            setNotifActionBusy(true);
                                            void bifrost
                                              .runNotificationAction(pn.deviceId, pn.key, act.id)
                                              .finally(() => setNotifActionBusy(false));
                                          }
                                        }}
                                        style={
                                          act.reply
                                            ? {
                                                borderColor: `color-mix(in srgb, ${effectiveAccentColor} 40%, transparent)`,
                                                backgroundColor: `color-mix(in srgb, ${effectiveAccentColor} 14%, transparent)`,
                                                color: effectiveAccentColor,
                                              }
                                            : undefined
                                        }
                                        className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors ${
                                          act.reply
                                            ? "hover:opacity-90"
                                            : "border-white/15 bg-white/5 text-zinc-300 hover:bg-white/10"
                                        }`}
                                      >
                                        {act.title}
                                      </button>
                                    ))}
                                  </div>
                                )}

                                {replyOpen && notifReplyTarget && (
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="text"
                                      value={notifReplyText}
                                      onChange={(e) => setNotifReplyText(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter" && notifReplyText.trim() && !notifActionBusy) {
                                          e.preventDefault();
                                          setNotifActionBusy(true);
                                          void bifrost
                                            .runNotificationAction(
                                              pn.deviceId,
                                              pn.key,
                                              notifReplyTarget.actionId,
                                              notifReplyText.trim()
                                            )
                                            .then((ok) => {
                                              if (ok) {
                                                setNotifReplyTarget(null);
                                                setNotifReplyText("");
                                              }
                                            })
                                            .finally(() => setNotifActionBusy(false));
                                        }
                                      }}
                                      placeholder="Write a reply..."
                                      className="flex-1 h-7 px-2 rounded bg-[#09090B] border border-white/15 text-[11px] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/35"
                                    />
                                    <button
                                      type="button"
                                      disabled={notifActionBusy || !notifReplyText.trim()}
                                      onClick={() => {
                                        setNotifActionBusy(true);
                                        void bifrost
                                          .runNotificationAction(
                                            pn.deviceId,
                                            pn.key,
                                            notifReplyTarget.actionId,
                                            notifReplyText.trim()
                                          )
                                          .then((ok) => {
                                            if (ok) {
                                              setNotifReplyTarget(null);
                                              setNotifReplyText("");
                                            }
                                          })
                                          .finally(() => setNotifActionBusy(false));
                                      }}
                                      style={{
                                        backgroundColor: effectiveAccentColor,
                                        color: "#09090B",
                                      }}
                                      className="h-7 px-2.5 rounded text-[10px] font-semibold disabled:opacity-40"
                                    >
                                      {notifActionBusy ? "..." : "Send"}
                                    </button>
                                  </div>
                                )}
                              </motion.div>
                            );
                          })}
                        </div>
                      )}
                      <NotificationsList
                        notifications={notificationsView === "live" ? notifications : notificationHistory}
                        hasAccess={hasNotificationAccess}
                        onDismiss={dismissNotification}
                        onActivate={async (id) => {
                          try {
                            const caps = await platformApi.getCapabilities();
                            if (!caps.notifications) return;
                            const notif = notifications.find(n => n.id === id);
                            if (notif?.aumid) {
                              await platformApi.activateAppByAumid(notif.aumid);
                            } else {
                              await platformApi.activateNotification(id);
                            }
                            dismissNotification(id);
                            handleClickOutside();
                          } catch (_) { /* ignore */ }
                        }}
                      />
                    </div>
                  </motion.div>
                )}

                {activeTab === "link" && (
                  <motion.div
                    key="link"
                    id="panel-link"
                    role="tabpanel"
                    aria-labelledby="tab-link"
                    className="w-full h-full min-h-0 flex flex-col overflow-y-auto"
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 20 }}
                    transition={{ duration: panelTransitionDuration }}
                  >
                    <LinkMirrorModule
                      snapshot={bifrost.snapshot}
                      busy={bifrost.busy}
                      error={bifrost.error}
                      onStartQrPairing={bifrost.startQrPairing}
                      onCancelPairing={bifrost.cancelPairing}
                      onPairNearby={bifrost.pairNearby}
                      onConfirmSas={bifrost.confirmSas}
                      onUnpair={bifrost.unpair}
                      onRefresh={bifrost.refreshDevices}
                      onReconnectPeer={bifrost.reconnectPeer}
                      onStartMirror={bifrost.startMirror}
                      onStopMirror={bifrost.stopMirror}
                      onSetRemoteInput={bifrost.setRemoteInput}
                    />
                  </motion.div>
                )}

                {activeTab === "calls" && (
                  <motion.div
                    key="calls"
                    id="panel-calls"
                    role="tabpanel"
                    aria-labelledby="tab-calls"
                    className="w-full h-full min-h-0 flex flex-col overflow-y-auto"
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 20 }}
                    transition={{ duration: panelTransitionDuration }}
                  >
                    <CallsModule
                      activePeerId={activeLinkedPeerId}
                      activeCall={bifrost.snapshot.activeCall}
                      accentColor={effectiveAccentColor}
                    />
                  </motion.div>
                )}

                {activeTab === "clipboard" && (
                  <motion.div
                    key="clipboard"
                    id="panel-clipboard"
                    role="tabpanel"
                    aria-labelledby="tab-clipboard"
                    className="w-full h-full min-h-0 flex flex-col overflow-y-auto"
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 20 }}
                    transition={{ duration: panelTransitionDuration }}
                  >
                    <ClipboardModule
                      items={clipboardVault.items}
                      peers={bifrost.snapshot.peers}
                      syncEnabled={clipboardVault.syncEnabled}
                      query={clipboardVault.query}
                      statusMessage={clipboardVault.statusMessage}
                      statusIsError={clipboardVault.statusIsError}
                      onQueryChange={clipboardVault.setQuery}
                      onToggleSync={clipboardVault.toggleSync}
                      onCopyItem={clipboardVault.copyItem}
                      onPushToPhone={clipboardVault.pushTextToPhone}
                      onPinItem={clipboardVault.pinItem}
                      onDeleteItem={clipboardVault.deleteItem}
                      onClearHistory={clipboardVault.clearHistory}
                    />
                  </motion.div>
                )}

                {activeTab === "shelf" && (
                  <motion.div
                    key="shelf"
                    id="panel-shelf"
                    role="tabpanel"
                    aria-labelledby="tab-shelf"
                    className="w-full h-full min-h-0 flex flex-col overflow-y-auto"
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 20 }}
                    transition={{ duration: panelTransitionDuration }}
                  >
                    <FileShelfModule
                      items={fileShelf.items}
                      targets={fileShelf.targets}
                      peers={bifrost.snapshot.peers}
                      latestTransfer={bifrost.latestTransfer}
                      isDraggingFile={fileShelf.isDraggingFile}
                      recentDroppedPaths={fileShelf.lastDroppedPaths}
                      onDismissRecentDrop={fileShelf.clearLastDroppedPaths}
                      error={fileShelf.error ?? bifrost.error}
                      onSendToPhone={bifrost.sendFiles}
                      onRemoveItem={fileShelf.removeItem}
                      onClearShelf={fileShelf.clearShelf}
                      onShareNative={fileShelf.shareNative}
                      onSendToTarget={fileShelf.sendToTarget}
                      onSaveTarget={fileShelf.saveTarget}
                      onRemoveTarget={fileShelf.removeTarget}
                      onOpenDownloads={fileShelf.openDownloads}
                    />
                  </motion.div>
                )}

                {activeTab === "settings" && (
                  <motion.div
                    key="settings"
                    id="panel-settings"
                    role="tabpanel"
                    aria-labelledby="tab-settings"
                    className="overflow-y-auto flex-1 min-h-0"
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 20 }}
                    transition={{ duration: panelTransitionDuration }}
                  >
                    {/* Live CPU/RAM monitor — only polls while this tab is open. */}
                    <SystemMonitor enabled={activeTab === "settings"} accentColor={effectiveAccentColor} />
                    <QuickSettings
                      volume={volume}
                      onVolumeChange={setVolume}
                      onMuteToggle={toggleMute}
                      brightness={brightness}
                      onBrightnessChange={setBrightness}
                      audioDevices={audioDevices}
                      defaultAudioDevice={defaultAudioDevice}
                      audioSessions={audioSessions}
                      onSessionVolumeChange={setSessionVolume}
                      onSessionMuteToggle={setSessionMute}
                      autoStartEnabled={autoStartEnabled}
                      onAutoStartToggle={() => fireAndForget(setAutoStartEnabled(!autoStartEnabled), "autostart toggle")}
                      showInFullscreen={appSettings.behavior.show_in_fullscreen}
                      onShowInFullscreenToggle={() =>
                        fireAndForget(
                          updateSettings({ behavior: { show_in_fullscreen: !appSettings.behavior.show_in_fullscreen } }),
                          "fullscreen visibility toggle"
                        )
                      }
                      timeFormat={appSettings.behavior.time_format}
                      onTimeFormatChange={(format) =>
                        fireAndForget(
                          updateSettings({ behavior: { time_format: format } }),
                          "time format toggle"
                        )
                      }
                      userName={appSettings.behavior.user_name}
                      onUserNameChange={(name) =>
                        fireAndForget(
                          updateSettings({ behavior: { user_name: name } }),
                          "user name update"
                        )
                      }
                      toggleShortcut={appSettings.behavior.toggle_shortcut}
                      onToggleShortcutChange={(shortcut) =>
                        fireAndForget(
                          (async () => {
                            await tauriInvoke("update_toggle_shortcut", { shortcut });
                            await updateSettings({ behavior: { toggle_shortcut: shortcut } });
                          })(),
                          "toggle shortcut update"
                        )
                      }
                      updater={updater}
                      layoutSettings={appSettings.layout}
                      onLayoutChange={(layoutPatch) => fireAndForget(updateSettings({ layout: layoutPatch }), "layout change")}
                      onTuckIsland={tuckForFiveSeconds}
                      appearance={appearance}
                      motionSettings={{
                        animationSpeed: appSettings.motion.animation_speed,
                        onAnimationSpeedChange: (speed) =>
                          fireAndForget(updateSettings({ motion: { animation_speed: speed } }), "animation speed change"),
                      }}
                    />
                  </motion.div>
                )}

                {activeTab === "productivity" && (
                  <motion.div
                    key="productivity"
                    id="panel-productivity"
                    role="tabpanel"
                    aria-labelledby="tab-productivity"
                    className="w-full h-full min-h-0 flex flex-col overflow-y-auto"
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 20 }}
                    transition={{ duration: panelTransitionDuration }}
                  >
                    <ProductivityModule
                      state={productivity}
                      onAddTask={addTask}
                      onToggleTask={toggleTask}
                      onRemoveTask={removeTask}
                      onClearCompleted={clearCompletedTasks}
                      onAddNote={addNote}
                      onUpdateNote={updateNote}
                      onRemoveNote={removeNote}
                      onAddEvent={addAgendaEvent}
                      onExportBackup={async () => {
                        const result = await exportBackup();
                        announce(result?.valid ? "Productivity backup exported." : `Backup export failed.${describeBackupConflicts(result)}`);
                      }}
                      onPreviewImport={async () => {
                        const result = await importBackup("preview");
                        announce(result?.valid ? "Backup preview valid, ready to apply." : `Backup preview has conflicts.${describeBackupConflicts(result)}`);
                      }}
                      onApplyImport={async () => {
                        const result = await importBackup("apply");
                        announce(result?.valid ? "Backup applied." : `Backup not applied.${describeBackupConflicts(result)}`);
                      }}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Footer with date */}
            <div className="flex items-center justify-center pt-pill-md mt-pill-xs border-t border-pill-border flex-shrink-0">
              <span className="text-pill-muted text-pill-base">{dateStr}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {appMenuState && (
        <div
          className="fixed inset-0 z-[130]"
          onClick={(e) => {
            e.stopPropagation();
            setAppMenuState(null);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setAppMenuState(null);
          }}
        >
          <div
            className="absolute min-w-[148px] rounded-md border border-white/15 bg-[#0D0E12]/95 backdrop-blur-md p-1 shadow-xl flex flex-col gap-0.5"
            style={{ left: Math.max(8, appMenuState.x - 40), top: appMenuState.y + 4 }}
            onClick={(e) => e.stopPropagation()}
          >
            {(() => {
              const targetApp = appMenuState.app;
              const isPinned = appSettings.layout.pinned_apps.some(
                (p) => p.path.toLowerCase() === targetApp.exePath.toLowerCase()
              );
              return (
                <>
                  <button
                    type="button"
                    className="w-full text-left text-[11px] text-white/90 px-2 py-1.5 rounded hover:bg-white/10 flex items-center gap-1.5"
                    onClick={() => {
                      const nextPinned = isPinned
                        ? appSettings.layout.pinned_apps.filter(
                            (p) => p.path.toLowerCase() !== targetApp.exePath.toLowerCase()
                          )
                        : [
                            ...appSettings.layout.pinned_apps,
                            {
                              name: targetApp.name,
                              path: targetApp.exePath,
                              icon_data_url: targetApp.iconDataUrl ?? null,
                            },
                          ];
                      fireAndForget(
                        updateSettings({ layout: { pinned_apps: nextPinned } }).then(() =>
                          refreshRecentApps()
                        ),
                        "pin app toggle"
                      );
                      setAppMenuState(null);
                    }}
                  >
                    <Pin className="w-3 h-3" strokeWidth={1.75} />
                    <span>{isPinned ? "Unpin from Bifrost" : "Pin to Bifrost"}</span>
                  </button>
                  {targetApp.hwnd > 0 && (
                    <button
                      type="button"
                      className="w-full text-left text-[11px] text-rose-300 px-2 py-1.5 rounded hover:bg-rose-500/15 flex items-center gap-1.5"
                      onClick={() => {
                        fireAndForget(
                          tauriInvoke("close_recent_app", { hwnd: targetApp.hwnd }).then(() =>
                            refreshRecentApps()
                          ),
                          "close recent app"
                        );
                        setAppMenuState(null);
                      }}
                    >
                      <X className="w-3 h-3" strokeWidth={1.75} />
                      <span>Close window</span>
                    </button>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      )}

      {contextMenu.isOpen && (
        <div
          className="fixed inset-0 z-[120]"
          onClick={closeContextMenu}
          onContextMenu={(e) => {
            e.preventDefault();
            closeContextMenu();
          }}
        >
          <div
            className="absolute min-w-[150px] rounded-md border border-white/15 bg-black/85 backdrop-blur-md p-1.5"
            style={{ left: contextMenu.x, top: contextMenu.y }}
          >
            <button
              type="button"
              className="w-full text-left text-[11px] text-white/85 px-2 py-1 rounded hover:bg-white/10"
              onClick={() => {
                void triggerWorkflowAction("toggle_expand");
                closeContextMenu();
              }}
            >
              {isExpanded ? "Collapse" : "Expand"}
            </button>
            <button
              type="button"
              className="w-full text-left text-[11px] text-white/85 px-2 py-1 rounded hover:bg-white/10"
              onClick={() => {
                tuckForFiveSeconds();
                closeContextMenu();
              }}
            >
              Tuck away (5s)
            </button>
            <button
              type="button"
              className="w-full text-left text-[11px] text-white/85 px-2 py-1 rounded hover:bg-white/10"
              onClick={() => {
                void triggerWorkflowAction("open_productivity_tab");
                closeContextMenu();
              }}
            >
              Open productivity
            </button>
            {isExpanded && (
              <>
                <button
                  type="button"
                  className="w-full text-left text-[11px] text-white/85 px-2 py-1 rounded hover:bg-white/10"
                  onClick={() => {
                    goToTab(-1);
                    closeContextMenu();
                  }}
                >
                  Previous tab
                </button>
                <button
                  type="button"
                  className="w-full text-left text-[11px] text-white/85 px-2 py-1 rounded hover:bg-white/10"
                  onClick={() => {
                    goToTab(1);
                    closeContextMenu();
                  }}
                >
                  Next tab
                </button>
              </>
            )}
          </div>
        </div>
      )}

    </motion.div>
    </>
  );
}
