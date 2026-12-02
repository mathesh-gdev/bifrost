import { useEffect, useState } from "react";
import {
  Headphones,
  MessageSquare,
  Mic,
  MicOff,
  Pause,
  Phone,
  PhoneIncoming,
  PhoneOff,
  PhoneOutgoing,
  Play,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { ActiveCallInfo, CallCommandAction } from "../../../hooks/useBifrostLink";

interface CallBannerProps {
  call: ActiveCallInfo;
  variant?: "floating" | "compact";
  callAudioOnPc: boolean;
  onToggleCallAudio: () => void;
  onCommand: (action: CallCommandAction) => void;
  onQuickSms?: (number: string, body: string) => void;
}

export function formatCallDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${hours}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  }
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}

export function useLiveCallDuration(since?: number | null, state?: string): number | null {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!since || state === "ended") return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [since, state]);

  if (!since || state === "ringing" || state === "ended") return null;
  return Math.max(0, Math.floor((nowMs - since) / 1000));
}

export function CallBanner({
  call,
  variant = "floating",
  callAudioOnPc,
  onToggleCallAudio,
  onCommand,
  onQuickSms,
}: CallBannerProps) {
  const [quickSmsOpen, setQuickSmsOpen] = useState(false);
  const [quickSmsBody, setQuickSmsBody] = useState("I'll call you back soon.");
  const elapsedSecs = useLiveCallDuration(call.since, call.state);

  const isRinging = call.state === "ringing";
  const isHeld = Boolean(call.controls?.held);
  const isMuted = Boolean(call.controls?.muted);
  const isSpeaker = Boolean(call.controls?.speaker);
  const canHold = Boolean(call.controls?.canHold);

  const primaryLabel = call.name?.trim() || call.number?.trim() || (call.incoming ? "Unknown Caller" : "Outgoing Call");
  const secondaryNumber = call.name?.trim() && call.number?.trim() ? call.number.trim() : null;
  const statusLabel = isRinging
    ? "Incoming Call"
    : isHeld
      ? "On Hold"
      : call.incoming
        ? "On Call"
        : "Outgoing Call";

  if (variant === "compact") {
    return (
      <div
        className="mb-1.5 rounded-lg border border-[#7C5CBF] bg-[#111216] px-2.5 py-1.5 flex items-center justify-between gap-2 flex-shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-7 h-7 rounded-md flex items-center justify-center flex-shrink-0 border ${
              isRinging
                ? "bg-[#271E3B] border-[#7C5CBF] text-[#E9D5FF]"
                : "bg-[#123328] border-[#059669] text-[#A7F3D0]"
            }`}
          >
            {call.incoming ? (
              <PhoneIncoming className="w-3.5 h-3.5" strokeWidth={1.75} />
            ) : (
              <PhoneOutgoing className="w-3.5 h-3.5" strokeWidth={1.75} />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-white truncate">{primaryLabel}</span>
              {elapsedSecs !== null && (
                <span className="px-1.5 py-0.2 rounded bg-[#18181B] border border-white/10 text-[10px] font-mono text-zinc-200 tabular-nums flex-shrink-0">
                  {formatCallDuration(elapsedSecs)}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[10px] text-zinc-400 tabular-nums truncate">
              <span>{statusLabel}</span>
              {secondaryNumber && <span>· {secondaryNumber}</span>}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 flex-shrink-0">
          {isRinging ? (
            <>
              <button
                type="button"
                onClick={() => onCommand("answer")}
                className="h-7 px-2 rounded-md bg-[#059669] hover:bg-[#047857] text-white text-[10px] font-semibold flex items-center gap-1"
                title="Accept call (Ctrl+Shift+A)"
              >
                <Phone className="w-3 h-3" strokeWidth={1.75} />
                Accept
              </button>
              <button
                type="button"
                onClick={() => onCommand("silence")}
                className="h-7 px-1.5 rounded-md border border-white/15 bg-[#18181B] hover:bg-[#27272A] text-zinc-200"
                title="Silence ringer"
              >
                <VolumeX className="w-3 h-3" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => onCommand("decline")}
                className="h-7 px-2 rounded-md bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[10px] font-semibold flex items-center gap-1"
                title="Decline call (Ctrl+Shift+X)"
              >
                <PhoneOff className="w-3 h-3" strokeWidth={1.75} />
                Decline
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onToggleCallAudio}
                className={`h-7 px-2 rounded-md border text-[10px] font-medium flex items-center gap-1 transition-colors ${
                  callAudioOnPc
                    ? "bg-[#7C5CBF] border-[#7C5CBF] text-white"
                    : "bg-[#18181B] border-white/15 text-zinc-200 hover:bg-[#27272A]"
                }`}
                title={callAudioOnPc ? "Switch call audio to phone" : "Use PC mic & speaker"}
              >
                <Headphones className="w-3 h-3" strokeWidth={1.75} />
                <span className="hidden sm:inline">{callAudioOnPc ? "PC" : "Phone"}</span>
              </button>
              <button
                type="button"
                onClick={() => onCommand(isMuted ? "unmute" : "mute")}
                className={`h-7 w-7 rounded-md border flex items-center justify-center transition-colors ${
                  isMuted
                    ? "bg-[#3A270B] border-amber-600 text-amber-200"
                    : "bg-[#18181B] border-white/15 text-zinc-200 hover:bg-[#27272A]"
                }`}
                title={isMuted ? "Unmute mic" : "Mute mic"}
                aria-label={isMuted ? "Unmute mic" : "Mute mic"}
              >
                {isMuted ? <MicOff className="w-3 h-3" strokeWidth={1.75} /> : <Mic className="w-3 h-3" strokeWidth={1.75} />}
              </button>
              <button
                type="button"
                onClick={() => onCommand("decline")}
                className="h-7 px-2 rounded-md bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[10px] font-semibold flex items-center gap-1"
                title="End call (Ctrl+Shift+X)"
              >
                <PhoneOff className="w-3 h-3" strokeWidth={1.75} />
                End
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="absolute left-1/2 -translate-x-1/2 z-[105] w-[368px] rounded-lg border border-[#7C5CBF] bg-[#09090B] p-3"
      style={{ top: "calc(100% + 10px)", boxShadow: "0 10px 28px rgba(0, 0, 0, 0.55)" }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider border ${
                isRinging
                  ? "bg-[#271E3B] border-[#7C5CBF] text-[#E9D5FF]"
                  : isHeld
                    ? "bg-[#3A270B] border-amber-600 text-amber-200"
                    : "bg-[#123328] border-[#059669] text-[#A7F3D0]"
              }`}
            >
              {statusLabel}
            </span>
            {elapsedSecs !== null && (
              <span className="px-1.5 py-0.5 rounded bg-[#18181B] border border-white/10 text-zinc-100 text-[10px] font-mono tabular-nums">
                {formatCallDuration(elapsedSecs)}
              </span>
            )}
            {call.mediaAutoPaused && (
              <span className="px-1.5 py-0.5 rounded bg-[#3A270B] border border-amber-600 text-amber-200 text-[9px]">
                Media paused
              </span>
            )}
          </div>

          <div className="text-[14px] font-semibold text-white truncate mt-1.5 leading-tight">
            {primaryLabel}
          </div>
          {call.number && (
            <div className="text-[11px] text-zinc-400 tabular-nums mt-0.5">
              {call.number}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          {isRinging ? (
            <>
              <button
                type="button"
                onClick={() => onCommand("answer")}
                className="h-8 px-2.5 rounded-md bg-[#059669] hover:bg-[#047857] text-white text-[11px] font-semibold flex items-center gap-1 transition-colors"
                title="Accept call (Ctrl+Shift+A)"
              >
                <Phone className="w-3.5 h-3.5" strokeWidth={1.75} />
                Accept
              </button>
              <button
                type="button"
                onClick={() => onCommand("silence")}
                className="h-8 px-2 rounded-md border border-white/15 bg-[#18181B] hover:bg-[#27272A] text-zinc-200 transition-colors"
                title="Silence ringer"
                aria-label="Silence ringer"
              >
                <VolumeX className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => onCommand("decline")}
                className="h-8 px-2.5 rounded-md bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11px] font-semibold flex items-center gap-1 transition-colors"
                title="Decline call (Ctrl+Shift+X)"
              >
                <PhoneOff className="w-3.5 h-3.5" strokeWidth={1.75} />
                Decline
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => onCommand("decline")}
              className="h-8 px-2.5 rounded-md bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11px] font-semibold flex items-center gap-1 transition-colors"
              title="End call (Ctrl+Shift+X)"
            >
              <PhoneOff className="w-3.5 h-3.5" strokeWidth={1.75} />
              End Call
            </button>
          )}
        </div>
      </div>

      {/* Active Call Controls Row */}
      {!isRinging && (
        <div className="mt-2.5 pt-2 border-t border-white/10 flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={onToggleCallAudio}
            className={`h-7 px-2 rounded-md border text-[10px] font-medium flex items-center gap-1 transition-colors ${
              callAudioOnPc
                ? "bg-[#7C5CBF] border-[#7C5CBF] text-white"
                : "bg-[#18181B] border-white/15 text-zinc-200 hover:bg-[#27272A]"
            }`}
            title={callAudioOnPc ? "Switch call audio back to phone" : "Route call audio to PC"}
          >
            <Headphones className="w-3 h-3" strokeWidth={1.75} />
            {callAudioOnPc ? "PC Audio On" : "PC Audio"}
          </button>

          <button
            type="button"
            onClick={() => onCommand(isMuted ? "unmute" : "mute")}
            className={`h-7 px-2 rounded-md border text-[10px] font-medium flex items-center gap-1 transition-colors ${
              isMuted
                ? "bg-[#3A270B] border-amber-600 text-amber-200"
                : "bg-[#18181B] border-white/15 text-zinc-200 hover:bg-[#27272A]"
            }`}
          >
            {isMuted ? <MicOff className="w-3 h-3" strokeWidth={1.75} /> : <Mic className="w-3 h-3" strokeWidth={1.75} />}
            {isMuted ? "Unmute" : "Mute"}
          </button>

          <button
            type="button"
            onClick={() => onCommand(isSpeaker ? "earpiece" : "speaker")}
            className={`h-7 px-2 rounded-md border text-[10px] font-medium flex items-center gap-1 transition-colors ${
              isSpeaker
                ? "bg-[#271E3B] border-[#7C5CBF] text-[#E9D5FF]"
                : "bg-[#18181B] border-white/15 text-zinc-200 hover:bg-[#27272A]"
            }`}
          >
            <Volume2 className="w-3 h-3" strokeWidth={1.75} />
            Speaker
          </button>

          {canHold && (
            <button
              type="button"
              onClick={() => onCommand(isHeld ? "unhold" : "hold")}
              className={`h-7 px-2 rounded-md border text-[10px] font-medium flex items-center gap-1 transition-colors ${
                isHeld
                  ? "bg-[#3A270B] border-amber-600 text-amber-200"
                  : "bg-[#18181B] border-white/15 text-zinc-200 hover:bg-[#27272A]"
              }`}
            >
              {isHeld ? <Play className="w-3 h-3" strokeWidth={1.75} /> : <Pause className="w-3 h-3" strokeWidth={1.75} />}
              {isHeld ? "Resume" : "Hold"}
            </button>
          )}
        </div>
      )}

      {/* Quick SMS Reply when ringing */}
      {isRinging && call.number && onQuickSms && (
        <div className="mt-2 pt-2 border-t border-white/10">
          {!quickSmsOpen ? (
            <button
              type="button"
              onClick={() => setQuickSmsOpen(true)}
              className="text-[10px] text-[#C4B5FD] hover:text-white inline-flex items-center gap-1"
            >
              <MessageSquare className="w-3 h-3" strokeWidth={1.75} />
              Reply with Quick SMS...
            </button>
          ) : (
            <div className="flex gap-1.5">
              <input
                type="text"
                value={quickSmsBody}
                onChange={(e) => setQuickSmsBody(e.target.value)}
                className="flex-1 h-7 px-2 rounded bg-[#121216] border border-white/15 text-[11px] text-zinc-100 focus:outline-none focus:border-[#7C5CBF]"
              />
              <button
                type="button"
                onClick={() => {
                  if (call.number && quickSmsBody.trim()) {
                    onQuickSms(call.number, quickSmsBody.trim());
                    setQuickSmsOpen(false);
                  }
                }}
                className="h-7 px-2.5 rounded bg-[#7C5CBF] hover:bg-[#6A4CA8] text-white text-[11px] font-medium"
              >
                Send
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
