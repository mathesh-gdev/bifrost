"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
  AppWindow,
  BatteryCharging,
  Bell,
  Clipboard,
  FolderOpen,
  Globe,
  Keyboard,
  MessageSquareReply,
  MonitorSmartphone,
  Music,
  Pause,
  Play,
  Send,
  Timer,
  Upload,
} from "lucide-react";

type DemoScenarioId = "recent" | "media" | "reply" | "mirror" | "drop";
type ShellShape = "island" | "notch";

interface ScenarioMeta {
  id: DemoScenarioId;
  label: string;
  caption: string;
}

const SCENARIOS: ScenarioMeta[] = [
  {
    id: "recent",
    label: "Recent Apps",
    caption: "Hovering expands the notch to reveal your last 5 desktop windows inside the border.",
  },
  {
    id: "media",
    label: "Music + Timer",
    caption: "Active timer progress hugs the outer frame while playback controls stay live.",
  },
  {
    id: "reply",
    label: "Quick Reply",
    caption: "Answer phone messages directly on Windows without unlocking your handset.",
  },
  {
    id: "mirror",
    label: "60 FPS Mirror",
    caption: "Stream your phone display over LAN or USB and type straight from your laptop keyboard.",
  },
  {
    id: "drop",
    label: "File Drop",
    caption: "Drag any file from Windows Explorer onto the island to send it straight to your phone.",
  },
];

const RECENT_APPS = [
  { id: "editor", name: "Code Editor", Icon: AppWindow, accent: "text-[#9D82D8]" },
  { id: "browser", name: "Browser", Icon: Globe, accent: "text-amber-300" },
  { id: "files", name: "Explorer", Icon: FolderOpen, accent: "text-zinc-200" },
  { id: "player", name: "VLC Player", Icon: Music, accent: "text-[#C4B5FD]" },
  { id: "notes", name: "Clipboard", Icon: Clipboard, accent: "text-zinc-100" },
];

