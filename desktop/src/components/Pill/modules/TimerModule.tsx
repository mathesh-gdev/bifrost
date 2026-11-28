import { useState } from "react";
import { motion } from "motion/react";
import type { TimerState } from "../../../hooks/useTimer";
import type { TimerStats } from "../../../hooks/useTimer";
import type { TimerCategory } from "../../../hooks/useTimer";
import type { TimerPreset } from "../../../types/pill";
import { microInteractions } from "../animations";

// =============================================================================
// Timer Progress Ring (for idle/hover pill)
// =============================================================================

interface TimerProgressRingProps {
  progress: number; // 0-1
  size?: number;
  strokeWidth?: number;
  isAlert?: boolean;
}

export function TimerProgressRing({ 
  progress, 
  size = 36, 
  strokeWidth = 2,
  isAlert = false,
}: TimerProgressRingProps) {
  const radius = (size - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const strokeDashoffset = circumference * (1 - progress);

  return (
    <svg
      width={size}
      height={size}
      className="absolute -inset-0.5 pointer-events-none"
      style={{ transform: "rotate(-90deg)" }}
    >
      {/* Background track */}
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="rgba(255, 255, 255, 0.1)"
        strokeWidth={strokeWidth}
      />
      {/* Progress arc */}
      <motion.circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={circumference}
        initial={{ strokeDashoffset: circumference }}
        animate={{ strokeDashoffset }}
        transition={{ duration: 0.3 }}
        style={{
          stroke: isAlert ? "#ef4444" : "var(--bifrost-accent, #22D3EE)",
          filter: isAlert ? "drop-shadow(0 0 4px rgba(239, 68, 68, 0.5))" : undefined,
        }}
      />
    </svg>
  );
}

// =============================================================================
// Timer Compact View (for idle/hover state)
// =============================================================================

interface TimerCompactProps {
  timer: TimerState;
  formatTime: (seconds: number) => string;
  progress: number;
}

export function TimerCompact({ timer, formatTime, progress }: TimerCompactProps) {
  if (!timer.isActive && !timer.isComplete) return null;

  return (
    <div className="relative flex items-center gap-2">
      <TimerProgressRing 
        progress={progress} 
        size={40} 
        strokeWidth={2}
        isAlert={timer.isComplete}
      />
      <span 
        className="text-[13px] font-medium tabular-nums"
        style={{ 
          color: timer.isComplete ? "#ef4444" : "#ffffff",
          textShadow: timer.isComplete ? "0 0 8px rgba(239, 68, 68, 0.5)" : undefined,
        }}
      >
        {timer.isComplete ? "Done!" : formatTime(timer.remainingSeconds)}
      </span>
    </div>
  );
}

// =============================================================================
// Timer Alert View (when timer completes - high priority)
// =============================================================================

interface TimerAlertProps {
  label: string;
  onDismiss: () => void;
}

export function TimerAlert({ label, onDismiss }: TimerAlertProps) {
  return (
    <motion.div
      className="flex flex-col items-center justify-center gap-1.5 py-1"
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }}
    >
      {/* Pulsing ring */}
      <motion.div
        className="w-10 h-10 rounded-full border-2 border-red-500 flex items-center justify-center"
        animate={{
          boxShadow: [
            "0 0 0 0 rgba(239, 68, 68, 0.4)",
            "0 0 0 6px rgba(239, 68, 68, 0)",
          ],
        }}
        transition={{
          duration: 1.5,
          repeat: Infinity,
          ease: "easeOut",
        }}
      >
        <span className="text-base">⏰</span>
      </motion.div>
      
      <span className="text-white font-semibold text-[13px]">{label}</span>
      <span className="text-white/90 text-[12px]">Time's up!</span>
      
      <motion.button
        className="mt-1 px-3 py-1.5 rounded-lg bg-red-500/20 text-red-400 text-[12px] font-medium"
        aria-label="Dismiss timer alert"
        {...microInteractions.button}
        onClick={onDismiss}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onDismiss();
          }
        }}
      >
        Dismiss
      </motion.button>
    </motion.div>
  );
}

// =============================================================================
// Timer Expanded View (full controls)
// =============================================================================

