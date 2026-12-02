import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export const metadata: Metadata = {
  title: "Privacy Policy | Bifrost Island",
  description:
    "Privacy Policy for Bifrost Island (Windows) and Bifrost Companion (Android) by YoZi Interactive.",
};

const SECTIONS = [
  {
    id: "overview",
    heading: "1. Overview",
    paragraphs: [
      "Bifrost Island is a local-first Windows desktop HUD and Android Phone Link companion published by YoZi Interactive. We do not operate cloud user accounts, analytics servers, behavioral tracking, or advertising SDKs.",
    ],
  },
  {
    id: "local-processing",
    heading: "2. Information Processed Locally on Your Device",
    paragraphs: [
      "To provide desktop overlay and companion features, Bifrost processes the following data locally on your devices:",
    ],
    bullets: [
      "System and Media State: Currently playing media title, artist, album art, playback timeline/controls, system and per-app volume levels, display brightness, battery status, and system resource counters (CPU, RAM, network) displayed inside the HUD.",
      "Notifications, Calls, Messages and Contacts (Phone Link): When paired with your Android phone, notifications, active/recent call details, contacts, and quick-reply SMS commands are transmitted between your phone and PC so you can view alerts and reply from desktop.",
      "Clipboard and Files: Clipboard text or images and files added to the Share Shelf are handled locally and encrypted at rest on disk when saved in local history. On-device classification filters OTPs and password manager copies out of clipboard sync.",
      "App Preferences: Accent color, appearance, layout, and toggle settings saved locally in your application data directory.",
    ],
  },
  {
    id: "p2p-connections",
    heading: "3. Peer-to-Peer Phone Link Connections",
    paragraphs: [
      "Connections between your Windows PC and Android phone use end-to-end encrypted peer-to-peer QUIC (iroh) transport over your local Wi-Fi network or USB (ADB), verified via QR code and a 6-digit Short Authentication String.",
      "Your pairing keys never leave your devices except during the peer-to-peer handshake with the device you explicitly pair with. If a router or firewall blocks direct local discovery, encrypted signaling or relay packets may pass through standard iroh relay infrastructure strictly to establish the encrypted tunnel; relay servers cannot decrypt your synced content.",
    ],
  },
  {
    id: "network-requests",
    heading: "4. Optional Network Requests",
    bullets: [
      "Song Lyrics Lookup (User-Triggered): Only when you open the Lyrics view inside the Media panel does Bifrost query the public LRCLIB API (https://lrclib.net/api/get) with the current track title, artist name, and track duration. No personal identifiers or account data are sent.",
      "Software Updates (Microsoft Store vs. Standalone): Versions installed from Microsoft Store receive updates exclusively through Microsoft Store (in-app GitHub updater checks are disabled in packaged Store builds). Standalone GitHub builds check https://github.com/mathesh-gdev/bifrost/releases/latest/download/latest.json for updates.",
    ],
  },
  {
    id: "data-sharing",
    heading: "5. Data Sharing and Third Parties",
    paragraphs: [
      "YoZi Interactive does not sell, rent, trade, or share your personal data, notifications, files, clipboard history, or usage analytics with third parties, data brokers, or advertisers.",
    ],
  },
  {
    id: "retention",
    heading: "6. Data Retention and Deletion",
    paragraphs: [
      "Settings, pairing keys, diagnostic logs, and local caches stay on your device until you clear history inside the app, unpair a device, or uninstall Bifrost Island.",
    ],
  },
  {
    id: "childrens-privacy",
    heading: "7. Children's Privacy",
    paragraphs: [
      "Bifrost Island does not knowingly collect personal information from children under 13 (or the applicable age of digital consent in your jurisdiction).",
    ],
  },
  {
    id: "changes",
    heading: "8. Changes to This Policy",
    paragraphs: [
      "Material updates to this Privacy Policy will be published on this page with an updated effective date.",
    ],
  },
];

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#0A0A0A] text-zinc-50">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0A0A0A]/90 backdrop-blur-md">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="inline-flex items-center gap-2.5 min-h-[44px]">
            <Image
              src="/bifrost-192.png"
              alt="Bifrost logo"
              width={28}
              height={28}
              className="rounded-md"
            />
            <span className="font-semibold tracking-tight text-white">Bifrost</span>
          </Link>

          <nav aria-label="Privacy policy navigation">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 min-h-[44px] text-sm text-zinc-300 hover:text-white rounded-md border border-white/10 hover:border-white/25 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Back to Home</span>
            </Link>
          </nav>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
        <article className="mx-auto max-w-4xl px-4 sm:px-6 py-12 sm:py-16">
          <div className="rounded-lg border border-white/10 bg-[#111114] p-6 sm:p-10">
            <p className="text-xs font-mono uppercase tracking-wider text-zinc-400">
              YoZi Interactive · Effective December 2, 2026
            </p>
            <h1 className="mt-2 text-3xl sm:text-4xl font-semibold tracking-tight leading-tight text-white">
              Privacy Policy for Bifrost Island
            </h1>
            <p className="mt-3 text-sm text-zinc-300 max-w-prose">
              Applies to <strong className="text-white font-medium">Bifrost Island</strong> (Windows) and{" "}
              <strong className="text-white font-medium">Bifrost Companion</strong> (Android).
            </p>

            <div className="mt-8 space-y-8 border-t border-white/10 pt-8">
              {SECTIONS.map((section) => (
                <section key={section.id} aria-labelledby={section.id} className="space-y-3">
                  <h2
                    id={section.id}
                    className="text-lg font-semibold tracking-tight text-white"
                  >
                    {section.heading}
                  </h2>
                  {section.paragraphs?.map((text, idx) => (
                    <p key={idx} className="text-sm leading-relaxed text-zinc-300 max-w-prose">
                      {text}
                    </p>
                  ))}
                  {section.bullets && (
                    <ul className="list-disc pl-5 space-y-2 text-sm leading-relaxed text-zinc-300 max-w-prose">
                      {section.bullets.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}

              <section aria-labelledby="contact" className="space-y-3">
                <h2 id="contact" className="text-lg font-semibold tracking-tight text-white">
                  9. Contact Us
                </h2>
                <p className="text-sm leading-relaxed text-zinc-300 max-w-prose">
                  If you have questions or privacy requests, contact YoZi Interactive at{" "}
                  <a
                    href="mailto:mathesh.gdev@outlook.com"
                    className="text-white underline underline-offset-4 hover:text-zinc-200"
                  >
                    mathesh.gdev@outlook.com
                  </a>{" "}
                  or via{" "}
                  <a
                    href="https://github.com/mathesh-gdev/bifrost/issues"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-white underline underline-offset-4 hover:text-zinc-200"
                  >
                    GitHub Issues
                  </a>
                  .
                </p>
              </section>
            </div>
          </div>
        </article>
      </main>

      <footer className="border-t border-white/10 bg-[#0A0A0A] py-8">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-zinc-400">
          <span>YoZi Interactive · Bifrost Island</span>
          <a
            href="mailto:mathesh.gdev@outlook.com"
            className="inline-flex items-center min-h-[44px] hover:text-white transition-colors"
          >
            mathesh.gdev@outlook.com
          </a>
        </div>
      </footer>
    </div>
  );
}
