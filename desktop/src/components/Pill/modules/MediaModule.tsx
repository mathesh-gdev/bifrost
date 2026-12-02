import { motion, AnimatePresence } from "motion/react";
import { useState, useCallback, useRef, useMemo, useEffect } from "react";
import { Music, RefreshCw, Play, Disc3, ChevronDown, AlignLeft } from "lucide-react";
import type { MediaInfo, MediaTimeline, MediaPlaybackInfo, InstalledMediaPlayer } from "../../../hooks/useMediaSession";
import { tauriInvoke, isTauriAvailable } from "../../../lib/tauri";
import { microInteractions, gpuLayerHints } from "../animations";

interface LyricsResponseDto {
  synced_lyrics?: string | null;
  plain_lyrics?: string | null;
}

interface ParsedLyricLine {
  timeMs: number | null;
  text: string;
}

function parseLrcLines(synced?: string | null, plain?: string | null): ParsedLyricLine[] {
  if (synced) {
    const out: ParsedLyricLine[] = [];
    const regex = /^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/;
    for (const raw of synced.split(/\r?\n/)) {
      const match = raw.match(regex);
      if (match) {
        const mins = Number(match[1]);
        const secs = Number(match[2]);
        const msStr = (match[3] || "0").padEnd(3, "0").slice(0, 3);
        const ms = mins * 60_000 + secs * 1000 + Number(msStr);
        const text = match[4].trim();
        if (text) out.push({ timeMs: ms, text });
      }
    }
    if (out.length > 0) return out;
  }
  if (plain) {
    return plain
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((text) => ({ timeMs: null, text }));
  }
  return [];
}

// =============================================================================
// Media Playing Indicator (animated bars for idle/hover)
// =============================================================================

interface MediaIndicatorProps {
  isPlaying: boolean;
}

export function MediaIndicator({ isPlaying }: MediaIndicatorProps) {
  return (
    <div className="flex items-end gap-0.5 h-3 ml-1" style={gpuLayerHints.transform}>
      {[0, 1, 2].map(i => (
        <motion.div
          key={i}
          className="w-0.5 rounded-full"
          style={{
            ...gpuLayerHints.transform,
            backgroundColor: "var(--bifrost-accent, #7C5CBF)",
          }}
          animate={{
            height: isPlaying
              ? ["4px", "12px", "6px", "10px", "4px"]
              : "4px",
          }}
          transition={{
            duration: 0.8,
            repeat: isPlaying ? Infinity : 0,
            delay: i * 0.15,
            ease: "easeInOut",
          }}
        />
      ))}
    </div>
  );
}

// =============================================================================
// Media Compact View (for idle/hover state)
// =============================================================================

interface MediaCompactProps {
  media: MediaInfo;
  onPlayPause?: () => void;
}

export function MediaCompact({ media, onPlayPause }: MediaCompactProps) {
  return (
    <div
      className="flex items-center gap-2 px-1 cursor-pointer"
      onClick={onPlayPause}
    >
      <MediaIndicator isPlaying={media.isPlaying} />
      <span className="text-[12px] text-white/90 truncate max-w-[80px]">
        {media.title || "Unknown"}
      </span>
    </div>
  );
}

// =============================================================================
// Seekbar Component
// =============================================================================

// Cache for formatted times to avoid repeated calculations
const timeCache = new Map<number, string>();
const MAX_TIME_CACHE_SIZE = 100;

function formatTime(ms: number): string {
  const cached = timeCache.get(ms);
  if (cached) return cached;
  
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const result = `${minutes}:${seconds.toString().padStart(2, "0")}`;
  
  // Limit cache size
  if (timeCache.size > MAX_TIME_CACHE_SIZE) {
    timeCache.clear();
  }
  timeCache.set(ms, result);
  
  return result;
}

interface SeekBarProps {
  timeline: MediaTimeline;
  accentColor?: string;
  onSeek: (positionMs: number) => void;
}

