import { motion, AnimatePresence } from "motion/react";
import { useMemo, useCallback, useEffect, useState } from "react";
import type { SystemNotification } from "../../../hooks/useNotifications";
import { notificationAnimations, microInteractions, PILL_DURATION_FAST, gpuLayerHints, prefersReducedMotion } from "../animations";

// =============================================================================
// Shared Utilities
// =============================================================================

// =============================================================================
// Color Cache for Memory Optimization
// =============================================================================

// Simple hash function for consistent color assignment
const hashString = (str: string): number => {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  return Math.abs(hash);
};

// Color arrays
const gradientColors = [
  "from-cyan-500/35 to-cyan-600/25",
  "from-blue-500/35 to-blue-600/25",
  "from-violet-500/35 to-violet-600/25",
  "from-amber-500/35 to-amber-600/25",
  "from-orange-500/35 to-orange-600/25",
  "from-rose-500/35 to-rose-600/25",
];

const accentColors = [
  { hex: "#22d3ee", rgb: "34, 211, 238" },   // cyan
  { hex: "#3b82f6", rgb: "59, 130, 246" },   // blue
  { hex: "#a78bfa", rgb: "167, 139, 250" },  // violet
  { hex: "#f59e0b", rgb: "245, 158, 11" },   // amber
  { hex: "#f97316", rgb: "249, 115, 22" },   // orange
  { hex: "#f43f5e", rgb: "244, 63, 94" },    // rose
];

const solidColors = [
  "bg-cyan-500", "bg-blue-500", "bg-violet-500",
  "bg-amber-500", "bg-orange-500", "bg-rose-500",
];

// Cache for computed colors to avoid repeated calculations
const colorCache = new Map<string, {
  gradient: string;
  accent: { hex: string; rgb: string };
  solid: string;
}>();

// Get app color based on app name hash (gradient version for toast/cards)
const getAppColorGradient = (name: string): string => {
  const cached = colorCache.get(name);
  if (cached) return cached.gradient;
  
  const result = gradientColors[hashString(name) % gradientColors.length];
  colorCache.set(name, { gradient: result, accent: accentColors[hashString(name) % accentColors.length], solid: solidColors[hashString(name) % solidColors.length] });
  return result;
};

// Get app accent color (hex for glows/borders)
const getAppAccentColor = (name: string): { hex: string; rgb: string } => {
  const cached = colorCache.get(name);
  if (cached) return cached.accent;
  
  const result = accentColors[hashString(name) % accentColors.length];
  colorCache.set(name, { gradient: gradientColors[hashString(name) % gradientColors.length], accent: result, solid: solidColors[hashString(name) % solidColors.length] });
  return result;
};

// Get app color (solid version for indicators)
const getAppColorSolid = (name: string): string => {
  const cached = colorCache.get(name);
  if (cached) return cached.solid;
  
  const result = solidColors[hashString(name) % solidColors.length];
  colorCache.set(name, { gradient: gradientColors[hashString(name) % gradientColors.length], accent: accentColors[hashString(name) % accentColors.length], solid: result });
  return result;
};

// Clear color cache periodically to prevent memory leaks
if (typeof window !== "undefined") {
  setInterval(() => {
    if (colorCache.size > 100) {
      colorCache.clear();
    }
  }, 60000); // Clear every minute if cache gets too large
}

// =============================================================================
// Notification Indicator (Shows in idle pill when notifications exist)
// =============================================================================

export type NotificationPhase = "idle" | "incoming" | "absorbing" | "showing";

interface NotificationIndicatorProps {
  count: number;
  appName: string;
  isNew?: boolean;
  layoutId?: string;
}

