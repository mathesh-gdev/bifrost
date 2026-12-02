"use client";

import { MonitorSmartphone, ShoppingBag, Smartphone } from "lucide-react";
import { MICROSOFT_STORE_WEB_URL, useLatestRelease } from "@/hooks/useLatestRelease";

export function HeroDownloadButtons() {
  const { exeUrl, apkUrl, versionLabel } = useLatestRelease();

  return (
    <div className="mt-8 flex flex-wrap items-center gap-3 w-full sm:w-auto">
      <a
        href={MICROSOFT_STORE_WEB_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="min-h-[48px] px-5 py-3 rounded-md bg-cyan-400 text-zinc-950 text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-cyan-300 transition-colors flex-1 sm:flex-initial"
      >
        <ShoppingBag className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
        <span>Get on Microsoft Store</span>
      </a>

      <a
        href={exeUrl}
        download
        className="min-h-[48px] px-5 py-3 rounded-md border border-white/15 bg-[#111114] text-zinc-100 text-sm font-medium inline-flex items-center justify-center gap-2 hover:border-white/30 hover:bg-[#17171C] transition-colors flex-1 sm:flex-initial"
      >
        <MonitorSmartphone className="w-4 h-4 text-cyan-300" strokeWidth={1.75} aria-hidden="true" />
        <span>Windows Setup (.exe)</span>
      </a>

      <a
        href={apkUrl}
        download
        className="min-h-[48px] px-5 py-3 rounded-md border border-white/15 bg-[#111114] text-zinc-100 text-sm font-medium inline-flex items-center justify-center gap-2 hover:border-white/30 hover:bg-[#17171C] transition-colors flex-1 sm:flex-initial"
      >
        <Smartphone className="w-4 h-4 text-cyan-300" strokeWidth={1.75} aria-hidden="true" />
        <span>Download Android APK</span>
      </a>

      <span className="w-full font-mono text-xs text-zinc-500 tabular-nums">
        {versionLabel} · Windows 10/11 (x64) &amp; Android 8+
      </span>
    </div>
  );
}
