"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Pause,
  Play,
  X,
} from "lucide-react";

export type ShowcaseCategory = "all" | "studio" | "hud";

export interface ShowcaseSlide {
  id: string;
  src: string;
  title: string;
  tag: string;
  category: Exclude<ShowcaseCategory, "all">;
  caption: string;
  aspect: "16/9" | "1/1";
}

const SLIDES: ShowcaseSlide[] = [
  {
    id: "obsidian-poster",
    src: "/showcase/obsidian-poster.webp",
    title: "Precision Control, Framed in Obsidian",
    tag: "Studio Art",
    category: "studio",
    caption:
      "Flat obsidian surfaces paired with crisp 1px borders and solid #7C5CBF controls.",
    aspect: "16/9",
  },
  {
    id: "win11-media",
    src: "/showcase/win11-media.webp",
    title: "Media Controls & Synced Lyrics",
    tag: "Windows HUD",
    category: "hud",
    caption:
      "Always-on-top Dynamic Island HUD with live album art, interactive seekbar, and synced LRCLIB lyrics.",
    aspect: "16/9",
  },
  {
    id: "gaming-osd",
    src: "/showcase/gaming-osd.webp",
    title: "Fullscreen Gaming OSD & Telemetry",
    tag: "Studio Art",
    category: "studio",
    caption:
      "Pin a crisp single-row HUD tracking FPS, CPU, GPU, memory, and battery even over fullscreen games.",
    aspect: "16/9",
  },
  {
    id: "suite-bento",
    src: "/showcase/suite-bento.webp",
    title: "All-in-One Windows Bento Suite",
    tag: "Studio Art",
    category: "studio",
    caption:
      "Media playback, per-app volume, DDC/CI brightness, Focus Timer, and encrypted Vault in one notch.",
    aspect: "16/9",
  },
  {
    id: "win11-ambient",
    src: "/showcase/win11-ambient.webp",
    title: "Compact at Rest on Windows 11",
    tag: "Windows HUD",
    category: "hud",
    caption:
      "Stays tucked unobtrusively at top-center showing track title, countdown, and live system telemetry.",
    aspect: "16/9",
  },
  {
    id: "audio-mixer",
    src: "/showcase/audio-mixer.webp",
    title: "Per-App WASAPI Mixer & DDC/CI Brightness",
    tag: "Windows HUD",
    category: "hud",
    caption:
      "Adjust individual app sliders, switch Windows audio devices, and control external monitor brightness.",
    aspect: "16/9",
  },
  {
    id: "focus-timer",
    src: "/showcase/focus-timer.webp",
    title: "Border-Hugging Focus Timer",
    tag: "Windows HUD",
    category: "hud",
    caption:
      "Start Pomodoro sprints or custom countdowns that trace remaining progress along the island border.",
    aspect: "16/9",
  },
  {
    id: "clipboard-vault",
    src: "/showcase/clipboard-vault.webp",
    title: "Encrypted Clipboard Vault with OTP Guard",
    tag: "Windows HUD",
    category: "hud",
    caption:
      "Search pinned snippets and screenshots stored encrypted locally while excluding OTPs and passwords.",
    aspect: "16/9",
  },
  {
    id: "file-shelf",
    src: "/showcase/file-shelf.webp",
    title: "Drag-Drop File Shelf & Alerts",
    tag: "Windows HUD",
    category: "hud",
    caption:
      "Stage working files across virtual desktops, trigger Windows share targets, and review alerts cleanly.",
    aspect: "16/9",
  },
  {
    id: "customization-studio",
    src: "/showcase/customization-studio.webp",
    title: "Fullscreen Settings & Custom Hex Picker",
    tag: "Windows HUD",
    category: "hud",
    caption:
      "Switch between Floating Island and Top Notch shells, pick any accent hex, and reorder pinned tabs.",
    aspect: "16/9",
  },
  {
    id: "box-art-ai",
    src: "/showcase/box-art-ai.webp",
    title: "Bifrost Island Edition Tile",
    tag: "Store Art",
    category: "studio",
    caption:
      "Matte ceramic obsidian emblem with the signature geometric Bifrost ribbon and top pill geometry.",
    aspect: "1/1",
  },
];

const CATEGORIES: Array<{ id: ShowcaseCategory; label: string }> = [
  { id: "all", label: "All Showcase" },
  { id: "studio", label: "Promotional Studio" },
  { id: "hud", label: "Desktop Screens" },
];

