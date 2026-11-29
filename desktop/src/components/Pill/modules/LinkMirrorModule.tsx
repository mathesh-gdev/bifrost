import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  AppWindow,
  BatteryCharging,
  Camera,
  Check,
  Copy,
  FileScan,
  Laptop,
  Loader2,
  Mic,
  MonitorSmartphone,
  MousePointerClick,
  QrCode,
  RefreshCw,
  Smartphone,
  Speaker,
  Trash2,
  Volume2,
  Wifi,
  X,
} from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import type { BifrostSnapshot } from "../../../hooks/useBifrostLink";
import { isTauriAvailable, tauriInvoke } from "../../../lib/tauri";

interface PhoneAppWindowDto {
  pkg: string;
  label: string;
}

interface LinkMirrorModuleProps {
  snapshot: BifrostSnapshot;
  busy: boolean;
  error: string | null;
  onStartQrPairing: () => void;
  onCancelPairing: () => void;
  onPairNearby: (peerId: string) => void;
  onConfirmSas: (match: boolean) => void;
  onUnpair: (peerId: string) => void;
  onRefresh: () => void;
  onReconnectPeer?: (peerId: string) => void | Promise<void>;
  onStartMirror: (peerId: string) => void;
  onStopMirror: (peerId: string) => void;
  onSetRemoteInput: (peerId: string, enabled: boolean) => void;
}

