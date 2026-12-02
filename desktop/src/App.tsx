import { useEffect, useState, useRef } from "react";
import { motion } from "motion/react";
import { listen } from "@tauri-apps/api/event";
import { Pill } from "./components/Pill/Pill";
import { MirrorViewer } from "./components/Mirror/MirrorViewer";
import { FullscreenSettings } from "./components/Settings/FullscreenSettings";
import { isTauriAvailable, tauriInvoke } from "./lib/tauri";
import { useSettings } from "./hooks/useSettings";

function App() {
  const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const windowKind = params?.get("window");
  const mirrorPeer = params?.get("peer") ?? "";

  if (windowKind === "mirror") {
    return <MirrorViewer peerId={mirrorPeer} />;
  }
  if (windowKind === "settings") {
    return <FullscreenSettings />;
  }

  const { settings } = useSettings();
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isManualHidden, setIsManualHidden] = useState(false);
  const [hasActiveCall, setHasActiveCall] = useState(false);
  const fullscreenCheckRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastFullscreenState = useRef(false);
  // NOTE: screen-reader live regions live inside <Pill/> now, wired to the same
  // useScreenReader instance that calls announce(). App previously rendered them
  // against a separate instance that never announced, so nothing was ever spoken.

  // Position window on mount and handle display/resolution changes
  useEffect(() => {
    const positionWindow = () => tauriInvoke("position_window");
    positionWindow();

    const handleResize = () => {
      positionWindow();
    };

    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  // Global shortcut / tray visibility toggle & reveal on update check
  useEffect(() => {
    if (!isTauriAvailable()) return;
    let active = true;
    const cleanups: Array<() => void> = [];

    listen("bifrost-toggle-visibility", () => {
      if (active) setIsManualHidden((prev) => !prev);
    }).then((unlisten) => {
      if (active) cleanups.push(unlisten);
      else unlisten();
    }).catch(() => {});

    listen("bifrost-check-updates", () => {
      if (active) setIsManualHidden(false);
    }).then((unlisten) => {
      if (active) cleanups.push(unlisten);
      else unlisten();
    }).catch(() => {});

    void tauriInvoke<{ activeCall?: { state?: string } | null }>("bifrost_get_snapshot", undefined, { silent: true })
      .then((snap) => {
        if (active && snap?.activeCall && snap.activeCall.state !== "ended") {
          setHasActiveCall(true);
        }
      })
      .catch(() => {});

    listen<{ state?: string }>("phone-call-changed", (ev) => {
      if (!active || !ev.payload) return;
      setHasActiveCall(ev.payload.state !== "ended");
    }).then((unlisten) => {
      if (active) cleanups.push(unlisten);
      else unlisten();
    }).catch(() => {});

    listen<{ activeCall?: { state?: string } | null }>("bifrost-state", (ev) => {
      if (!active || !ev.payload) return;
      setHasActiveCall(Boolean(ev.payload.activeCall && ev.payload.activeCall.state !== "ended"));
    }).then((unlisten) => {
      if (active) cleanups.push(unlisten);
      else unlisten();
    }).catch(() => {});

    return () => {
      active = false;
      cleanups.forEach((fn) => fn());
    };
  }, []);

  // Fullscreen detection: poll so pill hides/shows when entering/leaving fullscreen
  useEffect(() => {
    if (!isTauriAvailable()) return;

    let isMounted = true;
    let isPending = false;
    const checkFullscreen = async () => {
      if (!isMounted || isPending) return; // Skip if previous check still in-flight
      isPending = true;

      try {
        const fullscreen = await tauriInvoke<boolean>("is_foreground_fullscreen");
        if (isMounted && fullscreen !== null && fullscreen !== lastFullscreenState.current) {
          lastFullscreenState.current = fullscreen;
          setIsFullscreen(fullscreen);
        }
      } catch (error) {
        if (isMounted) {
          console.warn('Fullscreen check failed:', error);
        }
      } finally {
        isPending = false;
      }
    };

    // Initial check
    checkFullscreen();

    const POLL_MS = 1000; // 1s is responsive enough; avoids flooding the backend thread pool
    let intervalId: ReturnType<typeof setInterval> | null = null;

    const startPolling = () => {
      if (intervalId) clearInterval(intervalId);
      intervalId = setInterval(checkFullscreen, POLL_MS);
      fullscreenCheckRef.current = intervalId;
    };

    const stopPolling = () => {
      if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
        fullscreenCheckRef.current = null;
      }
    };

    // Pause polling when document is hidden (saves CPU when minimized)
    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopPolling();
      } else {
        checkFullscreen(); // Immediate check when becoming visible
        startPolling();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    startPolling();

    return () => {
      isMounted = false;
      stopPolling();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  const hideForFullscreen =
    isFullscreen &&
    !settings.behavior.show_in_fullscreen &&
    !settings.gaming_osd?.enabled;
  const shouldHide = !hasActiveCall && (hideForFullscreen || isManualHidden);

  useEffect(() => {
    if (!isTauriAvailable()) return;
    void tauriInvoke("set_click_through", { ignore: shouldHide });
  }, [shouldHide]);

  return (
    <>
      <motion.div
        className="w-full h-screen flex items-start justify-center pt-0"
        style={{
          minHeight: "100vh",
          overflow: "visible",
          pointerEvents: shouldHide ? "none" : undefined,
        }}
        animate={{
          y: shouldHide ? -160 : 0,
          opacity: shouldHide ? 0 : 1,
          scale: shouldHide ? 0.9 : 1,
        }}
        transition={{ type: "spring", stiffness: 360, damping: 32 }}
      >
        <Pill isHidden={shouldHide} />
      </motion.div>
    </>
  );
}

export default App;