function SeekBar({ timeline, accentColor, onSeek }: SeekBarProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [dragPosition, setDragPosition] = useState(0);
  const barRef = useRef<HTMLDivElement>(null);

  const progress = isDragging
    ? dragPosition
    : timeline.durationMs > 0
    ? timeline.positionMs / timeline.durationMs
    : 0;

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (!timeline.canSeek || !barRef.current) return;
      e.preventDefault();
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      const rect = barRef.current.getBoundingClientRect();
      const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      setDragPosition(pos);
      setIsDragging(true);
    },
    [timeline.canSeek]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!isDragging || !barRef.current) return;
      const rect = barRef.current.getBoundingClientRect();
      const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      setDragPosition(pos);
    },
    [isDragging]
  );

  const handlePointerUp = useCallback(() => {
    if (!isDragging) return;
    setIsDragging(false);
    onSeek(dragPosition * timeline.durationMs);
  }, [isDragging, dragPosition, timeline.durationMs, onSeek]);

  const displayPosition = isDragging
    ? dragPosition * timeline.durationMs
    : timeline.positionMs;

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (!timeline.canSeek) return;
      let next: number | null = null;
      switch (e.key) {
        case "ArrowRight":
        case "ArrowUp":
          next = timeline.positionMs + 5000;
          break;
        case "ArrowLeft":
        case "ArrowDown":
          next = timeline.positionMs - 5000;
          break;
        case "Home":
          next = 0;
          break;
        case "End":
          next = timeline.durationMs;
          break;
        default:
          return;
      }
      e.preventDefault();
      onSeek(Math.max(0, Math.min(timeline.durationMs, next)));
    },
    [timeline.canSeek, timeline.positionMs, timeline.durationMs, onSeek]
  );

  return (
    <div className="flex flex-col gap-1 w-full px-1">
      <div
        ref={barRef}
        className="relative h-1.5 bg-white/15 rounded-full cursor-pointer group"
        role="slider"
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={timeline.durationMs}
        aria-valuenow={displayPosition}
        aria-valuetext={formatTime(displayPosition)}
        tabIndex={timeline.canSeek ? 0 : -1}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onKeyDown={handleKeyDown}
        style={gpuLayerHints.transform}
      >
        <div
          className="absolute left-0 top-0 h-full rounded-full transition-[width] duration-100"
          style={{
            width: `${progress * 100}%`,
            backgroundColor: accentColor || "#3B82F6",
          }}
        />
        {/* Drag handle — visible on hover/drag */}
        {timeline.canSeek && (
          <div
            className="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
            style={{
              left: `calc(${progress * 100}% - 6px)`,
              backgroundColor: accentColor || "#3B82F6",
              opacity: isDragging ? 1 : undefined,
            }}
          />
        )}
      </div>
      <div className="flex justify-between text-[10px] text-white/50 tabular-nums">
        <span>{formatTime(displayPosition)}</span>
        <span>{formatTime(timeline.durationMs)}</span>
      </div>
    </div>
  );
}

// =============================================================================
// Repeat & Shuffle Icons
// =============================================================================

function RepeatIcon({ mode }: { mode: "none" | "track" | "list" }) {
  if (mode === "track") {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
        <path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z"/>
        <text x="12" y="15" textAnchor="middle" fontSize="8" fill="currentColor">1</text>
      </svg>
    );
  }
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z"/>
    </svg>
  );
}

function ShuffleIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <path d="M10.59 9.17L5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41l-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z"/>
    </svg>
  );
}

// =============================================================================
// Media Expanded View (full controls)
// =============================================================================

// Cache for source labels to avoid repeated string operations
const sourceLabelCache = new Map<string, string | null>();
const MAX_SOURCE_CACHE_SIZE = 50;

/** Derive a short source label from raw app/source ID to avoid wrapping long strings */
function getSourceLabel(appName: string | undefined): string | null {
  if (!appName?.trim()) return null;
  
  const cached = sourceLabelCache.get(appName);
  if (cached !== undefined) return cached;
  
  const lower = appName.toLowerCase();
  let result: string | null;
  
  if (lower.includes("spotify web")) result = "Spotify Web";
  else if (lower.includes("youtube music")) result = "YouTube Music";
  else if (lower.includes("youtube")) result = "YouTube";
  else if (lower.includes("spotify")) result = "Spotify";
  else if (lower.includes("soundcloud")) result = "SoundCloud";
  else if (lower.includes("apple music")) result = "Apple Music";
  else if (lower.includes("chrome")) result = "Chrome";
  else if (lower.includes("firefox")) result = "Firefox";
  else if (lower.includes("edge")) result = "Edge";
  else if (lower.includes("vlc")) result = "VLC";
  else result = appName.length > 18 ? `${appName.slice(0, 18)}…` : appName;
  
  // Limit cache size
  if (sourceLabelCache.size > MAX_SOURCE_CACHE_SIZE) {
    sourceLabelCache.clear();
  }
  sourceLabelCache.set(appName, result);
  
  return result;
}

