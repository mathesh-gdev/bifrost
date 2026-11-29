import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ArrowLeft, Circle, Lock, Power, RotateCw, Square } from "lucide-react";
import { tauriInvoke } from "../../lib/tauri";

interface MirrorConfigPayload {
  codec: string;
  width: number;
  height: number;
  session: number;
}

interface MirrorFramePayload {
  keyframe: boolean;
  timeUs: number;
  data: string;
}

interface MirrorStateResponse {
  config: MirrorConfigPayload | null;
  lastKeyframe: MirrorFramePayload | null;
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const len = binary.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function extractAvcCodecFromAnnexB(bytes: Uint8Array): string | null {
  for (let i = 0; i + 6 < bytes.length; i++) {
    let startLen = 0;
    if (bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 1) {
      startLen = 3;
    } else if (
      i + 7 < bytes.length &&
      bytes[i] === 0 &&
      bytes[i + 1] === 0 &&
      bytes[i + 2] === 0 &&
      bytes[i + 3] === 1
    ) {
      startLen = 4;
    }
    if (startLen > 0) {
      const nalIdx = i + startLen;
      const nalType = bytes[nalIdx] & 0x1f;
      if (nalType === 7 && nalIdx + 3 < bytes.length) {
        const profile = bytes[nalIdx + 1].toString(16).padStart(2, "0").toUpperCase();
        const compat = bytes[nalIdx + 2].toString(16).padStart(2, "0").toUpperCase();
        const level = bytes[nalIdx + 3].toString(16).padStart(2, "0").toUpperCase();
        return `avc1.${profile}${compat}${level}`;
      }
      i = nalIdx;
    }
  }
  return null;
}

function defaultCodecCandidates(codec: string, spsCodec?: string | null): string[] {
  const lower = codec.toLowerCase();
  if (lower === "h265" || lower === "hevc") {
    return ["hev1.1.6.L93.B0", "hvc1.1.6.L93.B0", "hev1.1.6.L120.90"];
  }
  if (lower === "av1") {
    return ["av01.0.04M.08", "av01.0.08M.08"];
  }
  const candidates = [
    ...(spsCodec ? [spsCodec] : []),
    "avc1.640028",
    "avc1.4D4028",
    "avc1.42E01F",
    "avc1.42001E",
  ];
  return Array.from(new Set(candidates));
}

const SPECIAL_KEY_MAP: Record<string, string> = {
  Enter: "enter",
  Backspace: "backspace",
  Delete: "delete",
  Tab: "tab",
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
  Escape: "back",
};

export function MirrorViewer({ peerId }: { peerId: string }) {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const decoderRef = useRef<VideoDecoder | null>(null);
  const pendingConfigRef = useRef<MirrorConfigPayload | null>(null);
  const configuredCodecRef = useRef<string | null>(null);
  const configuredKeyRef = useRef<string | null>(null);
  const awaitingKeyframeRef = useRef<boolean>(true);
  const configuringRef = useRef<Promise<void> | null>(null);
  const mirrorEndedRef = useRef<boolean>(false);
  const lastKeyframeReqRef = useRef<number>(0);
  const [config, setConfig] = useState<MirrorConfigPayload | null>(null);
  const [status, setStatus] = useState<string>("Connecting to phone display...");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [landscape, setLandscape] = useState(false);
  const [screenOff, setScreenOff] = useState(false);
  const [stopping, setStopping] = useState(false);

  const requestKeyframe = useCallback(() => {
    const now = Date.now();
    if (now - lastKeyframeReqRef.current < 400) return;
    lastKeyframeReqRef.current = now;
    void tauriInvoke("bifrost_mirror_keyframe", { deviceId: peerId }, { silent: true }).catch(() => {
      /* optional if backend command is not registered */
    });
  }, [peerId]);

  useEffect(() => {
    let disposed = false;
    mirrorEndedRef.current = false;
    const cleanups: Array<() => void> = [];

    const closeDecoder = () => {
      try {
        if (decoderRef.current && decoderRef.current.state !== "closed") {
          decoderRef.current.close();
        }
      } catch {
        /* ignore */
      }
      decoderRef.current = null;
      configuredCodecRef.current = null;
      configuredKeyRef.current = null;
      awaitingKeyframeRef.current = true;
    };

    const ensureConfigured = async (cfg: MirrorConfigPayload, firstFrameBytes?: Uint8Array) => {
      if (disposed) return;
      if (typeof VideoDecoder === "undefined") {
        setStatus("WebCodecs VideoDecoder is not available in this WebView.");
        return;
      }

      const lowerCodec = cfg.codec.toLowerCase();
      const spsCodec =
        (lowerCodec === "h264" || lowerCodec === "avc") && firstFrameBytes
          ? extractAvcCodecFromAnnexB(firstFrameBytes)
          : null;
      const desiredKey = `${cfg.session}:${cfg.codec}:${cfg.width}x${cfg.height}:${spsCodec ?? "default"}`;

      if (
        decoderRef.current &&
        decoderRef.current.state === "configured" &&
        configuredKeyRef.current === desiredKey
      ) {
        return;
      }

      // For H.264, wait for the first keyframe with SPS before configuring so we match exact profile/level.
      if ((lowerCodec === "h264" || lowerCodec === "avc") && !spsCodec && !firstFrameBytes) {
        setStatus(`Waiting for keyframe (${cfg.width}×${cfg.height})...`);
        return;
      }

      if (configuringRef.current) {
        await configuringRef.current;
        return;
      }

      const run = (async () => {
        const candidates = defaultCodecCandidates(cfg.codec, spsCodec);
        let chosenCodec: string | null = null;
        for (const candidate of candidates) {
          try {
            const support = await VideoDecoder.isConfigSupported({
              codec: candidate,
              codedWidth: cfg.width,
              codedHeight: cfg.height,
              optimizeForLatency: true,
            });
            if (support.supported) {
              chosenCodec = candidate;
              break;
            }
          } catch {
            /* try next candidate */
          }
        }
        if (!chosenCodec) {
          chosenCodec = candidates[0] ?? "avc1.42001E";
        }

        if (disposed) return;
        closeDecoder();

        const decoder = new VideoDecoder({
          output: (frame) => {
            const canvas = canvasRef.current;
            if (canvas) {
              if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
                canvas.width = frame.displayWidth;
                canvas.height = frame.displayHeight;
              }
              const ctx = canvas.getContext("2d");
              ctx?.drawImage(frame, 0, 0);
            }
            frame.close();
          },
          error: (err) => {
            closeDecoder();
            setStatus(`Recovering stream (${err.message})...`);
            requestKeyframe();
          },
        });

        decoder.configure({
          codec: chosenCodec,
          codedWidth: cfg.width,
          codedHeight: cfg.height,
          optimizeForLatency: true,
        });

        decoderRef.current = decoder;
        configuredCodecRef.current = chosenCodec;
        configuredKeyRef.current = desiredKey;
        awaitingKeyframeRef.current = true;
        setStatus(`${cfg.width}×${cfg.height} · ${cfg.codec.toUpperCase()} · 60 FPS`);
      })();

      configuringRef.current = run;
      try {
        await run;
      } finally {
        configuringRef.current = null;
      }
    };

    const handleFrame = async (payload: MirrorFramePayload) => {
      if (disposed) return;
      const bytes = base64ToBytes(payload.data);
      const cfg = pendingConfigRef.current;

      if (!decoderRef.current || decoderRef.current.state !== "configured") {
        if (!payload.keyframe || !cfg) return;
        await ensureConfigured(cfg, bytes);
      } else if (payload.keyframe && cfg) {
        const lowerCfgCodec = cfg.codec.toLowerCase();
        const spsCodec =
          lowerCfgCodec === "h264" || lowerCfgCodec === "avc"
            ? extractAvcCodecFromAnnexB(bytes)
            : null;
        if (spsCodec && spsCodec !== configuredCodecRef.current) {
          await ensureConfigured(cfg, bytes);
        }
      }

      const dec = decoderRef.current;
      if (!dec || dec.state !== "configured") return;
      if (awaitingKeyframeRef.current && !payload.keyframe) return;
      if (payload.keyframe) {
        awaitingKeyframeRef.current = false;
      }

      try {
        dec.decode(
          new EncodedVideoChunk({
            type: payload.keyframe ? "key" : "delta",
            timestamp: payload.timeUs,
            data: bytes,
          })
        );
      } catch (err) {
        closeDecoder();
        setStatus(`Recovering stream (${err instanceof Error ? err.message : String(err)})...`);
        requestKeyframe();
      }
    };

    const applyConfig = (cfg: MirrorConfigPayload) => {
      pendingConfigRef.current = cfg;
      setConfig(cfg);
      void ensureConfigured(cfg);
    };

    const handlePageHide = () => {
      if (!mirrorEndedRef.current) {
        mirrorEndedRef.current = true;
        void tauriInvoke("bifrost_stop_mirror", { deviceId: peerId }, { silent: true }).catch(() => {
          /* best effort on window teardown */
        });
      }
    };
    window.addEventListener("pagehide", handlePageHide);
    cleanups.push(() => window.removeEventListener("pagehide", handlePageHide));

    Promise.all([
      listen<MirrorConfigPayload>("mirror-config", (e) => {
        if (e.payload) applyConfig(e.payload);
      }),
      listen<MirrorFramePayload>("mirror-frame", (e) => {
        if (e.payload) void handleFrame(e.payload);
      }),
      listen("mirror-ended", () => {
        mirrorEndedRef.current = true;
        closeDecoder();
        setStatus("Mirror session ended.");
      }),
    ])
      .then((unlisteners) => {
        if (disposed) {
          unlisteners.forEach((u) => u());
          return;
        }
        cleanups.push(...unlisteners);
        return tauriInvoke<MirrorStateResponse>("bifrost_get_mirror_state")
          .then(async (state) => {
            if (disposed || !state) return;
            if (state.config) {
              applyConfig(state.config);
            }
            if (state.lastKeyframe) {
              await handleFrame(state.lastKeyframe);
            }
          })
          .catch((err) => {
            if (!disposed) {
              setStatus(
                `Failed to load mirror state: ${err instanceof Error ? err.message : String(err)}`
              );
            }
          });
      })
      .catch((err) => {
        if (!disposed) {
          setStatus(
            `Mirror connection failed: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      });

    surfaceRef.current?.focus();

    return () => {
      disposed = true;
      cleanups.forEach((fn) => fn());
      closeDecoder();
    };
  }, [peerId, requestKeyframe]);

  const reportInvokeError = (action: string, err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    setErrorMsg(`${action} failed: ${msg}`);
  };

  const sendTouch = (action: "down" | "move" | "up", clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
    tauriInvoke("bifrost_mirror_input", {
      deviceId: peerId,
      input: { type: "touch", action, x, y },
    }).catch((err) => reportInvokeError("Touch input", err));
  };

  const sendKey = (key: string) => {
    setErrorMsg(null);
    tauriInvoke("bifrost_mirror_input", {
      deviceId: peerId,
      input: { type: "key", key },
    }).catch((err) => reportInvokeError("Key command", err));
  };

  const sendText = (text: string) => {
    setErrorMsg(null);
    tauriInvoke("bifrost_mirror_input", {
      deviceId: peerId,
      input: { type: "text", text },
    }).catch((err) => reportInvokeError("Text input", err));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing) return;

    const hasCtrlOrMeta = e.ctrlKey || e.metaKey;
    if (hasCtrlOrMeta && !e.altKey) {
      const lower = e.key.toLowerCase();
      if (lower === "a") {
        e.preventDefault();
        sendKey("select_all");
        return;
      }
      if (lower === "c") {
        e.preventDefault();
        sendKey("copy");
        return;
      }
      if (lower === "x") {
        e.preventDefault();
        sendKey("cut");
        return;
      }
      if (lower === "v") {
        // Let onPaste handle clipboard text so the phone receives the pasted content.
        return;
      }
    }

    const mapped = SPECIAL_KEY_MAP[e.key];
    if (mapped) {
      e.preventDefault();
      sendKey(mapped);
      return;
    }

    if (e.key.length === 1 && !hasCtrlOrMeta && !e.altKey) {
      e.preventDefault();
      sendText(e.key);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const text = e.clipboardData?.getData("text");
    if (!text) return;
    e.preventDefault();
    sendText(text);
  };

  const stopMirror = async () => {
    if (stopping) return;
    setStopping(true);
    setErrorMsg(null);
    mirrorEndedRef.current = true;
    try {
      await tauriInvoke("bifrost_stop_mirror", { deviceId: peerId });
    } catch (err) {
      reportInvokeError("Stop mirror", err);
    }
    try {
      await getCurrentWindow().close();
    } catch {
      window.close();
    } finally {
      setStopping(false);
    }
  };

  const toggleRotate = async () => {
    const next = !landscape;
    setErrorMsg(null);
    try {
      await tauriInvoke("bifrost_mirror_rotate", { deviceId: peerId, landscape: next });
      setLandscape(next);
    } catch (err) {
      reportInvokeError("Rotate", err);
    }
  };

  const toggleScreenOff = async () => {
    const next = !screenOff;
    setErrorMsg(null);
    try {
      await tauriInvoke("bifrost_mirror_power", {
        deviceId: peerId,
        stayAwake: true,
        screenOff: next,
      });
      setScreenOff(next);
    } catch (err) {
      reportInvokeError("Screen power toggle", err);
    }
  };

  return (
    <div className="w-screen h-screen bg-[#09090B] text-zinc-100 flex flex-col select-none">
      {/* Top Bar */}
      <div className="h-10 px-3 border-b border-white/10 bg-[#121216] flex items-center justify-between gap-2">
        <span className="font-display text-xs tracking-wider text-cyan-400">BIFROST MIRROR</span>
        <span className="text-[11px] text-zinc-400 tabular-nums truncate">{status}</span>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <button
            type="button"
            onClick={() => void toggleRotate()}
            className="h-7 px-2 rounded border border-white/10 hover:bg-white/10 text-zinc-300"
            title="Rotate orientation"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void toggleScreenOff()}
            className={`h-7 px-2 rounded border text-[11px] flex items-center gap-1 ${
              screenOff
                ? "border-cyan-400/40 bg-cyan-400/15 text-cyan-300"
                : "border-white/10 text-zinc-300 hover:bg-white/10"
            }`}
            title="Keep phone physical screen dark while mirroring"
          >
            <Lock className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={stopping}
            onClick={() => void stopMirror()}
            className="h-7 px-2 rounded border border-amber-400/40 bg-amber-400/15 hover:bg-amber-400/25 disabled:opacity-50 text-amber-300 text-[11px] font-medium flex items-center gap-1"
            title="Stop screen mirror and close window"
          >
            <Power className="w-3.5 h-3.5" />
            <span>Stop</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="px-3 py-1.5 bg-red-500/15 border-b border-red-500/30 text-red-300 text-[11px] flex items-center justify-between gap-2">
          <span className="truncate">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-red-200/80 hover:text-red-100 text-[10px] flex-shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Video Surface (focusable for laptop keyboard typing) */}
      <div
        ref={surfaceRef}
        tabIndex={0}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        className="flex-1 min-h-0 flex items-center justify-center p-2 bg-black outline-none focus-visible:ring-1 focus-visible:ring-cyan-400/40"
      >
        <canvas
          ref={canvasRef}
          className="max-w-full max-h-full rounded-md border border-white/10 cursor-crosshair"
          style={{
            aspectRatio: config ? `${config.width} / ${config.height}` : "9 / 19.5",
          }}
          onPointerDown={(e) => {
            surfaceRef.current?.focus();
            e.currentTarget.setPointerCapture(e.pointerId);
            sendTouch("down", e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (e.buttons & 1) sendTouch("move", e.clientX, e.clientY);
          }}
          onPointerUp={(e) => {
            sendTouch("up", e.clientX, e.clientY);
          }}
          onWheel={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const x = (e.clientX - rect.left) / rect.width;
            const y = (e.clientY - rect.top) / rect.height;
            tauriInvoke("bifrost_mirror_input", {
              deviceId: peerId,
              input: { type: "scroll", x, y, dx: e.deltaX / 100, dy: e.deltaY / 100 },
            }).catch((err) => reportInvokeError("Scroll input", err));
          }}
        />
      </div>

      {/* Android Navigation Controls */}
      <div className="h-10 border-t border-white/10 bg-[#121216] flex items-center justify-center gap-8">
        <button
          type="button"
          onClick={() => sendKey("back")}
          className="p-2 rounded text-zinc-400 hover:text-white hover:bg-white/10"
          title="Back"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => sendKey("home")}
          className="p-2 rounded text-zinc-400 hover:text-white hover:bg-white/10"
          title="Home"
        >
          <Circle className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => sendKey("recents")}
          className="p-2 rounded text-zinc-400 hover:text-white hover:bg-white/10"
          title="Recents"
        >
          <Square className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
