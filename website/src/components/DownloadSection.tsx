"use client";

import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
} from "lucide-react";
import {
  MICROSOFT_STORE_APP_URL,
  MICROSOFT_STORE_WEB_URL,
  useLatestRelease,
} from "@/hooks/useLatestRelease";

function formatSizeMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DownloadSection() {
  const {
    state,
    errorText,
    versionLabel,
    releaseUrl,
    exeUrl,
    exeSizeBytes,
    msiUrl,
    msiSizeBytes,
    apkUrl,
    apkSizeBytes,
    sumsUrl,
    refresh,
  } = useLatestRelease();

  return (
    <section id="downloads" className="py-16 sm:py-20 border-t border-white/10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
        <div>
          <h2 className="heading-section font-semibold text-white">
            Direct Downloads
          </h2>
          <p className="mt-2 text-zinc-400 prose-copy">
            Install once and stay up to date automatically. Both downloads start immediately without leaving this page.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {state === "loading" ? (
            <div
              className="h-9 w-36 rounded-md bg-white/10 animate-pulse"
              aria-label="Checking latest release"
            />
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#111114] px-3 py-1.5 font-mono text-xs text-zinc-300 tabular-nums">
              {state === "ready" ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400" strokeWidth={2} aria-hidden="true" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 text-amber-400" strokeWidth={2} aria-hidden="true" />
              )}
              <span>{versionLabel}</span>
            </span>
          )}

          <button
            type="button"
            onClick={() => void refresh()}
            className="min-h-[40px] px-3 rounded-md border border-white/10 bg-[#111114] text-xs font-medium text-zinc-300 hover:text-white hover:border-white/25 inline-flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {state === "error" && errorText && (
        <div
          role="status"
          className="mb-6 rounded-md border border-amber-400/30 bg-amber-400/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-amber-200"
        >
          <span>
            Live version check failed ({errorText}). Direct download links below remain active.
          </span>
          <button
            type="button"
            onClick={() => void refresh()}
            className="min-h-[36px] px-3 rounded border border-amber-300/40 bg-amber-400/15 text-xs font-semibold text-amber-100 hover:bg-amber-400/25"
          >
            Retry check
          </button>
        </div>
      )}

      {/* 2-column asymmetric split cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Windows card (7 cols) */}
        <div className="surface-card lg:col-span-7 rounded-lg border border-white/10 bg-[#111114] p-6 flex flex-col justify-between gap-6">
          <div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-semibold text-white">
                  Bifrost for Windows
                </h3>
                <p className="mt-1 text-sm text-zinc-400">
                  Windows 10 &amp; 11 (64-bit) · Includes signed in-app auto-updater
                </p>
              </div>
              <span className="font-mono text-xs text-zinc-300 border border-white/10 bg-[#0A0A0A] px-2.5 py-1 rounded tabular-nums">
                {exeSizeBytes ? formatSizeMb(exeSizeBytes) : "x64 Installer"}
              </span>
            </div>

            <div className="mt-5 flex flex-col gap-3">
              <a
                href={MICROSOFT_STORE_WEB_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[48px] px-4 py-3 rounded-md bg-cyan-400 text-zinc-950 font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-cyan-300 transition-colors"
              >
                <ShoppingBag className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
                <span>Get from Microsoft Store (Recommended)</span>
                <ExternalLink className="w-3.5 h-3.5" strokeWidth={2} aria-hidden="true" />
              </a>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <a
                  href={exeUrl}
                  download
                  className="min-h-[48px] px-4 py-3 rounded-md border border-white/15 bg-[#0A0A0A] text-zinc-100 font-medium text-sm inline-flex items-center justify-center gap-2 hover:border-white/30 hover:bg-[#17171C] transition-colors"
                >
                  <Download className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>Direct Setup (.exe)</span>
                </a>

                <a
                  href={msiUrl}
                  download
                  className="min-h-[48px] px-4 py-3 rounded-md border border-white/15 bg-[#0A0A0A] text-zinc-100 font-medium text-sm inline-flex items-center justify-center gap-2 hover:border-white/30 hover:bg-[#17171C] transition-colors tabular-nums"
                >
                  <Download className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    Direct MSI {msiSizeBytes ? `(${formatSizeMb(msiSizeBytes)})` : ""}
                  </span>
                </a>
              </div>
            </div>
          </div>

          <div className="rounded-md border border-white/10 bg-[#0A0A0A] p-3.5 text-xs text-zinc-400 space-y-1.5">
            <p className="text-zinc-200 font-medium flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-cyan-400" strokeWidth={1.75} aria-hidden="true" />
              Microsoft Store &amp; SmartScreen
            </p>
            <p>
              Installing from the{" "}
              <a
                href={MICROSOFT_STORE_APP_URL}
                className="text-cyan-300 hover:text-cyan-200 underline underline-offset-2"
              >
                Microsoft Store app
              </a>{" "}
              is Microsoft-signed with zero SmartScreen warning and automatic Store updates. Direct GitHub `.exe`/`.msi` installers may prompt SmartScreen (<strong className="text-zinc-200">More info</strong> → <strong className="text-zinc-200">Run anyway</strong>).
            </p>
          </div>
        </div>

        {/* Android card (5 cols) */}
        <div className="surface-card lg:col-span-5 rounded-lg border border-white/10 bg-[#111114] p-6 flex flex-col justify-between gap-6">
          <div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-semibold text-white">
                  Android Companion
                </h3>
                <p className="mt-1 text-sm text-zinc-400">
                  Android 8.0+ · ARM64 &amp; x86_64 universal APK
                </p>
              </div>
              <span className="font-mono text-xs text-zinc-300 border border-white/10 bg-[#0A0A0A] px-2.5 py-1 rounded tabular-nums">
                {apkSizeBytes ? formatSizeMb(apkSizeBytes) : "APK"}
              </span>
            </div>

            <div className="mt-5">
              <a
                href={apkUrl}
                download
                className="w-full min-h-[48px] px-4 py-3 rounded-md border border-cyan-400/40 bg-cyan-400/15 text-cyan-200 font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-cyan-400/25 transition-colors"
              >
                <Smartphone className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Download Android APK</span>
              </a>
            </div>
          </div>

          <div className="rounded-md border border-white/10 bg-[#0A0A0A] p-3.5 text-xs text-zinc-400 space-y-2">
            <p>
              Checks GitHub Releases inside the app with SHA-256 verification. Allow unrestricted battery when prompted to keep screen mirroring and notifications reliable.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-1 border-t border-white/10">
              <a
                href={sumsUrl}
                download
                className="text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 font-mono"
              >
                <span>SHA256SUMS.txt</span>
                <Download className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
              </a>
              <a
                href={releaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-zinc-300 hover:text-white inline-flex items-center gap-1"
              >
                <span>All release notes</span>
                <ExternalLink className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
