import { motion, AnimatePresence } from "motion/react";
import { useState, useCallback, useEffect, useRef } from "react";
import {
  LocateFixed,
  Lock,
  RefreshCw,
  Download,
  CheckCircle2,
  AlertCircle,
  Keyboard,
  User,
  Activity,
} from "lucide-react";
import { tauriInvoke } from "../../../lib/tauri";
import type { VolumeInfo } from "../../../hooks/useVolume";
import type { BrightnessInfo } from "../../../hooks/useBrightness";
import type { AudioDevice } from "../../../hooks/useAudioDevices";
import type { AudioSession } from "../../../hooks/usePerAppMixer";
import type { AppearanceSettings } from "../../../hooks/useAppearance";
import { ACCENT_PRESETS } from "../../../hooks/useAppearance";
import type { GamingOsdSettingsData, LayoutSettingsData } from "../../../hooks/useSettings";
import type { UpdateState } from "../../../hooks/useAutoUpdater";
import { PerAppMixer } from "./PerAppMixer";
import { AppearanceModule } from "./AppearanceModule";
import { microInteractions, PILL_DURATION_FAST, PILL_DURATION_MEDIUM } from "../animations";
import { fireAndForget } from "../../../lib/fireAndForget";
import { useThrottledCommit } from "../../../hooks/useThrottledCommit";

// =============================================================================
// Volume Slider
// =============================================================================

interface VolumeSliderProps {
  volume: VolumeInfo;
  onVolumeChange: (level: number) => void;
  onMuteToggle: () => void;
}

export function VolumeSlider({ volume, onVolumeChange, onMuteToggle }: VolumeSliderProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [localLevel, setLocalLevel] = useState(volume.level);
  const isDraggingRef = useRef(false);
  const localLevelRef = useRef(volume.level);

  // Sync local level when volume prop changes (from polling) and not dragging
  useEffect(() => {
    if (!isDragging) {
      setLocalLevel(volume.level);
      localLevelRef.current = volume.level;
    }
  }, [volume.level, isDragging]);

  const { send: sendLevel, sendNow: sendLevelNow } = useThrottledCommit(onVolumeChange);

  const handleChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const newLevel = parseInt(e.target.value, 10);
    setLocalLevel(newLevel);
    localLevelRef.current = newLevel;
    sendLevel(newLevel);
  }, [sendLevel]);

  const endDrag = useCallback(() => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    setIsDragging(false);
    sendLevelNow(localLevelRef.current);
  }, [sendLevelNow]);

  const handleMouseDown = useCallback(() => {
    isDraggingRef.current = true;
    setIsDragging(true);
  }, []);

  useEffect(() => {
    if (!isDragging) return;
    window.addEventListener("mouseup", endDrag);
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("touchend", endDrag);
    return () => {
      window.removeEventListener("mouseup", endDrag);
      window.removeEventListener("pointerup", endDrag);
      window.removeEventListener("touchend", endDrag);
    };
  }, [isDragging, endDrag]);

  const displayLevel = isDragging ? localLevel : volume.level;

  return (
    <div className="flex items-center gap-2 w-full">
      {/* Mute button */}
      <motion.button
        className="w-7 h-7 rounded-md bg-white/10 flex items-center justify-center text-white flex-shrink-0"
        aria-label={volume.isMuted || displayLevel === 0 ? "Unmute volume" : "Mute volume"}
        {...microInteractions.button}
        onClick={onMuteToggle}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onMuteToggle();
          }
        }}
      >
        {volume.isMuted || displayLevel === 0 ? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <path d="M16.5 12A4.5 4.5 0 0 0 14 8.11V2l-5 5H4v6h5l5 5v-6.11A4.5 4.5 0 0 0 16.5 12zM19 12l1.41-1.41-2.12-2.12L19 7.06l1.41 1.41L21.83 7.05l1.41 1.41L21.83 9.88l1.41 1.41-1.41 1.41-1.41-1.41-1.41 1.41z"/>
          </svg>
        ) : displayLevel < 50 ? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <path d="M5 9v6h4l5 5V4L9 9H5zm11.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/>
          </svg>
        ) : (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/>
          </svg>
        )}
      </motion.button>

      {/* Slider */}
      <div className="flex-1 relative h-7 flex items-center">
        <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
          <motion.div
            className="h-full rounded-full"
            style={{
              width: `${displayLevel}%`,
              backgroundColor: "var(--bifrost-accent, #7C5CBF)",
            }}
            animate={{ width: `${displayLevel}%` }}
            transition={{ duration: isDragging ? 0 : 0.1 }}
          />
        </div>
        <input
          type="range"
          min="0"
          max="100"
          value={displayLevel}
          onChange={handleChange}
          onMouseDown={handleMouseDown}
          onPointerDown={handleMouseDown}
          onMouseUp={endDrag}
          onPointerUp={endDrag}
          onTouchEnd={endDrag}
          onBlur={endDrag}
          aria-label="Volume level"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={displayLevel}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
      </div>

      {/* Level display */}
      <span className="text-white/90 text-[12px] w-7 text-right tabular-nums flex-shrink-0">
        {displayLevel}%
      </span>
    </div>
  );
}

