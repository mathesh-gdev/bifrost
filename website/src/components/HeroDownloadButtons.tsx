"use client";

import { motion } from "motion/react";
import { MonitorSmartphone, ShoppingBag, Smartphone } from "lucide-react";
import { MICROSOFT_STORE_WEB_URL, useLatestRelease } from "@/hooks/useLatestRelease";

export function HeroDownloadButtons() {
  const { exeUrl, apkUrl, versionLabel } = useLatestRelease();

  return (
    <div className="mt-8 flex flex-wrap items-center gap-3 w-full sm:w-auto">
      <motion.a
        href={MICROSOFT_STORE_WEB_URL}
        target="_blank"
        rel="noopener noreferrer"
        whileHover={{ y: -1 }}
        whileTap={{ scale: 0.98 }}
        transition={{ duration: 0.16, ease: "easeOut" }}
        className="min-h-[48px] px-5 py-3 rounded-md bg-[#7C5CBF] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#8A6BCE] transition-colors flex-1 sm:flex-initial"
      >
        <ShoppingBag className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
        <span>Get on Microsoft Store</span>
      </motion.a>

      <motion.a
        href={exeUrl}
        download
        whileHover={{ y: -1 }}
        whileTap={{ scale: 0.98 }}
        transition={{ duration: 0.16, ease: "easeOut" }}
        className="min-h-[48px] px-5 py-3 rounded-md border border-white/15 bg-[#121216] text-zinc-100 text-sm font-medium inline-flex items-center justify-center gap-2 hover:border-[#7C5CBF]/60 hover:bg-[#18181D] transition-colors flex-1 sm:flex-initial"
      >
        <MonitorSmartphone className="w-4 h-4 text-[#9D82D8]" strokeWidth={1.75} aria-hidden="true" />
        <span>Windows Setup (.exe)</span>
      </motion.a>

      <motion.a
        href={apkUrl}
        download
        whileHover={{ y: -1 }}
        whileTap={{ scale: 0.98 }}
        transition={{ duration: 0.16, ease: "easeOut" }}
        className="min-h-[48px] px-5 py-3 rounded-md border border-white/15 bg-[#121216] text-zinc-100 text-sm font-medium inline-flex items-center justify-center gap-2 hover:border-[#7C5CBF]/60 hover:bg-[#18181D] transition-colors flex-1 sm:flex-initial"
      >
        <Smartphone className="w-4 h-4 text-[#9D82D8]" strokeWidth={1.75} aria-hidden="true" />
        <span>Download Android APK</span>
      </motion.a>

      <span className="w-full font-mono text-xs text-zinc-400 tabular-nums">
        {versionLabel} · Windows 10/11 (x64) &amp; Android 8+
      </span>
    </div>
  );
}