export function DynamicIslandPreview() {
  const [scenario, setScenario] = useState<DemoScenarioId>("recent");
  const [shape, setShape] = useState<ShellShape>("island");
  const [autoCycle, setAutoCycle] = useState(false);
  const [replyDraft, setReplyDraft] = useState("Reaching Indiranagar in 10 mins");
  const [replySent, setReplySent] = useState(false);

  useEffect(() => {
    if (!autoCycle) return;
    const timer = window.setInterval(() => {
      setScenario((prev) => {
        const idx = SCENARIOS.findIndex((s) => s.id === prev);
        return SCENARIOS[(idx + 1) % SCENARIOS.length].id;
      });
    }, 4200);
    return () => window.clearInterval(timer);
  }, [autoCycle]);

  const activeMeta = SCENARIOS.find((s) => s.id === scenario) ?? SCENARIOS[0];

  const handleSelectScenario = (id: DemoScenarioId) => {
    setAutoCycle(false);
    setReplySent(false);
    setScenario(id);
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="rounded-lg border border-white/10 bg-[#111114] p-4 sm:p-5 flex flex-col gap-4">
        {/* Top bar controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs uppercase tracking-wider text-zinc-400">
              Interactive Preview
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div
              className="inline-flex rounded-md border border-white/10 bg-[#0A0A0A] p-0.5"
              role="group"
              aria-label="Shell style"
            >
              {(["island", "notch"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setShape(mode)}
                  aria-pressed={shape === mode}
                  className={`min-h-[32px] px-2.5 rounded text-xs font-medium capitalize transition-colors ${
                    shape === mode
                      ? "bg-white/15 text-white"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setAutoCycle((prev) => !prev)}
              className="min-h-[32px] inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#0A0A0A] px-2.5 text-xs font-medium text-zinc-300 hover:border-white/20 hover:text-white transition-colors"
            >
              {autoCycle ? (
                <>
                  <Pause className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>Pause demo</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>Auto cycle</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Simulated Windows desktop top edge */}
        <div className="relative rounded-md border border-white/10 bg-[#09090B] bg-surface-grid px-4 pt-3 pb-5 min-h-[260px] flex flex-col items-center justify-start overflow-hidden">
          <div
            className={`w-full max-w-[340px] border bg-[#0E0E12] text-zinc-100 transition-colors ${
              scenario === "media"
                ? "border-amber-400/75"
                : scenario === "drop"
                  ? "border-[#7C5CBF]"
                  : "border-white/15"
            } ${
              shape === "notch"
                ? "rounded-b-xl rounded-t-none border-t-0 -mt-3 pt-2.5"
                : "rounded-xl mt-1"
            } px-3.5 py-2.5`}
          >
            {/* Top HUD row inside the pill */}
            <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
              <div className="flex items-center gap-1.5 min-w-0">
                {scenario === "media" ? (
                  <span className="inline-flex items-end gap-0.5 h-3.5" aria-hidden="true">
                    <span className="w-0.5 h-3 bg-[#7C5CBF] rounded-sm eq-bar eq-bar-1" />
                    <span className="w-0.5 h-3.5 bg-[#9D82D8] rounded-sm eq-bar eq-bar-2" />
                    <span className="w-0.5 h-2.5 bg-[#7C5CBF] rounded-sm eq-bar eq-bar-3" />
                  </span>
                ) : (
                  <span className="text-[#9D82D8] font-bold tracking-wider text-[11px]">BIFROST</span>
                )}
              </div>

              <div className="flex items-center gap-1.5 font-semibold text-sm text-white">
                {scenario === "media" ? (
                  <span className="text-amber-300 inline-flex items-center gap-1">
                    <Timer className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                    18:42
                  </span>
                ) : (
                  <span>
                    <span className="text-[#9D82D8]">1</span>2:11
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 text-zinc-300">
                <span className="inline-flex items-center gap-0.5 text-[11px]">
                  <BatteryCharging className="w-3.5 h-3.5 text-[#9D82D8]" strokeWidth={1.75} aria-hidden="true" />
                  92%
                </span>
                <span className="inline-flex items-center justify-center min-w-[20px] px-1 rounded bg-red-500/20 text-red-300 border border-red-400/30 text-[10px]">
                  3
                </span>
              </div>
            </div>

            {/* Inside-notch animated payload */}
            <AnimatePresence mode="wait">
              <motion.div
                key={scenario}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: "easeOut" }}
                className="mt-3 pt-2.5 border-t border-white/10"
              >
                {scenario === "recent" && (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span>Recent windows inside notch</span>
                      <span className="font-mono text-zinc-300">Alt+B</span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {RECENT_APPS.map(({ id, name, Icon, accent }) => (
                        <div
                          key={id}
                          className="rounded-md border border-white/10 bg-[#17171C] py-2 px-1 flex flex-col items-center gap-1"
                        >
                          <Icon className={`w-4 h-4 ${accent}`} strokeWidth={1.75} aria-hidden="true" />
                          <span className="text-[10px] text-zinc-300 truncate max-w-full">
                            {name.split(" ")[0]}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {scenario === "media" && (
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-md border border-white/10 bg-[#17171C] flex items-center justify-center flex-shrink-0">
                        <Music className="w-4 h-4 text-[#9D82D8]" strokeWidth={1.75} aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          Kun Faya Kun (Live)
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate">
                          A.R. Rahman · via VLC Player
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-amber-300 border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 rounded tabular-nums flex-shrink-0">
                      Focus 25m
                    </span>
                  </div>
                )}

                {scenario === "reply" && (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Bell className="w-3.5 h-3.5 text-[#9D82D8] flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span className="text-xs font-semibold text-white truncate">
                          Rohan Verma · Messages
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-zinc-400">OnePlus 12</span>
                    </div>
                    <p className="text-xs text-zinc-300">
                      Hey, are we still meeting at 6:30 PM?
                    </p>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!replyDraft.trim()) return;
                        setReplySent(true);
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <label htmlFor="preview-reply" className="sr-only">
                        Simulated phone reply
                      </label>
                      <input
                        id="preview-reply"
                        type="text"
                        value={replyDraft}
                        onChange={(e) => {
                          setReplyDraft(e.target.value);
                          setReplySent(false);
                        }}
                        className="flex-1 min-h-[34px] rounded-md border border-white/15 bg-[#0A0A0A] px-2.5 text-xs text-white"
                      />
                      <button
                        type="submit"
                        className="min-h-[34px] px-2.5 rounded-md bg-[#7C5CBF] text-white text-xs font-semibold inline-flex items-center gap-1 hover:bg-[#8A6BCE] transition-colors"
                      >
                        <Send className="w-3 h-3" strokeWidth={2} aria-hidden="true" />
                        <span>{replySent ? "Sent" : "Send"}</span>
                      </button>
                    </form>
                  </div>
                )}

                {scenario === "mirror" && (
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-md border border-[#7C5CBF]/50 bg-[#271E3B] flex items-center justify-center flex-shrink-0">
                        <MonitorSmartphone className="w-4 h-4 text-[#E9D5FF]" strokeWidth={1.75} aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white">
                          Pixel 8 · 1080×2400 · 60 FPS
                        </p>
                        <p className="text-[11px] text-zinc-400 font-mono tabular-nums">
                          LAN 3 ms · Keyboard active
                        </p>
                      </div>
                    </div>
                    <Keyboard className="w-4 h-4 text-[#9D82D8] flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  </div>
                )}

                {scenario === "drop" && (
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-md border border-[#7C5CBF]/60 bg-[#271E3B] flex items-center justify-center flex-shrink-0">
                        <Upload className="w-4 h-4 text-[#E9D5FF]" strokeWidth={1.75} aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          invoice-nov-2026.pdf (1.4 MB)
                        </p>
                        <p className="text-[11px] text-[#9D82D8]">
                          Ready to send to OnePlus 12
                        </p>
                      </div>
                    </div>
                    <MessageSquareReply className="w-4 h-4 text-zinc-400 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          <p className="mt-auto pt-4 text-center text-xs text-zinc-400 max-w-sm">
            {activeMeta.caption}
          </p>
        </div>

        {/* Scenario switcher buttons */}
        <div
          className="grid grid-cols-2 sm:grid-cols-5 gap-1.5"
          role="group"
          aria-label="Preview states"
        >
          {SCENARIOS.map((item) => {
            const active = item.id === scenario;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectScenario(item.id)}
                aria-pressed={active}
                className={`min-h-[40px] px-2 py-1.5 rounded-md border text-xs font-medium transition-colors ${
                  active
                    ? "border-[#7C5CBF] bg-[#7C5CBF] text-white"
                    : "border-white/10 bg-[#09090B] text-zinc-400 hover:text-zinc-100 hover:border-white/20"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>
    </MotionConfig>
  );
}