// =============================================================================
// Brightness Slider
// =============================================================================

interface BrightnessSliderProps {
  brightness: BrightnessInfo;
  onBrightnessChange: (level: number) => void;
}

export function BrightnessSlider({ brightness, onBrightnessChange }: BrightnessSliderProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [localLevel, setLocalLevel] = useState(brightness.level);

  // Sync local level when brightness prop changes (from polling) and not dragging
  useEffect(() => {
    if (!isDragging) {
      setLocalLevel(brightness.level);
    }
  }, [brightness.level, isDragging]);

  const { send: sendBrightness, sendNow: sendBrightnessNow } = useThrottledCommit(onBrightnessChange);

  const handleChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const newLevel = parseInt(e.target.value, 10);
    setLocalLevel(newLevel);
    // Commit as the slider moves for responsive feedback, but throttled: a DDC/CI
    // write takes far longer than the gap between pointer samples, so one call
    // per change event would queue writes faster than the monitor drains them.
    sendBrightness(newLevel);
  }, [sendBrightness]);

  const handleMouseUp = useCallback(() => {
    if (isDragging) {
      sendBrightnessNow(localLevel);
      setIsDragging(false);
    }
  }, [isDragging, localLevel, sendBrightnessNow]);

  const handleMouseDown = useCallback(() => {
    setIsDragging(true);
  }, []);

  // Update local level when brightness prop changes (from polling)
  const displayLevel = isDragging ? localLevel : brightness.level;

  // Brightness icon based on level
  const getBrightnessIcon = () => {
    if (displayLevel < 33) {
      // Low brightness - smaller sun
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="12" r="4" />
        </svg>
      );
    } else if (displayLevel < 66) {
      // Medium brightness
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2m0 16v2m10-10h-2M4 12H2m15.07-5.07l-1.41 1.41M8.34 15.66l-1.41 1.41m0-11.14l1.41 1.41m7.32 7.32l1.41 1.41" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none"/>
        </svg>
      );
    } else {
      // High brightness - full sun
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="12" r="5" />
          <path d="M12 1v3m0 16v3m11-11h-3M4 12H1m18.07-7.07l-2.12 2.12M8.05 15.95l-2.12 2.12m0-12.02l2.12 2.12m7.9 7.9l2.12 2.12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none"/>
        </svg>
      );
    }
  };

  return (
    <div className="flex items-center gap-2 w-full">
      {/* Brightness icon */}
      <div className="w-7 h-7 rounded-md bg-white/10 flex items-center justify-center text-amber-400/80 flex-shrink-0">
        {getBrightnessIcon()}
      </div>

      {/* Slider */}
      <div className="flex-1 relative">
        <div className="h-1.5 bg-white/10 rounded-full overflow-hidden pointer-events-none">
          <motion.div
            className="h-full bg-amber-400/60 rounded-full pointer-events-none"
            style={{ width: `${displayLevel}%` }}
            animate={{ width: `${displayLevel}%` }}
            transition={{ duration: isDragging ? 0 : 0.1 }}
          />
        </div>
        <input
          type="range"
          min="0"
          max="100"
          step="1"
          value={displayLevel}
          onChange={handleChange}
          onInput={handleChange}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          onMouseLeave={() => {
            if (isDragging) {
              handleMouseUp();
            }
          }}
          onTouchStart={handleMouseDown}
          onTouchEnd={handleMouseUp}
          aria-label="Brightness level"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={displayLevel}
          aria-disabled={!brightness.isSupported}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
          style={{ 
            WebkitAppearance: 'none', 
            appearance: 'none',
            background: 'transparent',
            pointerEvents: 'auto',
            cursor: brightness.isSupported ? 'pointer' : 'not-allowed',
          }}
        />
      </div>

      {/* Level display */}
      <span className="text-white/90 text-[12px] w-7 text-right tabular-nums flex-shrink-0">
        {displayLevel}%
      </span>
    </div>
  );
}

// =============================================================================
// Toggle Switch Component
// =============================================================================

export interface ToggleSwitchProps {
  enabled: boolean;
  onToggle: () => void;
  label: string;
  description?: string;
  compact?: boolean;
}

