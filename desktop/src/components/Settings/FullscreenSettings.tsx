import { useState } from "react";
import {
  Activity,
  AppWindow,
  Keyboard,
  LayoutGrid,
  Music,
  Palette,
  RotateCcw,
  Sliders,
  Smartphone,
  Trash2,
} from "lucide-react";
import { ACCENT_PRESETS, useAppearance } from "../../hooks/useAppearance";
import { useSettings, type AppSettings } from "../../hooks/useSettings";
import { tauriInvoke } from "../../lib/tauri";

type SettingsSection =
  | "appearance"
  | "layout"
  | "gaming_osd"
  | "media"
  | "continuity"
  | "system";

function ToggleRow({
  label,
  description,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 px-3 rounded-lg border border-white/10 bg-[#111216]">
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-zinc-100">{label}</div>
        {description && <div className="text-[11px] text-zinc-400 mt-0.5">{description}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative w-10 h-6 rounded-full border transition-colors flex-shrink-0 ${
          checked
            ? "bg-[#7C5CBF] border-[#7C5CBF]"
            : "bg-zinc-800 border-white/15"
        } ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
      >
        <span
          className={`block w-4 h-4 rounded-full bg-white transition-transform mt-0.5 ${
            checked ? "translate-x-5" : "translate-x-1"
          }`}
        />
      </button>
    </div>
  );
}

export function FullscreenSettings() {
  const [section, setSection] = useState<SettingsSection>("appearance");
  const { settings, update } = useSettings();
  const appearance = useAppearance();
  const [nameInput, setNameInput] = useState<string | null>(null);

  const navItems: Array<{ id: SettingsSection; label: string; icon: typeof Palette }> = [
    { id: "appearance", label: "Appearance & Notch", icon: Palette },
    { id: "layout", label: "Tabs & Pinned Apps", icon: LayoutGrid },
    { id: "gaming_osd", label: "Gaming OSD", icon: Activity },
    { id: "media", label: "Media & Lyrics", icon: Music },
    { id: "continuity", label: "Phone & Continuity", icon: Smartphone },
    { id: "system", label: "Shortcuts & System", icon: Keyboard },
  ];

  const saveAppearancePatch = async (patch: Partial<AppSettings["appearance"]>) => {
    const next = {
      ...settings.appearance,
      ...patch,
    };
    await tauriInvoke("update_appearance_settings", { appearance: next });
  };

  return (
    <div className="h-screen w-screen bg-[#0A0A0D] text-zinc-100 flex overflow-hidden select-none">
      {/* Sidebar */}
      <aside className="w-60 border-r border-white/10 bg-[#0D0E12] p-4 flex flex-col gap-1.5">
        <div className="flex items-center gap-2.5 px-2 pb-4 border-b border-white/10 mb-2">
          <div className="w-7 h-7 rounded-md bg-[#271E3B] border border-[#7C5CBF] flex items-center justify-center">
            <Sliders className="w-4 h-4 text-[#C4B5FD]" strokeWidth={1.75} />
          </div>
          <div>
            <div className="text-[13px] font-semibold tracking-tight text-white">Bifrost Settings</div>
            <div className="text-[10px] text-zinc-500 tabular-nums">v1.0.0</div>
          </div>
        </div>

        {navItems.map(({ id, label, icon: Icon }) => {
          const active = section === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSection(id)}
              className={`h-9 px-3 rounded-md text-[12px] font-medium flex items-center gap-2.5 transition-colors text-left ${
                active
                  ? "bg-white/10 text-white border border-white/15"
                  : "text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04] border border-transparent"
              }`}
            >
              <Icon className="w-4 h-4 flex-shrink-0" strokeWidth={1.75} />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto p-6">
        <div className="max-w-2xl mx-auto flex flex-col gap-5">
          {section === "appearance" && (
            <>
              <div>
                <h1 className="text-[18px] font-semibold tracking-tight text-white">Appearance &amp; Notch</h1>
                <p className="text-[12px] text-zinc-400 mt-0.5">
                  Personalize island style, opacity, accent color, and startup greeting.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {(["island", "notch"] as const).map((mode) => {
                  const selected = appearance.active.mode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => void saveAppearancePatch({ mode })}
                      className={`h-20 rounded-lg border p-3 flex flex-col justify-between text-left transition-colors ${
                        selected
                          ? "border-[#7C5CBF] bg-[#271E3B]"
                          : "border-white/10 bg-[#111216] hover:bg-white/[0.06]"
                      }`}
                    >
                      <span className="text-[13px] font-medium text-white capitalize">{mode} Style</span>
                      <span className="text-[11px] text-zinc-400">
                        {mode === "island" ? "Floating pill below screen edge" : "Anchored top camera cutout"}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-lg border border-white/10 bg-[#111216] p-3.5 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-medium text-white">Accent Color</span>
                  <span className="text-[11px] text-zinc-400 tabular-nums">{appearance.active.accentColor}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {ACCENT_PRESETS.map((preset) => {
                    const active = appearance.active.accentColor.toLowerCase() === preset.value.toLowerCase();
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => void saveAppearancePatch({ accent_color: preset.value })}
                        className={`h-8 px-3 rounded-md border flex items-center gap-2 text-[11px] transition-colors ${
                          active
                            ? "border-white/40 bg-white/15 text-white"
                            : "border-white/10 bg-[#0A0A0D] text-zinc-300 hover:bg-white/10"
                        }`}
                      >
                        <span className="w-3 h-3 rounded-full border border-white/20" style={{ backgroundColor: preset.value }} />
                        <span>{preset.name}</span>
                      </button>
                    );
                  })}
                  <label
                    className={`h-8 px-3 rounded-md border flex items-center gap-2 text-[11px] cursor-pointer transition-colors ${
                      !ACCENT_PRESETS.some(
                        (p) => p.value.toLowerCase() === appearance.active.accentColor.toLowerCase()
                      )
                        ? "border-white/40 bg-white/15 text-white"
                        : "border-white/10 bg-[#0A0A0D] text-zinc-300 hover:bg-white/10"
                    }`}
                    title="Pick custom hex accent color"
                  >
                    <span
                      className="w-3 h-3 rounded-full border border-white/25"
                      style={{ backgroundColor: appearance.active.accentColor }}
                    />
                    <span>Custom</span>
                    <input
                      type="color"
                      value={
                        /^#[0-9a-fA-F]{6}$/.test(appearance.active.accentColor)
                          ? appearance.active.accentColor
                          : "#7C5CBF"
                      }
                      onChange={(e) =>
                        void saveAppearancePatch({ accent_color: e.target.value.toUpperCase() })
                      }
                      className="sr-only"
                      aria-label="Pick custom accent color"
                    />
                  </label>
                </div>
              </div>

              <ToggleRow
                label="Match Album Art Accent"
                description="Automatically tint the island border and highlights from the active song artwork."
                checked={appearance.active.useAlbumAccent}
                onChange={(val) => void saveAppearancePatch({ use_album_accent: val })}
              />

              <div className="rounded-lg border border-white/10 bg-[#111216] p-3.5 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-medium text-white">Background Opacity</span>
                  <span className="text-[12px] text-zinc-300 tabular-nums">{appearance.active.opacity}%</span>
                </div>
                <input
                  type="range"
                  min={30}
                  max={100}
                  value={appearance.active.opacity}
                  onChange={(e) => void saveAppearancePatch({ opacity: Number(e.target.value) })}
                  className="w-full accent-[#7C5CBF]"
                />
              </div>

              <div className="rounded-lg border border-white/10 bg-[#111216] p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-white">Greeting Name</div>
                  <div className="text-[11px] text-zinc-400">Displayed briefly when Bifrost starts.</div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={nameInput ?? settings.behavior.user_name}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="Your name"
                    className="h-9 px-3 rounded-md border border-white/15 bg-[#0A0A0D] text-[12px] text-white w-44 focus:outline-none focus:border-[#7C5CBF]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = (nameInput ?? settings.behavior.user_name).trim();
                      void update({ behavior: { user_name: val } });
                      setNameInput(null);
                    }}
                    className="h-9 px-3 rounded-md bg-[#7C5CBF] text-white text-[12px] font-medium hover:bg-[#6A4CA8]"
                  >
                    Save
                  </button>
                </div>
              </div>
            </>
          )}

          {section === "layout" && (
            <>
              <div>
                <h1 className="text-[18px] font-semibold tracking-tight text-white">Tabs &amp; Pinned Apps</h1>
                <p className="text-[12px] text-zinc-400 mt-0.5">
                  Show or hide island tabs and manage shortcuts pinned from the quick-switch dock.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { key: "timer", label: "Timer" },
                    { key: "media", label: "Media" },
                    { key: "notifications", label: "Notifications" },
                    { key: "link", label: "Phone Link" },
                    { key: "calls", label: "Phone Calls" },
                    { key: "clipboard", label: "Clipboard" },
                    { key: "shelf", label: "File Shelf" },
                    { key: "productivity", label: "Tasks & Notes" },
                    { key: "settings", label: "Settings (Locked)" },
                  ] as const
                ).map(({ key, label }) => (
                  <ToggleRow
                    key={key}
                    label={label}
                    checked={settings.layout.visible_tabs[key]}
                    disabled={key === "settings"}
                    onChange={(next) =>
                      void update({
                        layout: {
                          visible_tabs: { [key]: next },
                        },
                      })
                    }
                  />
                ))}
              </div>

              <div className="rounded-lg border border-white/10 bg-[#111216] p-3.5 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-medium text-white">Pinned Dock Apps</span>
                  <button
                    type="button"
                    onClick={() =>
                      void update({
                        layout: {
                          position_anchor: "center",
                          position_x_ratio: 0.5,
                          monitor_name: null,
                        },
                      })
                    }
                    className="h-7 px-2.5 rounded-md border border-white/10 bg-white/[0.06] hover:bg-white/10 text-[11px] text-zinc-200 inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" strokeWidth={1.75} />
                    Recenter Island
                  </button>
                </div>
                {settings.layout.pinned_apps.length === 0 ? (
                  <div className="text-[11px] text-zinc-500 py-3">
                    No pinned apps yet. Right-click any icon in the hover dock and choose Pin to Bifrost.
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {settings.layout.pinned_apps.map((app) => (
                      <div
                        key={app.path}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded-md border border-white/10 bg-[#0A0A0D]"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <AppWindow className="w-4 h-4 text-zinc-400 flex-shrink-0" strokeWidth={1.75} />
                          <div className="min-w-0">
                            <div className="text-[12px] text-white truncate">{app.name}</div>
                            <div className="text-[10px] text-zinc-500 truncate">{app.path}</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void update({
                              layout: {
                                pinned_apps: settings.layout.pinned_apps.filter((p) => p.path !== app.path),
                              },
                            })
                          }
                          className="h-7 w-7 rounded hover:bg-rose-500/20 text-zinc-400 hover:text-rose-300 flex items-center justify-center"
                          title="Unpin"
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {section === "gaming_osd" && (
            <>
              <div>
                <h1 className="text-[18px] font-semibold tracking-tight text-white">Gaming OSD Mode</h1>
                <p className="text-[12px] text-zinc-400 mt-0.5">
                  Standalone transparent HUD measuring foreground FPS, frametime, CPU, GPU, and RAM natively.
                </p>
              </div>

              <ToggleRow
                label="Enable Transparent Gaming OSD"
                description="Turns the collapsed island transparent and displays live hardware telemetry."
                checked={settings.gaming_osd.enabled}
                onChange={(val) => void update({ gaming_osd: { enabled: val } })}
              />
              <ToggleRow
                label="Show FPS"
                checked={settings.gaming_osd.show_fps}
                onChange={(val) => void update({ gaming_osd: { show_fps: val } })}
              />
              <ToggleRow
                label="Show Frametime (ms)"
                checked={settings.gaming_osd.show_frametime}
                onChange={(val) => void update({ gaming_osd: { show_frametime: val } })}
              />
              <ToggleRow
                label="Show GPU Load"
                checked={settings.gaming_osd.show_gpu}
                onChange={(val) => void update({ gaming_osd: { show_gpu: val } })}
              />
              <ToggleRow
                label="Show CPU Load"
                checked={settings.gaming_osd.show_cpu}
                onChange={(val) => void update({ gaming_osd: { show_cpu: val } })}
              />
              <ToggleRow
                label="Show Temperatures (°C)"
                checked={settings.gaming_osd.show_temps}
                onChange={(val) => void update({ gaming_osd: { show_temps: val } })}
              />
              <ToggleRow
                label="Show RAM Usage"
                checked={settings.gaming_osd.show_ram}
                onChange={(val) => void update({ gaming_osd: { show_ram: val } })}
              />
            </>
          )}

          {section === "media" && (
            <>
              <div>
                <h1 className="text-[18px] font-semibold tracking-tight text-white">Media &amp; Lyrics</h1>
                <p className="text-[12px] text-zinc-400 mt-0.5">
                  Configure playback automation and idle media indicators.
                </p>
              </div>
              <ToggleRow
                label="Show Media Pill When Idle"
                description="Display currently playing track inside the collapsed island."
                checked={settings.layout.idle_indicators.media}
                onChange={(val) => void update({ layout: { idle_indicators: { media: val } } })}
              />
              <ToggleRow
                label="Pause Other Media Sessions"
                description="Automatically pause background browser/desktop players when switching media."
                checked={settings.behavior.pause_other_sessions}
                onChange={(val) => void update({ behavior: { pause_other_sessions: val } })}
              />
            </>
          )}

          {section === "continuity" && (
            <>
              <div>
                <h1 className="text-[18px] font-semibold tracking-tight text-white">Phone &amp; Continuity</h1>
                <p className="text-[12px] text-zinc-400 mt-0.5">
                  Idle badges and notification indicators synced with your Android companion.
                </p>
              </div>
              <ToggleRow
                label="Show Phone & Laptop Battery"
                checked={settings.layout.idle_indicators.battery}
                onChange={(val) => void update({ layout: { idle_indicators: { battery: val } } })}
              />
              <ToggleRow
                label="Show Notification Badge"
                checked={settings.layout.idle_indicators.notifications}
                onChange={(val) => void update({ layout: { idle_indicators: { notifications: val } } })}
              />
            </>
          )}

          {section === "system" && (
            <>
              <div>
                <h1 className="text-[18px] font-semibold tracking-tight text-white">Shortcuts &amp; System</h1>
                <p className="text-[12px] text-zinc-400 mt-0.5">
                  Manage startup, fullscreen behavior, clock format, and show/hide shortcut.
                </p>
              </div>

              <ToggleRow
                label="Launch Bifrost on Windows Startup"
                checked={settings.behavior.launch_at_startup}
                onChange={async (val) => {
                  await tauriInvoke("set_autostart_enabled", { enabled: val });
                  await update({ behavior: { launch_at_startup: val } });
                }}
              />
              <ToggleRow
                label="Keep Island Visible in Fullscreen Apps"
                description="Keep Bifrost visible over fullscreen games and videos (recommended with Gaming OSD)."
                checked={settings.behavior.show_in_fullscreen}
                onChange={(val) => void update({ behavior: { show_in_fullscreen: val } })}
              />
              <ToggleRow
                label="Use 12-Hour Clock"
                checked={settings.behavior.time_format === "12h"}
                onChange={(val) => void update({ behavior: { time_format: val ? "12h" : "24h" } })}
              />

              <div className="rounded-lg border border-white/10 bg-[#111216] p-3.5 flex items-center justify-between">
                <div>
                  <div className="text-[13px] font-medium text-white">Show / Hide Island Shortcut</div>
                  <div className="text-[11px] text-zinc-400">Hold Ctrl while hovering the island anytime for click-through.</div>
                </div>
                <select
                  value={settings.behavior.toggle_shortcut}
                  onChange={async (e) => {
                    const next = e.target.value;
                    await tauriInvoke("update_toggle_shortcut", { shortcut: next });
                    await update({ behavior: { toggle_shortcut: next } });
                  }}
                  className="h-9 px-3 rounded-md border border-white/15 bg-[#0A0A0D] text-[12px] text-white"
                >
                  <option value="Alt+B">Alt + B</option>
                  <option value="Ctrl+Shift+Space">Ctrl + Shift + Space</option>
                  <option value="Alt+Space">Alt + Space</option>
                  <option value="Off">Off</option>
                </select>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
