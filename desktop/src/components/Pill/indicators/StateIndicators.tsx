import { AnimatePresence, motion, useTransform, useMotionValue, type MotionValue } from "motion/react";
import { useEffect } from "react";
import type { ContentState } from "../../../types/pill";

// =============================================================================
// State Indicator Dots
// Shows background states when a higher-priority state is active
// =============================================================================

interface StateIndicatorsProps {
  states: ContentState[];
  position?: "left" | "right";
  compactTop?: boolean;
}

const STATE_COLORS: Record<string, string> = {
  timer_running: "var(--bifrost-accent, #22D3EE)",
  timer_alert: "#ef4444",   // Red
  media: "var(--bifrost-accent, #3b82f6)",
  notification: "#f59e0b",  // Amber
};

// Accessible labels (WCAG 1.4.1) so state is not conveyed by color alone.
const STATE_LABELS: Record<string, string> = {
  timer_running: "Timer running",
  timer_alert: "Timer finished",
  media: "Media playing",
  notification: "Notification pending",
};

// Non-color visual cue per state: shape/size tweaks layered on the base dot so
// colorblind users can still tell the four states apart without relying on hue.
const STATE_SHAPES: Record<string, string> = {
  timer_running: "rounded-full",            // Cyan: round dot (default)
  timer_alert: "rounded-full",              // Red: round dot + pulse (see animate)
  media: "rounded-full scale-75",           // Blue: smaller round dot
  notification: "rounded-none ring-1 ring-white/40", // Amber: square with ring
};

export function StateIndicators({ states, position = "right", compactTop = false }: StateIndicatorsProps) {
  if (states.length === 0) return null;

  return (
    <div
      className={`absolute ${compactTop ? "top-[20px]" : "top-1/2"} -translate-y-1/2 flex gap-1 transition-[top] duration-200 ${
        position === "left" ? "left-2" : "right-2"
      }`}
    >
      <AnimatePresence mode="popLayout">
        {states.slice(0, 3).map((state, index) => (
          <motion.div
            key={state.id}
            role="img"
            aria-label={STATE_LABELS[state.type] ?? state.type}
            title={STATE_LABELS[state.type] ?? state.type}
            className={`w-1.5 h-1.5 ${STATE_SHAPES[state.type] ?? "rounded-full"}`}
            style={{ backgroundColor: STATE_COLORS[state.type] || "#666" }}
            initial={{ scale: 0, opacity: 0 }}
            animate={{
              scale: 1,
              opacity: 0.85,
              // Pulse for alert states
              ...(state.type === "timer_alert" && {
                boxShadow: [
                  "0 0 0 0 rgba(239, 68, 68, 0.4)",
                  "0 0 0 4px rgba(239, 68, 68, 0)",
                ],
              }),
            }}
            exit={{ scale: 0, opacity: 0 }}
            transition={{
              type: "spring",
              stiffness: 420,
              damping: 28,
              delay: index * 0.04,
              ...(state.type === "timer_alert" && {
                boxShadow: { duration: 1, repeat: Infinity },
              }),
            }}
          />
        ))}
      </AnimatePresence>
    </div>
  );
}

// =============================================================================
// Media Playing Indicator (animated bars)
// =============================================================================

interface MediaIndicatorProps {
  isPlaying: boolean;
  accentColor?: string;
}

export function MediaIndicator({ isPlaying, accentColor }: MediaIndicatorProps) {
  return (
    <div className="flex items-end gap-0.5 h-3">
      {[0, 1, 2].map(i => (
        <motion.div
          key={i}
          className="w-0.5 rounded-full"
          style={{
            backgroundColor: accentColor ?? "var(--bifrost-accent, #22D3EE)",
          }}
          animate={{
            height: isPlaying
              ? ["4px", "12px", "6px", "10px", "4px"]
              : "4px",
            opacity: isPlaying ? 1 : 0.45,
          }}
          transition={{
            duration: isPlaying ? 0.8 : 0.2,
            repeat: isPlaying ? Infinity : 0,
            delay: isPlaying ? i * 0.15 : 0,
            ease: "easeInOut",
          }}
        />
      ))}
    </div>
  );
}

// =============================================================================
// Timer Mini Progress (arc around the pill edge)
// Animates in sync with pill width/height springs on hover
// =============================================================================

interface TimerMiniProgressProps {
  progress: number; // 0-1
  width: MotionValue<number>;
  height: MotionValue<number>;
  borderRadius?: MotionValue<number>;
  isNotch?: boolean;
  isPaused?: boolean;
  accentColor?: string;
}