export function ToggleSwitch({ enabled, onToggle, label, description, compact = false }: ToggleSwitchProps) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex flex-col min-w-0">
        <span className={`text-white/90 ${compact ? "text-[11px]" : "text-[12px]"} truncate`}>{label}</span>
        {description && (
          <span className="text-white/65 text-[11px]">{description}</span>
        )}
      </div>
      <motion.button
        type="button"
        className={`w-9 h-4 rounded-full p-0.5 transition-colors flex-shrink-0 ${
          enabled ? "bg-[#7C5CBF]" : "bg-white/10"
        }`}
        aria-label={`${label}: ${enabled ? "enabled" : "disabled"}`}
        aria-pressed={enabled}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggle();
          }
        }}
        {...microInteractions.button}
      >
        <motion.div
          className="w-3 h-3 rounded-full bg-white shadow-sm"
          animate={{ x: enabled ? 20 : 0 }}
          transition={{ type: "spring", stiffness: 500, damping: 30 }}
        />
      </motion.button>
    </div>
  );
}

// =============================================================================
// Audio Device Selector
// =============================================================================

interface DeviceSelectorProps {
  devices: AudioDevice[];
  currentDevice: AudioDevice | null;
}

function DeviceSelector({ devices, currentDevice }: DeviceSelectorProps) {
  const [isOpen, setIsOpen] = useState(false);

  // Get device icon based on name
  const getDeviceIcon = (name: string) => {
    const lowerName = name.toLowerCase();
    if (lowerName.includes("headphone") || lowerName.includes("earphone")) {
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 1a9 9 0 0 0-9 9v7c0 1.66 1.34 3 3 3h3v-8H5v-2a7 7 0 0 1 14 0v2h-4v8h3c1.66 0 3-1.34 3-3v-7a9 9 0 0 0-9-9z"/>
        </svg>
      );
    } else if (lowerName.includes("speaker")) {
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
          <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/>
        </svg>
      );
    } else {
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
          <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/>
        </svg>
      );
    }
  };

  if (devices.length <= 1) {
    // Single device - just show it without dropdown
    return (
      <div className="flex items-center gap-1.5 px-1.5 py-1 bg-white/5 rounded-md">
        <span className="text-white/80 flex-shrink-0">
          {getDeviceIcon(currentDevice?.name || "")}
        </span>
        <span className="text-white/90 text-[12px] truncate flex-1 min-w-0">
          {currentDevice?.name || "No audio device"}
        </span>
      </div>
    );
  }

  return (
    <div className="relative">
      {/* Current device button */}
      <motion.button
        className="w-full flex items-center gap-1.5 px-1.5 py-1 bg-white/5 rounded-md hover:bg-white/10 transition-colors"
        onClick={() => setIsOpen(!isOpen)}
        aria-label={isOpen ? "Collapse output devices list" : "Expand output devices list"}
        aria-expanded={isOpen}
        whileTap={{ scale: 0.98 }}
      >
        <span className="text-white/80">
          {getDeviceIcon(currentDevice?.name || "")}
        </span>
        <span 
          className="text-white/90 text-[12px] truncate flex-1 text-left min-w-0"
          title={currentDevice?.name || undefined}
        >
          {currentDevice?.name || "Select device"}
        </span>
        <motion.svg 
          width="12" 
          height="12" 
          viewBox="0 0 24 24" 
          fill="currentColor"
          className="text-white/70"
          animate={{ rotate: isOpen ? 180 : 0 }}
        >
          <path d="M7 10l5 5 5-5z"/>
        </motion.svg>
      </motion.button>

      {/* Dropdown */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            className="absolute top-full left-0 right-0 mt-0.5 bg-black/80 backdrop-blur-xl rounded-md border border-white/10 overflow-hidden z-10"
            initial={{ opacity: 0, y: -5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -5 }}
            transition={{ duration: PILL_DURATION_FAST }}
          >
            {devices.map((device) => (
              <button
                key={device.id}
                className={`w-full flex items-center gap-1.5 px-1.5 py-1 hover:bg-white/10 transition-colors ${
                  device.isDefault ? "bg-white/5" : ""
                }`}
                onClick={() => setIsOpen(false)}
                aria-label={`${device.name}${device.isDefault ? " currently default output" : ""}`}
              >
                <span className={`flex-shrink-0 ${device.isDefault ? "text-[#C4B5FD]" : "text-white/70"}`}>
                  {getDeviceIcon(device.name)}
                </span>
                <span 
                  className={`text-[12px] truncate flex-1 text-left min-w-0 ${
                    device.isDefault ? "text-white" : "text-white/85"
                  }`}
                  title={device.name}
                >
                  {device.name}
                </span>
                {device.isDefault && (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" className="text-[#C4B5FD]">
                    <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/>
                  </svg>
                )}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// =============================================================================
// Quick Settings Panel (Expanded View)
// =============================================================================

interface AppearanceControls {
  active: AppearanceSettings;
  isEditing: boolean;
  startEditing: () => void;
  updateDraft: (changes: Partial<AppearanceSettings>) => void;
  // These persist through the Rust backend and reject if the write fails; the
  // signature used to claim `void`, which is what hid the unhandled rejection.
  save: () => Promise<void>;
  reset: () => Promise<void>;
  discard: () => void;
}

interface MotionSettings {
  animationSpeed: number;
  onAnimationSpeedChange: (speed: number) => void;
}

const TOGGLEABLE_TABS: Array<{
  id: Exclude<keyof LayoutSettingsData["visible_tabs"], "settings">;
  label: string;
}> = [
  { id: "timer", label: "Timer" },
  { id: "media", label: "Music" },
  { id: "notifications", label: "Alerts" },
  { id: "link", label: "Phone Link" },
  { id: "calls", label: "Phone Calls" },
  { id: "clipboard", label: "Clipboard" },
  { id: "shelf", label: "File Shelf" },
  { id: "productivity", label: "Focus" },
];

const IDLE_INDICATOR_OPTIONS: Array<{
  id: keyof LayoutSettingsData["idle_indicators"];
  label: string;
}> = [
  { id: "media", label: "Music" },
  { id: "battery", label: "Battery" },
  { id: "notifications", label: "Alerts" },
];

const SHORTCUT_OPTIONS = ["Alt+B", "Ctrl+Shift+Space", "Alt+Space", "Off"] as const;

interface QuickSettingsProps {
  volume: VolumeInfo;
  onVolumeChange: (level: number) => void;
  onMuteToggle: () => void;
  brightness: BrightnessInfo;
  onBrightnessChange: (level: number) => void;
  audioDevices: AudioDevice[];
  defaultAudioDevice: AudioDevice | null;
  audioSessions: AudioSession[];
  onSessionVolumeChange: (processId: number, volume: number) => void;
  onSessionMuteToggle: (processId: number, muted: boolean) => void;
  autoStartEnabled: boolean;
  onAutoStartToggle: () => void;
  showInFullscreen?: boolean;
  onShowInFullscreenToggle?: () => void;
  timeFormat?: "12h" | "24h";
  onTimeFormatChange?: (format: "12h" | "24h") => void;
  userName?: string;
  onUserNameChange?: (name: string) => void;
  toggleShortcut?: string;
  onToggleShortcutChange?: (shortcut: string) => void;
  updater?: UpdateState;
  layoutSettings?: LayoutSettingsData;
  onLayoutChange?: (patch: Partial<LayoutSettingsData>) => void;
  gamingOsd?: GamingOsdSettingsData;
  onGamingOsdChange?: (patch: Partial<GamingOsdSettingsData>) => void;
  onTuckIsland?: () => void;
  appearance: AppearanceControls;
  motionSettings?: MotionSettings;
}

interface MonitorOption {
  name: string;
  label: string;
  width: number;
  height: number;
  isPrimary: boolean;
}

export function QuickSettings({
  volume,
  onVolumeChange,
  onMuteToggle,
  brightness,
  onBrightnessChange,
  audioDevices,
  defaultAudioDevice,
  audioSessions,
  onSessionVolumeChange,
  onSessionMuteToggle,
  autoStartEnabled,
  onAutoStartToggle,
  showInFullscreen = false,
  onShowInFullscreenToggle,
  timeFormat = "24h",
  onTimeFormatChange,
  userName = "",
  onUserNameChange,
  toggleShortcut = "Alt+B",
  onToggleShortcutChange,
  updater,
  layoutSettings,
  onLayoutChange,
  gamingOsd,
  onGamingOsdChange,
  onTuckIsland,
  appearance,
  motionSettings,
}: QuickSettingsProps) {
  const [showMixer, setShowMixer] = useState(false);
  const [view, setView] = useState<"main" | "appearance">("main");
  const [monitors, setMonitors] = useState<MonitorOption[]>([]);
  const [nameDraft, setNameDraft] = useState(userName);
  const [nameSavedFlash, setNameSavedFlash] = useState(false);

  useEffect(() => {
    setNameDraft(userName);
  }, [userName]);

  const commitUserName = useCallback(() => {
    if (!onUserNameChange) return;
    const trimmed = nameDraft.trim();
    if (trimmed !== userName.trim()) {
      onUserNameChange(trimmed);
      setNameSavedFlash(true);
      setTimeout(() => setNameSavedFlash(false), 1500);
    }
  }, [nameDraft, userName, onUserNameChange]);

  useEffect(() => {
    let active = true;
    void tauriInvoke<MonitorOption[]>("list_monitors").then((list) => {
      if (active && Array.isArray(list)) {
        setMonitors(list);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Discard draft on unmount (tab switch, pill collapse)
  useEffect(() => {
    return () => {
      appearance.discard();
    };
  }, [appearance.discard]);

  // Appearance sub-view
  if (view === "appearance") {
    return (
      <AppearanceModule
        settings={appearance.active}
        animationSpeed={motionSettings?.animationSpeed}
        onAnimationSpeedChange={motionSettings?.onAnimationSpeedChange}
        onUpdate={appearance.updateDraft}
        onSave={() => { fireAndForget(appearance.save(), "appearance save"); setView("main"); }}
        onReset={() => { fireAndForget(appearance.reset(), "appearance reset"); setView("main"); }}
        onBack={() => { appearance.discard(); setView("main"); }}
      />
    );
  }

  const accentName = ACCENT_PRESETS.find(p => p.value === appearance.active.accentColor)?.name ?? "Custom";

  return (
    <div className="flex flex-col gap-1.5 py-0">
      {/* Appearance row */}
      <motion.button
        className="w-full flex items-center gap-2.5 px-2 py-2 bg-white/5 rounded-lg hover:bg-white/[0.08] transition-colors"
        onClick={() => { appearance.startEditing(); setView("appearance"); }}
        aria-label="Open appearance settings"
        whileTap={{ scale: 0.98 }}
      >
        <div
          className="w-4 h-4 rounded-full flex-shrink-0"
          style={{ background: appearance.active.accentColor, opacity: 0.8 }}
        />
        <div className="flex flex-col items-start flex-1 min-w-0">
          <span className="text-white/90 text-[12px] font-medium leading-tight">Appearance</span>
          <span className="text-white/35 text-[10px] leading-tight">
            {appearance.active.mode === "island" ? "Island" : "Notch"} · {accentName} · {appearance.active.opacity}%
          </span>
        </div>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" className="text-white/25 flex-shrink-0">
          <path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z" />
        </svg>
      </motion.button>

      {/* Audio output device */}
      <div className="flex flex-col gap-1">
        <span className="text-white/90 text-[12px]">Output</span>
        <DeviceSelector 
          devices={audioDevices}
          currentDevice={defaultAudioDevice}
        />
      </div>

      {/* Volume control (top) */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <span className="text-white/90 text-[12px]">Volume</span>
          <motion.button
            type="button"
            className="inline-flex items-center gap-1.5 text-[11px] text-white/80 hover:text-white transition-colors"
            onClick={() => setShowMixer(!showMixer)}
            aria-label={showMixer ? "Hide per-app mixer" : "Show per-app mixer"}
            aria-expanded={showMixer}
            whileTap={{ scale: 0.96 }}
          >
            <span className="tabular-nums">
              Mixer{audioSessions.length > 0 ? ` (${audioSessions.length})` : ""}
            </span>
            <span
              className={`inline-flex items-center w-8 h-4 rounded-full p-0.5 transition-colors ${
                showMixer ? "bg-[#7C5CBF]" : "bg-white/10"
              }`}
            >
              <motion.span
                className="w-3 h-3 rounded-full bg-white shadow-sm block"
                animate={{ x: showMixer ? 16 : 0 }}
                transition={{ type: "spring", stiffness: 500, damping: 30 }}
              />
            </span>
          </motion.button>
        </div>
        <VolumeSlider
          volume={volume}
          onVolumeChange={onVolumeChange}
          onMuteToggle={onMuteToggle}
        />
      </div>

      {/* Brightness control (bottom) */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <span className="text-white/90 text-[12px]">Brightness</span>
          {!brightness.isSupported && (
            <span className="text-white/65 text-[11px]">DDC/CI N/A</span>
          )}
        </div>
        <BrightnessSlider
          brightness={brightness}
          onBrightnessChange={onBrightnessChange}
        />
      </div>

      {/* Per-app mixer (collapsible) */}
      <AnimatePresence>
        {showMixer && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: PILL_DURATION_MEDIUM }}
            className="overflow-hidden"
          >
            <div className="bg-white/5 rounded-lg p-1.5 mt-0.5">
              <span className="text-white/85 text-[11px] uppercase tracking-wider mb-0.5 block">
                App Volumes
              </span>
              <PerAppMixer
                sessions={audioSessions}
                onVolumeChange={onSessionVolumeChange}
                onMuteToggle={onSessionMuteToggle}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Divider */}
      <div className="h-px bg-white/5 my-0.5" />

      {layoutSettings && onLayoutChange && (
        <div className="flex flex-col gap-2 rounded-lg bg-white/5 border border-white/10 p-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-white/85 text-[11px] uppercase tracking-wider font-medium">
              Layout &amp; Position
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  onLayoutChange({
                    position_anchor: "center",
                    position_x_ratio: 0.5,
                    monitor_name: null,
                  })
                }
                aria-label="Recenter island"
                title="Recenter island to middle of primary display"
                className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-white/80 hover:text-white hover:bg-white/20 transition-colors"
              >
                <LocateFixed className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                <span>Recenter</span>
              </button>
              {onTuckIsland && (
                <button
                  type="button"
                  onClick={onTuckIsland}
                  className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-white/80 hover:text-white hover:bg-white/20 transition-colors"
                  title="Hide island for 5 seconds so tabs behind it are clickable"
                >
                  Tuck 5s
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1">
            {(["left", "center", "right"] as const).map((anchor) => {
              const active = layoutSettings.position_anchor === anchor;
              const ratio = anchor === "left" ? 0.14 : anchor === "right" ? 0.86 : 0.5;
              return (
                <button
                  key={anchor}
                  type="button"
                  onClick={() =>
                    onLayoutChange({
                      position_anchor: anchor,
                      position_x_ratio: ratio,
                    })
                  }
                  className={`flex-1 text-[10px] py-1 rounded capitalize transition-colors border ${
                    active
                      ? "bg-[#271E3B] text-[#E9D5FF] border-[#7C5CBF] font-medium"
                      : "bg-white/5 text-white/60 border-white/10 hover:text-white hover:bg-white/10"
                  }`}
                >
                  {anchor}
                </button>
              );
            })}
            {layoutSettings.position_anchor === "custom" && (
              <span className="text-[9px] px-1.5 py-1 rounded bg-white/10 border border-white/10 text-white/75 tabular-nums">
                Custom
              </span>
            )}
          </div>

          {monitors.length > 1 && (
            <select
              aria-label="Select display"
              value={layoutSettings.monitor_name ?? ""}
              onChange={(e) =>
                onLayoutChange({
                  monitor_name: e.target.value ? e.target.value : null,
                })
              }
              className="w-full rounded bg-black/40 border border-white/10 px-2 py-1 text-[10px] text-white/85 outline-none"
            >
              <option value="">Primary Display (Auto)</option>
              {monitors.map((m) => (
                <option key={m.name} value={m.name}>
                  {m.label}
                </option>
              ))}
            </select>
          )}

          <p className="text-[9px] text-white/45 leading-snug">
            Hold left-click &amp; drag idle pill to move · Right-click idle pill to tuck for 5s
          </p>

          {/* Visible Tabs */}
          <div className="flex flex-col gap-1.5 pt-1 border-t border-white/5">
            <div className="flex items-center justify-between">
              <span className="text-white/70 text-[10px] uppercase tracking-wider font-medium">
                Visible Tabs
              </span>
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/10 text-[9px] text-white/60"
                title="Settings tab stays visible so you can always access preferences"
              >
                <Lock className="w-2.5 h-2.5 text-[#C4B5FD]" strokeWidth={1.75} aria-hidden="true" />
                <span>Settings: Always On</span>
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              {TOGGLEABLE_TABS.map(({ id, label }) => (
                <ToggleSwitch
                  key={id}
                  compact
                  enabled={layoutSettings.visible_tabs[id]}
                  label={label}
                  onToggle={() =>
                    onLayoutChange({
                      visible_tabs: {
                        ...layoutSettings.visible_tabs,
                        settings: true,
                        [id]: !layoutSettings.visible_tabs[id],
                      },
                    })
                  }
                />
              ))}
            </div>
          </div>

          {/* Idle Indicators */}
          <div className="flex flex-col gap-1.5 pt-1.5 border-t border-white/5">
            <span className="text-white/70 text-[10px] uppercase tracking-wider font-medium">
              Idle Pill Indicators
            </span>
            <div className="flex flex-col gap-1.5">
              {IDLE_INDICATOR_OPTIONS.map(({ id, label }) => (
                <ToggleSwitch
                  key={id}
                  compact
                  enabled={layoutSettings.idle_indicators[id]}
                  label={label}
                  onToggle={() =>
                    onLayoutChange({
                      idle_indicators: {
                        ...layoutSettings.idle_indicators,
                        [id]: !layoutSettings.idle_indicators[id],
                      },
                    })
                  }
                />
              ))}
            </div>
          </div>

          <button
            type="button"
            className="mt-0.5 text-[10px] px-2 py-1 rounded bg-white/10 text-white/75 hover:text-white hover:bg-white/15 transition-colors"
            onClick={() =>
              onLayoutChange({
                visible_tabs: {
                  timer: true,
                  media: true,
                  notifications: true,
                  link: true,
                  calls: true,
                  clipboard: true,
                  shelf: true,
                  settings: true,
                  productivity: true,
                },
                idle_indicators: {
                  media: true,
                  battery: true,
                  notifications: true,
                },
                position_anchor: "center",
                position_x_ratio: 0.5,
                monitor_name: null,
              })
            }
          >
            Reset layout
          </button>
        </div>
      )}

      {/* Personalization: Greeting Name & Global Shortcut */}
      <div className="flex flex-col gap-2 rounded-lg bg-white/5 border border-white/10 p-2">
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="bifrost-user-name-input"
              className="inline-flex items-center gap-1.5 text-white/90 text-[12px]"
            >
              <User className="w-3.5 h-3.5 text-white/60" strokeWidth={1.75} aria-hidden="true" />
              <span>Your Name</span>
            </label>
            {nameSavedFlash && (
              <span className="text-[10px] text-[#C4B5FD]">Saved</span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <input
              id="bifrost-user-name-input"
              type="text"
              maxLength={40}
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={commitUserName}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitUserName();
                  (e.currentTarget as HTMLInputElement).blur();
                }
              }}
              placeholder="Enter your name"
              className="flex-1 h-7 px-2 rounded bg-[#09090B] border border-white/15 text-[11px] text-white placeholder:text-white/35 focus:outline-none focus:border-[#7C5CBF]"
            />
            {onUserNameChange && nameDraft.trim() !== userName.trim() && (
              <button
                type="button"
                onClick={commitUserName}
                className="h-7 px-2.5 rounded bg-[#7C5CBF] text-white text-[10px] font-semibold hover:bg-[#6A4CA8] transition-colors"
              >
                Save
              </button>
            )}
          </div>
          <span className="text-white/45 text-[10px]">
            Shown in the startup greeting
          </span>
        </div>

        <div className="flex flex-col gap-1 pt-1.5 border-t border-white/5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-white/90 text-[12px]">
              <Keyboard className="w-3.5 h-3.5 text-white/60" strokeWidth={1.75} aria-hidden="true" />
              <span>Toggle Shortcut</span>
            </span>
            <span className="text-[10px] text-white/45 tabular-nums">{toggleShortcut}</span>
          </div>
          <div className="grid grid-cols-2 gap-1" role="group" aria-label="Toggle Bifrost shortcut">
            {SHORTCUT_OPTIONS.map((shortcut) => {
              const active = toggleShortcut === shortcut;
              return (
                <button
                  key={shortcut}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onToggleShortcutChange?.(shortcut)}
                  className={`px-2 py-1 rounded text-[10px] transition-colors border tabular-nums ${
                    active
                      ? "bg-[#271E3B] text-[#E9D5FF] border-[#7C5CBF] font-medium"
                      : "bg-white/5 text-white/65 border-white/10 hover:text-white hover:bg-white/10"
                  }`}
                >
                  {shortcut}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Gaming OSD Mode Quick Toggle */}
      {gamingOsd && onGamingOsdChange && (
        <div className="flex flex-col gap-2 rounded-lg bg-white/5 border border-white/10 p-2">
          <div className="flex items-center gap-1.5 text-white/85 text-[11px] uppercase tracking-wider font-medium">
            <Activity className="w-3.5 h-3.5 text-[#C4B5FD]" strokeWidth={1.75} aria-hidden="true" />
            <span>Gaming OSD</span>
          </div>
          <ToggleSwitch
            enabled={gamingOsd.enabled}
            onToggle={() => onGamingOsdChange({ enabled: !gamingOsd.enabled })}
            label="Gaming OSD Mode"
            description="Transparent live FPS, GPU, CPU & RAM overlay"
          />
          {gamingOsd.enabled && (
            <div className="flex flex-wrap gap-1 pt-1 border-t border-white/5">
              {(
                [
                  { key: "show_fps", label: "FPS" },
                  { key: "show_frametime", label: "Frametime" },
                  { key: "show_gpu", label: "GPU" },
                  { key: "show_cpu", label: "CPU" },
                  { key: "show_temps", label: "Temps" },
                  { key: "show_ram", label: "RAM" },
                ] as const
              ).map(({ key, label }) => {
                const active = gamingOsd[key];
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onGamingOsdChange({ [key]: !active })}
                    className={`px-2 py-0.5 rounded text-[10px] border transition-colors ${
                      active
                        ? "bg-[#271E3B] border-[#7C5CBF] text-[#E9D5FF] font-medium"
                        : "bg-white/5 border-white/10 text-white/55 hover:text-white"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {onTimeFormatChange && (
        <div className="flex items-center justify-between gap-2 px-1 py-1">
          <div className="flex flex-col">
            <span className="text-white/90 text-[12px]">Clock format</span>
            <span className="text-white/45 text-[10px]">
              Use 12-hour or 24-hour time in the island
            </span>
          </div>
          <div
            className="flex items-center rounded-md bg-white/8 p-0.5 border border-white/10"
            role="group"
            aria-label="Clock format"
          >
            {(["12h", "24h"] as const).map((fmt) => {
              const active = timeFormat === fmt;
              return (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => onTimeFormatChange(fmt)}
                  aria-pressed={active}
                  className={`px-2 py-0.5 text-[10px] rounded transition-colors tabular-nums ${
                    active
                      ? "bg-[#7C5CBF] text-white font-medium"
                      : "text-white/60 hover:text-white"
                  }`}
                >
                  {fmt === "12h" ? "12-hr" : "24-hr"}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {onShowInFullscreenToggle && (
        <ToggleSwitch
          enabled={showInFullscreen}
          onToggle={onShowInFullscreenToggle}
          label="Always show in fullscreen"
          description="Keep island visible over fullscreen apps and videos"
        />
      )}

      {/* Auto-start toggle */}
      <ToggleSwitch
        enabled={autoStartEnabled}
        onToggle={onAutoStartToggle}
        label="Start with Windows"
        description="Launch Bifrost when you log in"
      />

      {/* Software Updates Card */}
      <div className="flex flex-col gap-1.5 rounded-lg bg-white/5 border border-white/10 p-2 mt-0.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-col min-w-0">
            <span className="text-white/90 text-[12px] font-medium">Software Updates</span>
            <span className="text-white/50 text-[10px] tabular-nums">
              Current version: v{updater?.currentVersion ?? "1.0.0"}
            </span>
          </div>
          {updater?.isStorePackage ? (
            <span className="text-[10px] text-white/60 px-2 py-1 rounded bg-white/5 border border-white/10">
              Microsoft Store
            </span>
          ) : (
            updater &&
            (updater.status === "idle" || updater.status === "up-to-date" || updater.status === "error") && (
              <button
                type="button"
                onClick={() => void updater.checkForUpdates()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/10 hover:bg-white/15 border border-white/10 text-[10px] text-white/90 font-medium transition-colors"
              >
                <RefreshCw className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                <span>{updater.status === "error" ? "Retry" : "Check for Updates"}</span>
              </button>
            )
          )}
        </div>
        {updater?.isStorePackage && (
          <span className="text-[10px] text-white/55">
            Updates are delivered automatically through the Microsoft Store.
          </span>
        )}

        {updater?.status === "checking" && (
          <div className="flex items-center gap-1.5 text-[11px] text-white/70 py-0.5">
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#C4B5FD]" strokeWidth={1.75} aria-hidden="true" />
            <span>Checking for updates...</span>
          </div>
        )}

        {updater?.status === "up-to-date" && (
          <div className="flex items-center gap-1.5 text-[11px] text-emerald-300/90 py-0.5">
            <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>You are on the latest version.</span>
          </div>
        )}

        {updater?.status === "available" && (
          <div className="flex flex-col gap-1.5 pt-1 border-t border-white/5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[#E9D5FF] font-medium tabular-nums">
                Version v{updater.availableVersion} is ready
              </span>
              <button
                type="button"
                onClick={() => void updater.installUpdate()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#7C5CBF] hover:bg-[#6A4CA8] text-white text-[10px] font-semibold transition-colors"
              >
                <Download className="w-3 h-3" strokeWidth={2} aria-hidden="true" />
                <span>Update &amp; Restart</span>
              </button>
            </div>
            {updater.releaseNotes && (
              <p className="text-[10px] text-white/55 line-clamp-2 leading-snug">
                {updater.releaseNotes}
              </p>
            )}
          </div>
        )}

        {(updater?.status === "downloading" || updater?.status === "installing" || updater?.status === "ready") && (
          <div className="flex flex-col gap-1 pt-1">
            <div className="flex items-center justify-between text-[10px] text-white/80">
              <span>
                {updater.status === "downloading"
                  ? "Downloading update..."
                  : updater.status === "installing"
                  ? "Installing update..."
                  : "Restarting Bifrost..."}
              </span>
              {updater.progress !== null && (
                <span className="tabular-nums text-[#C4B5FD]">{updater.progress}%</span>
              )}
            </div>
            <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
              <motion.div
                className="h-full rounded-full bg-[#7C5CBF]"
                initial={{ width: 0 }}
                animate={{ width: `${updater.progress ?? 100}%` }}
                transition={{ duration: 0.15 }}
              />
            </div>
          </div>
        )}

        {updater?.status === "error" && updater.error && (
          <div className="flex items-start gap-1.5 text-[10px] text-rose-300/90 py-0.5">
            <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
            <span className="leading-snug">{updater.error}</span>
          </div>
        )}
      </div>
    </div>
  );
}