interface TimerExpandedProps {
  timer: TimerState;
  stats?: TimerStats;
  categories?: TimerCategory[];
  selectedCategory?: string;
  onSelectCategory?: (categoryId: string) => void;
  presets: TimerPreset[];
  formatTime: (seconds: number) => string;
  progress: number;
  onStart: (preset: TimerPreset | { label: string; minutes?: number; totalSeconds?: number }) => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onDismiss: () => void;
}

export function TimerExpanded({
  timer,
  stats,
  categories = [],
  selectedCategory,
  onSelectCategory,
  presets,
  formatTime,
  progress,
  onStart,
  onPause,
  onResume,
  onStop,
  onDismiss,
}: TimerExpandedProps) {
  const [customLabel, setCustomLabel] = useState("");
  const [customMinutes, setCustomMinutes] = useState("15");
  const [customSeconds, setCustomSeconds] = useState("00");

  const startCustom = () => {
    const mins = Math.max(0, Math.min(240, parseInt(customMinutes || "0", 10) || 0));
    const secs = Math.max(0, Math.min(59, parseInt(customSeconds || "0", 10) || 0));
    const totalSeconds = mins * 60 + secs;
    if (totalSeconds <= 0) return;
    onStart({
      label: customLabel.trim() || "Custom Timer",
      totalSeconds,
    });
  };

  // Timer is complete - show alert
  if (timer.isComplete) {
    return <TimerAlert label={timer.label} onDismiss={onDismiss} />;
  }

  // Timer is running
  if (timer.isActive) {
    const ringSize = 72;
    const r = 32;
    const circ = r * 2 * Math.PI;
    return (
      <div className="flex flex-col items-center gap-2 py-1">
        {/* Progress ring */}
        <div className="relative w-[72px] h-[72px] flex items-center justify-center">
          <svg
            width={ringSize}
            height={ringSize}
            className="absolute inset-0"
            style={{ transform: "rotate(-90deg)" }}
          >
            <circle
              cx={ringSize / 2}
              cy={ringSize / 2}
              r={r}
              fill="none"
              stroke="rgba(255, 255, 255, 0.1)"
              strokeWidth={3}
            />
            <motion.circle
              cx={ringSize / 2}
              cy={ringSize / 2}
              r={r}
              fill="none"
              stroke={timer.isPaused ? "#f59e0b" : "var(--bifrost-accent, #22D3EE)"}
              strokeWidth={3}
              strokeLinecap="round"
              strokeDasharray={circ}
              animate={{ strokeDashoffset: circ * (1 - progress) }}
              transition={{ duration: 0.3 }}
            />
          </svg>
          <div className="flex flex-col items-center">
            <span className="text-lg font-bold text-white tabular-nums">
              {formatTime(timer.remainingSeconds)}
            </span>
            <span className="text-[12px] text-white/85">{timer.label}</span>
          </div>
        </div>

        {/* Controls */}
        <div className="flex gap-2" role="group" aria-label="Timer controls">
          {timer.isPaused ? (
            <motion.button
              className="px-3 py-1.5 rounded-lg text-[12px] font-medium"
              style={{
                backgroundColor: "color-mix(in srgb, var(--bifrost-accent, #22D3EE) 20%, transparent)",
                color: "var(--bifrost-accent, #22D3EE)",
              }}
              aria-label="Resume timer"
              {...microInteractions.button}
              onClick={onResume}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onResume();
                }
              }}
            >
              Resume
            </motion.button>
          ) : (
            <motion.button
              className="px-3 py-1.5 rounded-pill-md bg-pill-warning-light text-pill-warning text-pill-base font-medium"
              aria-label="Pause timer"
              {...microInteractions.button}
              onClick={onPause}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onPause();
                }
              }}
            >
              Pause
            </motion.button>
          )}
          <motion.button
            className="px-3 py-1.5 rounded-pill-md bg-pill-muted-lightest text-pill-muted text-pill-base font-medium"
            aria-label="Stop timer"
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={onStop}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onStop();
              }
            }}
          >
            Stop
          </motion.button>
        </div>
      </div>
    );
  }

  // No timer - show categories, custom timer setter, and presets
  return (
    <div className="flex flex-col gap-2 py-1">
      {categories.length > 0 && onSelectCategory && (
        <div className="flex flex-wrap gap-1 justify-center" role="group" aria-label="Timer categories">
          {categories.map((category) => (
            <button
              key={category.id}
              type="button"
              className={`px-2 py-0.5 rounded text-[10px] transition-colors ${
                selectedCategory === category.id
                  ? "bg-white/20 text-white"
                  : "bg-white/8 text-white/70 hover:text-white hover:bg-white/12"
              }`}
              aria-label={`Select ${category.label} category`}
              aria-pressed={selectedCategory === category.id}
              onClick={() => onSelectCategory(category.id)}
            >
              {category.label}
            </button>
          ))}
        </div>
      )}

      {/* Custom Time Setter */}
      <div className="rounded-lg border border-white/10 bg-[#121216] p-2 flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] uppercase tracking-wider font-medium" style={{ color: "var(--bifrost-accent, #22D3EE)" }}>
            Custom Timer
          </span>
          <input
            type="text"
            value={customLabel}
            onChange={(e) => setCustomLabel(e.target.value)}
            placeholder="Label (optional)"
            maxLength={24}
            className="w-28 h-6 px-2 rounded bg-[#09090B] border border-white/10 text-[10px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/30"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-1 flex-1 bg-[#09090B] border border-white/10 rounded px-2 h-7">
            <input
              type="number"
              min={0}
              max={240}
              value={customMinutes}
              onChange={(e) => setCustomMinutes(e.target.value)}
              aria-label="Custom timer minutes"
              className="w-10 bg-transparent text-center text-[12px] font-semibold text-white tabular-nums focus:outline-none"
            />
            <span className="text-[10px] text-zinc-400">m</span>
            <span className="text-zinc-600">:</span>
            <input
              type="number"
              min={0}
              max={59}
              value={customSeconds}
              onChange={(e) => setCustomSeconds(e.target.value)}
              aria-label="Custom timer seconds"
              className="w-10 bg-transparent text-center text-[12px] font-semibold text-white tabular-nums focus:outline-none"
            />
            <span className="text-[10px] text-zinc-400">s</span>
          </div>
          <motion.button
            type="button"
            onClick={startCustom}
            className="h-7 px-3 rounded-md text-[11px] font-semibold"
            style={{
              backgroundColor: "var(--bifrost-accent, #22D3EE)",
              color: "#09090B",
            }}
            {...microInteractions.button}
          >
            Start
          </motion.button>
        </div>
      </div>

      <span className="text-white/75 text-[10px] text-center uppercase tracking-wider">
        Quick Presets
      </span>
      <div className="flex flex-wrap gap-1.5 justify-center" role="group" aria-label="Timer presets">
        {presets.map(preset => (
          <motion.button
            key={preset.id}
            className="px-3 py-1.5 rounded-pill-md bg-pill-muted-lightest text-pill-muted text-pill-base font-medium"
            aria-label={`Start ${preset.label} timer for ${preset.workMinutes} minutes`}
            {...microInteractions.button}
            onClick={() => onStart(preset)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onStart(preset);
              }
            }}
          >
            {preset.label}
            <span className="ml-0.5 text-white/75" aria-hidden="true">{preset.workMinutes}m</span>
          </motion.button>
        ))}
      </div>
      {stats && (
        <div className="mt-1 text-center">
          <p className="text-[11px] text-white/70">
            Completed: <span className="text-white/90">{stats.sessionsCompleted}</span> sessions
          </p>
          <p className="text-[10px] text-white/55">
            Focus time: {Math.floor(stats.totalFocusSeconds / 3600)}h {Math.floor((stats.totalFocusSeconds % 3600) / 60)}m
          </p>
          {selectedCategory && stats.byCategory[selectedCategory] && (
            <p className="text-[10px] text-white/55">
              Category: {stats.byCategory[selectedCategory].sessions} sessions, {Math.floor(stats.byCategory[selectedCategory].focusSeconds / 60)}m
            </p>
          )}
        </div>
      )}
    </div>
  );
}