export function TimerMiniProgress({
  progress,
  width,
  height,
  borderRadius,
  isNotch = false,
  isPaused = false,
  accentColor,
}: TimerMiniProgressProps) {
  const strokeColor = isPaused
    ? "#f59e0b"
    : accentColor ?? "var(--bifrost-accent, #22D3EE)";
  const strokeWidth = 2;
  const padding = 1;
  const fallbackRadius = useTransform(height, (h) => Math.max(0, h / 2 - padding));
  const activeRadiusSource = borderRadius ?? fallbackRadius;

  // Derive dimensions and perimeter cleanly for both Notch (flat top, rounded bottom)
  // and Island (all 4 corners rounded) across idle, hover, AND expanded dimensions.
  const rectWidth = useTransform(width, (w) => Math.max(0, w - 2 * padding));
  const rectHeight = useTransform(height, (h) => Math.max(0, h - 2 * padding));
  const rx = useTransform(
    [width, height, activeRadiusSource],
    ([w, h, br]: (number | undefined)[]) => {
      const innerW = Math.max(0, (typeof w === "number" ? w : 0) - 2 * padding);
      const innerH = Math.max(0, (typeof h === "number" ? h : 0) - 2 * padding);
      const radiusNum = typeof br === "number" ? br : 18;
      return Math.max(0, Math.min(radiusNum - padding, innerW / 2, innerH / 2));
    }
  );
  const notchPath = useTransform(
    [width, height, activeRadiusSource],
    ([w, h, br]: (number | undefined)[]) => {
      const wNum = typeof w === "number" ? w : 0;
      const hNum = typeof h === "number" ? h : 0;
      if (wNum <= 2 * padding || hNum <= 2 * padding) return "";
      const x0 = padding;
      const y0 = padding;
      const x1 = wNum - padding;
      const y1 = hNum - padding;
      const innerW = x1 - x0;
      const innerH = y1 - y0;
      const radiusNum = typeof br === "number" ? br : 18;
      const r = Math.max(
        0,
        Math.min(radiusNum - padding, innerW / 2, innerH - 1)
      );
      return `M ${x0},${y0} L ${x0},${y1 - r} A ${r},${r} 0 0 0 ${x0 + r},${y1} L ${x1 - r},${y1} A ${r},${r} 0 0 0 ${x1},${y1 - r} L ${x1},${y0} Z`;
    }
  );
  const perimeter = useTransform(
    [width, height, activeRadiusSource],
    ([w, h, br]: (number | undefined)[]) => {
      const widthNum = typeof w === "number" ? w : 0;
      const heightNum = typeof h === "number" ? h : 0;
      const innerW = Math.max(0, widthNum - 2 * padding);
      const innerH = Math.max(0, heightNum - 2 * padding);
      const radiusNum = typeof br === "number" ? br : 18;
      const r = Math.max(
        0,
        Math.min(radiusNum - padding, innerW / 2, isNotch ? innerH - 1 : innerH / 2)
      );
      if (isNotch) {
        return 2 * innerW + 2 * innerH - 4 * r + Math.PI * r;
      }
      const straight = 2 * Math.max(0, innerW - 2 * r) + 2 * Math.max(0, innerH - 2 * r);
      const curved = 2 * Math.PI * r;
      return straight + curved;
    }
  );

  // Progress as motion value so dashOffset updates when progress or perimeter changes
  const progressVal = useMotionValue(progress);
  useEffect(() => {
    progressVal.set(progress);
  }, [progress, progressVal]);
  const dashOffset = useTransform(
    [perimeter, progressVal],
    ([p, prog]: (number | undefined)[]) => {
      const perim = typeof p === "number" ? p : 0;
      const progNum = typeof prog === "number" ? prog : 0;
      return perim * (1 - progNum);
    }
  );

  return (
    <motion.svg
      className="absolute inset-0 pointer-events-none z-20"
      style={{
        width,
        height,
        overflow: "visible",
      }}
    >
      {isNotch ? (
        <>
          <motion.path
            d={notchPath}
            fill="none"
            stroke="rgba(255, 255, 255, 0.05)"
            strokeWidth={strokeWidth}
          />
          <motion.path
            d={notchPath}
            fill="none"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={perimeter}
            strokeDashoffset={dashOffset}
            style={{
              filter: `drop-shadow(0 0 2px color-mix(in srgb, ${strokeColor} 35%, transparent))`,
            }}
          />
        </>
      ) : (
        <>
          <motion.rect
            x={padding}
            y={padding}
            width={rectWidth}
            height={rectHeight}
            rx={rx}
            fill="none"
            stroke="rgba(255, 255, 255, 0.05)"
            strokeWidth={strokeWidth}
          />
          <motion.rect
            x={padding}
            y={padding}
            width={rectWidth}
            height={rectHeight}
            rx={rx}
            fill="none"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={perimeter}
            strokeDashoffset={dashOffset}
            style={{
              filter: `drop-shadow(0 0 2px color-mix(in srgb, ${strokeColor} 35%, transparent))`,
            }}
          />
        </>
      )}
    </motion.svg>
  );
}
