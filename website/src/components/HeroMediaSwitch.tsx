"use client";

import { useState } from "react";
import Image from "next/image";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { Layers, Sparkles } from "lucide-react";
import { DynamicIslandPreview } from "./DynamicIslandPreview";

type HeroMode = "keynote" | "interactive";

export function HeroMediaSwitch() {
  const [mode, setMode] = useState<HeroMode>("keynote");

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex flex-col gap-3">
        {/* Compact Segmented Mode Switcher */}
        <div className="flex items-center justify-between gap-3">
          <div
            className="inline-flex rounded-md border border-white/10 bg-[#121216] p-1 gap-1"
            role="group"
            aria-label="Hero preview mode"
          >
            {(
              [
                { id: "keynote", label: "Studio Showcase", Icon: Sparkles },
                { id: "interactive", label: "Interactive HUD", Icon: Layers },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = mode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMode(id)}
                  aria-pressed={active}
                  className={`relative min-h-[36px] px-3 rounded text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                    active ? "text-white" : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="heroPreviewModePill"
                      transition={{ type: "spring", stiffness: 360, damping: 32 }}
                      className="absolute inset-0 rounded bg-[#7C5CBF]"
                      aria-hidden="true"
                    />
                  )}
                  <Icon className="relative z-10 w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span className="relative z-10">{label}</span>
                </button>
              );
            })}
          </div>

          <span className="hidden sm:inline-block font-mono text-[11px] text-zinc-400 uppercase tracking-wider">
            v1.0.0 · Solid Obsidian
          </span>
        </div>

        {/* Viewport Stage */}
        <AnimatePresence mode="wait">
          {mode === "keynote" ? (
            <motion.div
              key="keynote"
              initial={{ opacity: 0, y: 10, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.99 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="rounded-lg border border-white/10 bg-[#121216] p-2.5 overflow-hidden"
            >
              <div className="relative aspect-video w-full overflow-hidden rounded-md border border-white/10 bg-[#09090B]">
                <Image
                  src="/showcase/hero-keynote.webp"
                  alt="Bifrost Island running at the top edge of a Windows 11 studio display"
                  width={1600}
                  height={900}
                  priority
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="mt-2.5 px-1.5 pb-1 flex items-center justify-between gap-3 text-xs">
                <span className="text-zinc-300">
                  Floating Dynamic Island · Always on Top
                </span>
                <button
                  type="button"
                  onClick={() => setMode("interactive")}
                  className="font-mono text-[#9D82D8] hover:text-white underline underline-offset-4 transition-colors min-h-[32px]"
                >
                  Try interactive demo
                </button>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="interactive"
              initial={{ opacity: 0, y: 10, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.99 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            >
              <DynamicIslandPreview />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