export function LinkMirrorModule({
  snapshot,
  busy,
  error,
  onStartQrPairing,
  onCancelPairing,
  onPairNearby,
  onConfirmSas,
  onUnpair,
  onRefresh,
  onReconnectPeer,
  onStartMirror,
  onStopMirror,
  onSetRemoteInput,
}: LinkMirrorModuleProps) {
  const { peers, discovered, pairing, mirroring, mirrorPeer } = snapshot;
  const [copiedUri, setCopiedUri] = useState(false);
  const [reconnectingPeerId, setReconnectingPeerId] = useState<string | null>(null);
  const [phoneApps, setPhoneApps] = useState<PhoneAppWindowDto[]>([]);
  const [selectedAppPkg, setSelectedAppPkg] = useState<string>("");
  const [appMirrorSession, setAppMirrorSession] = useState<number | null>(null);
  const [mirrorWithSound, setMirrorWithSound] = useState(true);
  const [pcMirrorActive, setPcMirrorActive] = useState(false);
  const [phoneSpeakerActive, setPhoneSpeakerActive] = useState(false);
  const [webcamActive, setWebcamActive] = useState(false);
  const [micActive, setMicActive] = useState(false);
  const [docScanStatus, setDocScanStatus] = useState<string | null>(null);
  const [loadingApps, setLoadingApps] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!isTauriAvailable()) return;
    let active = true;
    const unlisteners: Array<() => void> = [];

    listen<{ active?: boolean }>("pc-mirror-state", (ev) => {
      if (active) setPcMirrorActive(Boolean(ev.payload?.active));
    }).then((fn) => (active ? unlisteners.push(fn) : fn())).catch(() => {});

    listen<{ active?: boolean }>("phone-speaker-state", (ev) => {
      if (active) setPhoneSpeakerActive(Boolean(ev.payload?.active));
    }).then((fn) => (active ? unlisteners.push(fn) : fn())).catch(() => {});

    listen<{ active?: boolean }>("phone-mic-state", (ev) => {
      if (active) setMicActive(Boolean(ev.payload?.active));
    }).then((fn) => (active ? unlisteners.push(fn) : fn())).catch(() => {});

    listen("phone-webcam-ended", () => {
      if (active) setWebcamActive(false);
    }).then((fn) => (active ? unlisteners.push(fn) : fn())).catch(() => {});

    listen("phone-doc-scan-received", () => {
      if (active) setDocScanStatus("Saved to File Shelf");
    }).then((fn) => (active ? unlisteners.push(fn) : fn())).catch(() => {});

    return () => {
      active = false;
      unlisteners.forEach((fn) => fn());
    };
  }, []);

  const handleReconnect = async (peerId: string) => {
    if (reconnectingPeerId) return;
    setReconnectingPeerId(peerId);
    try {
      if (onReconnectPeer) {
        await onReconnectPeer(peerId);
      } else {
        try {
          await tauriInvoke("bifrost_reconnect_peer", { deviceId: peerId }, { silent: true });
        } catch {
          await onRefresh();
        }
      }
    } finally {
      setReconnectingPeerId(null);
    }
  };

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyUri = async () => {
    if (!pairing.uri) return;
    try {
      await navigator.clipboard.writeText(pairing.uri);
      setCopiedUri(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedUri(false), 2000);
    } catch {
      /* ignore clipboard permission errors */
    }
  };

  return (
    <div className="flex flex-col gap-2.5 text-zinc-100">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h3
            className="font-display text-[11px] tracking-wider uppercase"
            style={{ color: "var(--bifrost-accent, #22D3EE)" }}
          >
            Phone Link & Mirror
          </h3>
          <p className="text-[11px] text-zinc-400">
            100% local QUIC mesh · Zero cloud
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onRefresh}
            className="h-7 px-2 rounded-md border border-white/10 bg-[#121216] hover:bg-white/10 text-zinc-300 flex items-center gap-1 text-[11px] transition-colors"
            title="Refresh local discovery"
          >
            <RefreshCw className="w-3 h-3" strokeWidth={1.75} />
            Scan
          </button>
          <button
            type="button"
            onClick={pairing.active ? onCancelPairing : onStartQrPairing}
            disabled={busy}
            style={{
              borderColor: "color-mix(in srgb, var(--bifrost-accent, #22D3EE) 40%, transparent)",
              backgroundColor: "color-mix(in srgb, var(--bifrost-accent, #22D3EE) 15%, transparent)",
              color: "var(--bifrost-accent, #22D3EE)",
            }}
            className="h-7 px-2.5 rounded-md border flex items-center gap-1 text-[11px] font-medium transition-opacity hover:opacity-90"
          >
            {pairing.active ? (
              <>
                <X className="w-3 h-3" strokeWidth={1.75} />
                Cancel
              </>
            ) : (
              <>
                <QrCode className="w-3 h-3" strokeWidth={1.75} />
                Pair QR
              </>
            )}
          </button>
        </div>
      </div>

      {error && (
        <div className="px-2.5 py-1.5 rounded-md border border-red-500/30 bg-red-500/10 text-red-300 text-[11px]">
          {error}
        </div>
      )}

      {/* Active Pairing Ceremony (QR + SAS Verification) */}
      {pairing.active && (
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-lg border border-cyan-400/30 bg-[#121216] p-3 flex flex-col items-center gap-2"
        >
          {pairing.sasCode ? (
            <>
              <span className="text-[11px] text-zinc-400">
                Verify this 6-digit code matches on your phone
              </span>
              <div className="font-mono text-2xl font-bold tracking-[0.25em] text-cyan-400 tabular-nums py-1">
                {pairing.sasCode}
              </div>
              <div className="flex gap-2 w-full">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onConfirmSas(false)}
                  className="flex-1 h-8 rounded-md border border-white/10 bg-white/5 hover:bg-red-500/20 disabled:opacity-50 text-zinc-300 text-[11px] flex items-center justify-center gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  Mismatch
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onConfirmSas(true)}
                  className="flex-1 h-8 rounded-md bg-cyan-400/20 border border-cyan-400/40 hover:bg-cyan-400/30 disabled:opacity-50 text-cyan-300 text-[11px] font-medium flex items-center justify-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" />
                  Codes Match
                </button>
              </div>
            </>
          ) : pairing.qrSvg ? (
            <>
              <div
                className="w-36 h-36 rounded-md overflow-hidden border border-white/15 bg-white p-1.5 flex items-center justify-center [&>svg]:w-full [&>svg]:h-full"
                dangerouslySetInnerHTML={{ __html: pairing.qrSvg }}
              />
              <p className="text-[11px] text-zinc-400 text-center">
                Scan with Bifrost Android on the same Wi-Fi or USB cable
              </p>
              {pairing.uri && (
                <div className="w-full flex items-center gap-1.5 rounded-md border border-white/10 bg-[#09090B] px-2 py-1">
                  <span className="flex-1 min-w-0 font-mono text-[10px] text-zinc-400 truncate select-all">
                    {pairing.uri}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyUri()}
                    className="h-6 px-2 rounded border border-white/10 bg-white/5 hover:bg-white/10 text-zinc-200 text-[10px] font-medium flex items-center gap-1 flex-shrink-0"
                    title="Copy pairing URI"
                  >
                    {copiedUri ? (
                      <>
                        <Check className="w-3 h-3 text-cyan-400" strokeWidth={2} />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" strokeWidth={1.75} />
                        Copy URI
                      </>
                    )}
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="py-3 flex flex-col items-center gap-2 text-center">
              <Loader2 className="w-5 h-5 text-cyan-400 animate-spin" strokeWidth={1.75} />
              <div className="text-[12px] font-medium text-zinc-200">
                Waiting for phone response...
              </div>
              <p className="text-[11px] text-zinc-400">
                Accept the pairing prompt on your phone to see the verification code.
              </p>
            </div>
          )}
        </motion.div>
      )}

      {/* Paired Phones */}
      <div className="flex flex-col gap-1.5">
        <span className="text-[10px] uppercase tracking-wider text-zinc-500">
          Paired Devices ({peers.length})
        </span>

        {peers.length === 0 ? (
          <div className="rounded-lg border border-white/10 bg-[#121216] p-3 text-center">
            <Smartphone className="w-5 h-5 text-zinc-500 mx-auto mb-1" strokeWidth={1.5} />
            <p className="text-[12px] text-zinc-300 font-medium">No phones paired yet</p>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Click Pair QR or choose a discovered phone below.
            </p>
          </div>
        ) : (
          peers.map((peer) => {
            const isMirroringThis = mirroring && mirrorPeer === peer.id;
            const isReconnectingThis = reconnectingPeerId === peer.id;
            const isConnecting = peer.linkStatus === "connecting";
            return (
              <div
                key={peer.id}
                className="rounded-lg border border-white/10 bg-[#121216] p-2.5 flex flex-col gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className={`w-2 h-2 rounded-full flex-shrink-0 ${
                        peer.online
                          ? "bg-cyan-400"
                          : isConnecting
                          ? "bg-amber-400"
                          : "bg-zinc-600"
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-[12px] font-medium text-white truncate">
                        {peer.name}
                      </div>
                      <div className="text-[10px] text-zinc-400 flex items-center gap-2 tabular-nums">
                        <span>
                          {peer.online
                            ? `${peer.path ?? "LAN"} · ${peer.rttMs ?? 0}ms`
                            : isConnecting
                            ? "Connecting..."
                            : "Offline"}
                        </span>
                        {peer.batteryPercent != null && (
                          <span className="inline-flex items-center gap-0.5 text-amber-400">
                            {peer.batteryCharging && <BatteryCharging className="w-3 h-3" />}
                            {peer.batteryPercent}%
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    {peer.online && (
                      <button
                        type="button"
                        disabled={Boolean(reconnectingPeerId)}
                        onClick={() => void handleReconnect(peer.id)}
                        className="h-7 px-2 rounded-md border border-white/10 bg-[#09090B] hover:bg-white/10 disabled:opacity-50 text-zinc-300 text-[10px] font-medium flex items-center gap-1 transition-colors"
                        title="Refresh connection to this phone"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${isReconnectingThis ? "animate-spin text-cyan-400" : ""}`}
                          strokeWidth={1.75}
                        />
                        {isReconnectingThis ? "Refreshing..." : "Reconnect"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onUnpair(peer.id)}
                      className="p-1.5 rounded-md text-zinc-500 hover:text-red-400 hover:bg-white/5 transition-colors"
                      title="Unpair device"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                </div>

                {peer.online ? (
                  <div className="flex flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        isMirroringThis ? onStopMirror(peer.id) : onStartMirror(peer.id)
                      }
                      className={`h-8 w-full rounded-md text-[11px] font-medium flex items-center justify-center gap-1.5 border transition-colors ${
                        isMirroringThis
                          ? "border-amber-400/40 bg-amber-400/15 text-amber-300 hover:bg-amber-400/25"
                          : "border-cyan-400/40 bg-cyan-400/15 text-cyan-300 hover:bg-cyan-400/25"
                      }`}
                    >
                      <MonitorSmartphone className="w-3.5 h-3.5" strokeWidth={1.75} />
                      {isMirroringThis ? "Stop Screen Mirror" : "Mirror Phone Screen (60 FPS)"}
                    </button>

                    <button
                      type="button"
                      onClick={() => onSetRemoteInput(peer.id, !peer.remoteInputAllowed)}
                      className={`h-7 w-full rounded-md text-[11px] font-medium flex items-center justify-between px-2.5 border transition-colors ${
                        peer.remoteInputAllowed
                          ? "border-cyan-400/40 bg-cyan-400/10 text-cyan-300 hover:bg-cyan-400/20"
                          : "border-white/10 bg-[#09090B] text-zinc-400 hover:text-zinc-200 hover:border-white/20"
                      }`}
                      title="Allow this phone to use its touchpad and keyboard to control this PC"
                    >
                      <span className="flex items-center gap-1.5">
                        <MousePointerClick className="w-3.5 h-3.5" strokeWidth={1.75} />
                        Remote Mouse &amp; Keyboard
                      </span>
                      <span className="text-[10px] font-semibold">
                        {peer.remoteInputAllowed ? "Allowed" : "Off"}
                      </span>
                    </button>

                    {/* Continuity & Peripherals */}
                    <div className="mt-1 pt-1.5 border-t border-white/10 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-medium">
                          Continuity &amp; Devices
                        </span>
                        <label className="inline-flex items-center gap-1 text-[10px] text-zinc-400 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={mirrorWithSound}
                            onChange={(e) => setMirrorWithSound(e.target.checked)}
                            className="accent-cyan-400 w-3 h-3"
                          />
                          <Volume2 className="w-3 h-3" strokeWidth={1.75} />
                          Mirror Sound
                        </label>
                      </div>

                      {/* App Window Mirror */}
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={async () => {
                            setLoadingApps(true);
                            try {
                              const apps = await tauriInvoke<PhoneAppWindowDto[]>("list_phone_app_windows", {
                                deviceId: peer.id,
                              });
                              if (Array.isArray(apps)) {
                                setPhoneApps(apps);
                                if (!selectedAppPkg && apps.length > 0) setSelectedAppPkg(apps[0].pkg);
                              }
                            } finally {
                              setLoadingApps(false);
                            }
                          }}
                          className="h-7 px-2 rounded-md border border-white/10 bg-[#09090B] hover:bg-white/10 text-[10px] text-zinc-300 flex items-center gap-1 flex-shrink-0"
                          title="Load open apps from phone"
                        >
                          <RefreshCw className={`w-3 h-3 ${loadingApps ? "animate-spin" : ""}`} strokeWidth={1.75} />
                          Apps
                        </button>
                        <select
                          value={selectedAppPkg}
                          onChange={(e) => setSelectedAppPkg(e.target.value)}
                          className="flex-1 min-w-0 h-7 px-2 rounded-md border border-white/10 bg-[#09090B] text-[10px] text-zinc-200 focus:outline-none"
                        >
                          {phoneApps.length === 0 ? (
                            <option value="">Load phone apps...</option>
                          ) : (
                            phoneApps.map((a) => (
                              <option key={a.pkg} value={a.pkg}>
                                {a.label}
                              </option>
                            ))
                          )}
                        </select>
                        <button
                          type="button"
                          disabled={!selectedAppPkg && appMirrorSession === null}
                          onClick={async () => {
                            if (appMirrorSession !== null) {
                              await tauriInvoke("stop_app_window_mirror", {
                                session: appMirrorSession,
                                deviceId: peer.id,
                              });
                              setAppMirrorSession(null);
                            } else if (selectedAppPkg) {
                              const session = await tauriInvoke<number>("start_app_window_mirror", {
                                packageName: selectedAppPkg,
                                withAudio: mirrorWithSound,
                                deviceId: peer.id,
                              });
                              if (typeof session === "number") setAppMirrorSession(session);
                            }
                          }}
                          className={`h-7 px-2 rounded-md border text-[10px] font-medium flex items-center gap-1 flex-shrink-0 ${
                            appMirrorSession !== null
                              ? "border-amber-400/40 bg-amber-400/15 text-amber-300"
                              : "border-white/10 bg-white/[0.06] hover:bg-white/15 text-zinc-200 disabled:opacity-40"
                          }`}
                        >
                          <AppWindow className="w-3 h-3" strokeWidth={1.75} />
                          {appMirrorSession !== null ? "Stop" : "Mirror App"}
                        </button>
                      </div>

                      {/* 2x2 Hardware Continuity Toggles + Doc Scan */}
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            if (pcMirrorActive) {
                              await tauriInvoke("stop_pc_mirror_to_phone", { deviceId: peer.id });
                              setPcMirrorActive(false);
                            } else {
                              await tauriInvoke("start_pc_mirror_to_phone", { deviceId: peer.id });
                              setPcMirrorActive(true);
                            }
                          }}
                          className={`h-7 px-2 rounded-md border text-[10px] font-medium flex items-center gap-1.5 transition-colors ${
                            pcMirrorActive
                              ? "border-cyan-400/45 bg-cyan-400/15 text-cyan-300"
                              : "border-white/10 bg-[#09090B] text-zinc-300 hover:bg-white/10"
                          }`}
                        >
                          <Laptop className="w-3 h-3 flex-shrink-0" strokeWidth={1.75} />
                          <span className="truncate">{pcMirrorActive ? "Stop PC Mirror" : "PC to Phone"}</span>
                        </button>

                        <button
                          type="button"
                          onClick={async () => {
                            if (phoneSpeakerActive) {
                              await tauriInvoke("stop_phone_as_speaker", { deviceId: peer.id });
                              setPhoneSpeakerActive(false);
                            } else {
                              await tauriInvoke("start_phone_as_speaker", { deviceId: peer.id });
                              setPhoneSpeakerActive(true);
                            }
                          }}
                          className={`h-7 px-2 rounded-md border text-[10px] font-medium flex items-center gap-1.5 transition-colors ${
                            phoneSpeakerActive
                              ? "border-cyan-400/45 bg-cyan-400/15 text-cyan-300"
                              : "border-white/10 bg-[#09090B] text-zinc-300 hover:bg-white/10"
                          }`}
                        >
                          <Speaker className="w-3 h-3 flex-shrink-0" strokeWidth={1.75} />
                          <span className="truncate">{phoneSpeakerActive ? "Stop Speaker" : "Phone Speaker"}</span>
                        </button>

                        <button
                          type="button"
                          onClick={async () => {
                            if (webcamActive) {
                              await tauriInvoke("stop_phone_webcam", { deviceId: peer.id });
                              setWebcamActive(false);
                            } else {
                              await tauriInvoke("start_phone_webcam", {
                                deviceId: peer.id,
                                camera: "back",
                                maxHeight: 720,
                                fps: 30,
                              });
                              setWebcamActive(true);
                            }
                          }}
                          className={`h-7 px-2 rounded-md border text-[10px] font-medium flex items-center gap-1.5 transition-colors ${
                            webcamActive
                              ? "border-emerald-400/45 bg-emerald-400/15 text-emerald-300"
                              : "border-white/10 bg-[#09090B] text-zinc-300 hover:bg-white/10"
                          }`}
                        >
                          <Camera className="w-3 h-3 flex-shrink-0" strokeWidth={1.75} />
                          <span className="truncate">{webcamActive ? "Stop Webcam" : "Phone Webcam"}</span>
                        </button>

                        <button
                          type="button"
                          onClick={async () => {
                            if (micActive) {
                              await tauriInvoke("stop_phone_mic", { deviceId: peer.id });
                              setMicActive(false);
                            } else {
                              await tauriInvoke("start_phone_mic", { deviceId: peer.id });
                              setMicActive(true);
                            }
                          }}
                          className={`h-7 px-2 rounded-md border text-[10px] font-medium flex items-center gap-1.5 transition-colors ${
                            micActive
                              ? "border-amber-400/45 bg-amber-400/15 text-amber-300"
                              : "border-white/10 bg-[#09090B] text-zinc-300 hover:bg-white/10"
                          }`}
                        >
                          <Mic className="w-3 h-3 flex-shrink-0" strokeWidth={1.75} />
                          <span className="truncate">{micActive ? "Stop Mic" : "Phone Mic"}</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={async () => {
                          setDocScanStatus("Waiting for phone...");
                          try {
                            await tauriInvoke("trigger_phone_doc_scan", {
                              deviceId: peer.id,
                              mode: "document",
                            });
                          } catch {
                            setDocScanStatus("Scan request failed");
                          }
                        }}
                        className="h-7 w-full rounded-md border border-white/10 bg-[#09090B] hover:bg-white/10 text-[10px] font-medium text-zinc-200 flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <FileScan className="w-3 h-3" strokeWidth={1.75} />
                        <span>{docScanStatus ? `Doc Scanner · ${docScanStatus}` : "Scan Document with Phone Camera"}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(reconnectingPeerId)}
                    onClick={() => void handleReconnect(peer.id)}
                    className="h-8 w-full rounded-md text-[11px] font-medium flex items-center justify-center gap-1.5 border border-cyan-400/35 bg-cyan-400/10 hover:bg-cyan-400/20 disabled:opacity-50 text-cyan-300 transition-colors"
                    title="Try connecting to this phone again"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isReconnectingThis || isConnecting ? "animate-spin" : ""}`}
                      strokeWidth={1.75}
                    />
                    {isReconnectingThis
                      ? "Reconnecting..."
                      : isConnecting
                      ? "Connecting... Retry"
                      : "Reconnect"}
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Nearby Discovered Phones */}
      {discovered.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wider text-zinc-500">
            Nearby Devices
          </span>
          {discovered.map((dev) => (
            <div
              key={dev.id}
              className="rounded-md border border-white/10 bg-[#121216] px-2.5 py-1.5 flex items-center justify-between"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Wifi className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
                <span className="text-[11px] text-zinc-200 truncate">{dev.name}</span>
              </div>
              <button
                type="button"
                disabled={busy || pairing.active}
                onClick={() => onPairNearby(dev.id)}
                className="px-2 py-1 rounded bg-white/10 hover:bg-cyan-400/20 disabled:opacity-40 text-cyan-300 text-[10px] font-medium"
              >
                Pair
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
