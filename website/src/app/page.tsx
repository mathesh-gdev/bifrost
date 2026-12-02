import Image from "next/image";
import Link from "next/link";
import {
  ArrowDown,
  BellRing,
  ClipboardCheck,
  FolderUp,
  Keyboard,
  Layers,
  Lock,
  MonitorSmartphone,
  Music2,
  RefreshCw,
  SlidersHorizontal,
  Wifi,
} from "lucide-react";
import { DynamicIslandPreview } from "@/components/DynamicIslandPreview";
import { DownloadSection } from "@/components/DownloadSection";
import { HeroDownloadButtons } from "@/components/HeroDownloadButtons";

const ARCHITECTURE_ROWS = [
  {
    aspect: "Network Transport",
    detail: "Direct peer-to-peer QUIC with TLS 1.3 encryption over local Wi-Fi or USB ADB",
    guarantee: "Zero cloud relay",
  },
  {
    aspect: "Device Pairing",
    detail: "QR code scan + 6-digit Short Authentication String confirmation",
    guarantee: "Mutual key trust",
  },
  {
    aspect: "Mirroring & Input",
    detail: "Hardware-accelerated H.264/HEVC video with touch, scroll, and laptop keyboard events",
    guarantee: "60 FPS target",
  },
  {
    aspect: "Sensitive Data",
    detail: "On-device classification filters OTPs and password manager copies out of clipboard sync",
    guarantee: "Local storage only",
  },
  {
    aspect: "Software Updates",
    detail: "Desktop Tauri signed manifests + Android SHA-256 verified APK installer",
    guarantee: "Ask before restart",
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#0A0A0A] text-zinc-50">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Top Navigation */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0A0A0A]/90 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <a href="#" className="inline-flex items-center gap-2.5 min-h-[44px]">
            <Image
              src="/bifrost-192.png"
              alt="Bifrost logo"
              width={28}
              height={28}
              className="rounded-md"
              priority
            />
            <span className="font-mono text-sm font-bold tracking-[0.16em] text-white">
              BIFROST
            </span>
          </a>

          <nav aria-label="Primary" className="hidden md:flex items-center gap-6">
            <a
              href="#features"
              className="min-h-[44px] inline-flex items-center text-sm text-zinc-400 hover:text-white transition-colors"
            >
              Features
            </a>
            <a
              href="#architecture"
              className="min-h-[44px] inline-flex items-center text-sm text-zinc-400 hover:text-white transition-colors"
            >
              Architecture
            </a>
            <a
              href="#downloads"
              className="min-h-[44px] inline-flex items-center text-sm text-zinc-400 hover:text-white transition-colors"
            >
              Downloads
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <a
              href="#downloads"
              className="min-h-[44px] px-4 rounded-md bg-cyan-400 text-zinc-950 text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-cyan-300 transition-colors"
            >
              <span>Download</span>
              <ArrowDown className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
            </a>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1">
        {/* Asymmetric 2-Column Split Hero */}
        <section className="mx-auto max-w-6xl px-4 sm:px-6 pt-12 pb-16 sm:pt-20 sm:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 flex flex-col items-start">
              <p className="font-mono text-xs uppercase tracking-[0.14em] text-cyan-400">
                Windows 11 · Android 8+ · Local-First Bridge
              </p>

              <h1 className="heading-display mt-4 font-semibold text-white">
                Your phone and Windows PC,{" "}
                <span className="font-serif font-normal text-zinc-200">
                  connected directly.
                </span>
              </h1>

              <p className="mt-5 text-base sm:text-lg text-zinc-400 prose-copy">
                Bifrost puts a fast Dynamic Island at the top of your Windows screen and links it to your Android phone over local Wi-Fi or USB. Mirror your phone at 60 FPS, reply to messages from your keyboard, and share files with zero cloud servers.
              </p>

              {/* Direct Download CTAs */}
              <HeroDownloadButtons />

              {/* Crisp technical facts strip */}
              <dl className="mt-8 pt-6 border-t border-white/10 grid grid-cols-3 gap-6 w-full max-w-lg font-mono tabular-nums">
                <div>
                  <dt className="text-[11px] uppercase tracking-wider text-zinc-500">
                    Transport
                  </dt>
                  <dd className="mt-1 text-sm font-semibold text-zinc-100">
                    QUIC / TLS 1.3
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wider text-zinc-500">
                    Mirroring
                  </dt>
                  <dd className="mt-1 text-sm font-semibold text-zinc-100">
                    60 FPS + Keys
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wider text-zinc-500">
                    Cloud Accounts
                  </dt>
                  <dd className="mt-1 text-sm font-semibold text-cyan-300">
                    None (Local)
                  </dd>
                </div>
              </dl>
            </div>

            {/* Interactive Product Preview */}
            <div className="lg:col-span-6">
              <DynamicIslandPreview />
            </div>
          </div>
        </section>

        {/* Asymmetrical 60/40 Bento Feature Grid */}
        <section id="features" className="mx-auto max-w-6xl px-4 sm:px-6 py-16 sm:py-20 border-t border-white/10">
          <div className="max-w-2xl mb-10">
            <h2 className="heading-section font-semibold text-white">
              Built for everyday desk workflows
            </h2>
            <p className="mt-2.5 text-zinc-400 prose-copy">
              Every control lives inside one quiet top-edge bar that stays out of your way until you hover, drop a file, or press <kbd className="font-mono text-xs px-1.5 py-0.5 rounded border border-white/15 bg-[#111114] text-zinc-200">Alt+B</kbd>.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Wide Card 1 (7 cols) */}
            <article className="surface-card lg:col-span-7 rounded-lg border border-white/10 bg-[#111114] p-6 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between gap-3">
                  <MonitorSmartphone className="w-5 h-5 text-cyan-400" strokeWidth={1.75} aria-hidden="true" />
                  <span className="font-mono text-xs text-zinc-400 tabular-nums">
                    H.264 / HEVC · USB &amp; LAN
                  </span>
                </div>
                <h3 className="mt-4 text-xl font-semibold text-white">
                  60 FPS Phone Mirroring with Laptop Keyboard Input
                </h3>
                <p className="mt-2 text-sm text-zinc-400 prose-copy">
                  Open your phone screen in a crisp low-latency window on Windows. Click, scroll, type directly with your laptop keyboard, paste snippets with Ctrl+V, or reconnect in one click if your phone switches Wi-Fi.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-white/10 font-mono text-xs">
                <div className="rounded border border-white/10 bg-[#0A0A0A] px-2.5 py-2 text-zinc-300 flex items-center gap-1.5">
                  <Keyboard className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Full typing</span>
                </div>
                <div className="rounded border border-white/10 bg-[#0A0A0A] px-2.5 py-2 text-zinc-300 flex items-center gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Auto recovery</span>
                </div>
                <div className="rounded border border-white/10 bg-[#0A0A0A] px-2.5 py-2 text-zinc-300">
                  Back / Home / Recents
                </div>
                <div className="rounded border border-white/10 bg-[#0A0A0A] px-2.5 py-2 text-zinc-300">
                  Dark screen mode
                </div>
              </div>
            </article>

            {/* Compact Card 2 (5 cols) */}
            <article className="surface-card lg:col-span-5 rounded-lg border border-white/10 bg-[#111114] p-6 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between gap-3">
                  <Layers className="w-5 h-5 text-cyan-400" strokeWidth={1.75} aria-hidden="true" />
                  <span className="font-mono text-xs text-zinc-400">
                    Island or Notch
                  </span>
                </div>
                <h3 className="mt-4 text-xl font-semibold text-white">
                  Recent Apps Inside the Notch &amp; Top-Edge Snap
                </h3>
                <p className="mt-2 text-sm text-zinc-400 prose-copy">
                  Hover over the clock to reveal your last 5 desktop apps neatly inside the expanded border. Drag along the top edge, recenter in one click, or right-click to tuck for 5 seconds when clicking browser tabs behind it.
                </p>
              </div>
              <p className="text-xs font-mono text-zinc-400 border-t border-white/10 pt-3">
                12h / 24h clock · Multi-monitor support · Personalized startup greeting
              </p>
            </article>

            {/* Compact Card 3 (5 cols) */}
            <article className="surface-card lg:col-span-5 rounded-lg border border-white/10 bg-[#111114] p-6 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between gap-3">
                  <BellRing className="w-5 h-5 text-cyan-400" strokeWidth={1.75} aria-hidden="true" />
                  <span className="font-mono text-xs text-zinc-400">
                    Calls &amp; Replies
                  </span>
                </div>
                <h3 className="mt-4 text-xl font-semibold text-white">
                  Inline Message Replies, Call Banner &amp; Drag-Drop Send
                </h3>
                <p className="mt-2 text-sm text-zinc-400 prose-copy">
                  Reply to WhatsApp or SMS toasts straight from the banner without losing focus, accept incoming calls with automatic PC media ducking, or drop any file onto the island to send it to your phone.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs text-zinc-300 border-t border-white/10 pt-3">
                <FolderUp className="w-4 h-4 text-cyan-400 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>Drag from Windows Explorer to send in one click</span>
              </div>
            </article>

            {/* Wide Card 4 (7 cols) */}
            <article className="surface-card lg:col-span-7 rounded-lg border border-white/10 bg-[#111114] p-6 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between gap-3">
                  <Music2 className="w-5 h-5 text-cyan-400" strokeWidth={1.75} aria-hidden="true" />
                  <span className="font-mono text-xs text-zinc-400">
                    Audio · Clipboard · Updates
                  </span>
                </div>
                <h3 className="mt-4 text-xl font-semibold text-white">
                  Media Player Scanner, Per-App Mixer &amp; Protected Clipboard
                </h3>
                <p className="mt-2 text-sm text-zinc-400 prose-copy">
                  Scan and launch installed players like VLC, Spotify, or MusicBee right from the Music tab. Balance per-app audio levels, run focus timers around the outer border, and sync clipboard text while keeping OTPs and passwords private.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-3 border-t border-white/10 text-xs text-zinc-300">
                <div className="rounded border border-white/10 bg-[#0A0A0A] px-3 py-2 flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-cyan-400 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Encrypted clipboard vault</span>
                </div>
                <div className="rounded border border-white/10 bg-[#0A0A0A] px-3 py-2 flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-cyan-400 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Per-app Windows mixer</span>
                </div>
                <div className="rounded border border-white/10 bg-[#0A0A0A] px-3 py-2 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-cyan-400 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Signed auto-updates</span>
                </div>
              </div>
            </article>
          </div>
        </section>

        {/* Architecture & Privacy Spec Table */}
        <section id="architecture" className="mx-auto max-w-6xl px-4 sm:px-6 py-16 sm:py-20 border-t border-white/10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-4">
              <div className="inline-flex items-center gap-2 text-cyan-400 font-mono text-xs uppercase tracking-wider">
                <Wifi className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Shared Rust Engine</span>
              </div>
              <h2 className="heading-section mt-3 font-semibold text-white">
                Local network first, verifiable by code
              </h2>
              <p className="mt-3 text-sm text-zinc-400 prose-copy">
                Both the Windows app and the Android companion run the exact same Rust networking core. Nothing leaves your Wi-Fi or USB cable, and the entire codebase is open source.
              </p>
            </div>

            <div className="lg:col-span-8 overflow-x-auto rounded-lg border border-white/10 bg-[#111114]">
              <table className="w-full text-left border-collapse text-sm">
                <caption className="sr-only">
                  Bifrost architecture and security guarantees
                </caption>
                <thead>
                  <tr className="border-b border-white/10 text-xs font-mono uppercase tracking-wider text-zinc-400 bg-[#0E0E11]">
                    <th scope="col" className="py-3 px-4">Layer</th>
                    <th scope="col" className="py-3 px-4">How Bifrost Handles It</th>
                    <th scope="col" className="py-3 px-4 text-right">Guarantee</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {ARCHITECTURE_ROWS.map((row) => (
                    <tr key={row.aspect} className="hover:bg-white/[0.02]">
                      <th scope="row" className="py-3.5 px-4 font-medium text-white whitespace-nowrap">
                        {row.aspect}
                      </th>
                      <td className="py-3.5 px-4 text-zinc-400">{row.detail}</td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs text-cyan-300 whitespace-nowrap tabular-nums">
                        {row.guarantee}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Dedicated Downloads Section */}
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <DownloadSection />
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-white/10 bg-[#0A0A0A] py-10">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-zinc-400">
          <div className="flex items-center gap-2.5">
            <Image
              src="/bifrost-192.png"
              alt="Bifrost icon"
              width={20}
              height={20}
              className="rounded"
            />
            <span>
              Bifrost · Open-source under MPL-2.0, MIT &amp; GPL-3.0-or-later
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <Link
              href="/privacy"
              className="hover:text-white transition-colors"
            >
              Privacy Policy
            </Link>
            <a
              href="https://github.com/mathesh-gdev/bifrost"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white transition-colors"
            >
              GitHub Repository
            </a>
            <a
              href="https://github.com/mathesh-gdev/bifrost/releases"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white transition-colors"
            >
              Releases
            </a>
            <a
              href="https://github.com/mathesh-gdev/bifrost/blob/main/CHANGELOG.md"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white transition-colors"
            >
              Changelog
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