interface PlayerIconProps {
  player: InstalledMediaPlayer;
}

function PlayerIcon({ player }: PlayerIconProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (player.iconDataUrl && !imgFailed) {
    return (
      <img
        src={player.iconDataUrl}
        alt=""
        className="w-5 h-5 rounded object-contain flex-shrink-0"
        onError={() => setImgFailed(true)}
      />
    );
  }

  return <Disc3 className="w-4 h-4 text-[#A98FE4] flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />;
}

interface MediaExpandedProps {
  media: MediaInfo | null;
  recentSources?: string[];
  timeline?: MediaTimeline | null;
  playbackInfo?: MediaPlaybackInfo | null;
  accentColor?: string;
  installedPlayers?: InstalledMediaPlayer[];
  isScanningPlayers?: boolean;
  onScanPlayers?: () => void;
  onLaunchPlayer?: (exePath: string) => void;
  onPlayPause: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onToggleRepeat?: () => void;
  onToggleShuffle?: () => void;
  onPauseOthers?: () => void;
  onSeek?: (positionMs: number) => void;
}

export function MediaExpanded({
  media,
  recentSources = [],
  timeline,
  playbackInfo,
  accentColor,
  installedPlayers = [],
  isScanningPlayers = false,
  onScanPlayers,
  onLaunchPlayer,
  onPlayPause,
  onNext,
  onPrevious,
  onToggleRepeat,
  onToggleShuffle,
  onPauseOthers,
  onSeek,
}: MediaExpandedProps) {
  const [showPlayersDrawer, setShowPlayersDrawer] = useState(false);
  const [showLyrics, setShowLyrics] = useState(false);
  const [lyricsLines, setLyricsLines] = useState<ParsedLyricLine[]>([]);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsTrackKey, setLyricsTrackKey] = useState("");
  const activeLyricRef = useRef<HTMLDivElement | null>(null);
  const [hasScannedOnce, setHasScannedOnce] = useState(false);
  const autoScanTriggeredRef = useRef(false);

  const trackKey = media ? `${media.artist}::${media.title}` : "";

  useEffect(() => {
    if (!showLyrics || !media || !isTauriAvailable()) return;
    if (trackKey === lyricsTrackKey && lyricsLines.length > 0) return;
    let mounted = true;
    setLyricsLoading(true);
    setLyricsTrackKey(trackKey);
    const durationSecs = timeline?.durationMs ? Math.round(timeline.durationMs / 1000) : null;
    tauriInvoke<LyricsResponseDto | null>(
      "fetch_media_lyrics",
      {
        artist: media.artist,
        title: media.title,
        durationSecs,
      },
      { silent: true }
    )
      .then((res) => {
        if (!mounted) return;
        setLyricsLines(parseLrcLines(res?.synced_lyrics, res?.plain_lyrics));
      })
      .catch(() => {
        if (mounted) setLyricsLines([]);
      })
      .finally(() => {
        if (mounted) setLyricsLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [showLyrics, trackKey, media, timeline?.durationMs, lyricsTrackKey, lyricsLines.length]);

  const activeLyricIdx = useMemo(() => {
    if (!timeline || lyricsLines.length === 0) return -1;
    let best = -1;
    for (let i = 0; i < lyricsLines.length; i++) {
      const t = lyricsLines[i].timeMs;
      if (t !== null && t <= timeline.positionMs + 250) {
        best = i;
      }
    }
    return best;
  }, [lyricsLines, timeline]);

  useEffect(() => {
    if (showLyrics && activeLyricIdx >= 0 && activeLyricRef.current) {
      activeLyricRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [showLyrics, activeLyricIdx]);

  useEffect(() => {
    if (!media && onScanPlayers && !autoScanTriggeredRef.current && installedPlayers.length === 0) {
      autoScanTriggeredRef.current = true;
      setHasScannedOnce(true);
      onScanPlayers();
    }
  }, [media, onScanPlayers, installedPlayers.length]);

  const handleScanClick = useCallback(() => {
    setHasScannedOnce(true);
    onScanPlayers?.();
  }, [onScanPlayers]);

  // Memoize source label to avoid recalculation
  const sourceLabel = useMemo(() => {
    if (!media) return null;
    return getSourceLabel(media.appName);
  }, [media?.appName]);

  if (!media) {
    return (
      <div className="flex flex-col gap-3 py-2">
        <div className="flex flex-col items-center justify-center gap-1.5 py-1 text-center">
          <div className="w-10 h-10 rounded-lg bg-white/10 border border-white/10 flex items-center justify-center">
            <Music className="w-5 h-5 text-white/60" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <span className="text-white/85 text-[13px] font-medium">No media playing</span>
          <span className="text-white/55 text-[11px] max-w-prose">
            Play music or launch an installed player below
          </span>
        </div>

        {/* Installed media player scanner */}
        <div className="rounded-lg bg-white/[0.04] border border-white/10 p-2 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-white/75 text-[11px] font-medium uppercase tracking-wider">
              Installed Players
            </span>
            <button
              type="button"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] transition-colors ${
                showLyrics
                  ? "bg-white/20 text-white"
                  : "bg-white/10 text-white/75 hover:text-white hover:bg-white/15"
              }`}
              aria-expanded={showLyrics}
              aria-label="Toggle song lyrics"
              onClick={() => setShowLyrics((v) => !v)}
            >
              <AlignLeft className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
              <span>Lyrics</span>
            </button>
            {onScanPlayers && (
              <motion.button
                type="button"
                disabled={isScanningPlayers}
                onClick={handleScanClick}
                aria-label="Scan for installed media players"
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-white/10 hover:bg-white/15 border border-white/10 text-[11px] text-white/90 font-medium transition-colors disabled:opacity-50"
                whileTap={{ scale: 0.96 }}
              >
                <RefreshCw
                  className={`w-3 h-3 ${isScanningPlayers ? "animate-spin" : ""}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{isScanningPlayers ? "Scanning..." : "Scan Players"}</span>
              </motion.button>
            )}
          </div>

          {isScanningPlayers && installedPlayers.length === 0 ? (
            <div className="grid grid-cols-2 gap-1.5" aria-busy="true" aria-label="Scanning for media players">
              {[0, 1].map((idx) => (
                <div
                  key={idx}
                  className="h-9 rounded-md bg-white/[0.06] animate-pulse border border-white/5"
                />
              ))}
            </div>
          ) : installedPlayers.length > 0 ? (
            <div className="grid grid-cols-2 gap-1.5 max-h-28 overflow-y-auto pr-0.5">
              {installedPlayers.map((player) => (
                <motion.button
                  key={player.id}
                  type="button"
                  onClick={() => onLaunchPlayer?.(player.exePath)}
                  aria-label={`Open ${player.name}`}
                  className="flex items-center gap-2 px-2 py-1.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-left transition-colors group"
                  whileTap={{ scale: 0.97 }}
                >
                  <PlayerIcon player={player} />
                  <span className="text-[11px] text-white/90 truncate flex-1 font-medium">
                    {player.name}
                  </span>
                  <Play
                    className="w-3 h-3 text-white/40 group-hover:text-[#A98FE4] flex-shrink-0 transition-colors"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </motion.button>
              ))}
            </div>
          ) : (
            <div className="text-center py-2 text-[11px] text-white/50">
              {hasScannedOnce
                ? "No media players found on this PC"
                : "Tap Scan Players to find Spotify, VLC, and more"}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 py-1">
      {/* Now Playing Info */}
      <div className="flex items-center gap-3">
        {/* Real Album art or fallback */}
        <div className="w-12 h-12 rounded-lg bg-white/10 border border-white/10 flex items-center justify-center flex-shrink-0 overflow-hidden">
          {media.albumArtDataUrl ? (
            <img
              src={media.albumArtDataUrl}
              alt={media.album || media.title || "Album art"}
              className="w-full h-full object-cover"
              draggable={false}
            />
          ) : (
            <Music className="w-5 h-5 text-white/75" strokeWidth={1.75} aria-hidden="true" />
          )}
        </div>

        {/* Track info - single line each, source one line */}
        <div className="flex flex-col min-w-0 flex-1">
          <span
            className="text-white font-medium truncate text-pill-md"
            title={media.title || undefined}
          >
            {media.title || "Unknown Track"}
          </span>
          <span
            className="text-pill-muted text-pill-base truncate"
            title={media.artist || undefined}
          >
            {media.artist || "Unknown Artist"}
          </span>
          {sourceLabel && (
            <span
              className="text-white/70 text-pill-base truncate mt-pill-xs"
              title={sourceLabel}
            >
              via {sourceLabel}
            </span>
          )}
        </div>

        {/* Playing indicator */}
        <MediaIndicator isPlaying={media.isPlaying} />
      </div>

      {/* Seekbar */}
      {timeline && timeline.durationMs > 0 && onSeek && (
        <SeekBar
          timeline={timeline}
          accentColor={accentColor}
          onSeek={onSeek}
        />
      )}

      {/* Controls */}
      <div className="flex items-center justify-center gap-2" role="group" aria-label="Media playback controls">
        {/* Shuffle */}
        {onToggleShuffle && (
          <motion.button
            className="w-7 h-7 rounded-full flex items-center justify-center"
            aria-label={playbackInfo?.isShuffle ? "Disable shuffle" : "Enable shuffle"}
            style={{
              color: playbackInfo?.isShuffle ? (accentColor || "#3B82F6") : "rgba(255,255,255,0.5)",
            }}
            whileHover={microInteractions.icon.whileHover}
            whileTap={microInteractions.icon.whileTap}
            transition={microInteractions.icon.transition}
            onClick={onToggleShuffle}
          >
            <ShuffleIcon />
          </motion.button>
        )}

        {/* Previous */}
        <motion.button
          className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-white"
          aria-label="Previous track"
          whileHover={microInteractions.icon.whileHover}
          whileTap={microInteractions.icon.whileTap}
          style={{ backgroundColor: "rgba(255, 255, 255, 0.1)" }}
          transition={microInteractions.icon.transition}
          onClick={onPrevious}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onPrevious();
            }
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M6 6h2v12H6V6zm3.5 6 8.5 6V6l-8.5 6z"/>
          </svg>
        </motion.button>

        {/* Play/Pause */}
        <motion.button
          className="w-12 h-12 rounded-full flex items-center justify-center text-white"
          aria-label={media.isPlaying ? "Pause playback" : "Play playback"}
          style={{ backgroundColor: accentColor ? `${accentColor}40` : "rgba(255, 255, 255, 0.2)" }}
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          onClick={onPlayPause}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onPlayPause();
            }
          }}
        >
          {media.isPlaying ? (
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M6 4h4v16H6V4zm8 0h4v16h-4V4z"/>
            </svg>
          ) : (
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M8 5v14l11-7L8 5z"/>
            </svg>
          )}
        </motion.button>

        {/* Next */}
        <motion.button
          className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-white"
          aria-label="Next track"
          whileHover={microInteractions.icon.whileHover}
          whileTap={microInteractions.icon.whileTap}
          style={{ backgroundColor: "rgba(255, 255, 255, 0.1)" }}
          transition={microInteractions.icon.transition}
          onClick={onNext}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onNext();
            }
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M6 18l8.5-6L6 6v12zm8.5 0h2V6h-2v12z"/>
          </svg>
        </motion.button>

        {/* Repeat */}
        {onToggleRepeat && (
          <motion.button
            className="w-7 h-7 rounded-full flex items-center justify-center"
            aria-label={`Repeat: ${playbackInfo?.repeatMode || "none"}`}
            style={{
              color: playbackInfo?.repeatMode !== "none" ? (accentColor || "#3B82F6") : "rgba(255,255,255,0.5)",
            }}
            whileHover={microInteractions.icon.whileHover}
            whileTap={microInteractions.icon.whileTap}
            transition={microInteractions.icon.transition}
            onClick={onToggleRepeat}
          >
            <RepeatIcon mode={playbackInfo?.repeatMode || "none"} />
          </motion.button>
        )}
      </div>

      {(recentSources.length > 0 || onPauseOthers || onScanPlayers) && (
        <div className="flex flex-col gap-1.5 mt-1">
          <div className="flex items-center justify-center gap-1.5 flex-wrap">
            {onPauseOthers && (
              <button
                type="button"
                className="px-2 py-1 rounded text-[10px] bg-white/10 text-white/75 hover:text-white hover:bg-white/15 transition-colors"
                aria-label="Pause audio in other apps"
                onClick={onPauseOthers}
              >
                Pause other sessions
              </button>
            )}
            <button
              type="button"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] transition-colors ${
                showLyrics
                  ? "bg-white/20 text-white"
                  : "bg-white/10 text-white/75 hover:text-white hover:bg-white/15"
              }`}
              aria-expanded={showLyrics}
              aria-label="Toggle song lyrics"
              onClick={() => setShowLyrics((v) => !v)}
            >
              <AlignLeft className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
              <span>Lyrics</span>
            </button>
            {onScanPlayers && (
              <button
                type="button"
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] bg-white/10 text-white/75 hover:text-white hover:bg-white/15 transition-colors"
                aria-expanded={showPlayersDrawer}
                aria-label="Toggle installed media players"
                onClick={() => {
                  const nextOpen = !showPlayersDrawer;
                  setShowPlayersDrawer(nextOpen);
                  if (nextOpen && installedPlayers.length === 0 && !isScanningPlayers) {
                    handleScanClick();
                  }
                }}
              >
                <span>Players</span>
                <ChevronDown
                  className={`w-3 h-3 transition-transform ${showPlayersDrawer ? "rotate-180" : ""}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </button>
            )}
          </div>

          <AnimatePresence>
            {showLyrics && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="overflow-hidden"
              >
                <div className="rounded-md bg-white/[0.04] border border-white/10 p-2 max-h-28 overflow-y-auto flex flex-col gap-1">
                  {lyricsLoading ? (
                    <div className="flex flex-col gap-1.5 py-1">
                      <div className="h-3 w-3/4 rounded bg-white/10 animate-pulse" />
                      <div className="h-3 w-1/2 rounded bg-white/10 animate-pulse" />
                    </div>
                  ) : lyricsLines.length === 0 ? (
                    <span className="text-[10px] text-white/50 text-center py-2">
                      No lyrics found for this track
                    </span>
                  ) : (
                    lyricsLines.map((line, idx) => {
                      const isCurrent = idx === activeLyricIdx;
                      return (
                        <div
                          key={`${idx}-${line.text.slice(0, 12)}`}
                          ref={isCurrent ? activeLyricRef : undefined}
                          className={`text-[11px] leading-snug transition-colors ${
                            isCurrent
                              ? "text-white font-semibold"
                              : "text-white/45"
                          }`}
                        >
                          {line.text}
                        </div>
                      );
                    })
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {showPlayersDrawer && onScanPlayers && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="overflow-hidden"
              >
                <div className="rounded-md bg-white/[0.04] border border-white/10 p-1.5 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-white/60 uppercase tracking-wider">Launch Player</span>
                    <button
                      type="button"
                      disabled={isScanningPlayers}
                      onClick={handleScanClick}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/15 text-[10px] text-white/80 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-2.5 h-2.5 ${isScanningPlayers ? "animate-spin" : ""}`}
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>{isScanningPlayers ? "Scanning..." : "Scan Players"}</span>
                    </button>
                  </div>
                  {installedPlayers.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {installedPlayers.map((player) => (
                        <button
                          key={player.id}
                          type="button"
                          onClick={() => onLaunchPlayer?.(player.exePath)}
                          className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-white/[0.07] hover:bg-white/[0.14] border border-white/10 text-[10px] text-white/90 transition-colors"
                        >
                          <PlayerIcon player={player} />
                          <span className="truncate max-w-[90px]">{player.name}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className="text-[10px] text-white/50 text-center py-1">
                      {isScanningPlayers ? "Scanning installed players..." : "No media players found"}
                    </span>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {recentSources.length > 0 && (
            <div className="flex flex-wrap gap-1 justify-center">
              {recentSources.slice(0, 5).map((source) => (
                <span
                  key={source}
                  className={`text-[10px] px-1.5 py-0.5 rounded border ${
                    source === media?.appName
                      ? "bg-white/15 text-white border-white/20"
                      : "bg-white/5 text-white/60 border-white/10"
                  }`}
                  aria-label={`Recent media source ${source}`}
                >
                  {source}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