export function NotificationIndicator({
  count,
  appName,
  isNew = false,
  layoutId = "notification-badge"
}: NotificationIndicatorProps) {
  if (count === 0) return null;

  return (
    <motion.div
      {...(layoutId != null ? { layoutId } : {})}
      className="flex items-center gap-1"
      initial={notificationAnimations.badge.initial}
      animate={{
        ...notificationAnimations.badge.animate,
        ...(isNew ? { scale: [1, 1.15, 1] } : {}),
      }}
      exit={notificationAnimations.badge.exit}
      transition={notificationAnimations.spring}
    >
      {/* App icon */}
      <div className={`w-5 h-5 rounded-full ${getAppColorSolid(appName)} flex items-center justify-center`}>
        <span className="text-white text-[10px] font-bold uppercase">
            {appName.charAt(0)}
          </span>
      </div>
      {/* Count badge */}
      <div className="bg-red-500 rounded-full px-1.5 min-w-[20px] h-[20px] flex items-center justify-center">
        <span className="text-[11px] text-white font-medium">
          {count > 9 ? "9+" : count}
        </span>
      </div>
    </motion.div>
  );
}

// =============================================================================
// Notification Toast — Refined glass card with accent glow
// =============================================================================

interface PhoneActionOption {
  id: string;
  title: string;
  reply: boolean;
}

interface NotificationToastProps {
  notification: SystemNotification | null;
  source?: "PC" | "Phone";
  phoneActions?: PhoneActionOption[];
  onPhoneAction?: (actionId: string, reply?: string) => Promise<boolean>;
  onDismiss: () => void;
  onActivate?: (id: number) => void;
  onHoverChange?: (hovered: boolean) => void;
  phase?: NotificationPhase;
}

