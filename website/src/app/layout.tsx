import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const figtree = localFont({
  src: "./fonts/Figtree.ttf",
  variable: "--font-figtree",
  display: "swap",
});

const instrumentSerif = localFont({
  src: "./fonts/InstrumentSerif-Regular.ttf",
  weight: "400",
  style: "normal",
  variable: "--font-instrument-serif",
  display: "swap",
});

const spaceMono = localFont({
  src: [
    { path: "./fonts/SpaceMono-Regular.ttf", weight: "400", style: "normal" },
    { path: "./fonts/SpaceMono-Bold.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-space-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Bifrost | Dynamic Island & Local Phone Link for Windows and Android",
  description:
    "Connect your Windows PC and Android phone directly over local Wi-Fi or USB. 60 FPS screen mirroring with keyboard input, live Dynamic Island HUD, shared clipboard, and instant file sharing with zero cloud servers.",
  icons: {
    icon: "/bifrost-192.png",
    apple: "/bifrost-192.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${figtree.variable} ${instrumentSerif.variable} ${spaceMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-[#0A0A0A] text-zinc-50 selection:bg-cyan-400 selection:text-zinc-950">
        {children}
      </body>
    </html>
  );
}