export function ShowcaseGallery() {
  const [category, setCategory] = useState<ShowcaseCategory>("all");
  const [activeId, setActiveId] = useState<string>(SLIDES[0].id);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [autoPlay, setAutoPlay] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const visibleSlides = useMemo(
    () => (category === "all" ? SLIDES : SLIDES.filter((s) => s.category === category)),
    [category]
  );

  const activeIdx = Math.max(
    0,
    visibleSlides.findIndex((s) => s.id === activeId)
  );
  const activeSlide = visibleSlides[activeIdx] ?? visibleSlides[0];

  useEffect(() => {
    if (!autoPlay || visibleSlides.length <= 1) return;
    const timer = window.setInterval(() => {
      setDirection(1);
      setActiveId((prev) => {
        const idx = visibleSlides.findIndex((s) => s.id === prev);
        const nextIdx = (idx + 1) % visibleSlides.length;
        return visibleSlides[nextIdx].id;
      });
    }, 4500);
    return () => window.clearInterval(timer);
  }, [autoPlay, visibleSlides]);

  const stepSlide = (delta: 1 | -1) => {
    setAutoPlay(false);
    setDirection(delta);
    const nextIdx = (activeIdx + delta + visibleSlides.length) % visibleSlides.length;
    setActiveId(visibleSlides[nextIdx].id);
  };

  const selectSlide = (idx: number) => {
    setAutoPlay(false);
    setDirection(idx >= activeIdx ? 1 : -1);
    setActiveId(visibleSlides[idx].id);
  };

  return (
    <MotionConfig reducedMotion="user">
      <section
        id="showcase"
        className="mx-auto max-w-6xl px-4 sm:px-6 py-16 sm:py-20 border-t border-white/10"
      >
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.14em] text-[#9D82D8]">
              Visual Showcase · Microsoft Store Assets
            </p>
            <h2 className="heading-section mt-2 font-semibold text-white">
              Crafted in flat obsidian and solid logo purple
            </h2>
            <p className="mt-2 text-zinc-400 prose-copy">
              Browse every Bifrost screen—from live Windows 11 media controls and Gaming OSD telemetry to encrypted clipboard tools.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Category filter with shared spring pill */}
            <div
              className="inline-flex rounded-md border border-white/10 bg-[#121216] p-1 gap-1"
              role="group"
              aria-label="Filter showcase category"
            >
              {CATEGORIES.map((cat) => {
                const isSelected = category === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setAutoPlay(false);
                      setCategory(cat.id);
                    }}
                    aria-pressed={isSelected}
                    className={`relative min-h-[36px] px-3 rounded text-xs font-medium transition-colors ${
                      isSelected ? "text-white" : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="showcaseFilterPill"
                        transition={{ type: "spring", stiffness: 360, damping: 32 }}
                        className="absolute inset-0 rounded bg-[#7C5CBF]"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10">{cat.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setAutoPlay((v) => !v)}
              className="min-h-[44px] px-3.5 rounded-md border border-white/10 bg-[#121216] text-xs font-medium text-zinc-200 hover:border-[#7C5CBF] inline-flex items-center gap-1.5 transition-colors"
            >
              {autoPlay ? (
                <>
                  <Pause className="w-3.5 h-3.5 text-[#9D82D8]" strokeWidth={2} aria-hidden="true" />
                  <span>Pause tour</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 text-[#9D82D8]" strokeWidth={2} aria-hidden="true" />
                  <span>Auto tour</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Main Showcase Stage */}
        <div className="rounded-lg border border-white/10 bg-[#121216] p-3 sm:p-4">
          <div className="relative overflow-hidden rounded-md border border-white/10 bg-[#09090B]">
            <AnimatePresence mode="wait" custom={direction}>
              <motion.div
                key={activeSlide.id}
                custom={direction}
                initial={{ opacity: 0, x: direction * 28 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: direction * -28 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                className="relative aspect-video w-full flex items-center justify-center bg-[#09090B]"
              >
                <Image
                  src={activeSlide.src}
                  alt={activeSlide.title}
                  width={activeSlide.aspect === "1/1" ? 900 : 1600}
                  height={900}
                  className={
                    activeSlide.aspect === "1/1"
                      ? "h-full w-auto object-contain py-3"
                      : "w-full h-full object-cover"
                  }
                />
              </motion.div>
            </AnimatePresence>

            {/* Quick Prev / Next / Fullscreen Controls */}
            <div className="absolute top-3 right-3 flex items-center gap-2 z-10">
              <button
                type="button"
                onClick={() => stepSlide(-1)}
                aria-label="Previous screenshot"
                className="w-11 h-11 rounded-md border border-white/15 bg-[#09090B]/90 text-zinc-100 hover:border-[#7C5CBF] hover:bg-[#121216] inline-flex items-center justify-center transition-colors"
              >
                <ChevronLeft className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => stepSlide(1)}
                aria-label="Next screenshot"
                className="w-11 h-11 rounded-md border border-white/15 bg-[#09090B]/90 text-zinc-100 hover:border-[#7C5CBF] hover:bg-[#121216] inline-flex items-center justify-center transition-colors"
              >
                <ChevronRight className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => dialogRef.current?.showModal()}
                aria-label={`Inspect ${activeSlide.title} fullscreen`}
                className="w-11 h-11 rounded-md border border-white/15 bg-[#09090B]/90 text-zinc-100 hover:border-[#7C5CBF] hover:bg-[#121216] inline-flex items-center justify-center transition-colors"
              >
                <Maximize2 className="w-4 h-4" strokeWidth={1.9} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Caption & Index Metadata Strip */}
          <div className="mt-4 px-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-[11px] uppercase tracking-wider px-2 py-0.5 rounded bg-[#271E3B] border border-[#7C5CBF] text-[#E9D5FF]">
                  {activeSlide.tag}
                </span>
                <h3 className="text-base sm:text-lg font-semibold text-white">
                  {activeSlide.title}
                </h3>
              </div>
              <p className="mt-1.5 text-sm text-zinc-400 max-w-prose">
                {activeSlide.caption}
              </p>
            </div>

            <span className="font-mono text-xs text-zinc-400 tabular-nums whitespace-nowrap">
              {String(activeIdx + 1).padStart(2, "0")} / {String(visibleSlides.length).padStart(2, "0")}
            </span>
          </div>

          {/* Interactive Thumbnail Strip */}
          <div
            className="mt-4 pt-4 border-t border-white/10 grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-11 gap-2"
            role="list"
            aria-label="Showcase thumbnails"
          >
            {visibleSlides.map((item, idx) => {
              const isSelected = item.id === activeSlide.id;
              return (
                <motion.button
                  key={item.id}
                  type="button"
                  role="listitem"
                  onClick={() => selectSlide(idx)}
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.97 }}
                  transition={{ duration: 0.14 }}
                  aria-label={`View ${item.title}`}
                  aria-current={isSelected ? "true" : undefined}
                  className={`relative aspect-video rounded overflow-hidden border transition-colors bg-[#09090B] ${
                    isSelected
                      ? "border-[#7C5CBF] ring-1 ring-[#7C5CBF]"
                      : "border-white/10 opacity-70 hover:opacity-100 hover:border-white/25"
                  }`}
                >
                  <Image
                    src={item.src}
                    alt=""
                    width={320}
                    height={180}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                </motion.button>
              );
            })}
          </div>
        </div>

        {/* Native accessible Lightbox dialog */}
        <dialog
          ref={dialogRef}
          aria-labelledby="showcase-dialog-title"
          onClick={(e) => {
            if (e.target === dialogRef.current) {
              dialogRef.current.close();
            }
          }}
          className="showcase-dialog m-auto max-w-6xl w-[94vw] rounded-lg border border-white/15 bg-[#09090B] p-4 text-zinc-50 backdrop:bg-black/80"
        >
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-white/10">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-wider text-[#9D82D8]">
                {activeSlide.tag}
              </p>
              <h3 id="showcase-dialog-title" className="text-base font-semibold text-white">
                {activeSlide.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="Close fullscreen preview"
              className="w-11 h-11 rounded-md border border-white/10 bg-[#121216] text-zinc-200 hover:border-[#7C5CBF] inline-flex items-center justify-center"
            >
              <X className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
          <div className="mt-3 rounded-md overflow-hidden border border-white/10 bg-[#09090B]">
            <Image
              src={activeSlide.src}
              alt={activeSlide.title}
              width={activeSlide.aspect === "1/1" ? 900 : 1600}
              height={900}
              className="w-full max-h-[78vh] object-contain mx-auto"
            />
          </div>
        </dialog>
      </section>
    </MotionConfig>
  );
}