export function NotificationToast({
  notification,
  source = "PC",
  phoneActions = [],
  onPhoneAction,
  onDismiss,
  onActivate,
  onHoverChange,
  phase = "incoming",
}: NotificationToastProps) {
  const shouldShow = notification && (phase === "incoming" || phase === "absorbing");
  const [hovered, setHovered] = useState(false);
  const [replyActive, setReplyActive] = useState(false);

  useEffect(() => {
    if (!shouldShow) {
      setHovered(false);
      setReplyActive(false);
      onHoverChange?.(false);
      return;
    }
    onHoverChange?.(hovered || replyActive);
    return () => {
      onHoverChange?.(false);
    };
  }, [shouldShow, hovered, replyActive, onHoverChange]);

  return (
    <AnimatePresence mode="popLayout">
      {shouldShow && (
        <motion.div
          layoutId="notification-badge"
          className="z-50 overflow-visible cursor-grab active:cursor-grabbing"
          drag="x"
          dragConstraints={{ left: -140, right: 140 }}
          dragElastic={0.25}
          dragSnapToOrigin
          onPointerDown={(e) => e.stopPropagation()}
          onDragEnd={(_, info) => {
            if (Math.abs(info.offset.x) > 70 || Math.abs(info.velocity.x) > 350) {
              onDismiss();
            }
          }}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          initial={{ y: 30, opacity: 0, scale: 0.85 }}
          animate={
            phase === "absorbing"
              ? { y: -50, opacity: 0, scale: 0.3 }
              : { y: 0, opacity: 1, scale: 1 }
          }
          exit={{ y: -40, opacity: 0, scale: 0.4 }}
          transition={
            phase === "absorbing"
              ? notificationAnimations.absorptionSpring
              : {
                  type: "spring" as const,
                  stiffness: 380,
                  damping: 28,
                  mass: 0.8,
                }
          }
        >
          <ToastCard
            notification={notification}
            source={source}
            phoneActions={phoneActions}
            onPhoneAction={onPhoneAction}
            onReplyActiveChange={setReplyActive}
            phase={phase}
            onDismiss={onDismiss}
            onActivate={onActivate}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Inner card split out to keep motion wrapper clean */
function ToastCard({
  notification,
  source,
  phoneActions = [],
  onPhoneAction,
  onReplyActiveChange,
  phase,
  onDismiss,
  onActivate,
}: {
  notification: SystemNotification;
  source: "PC" | "Phone";
  phoneActions?: PhoneActionOption[];
  onPhoneAction?: (actionId: string, reply?: string) => Promise<boolean>;
  onReplyActiveChange?: (active: boolean) => void;
  phase: NotificationPhase;
  onDismiss: () => void;
  onActivate?: (id: number) => void;
}) {
  const accent = getAppAccentColor(notification.appName);
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [replyFocused, setReplyFocused] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    onReplyActiveChange?.(replyOpenId !== null || replyFocused || replyText.trim().length > 0);
  }, [replyOpenId, replyFocused, replyText, onReplyActiveChange]);

  useEffect(() => {
    return () => {
      onReplyActiveChange?.(false);
    };
  }, [onReplyActiveChange]);

  const submitReply = async (actionId: string) => {
    const trimmed = replyText.trim();
    if (!trimmed || !onPhoneAction || sending) return;
    setSending(true);
    const ok = await onPhoneAction(actionId, trimmed);
    setSending(false);
    if (ok) {
      setReplyText("");
      setReplyOpenId(null);
      onDismiss();
    }
  };

  return (
    <div
      className="relative w-[340px] rounded-2xl cursor-pointer overflow-hidden select-none"
      style={{
        background:
          "linear-gradient(135deg, rgba(22,22,26,0.96) 0%, rgba(32,32,38,0.94) 50%, rgba(18,18,22,0.97) 100%)",
        boxShadow: [
          `0 0 0 1px rgba(255,255,255,0.07)`,
          `0 8px 32px rgba(0,0,0,0.4)`,
          `0 2px 8px rgba(0,0,0,0.3)`,
          `0 0 20px rgba(${accent.rgb}, 0.08)`,
        ].join(", "),
        // No backdrop-filter: the gradient above is ~94-97% opaque so a blur is
        // near-invisible, and animating scale on a backdrop-filter element forces a
        // per-frame blur re-sample. Dropping it removes that cost on every toast.
      }}
      onClick={(e) => {
        e.stopPropagation();
        onActivate?.(notification.id);
        onDismiss();
      }}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          onActivate?.(notification.id);
          onDismiss();
        } else if (e.key === "Delete" || e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onDismiss();
        }
      }}
    >
      {/* Subtle top highlight */}
      <div
        className="absolute inset-x-0 top-0 h-px pointer-events-none"
        style={{
          background: `linear-gradient(90deg, transparent 10%, rgba(${accent.rgb}, 0.3) 50%, transparent 90%)`,
        }}
      />

      {/* Glass sheen */}
      <div
        className="absolute inset-0 pointer-events-none rounded-2xl"
        style={{
          background: "linear-gradient(180deg, rgba(255,255,255,0.06) 0%, transparent 40%)",
        }}
      />

      {/* Content */}
      <div className="relative flex items-start gap-3 px-3.5 py-3">
        {/* App icon with accent glow */}
        <motion.div
          className={`w-9 h-9 rounded-xl bg-gradient-to-br ${getAppColorGradient(notification.appName)} flex items-center justify-center flex-shrink-0`}
          style={{
            border: `1px solid rgba(${accent.rgb}, 0.25)`,
            boxShadow: `0 0 12px rgba(${accent.rgb}, 0.15)`,
          }}
          initial={{ scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 500, damping: 25, delay: 0.05 }}
        >
          <span className="text-white text-[13px] font-bold uppercase tracking-wide">
            {notification.appName.charAt(0)}
          </span>
        </motion.div>

        {/* Text content */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <motion.span
              className="text-[12px] font-semibold tracking-wide"
              style={{ color: accent.hex, textShadow: `0 0 8px rgba(${accent.rgb}, 0.3)` }}
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.25, delay: 0.08 }}
            >
              {notification.appName}
            </motion.span>
            <motion.span
              className="text-white/40 text-[10px] font-medium uppercase tracking-wider"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.3, delay: 0.15 }}
            >
              just now
            </motion.span>
            <span className="px-1.5 py-0.5 rounded bg-cyan-400/15 border border-cyan-400/30 text-cyan-300 text-[9px] font-semibold uppercase tracking-wider">
              {source}
            </span>
          </div>
          {/* Subtle accent unread indicator line */}
          <div
            className="h-[2px] w-10 rounded-full mt-1 mb-0.5 opacity-75"
            style={{ backgroundColor: "var(--bifrost-accent, #22D3EE)" }}
          />

          <motion.h4
            className="text-white text-[13px] font-semibold truncate mt-0.5 leading-snug"
            title={notification.title || undefined}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: 0.1 }}
          >
            {notification.title || "Notification"}
          </motion.h4>

          {notification.body && (
            <motion.p
              className="text-white/65 text-[12px] line-clamp-2 mt-0.5 leading-relaxed"
              title={notification.body}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: 0.15 }}
            >
              {notification.body}
            </motion.p>
          )}

          {phoneActions.length > 0 && onPhoneAction && (
            <div
              className="mt-2 flex flex-col gap-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex flex-wrap gap-1.5">
                {phoneActions.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    disabled={sending}
                    onClick={async (e) => {
                      e.stopPropagation();
                      if (act.reply) {
                        setReplyOpenId((prev) => (prev === act.id ? null : act.id));
                      } else {
                        setSending(true);
                        const ok = await onPhoneAction(act.id);
                        setSending(false);
                        if (ok) onDismiss();
                      }
                    }}
                    style={
                      act.reply
                        ? {
                            borderColor: "color-mix(in srgb, var(--bifrost-accent, #22D3EE) 40%, transparent)",
                            backgroundColor: "color-mix(in srgb, var(--bifrost-accent, #22D3EE) 16%, transparent)",
                            color: "var(--bifrost-accent, #22D3EE)",
                          }
                        : undefined
                    }
                    className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors ${
                      act.reply
                        ? "hover:opacity-90"
                        : "border-white/15 bg-white/10 text-zinc-200 hover:bg-white/15"
                    }`}
                  >
                    {act.title}
                  </button>
                ))}
              </div>

              {replyOpenId && (
                <div
                  className="flex items-center gap-1.5"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  <input
                    type="text"
                    autoFocus
                    value={replyText}
                    onFocus={() => setReplyFocused(true)}
                    onBlur={() => setReplyFocused(false)}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      setReplyText(e.target.value);
                    }}
                    onKeyUp={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void submitReply(replyOpenId);
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        setReplyOpenId(null);
                        setReplyFocused(false);
                      }
                    }}
                    placeholder="Type your reply..."
                    className="flex-1 h-7 px-2 rounded bg-[#09090B] border border-white/15 text-[11px] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/35"
                  />
                  <button
                    type="button"
                    disabled={sending || !replyText.trim()}
                    onClick={(e) => {
                      e.stopPropagation();
                      void submitReply(replyOpenId);
                    }}
                    onKeyDown={(e) => e.stopPropagation()}
                    style={{
                      backgroundColor: "var(--bifrost-accent, #22D3EE)",
                      color: "#09090B",
                    }}
                    className="h-7 px-2.5 rounded text-[10px] font-semibold disabled:opacity-40"
                  >
                    {sending ? "..." : "Send"}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Dismiss X button */}
        <motion.button
          className="min-w-[32px] min-h-[32px] -mr-1.5 -mt-1 rounded-full flex items-center justify-center text-white/30 hover:text-white/70 hover:bg-white/10 transition-colors flex-shrink-0"
          aria-label="Dismiss notification"
          tabIndex={0}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.3 }}
          onClick={(e) => {
            e.stopPropagation();
            onDismiss();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.stopPropagation();
              onDismiss();
            }
          }}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
          </svg>
        </motion.button>
      </div>

      {/* Auto-dismiss progress bar */}
      {phase === "incoming" && (
        <motion.div
          className="absolute bottom-0 left-0 h-[2px] w-full rounded-full"
          style={{
            transformOrigin: "left",
            background: `linear-gradient(90deg, rgba(${accent.rgb}, 0.6), rgba(${accent.rgb}, 0.2))`,
          }}
          // scaleX (compositor-only) instead of animating width (layout+paint each frame).
          initial={{ scaleX: 1 }}
          animate={prefersReducedMotion ? { scaleX: 1 } : { scaleX: 0 }}
          transition={prefersReducedMotion ? { duration: 0 } : { duration: 3.5, ease: "linear" }}
        />
      )}
    </div>
  );
}

// =============================================================================
// Notification Card (For list view)
// =============================================================================

interface NotificationCardProps {
  notification: SystemNotification;
  onDismiss: (id: number) => void | Promise<void>;
  onActivate?: (id: number) => void;
}

export function NotificationCard({ notification, onDismiss, onActivate }: NotificationCardProps) {
  // Memoize formatted time to avoid recalculation
  const formattedTime = useMemo(() => {
    const now = Date.now();
    const diff = now - notification.timestamp;
 
    if (diff < 60000) return "just now";
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
    return new Date(notification.timestamp).toLocaleDateString();
  }, [notification.timestamp]);

  const handleActivate = useCallback(() => {
    onActivate?.(notification.id);
  }, [onActivate, notification.id]);

  return (
    <motion.div
      className="bg-white/5 rounded-md p-2 hover:bg-white/[0.08] transition-colors group cursor-pointer"
      layout
      drag="x"
      dragConstraints={{ left: -120, right: 120 }}
      dragElastic={0.25}
      dragSnapToOrigin
      onPointerDown={(e) => e.stopPropagation()}
      onDragEnd={(_, info) => {
        if (Math.abs(info.offset.x) > 65 || Math.abs(info.velocity.x) > 320) {
          void onDismiss(notification.id);
        }
      }}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12, scale: 0.98 }}
      transition={{ duration: PILL_DURATION_FAST }}
      onClick={handleActivate}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleActivate();
        } else if (e.key === "Delete" || e.key === "Escape") {
          e.preventDefault();
          void onDismiss(notification.id);
        }
      }}
      role="button"
      tabIndex={0}
      style={gpuLayerHints.transformAndOpacity}
    >
      <div className="flex items-start gap-2">
        {/* App icon */}
        <div className={`w-6 h-6 rounded-md flex-shrink-0 ${getAppColorSolid(notification.appName)} flex items-center justify-center`}>
          <span className="text-white text-[10px] font-bold uppercase">
            {notification.appName.charAt(0)}
          </span>
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-pill-xs">
            <span
              className="text-pill-muted text-pill-sm truncate"
              title={notification.appName}
            >
              {notification.appName}
            </span>
            <span className="text-white/70 text-pill-xs flex-shrink-0">{formattedTime}</span>
          </div>
          <h4
            className="text-white text-pill-md font-medium truncate mt-pill-xs"
            title={notification.title || undefined}
          >
            {notification.title || "Notification"}
          </h4>
          {notification.body && (
            <p
              className="text-pill-muted text-pill-sm line-clamp-2 mt-pill-xs"
              title={notification.body}
            >
              {notification.body}
            </p>
          )}
        </div>

        {/* Dismiss button */}
        <motion.button
          className="min-w-[32px] min-h-[32px] -mr-1 -mt-1 rounded flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 transition-colors flex-shrink-0"
          aria-label="Dismiss notification"
          tabIndex={0}
          onClick={(e) => {
            e.stopPropagation();
            onDismiss(notification.id);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.stopPropagation();
              onDismiss(notification.id);
            }
          }}
          {...microInteractions.icon}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
          </svg>
        </motion.button>
      </div>
    </motion.div>
  );
}

// =============================================================================
// Notifications List
// =============================================================================

interface NotificationsListProps {
  notifications: SystemNotification[];
  hasAccess: boolean;
  onDismiss: (id: number) => void | Promise<void>;
  onActivate?: (id: number) => void;
}

export function NotificationsList({ notifications, hasAccess, onDismiss, onActivate }: NotificationsListProps) {
  const [expandedApps, setExpandedApps] = useState<Record<string, boolean>>({});
  const [actionMode, setActionMode] = useState<"normal" | "cleanup">("normal");

  if (!hasAccess) {
    return (
      <div className="flex flex-col items-center justify-center py-4 text-center">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" className="text-white/60 mb-1">
          <path d="M12 22c1.1 0 2-.9 2-2h-4a2 2 0 002 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z"/>
        </svg>
        <span className="text-white text-[13px]">Notification access required</span>
        <span className="text-white/75 text-[11px] mt-0.5">Enable in Windows Settings</span>
      </div>
    );
  }

  if (notifications.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-4 text-center">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" className="text-white/60 mb-1">
          <path d="M12 22c1.1 0 2-.9 2-2h-4a2 2 0 002 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z"/>
        </svg>
        <span className="text-white text-[13px]">No notifications</span>
        <span className="text-white/75 text-[11px] mt-0.5">All caught up!</span>
      </div>
    );
  }

  const groupedNotifications = notifications.reduce<Record<string, SystemNotification[]>>((acc, notification) => {
    if (!acc[notification.appName]) {
      acc[notification.appName] = [];
    }
    acc[notification.appName].push(notification);
    return acc;
  }, {});

  const groupedList = Object.entries(groupedNotifications).sort((a, b) => b[1].length - a[1].length);

  const toggleGroup = (appName: string) => {
    setExpandedApps((prev) => ({
      ...prev,
      [appName]: !(prev[appName] ?? true),
    }));
  };

  const clearGroup = (appName: string) => {
    const target = groupedNotifications[appName]?.slice(0, 20) ?? [];
    void Promise.allSettled(target.map((n) => Promise.resolve(onDismiss(n.id))));
  };

  const clearOldInGroup = (appName: string) => {
    const now = Date.now();
    const tenMinutes = 10 * 60 * 1000;
    const target = (groupedNotifications[appName] ?? [])
      .filter((n) => now - n.timestamp > tenMinutes)
      .slice(0, 15);
    void Promise.allSettled(target.map((n) => Promise.resolve(onDismiss(n.id))));
  };

  return (
    <div className="flex flex-col gap-1.5 max-h-52 overflow-y-auto pr-0.5">
      <div className="flex items-center justify-end mb-1">
        <button
          type="button"
          className={`text-[10px] px-1.5 py-0.5 rounded transition-colors ${
            actionMode === "cleanup"
              ? "bg-white/20 text-white"
              : "bg-white/10 text-white/70 hover:text-white hover:bg-white/15"
          }`}
          aria-label={actionMode === "cleanup" ? "Switch to normal actions" : "Switch to cleanup actions"}
          aria-pressed={actionMode === "cleanup"}
          onClick={() => setActionMode((prev) => (prev === "cleanup" ? "normal" : "cleanup"))}
        >
          {actionMode === "cleanup" ? "Cleanup mode" : "Normal mode"}
        </button>
      </div>
      {groupedList.map(([appName, appNotifications]) => {
        const isExpanded = expandedApps[appName] ?? true;
        return (
          <div key={appName} className="rounded-md bg-white/[0.03] border border-white/5">
            <div className="flex items-center justify-between px-2 py-1.5">
              <button
                type="button"
                className="flex items-center gap-2 min-w-0 flex-1 text-left"
                aria-label={`${isExpanded ? "Collapse" : "Expand"} ${appName} notifications`}
                aria-expanded={isExpanded}
                onClick={() => toggleGroup(appName)}
              >
                <span className={`w-2 h-2 rounded-full ${getAppColorSolid(appName)}`} />
                <span className="text-white/90 text-[12px] truncate">{appName}</span>
                <span className="text-white/50 text-[11px]">{appNotifications.length}</span>
              </button>
              <button
                type="button"
                className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-white/70 hover:text-white hover:bg-white/15"
                aria-label={
                  actionMode === "cleanup"
                    ? `Clear old notifications from ${appName}`
                    : `Clear all notifications from ${appName}`
                }
                onClick={() => {
                  if (actionMode === "cleanup") {
                    clearOldInGroup(appName);
                  } else {
                    clearGroup(appName);
                  }
                }}
              >
                {actionMode === "cleanup" ? "Clear old" : "Clear"}
              </button>
            </div>
            <AnimatePresence mode="popLayout">
              {isExpanded &&
                appNotifications.slice(0, 10).map((notification) => (
                  <NotificationCard
                    key={notification.id}
                    notification={notification}
                    onDismiss={onDismiss}
                    onActivate={onActivate}
                  />
                ))}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}
