"use client";

import { useCallback, useEffect, useState } from "react";

export interface ReleaseAsset {
  name: string;
  size: number;
  browser_download_url: string;
}

export interface GitHubReleasePayload {
  tag_name: string;
  html_url: string;
  published_at: string;
  assets: ReleaseAsset[];
}

export type ReleaseFetchState = "loading" | "ready" | "error";

export const REPO_BASE = "https://github.com/mathesh-gdev/bifrost";
export const MICROSOFT_STORE_WEB_URL = "https://apps.microsoft.com/detail/9N207SXMCN93";
export const MICROSOFT_STORE_APP_URL = "ms-windows-store://pdp/?productid=9N207SXMCN93";
const FALLBACK_WINDOWS_EXE = `${REPO_BASE}/releases/latest/download/Bifrost-setup.exe`;
const FALLBACK_WINDOWS_MSI = `${REPO_BASE}/releases/latest/download/Bifrost-installer.msi`;
const FALLBACK_ANDROID_APK = `${REPO_BASE}/releases/latest/download/Bifrost-android.apk`;
const FALLBACK_CHECKSUMS = `${REPO_BASE}/releases/latest/download/SHA256SUMS.txt`;

function findAsset(
  assets: ReleaseAsset[],
  matcher: (name: string) => boolean
): ReleaseAsset | undefined {
  return assets.find((a) => matcher(a.name.toLowerCase()));
}

export interface ResolvedReleaseDownloads {
  state: ReleaseFetchState;
  errorText: string | null;
  versionLabel: string;
  releaseUrl: string;
  exeUrl: string;
  exeSizeBytes: number | null;
  msiUrl: string;
  msiSizeBytes: number | null;
  apkUrl: string;
  apkSizeBytes: number | null;
  sumsUrl: string;
  refresh: () => Promise<void>;
}

let cachedRelease: GitHubReleasePayload | null = null;
let inflightPromise: Promise<GitHubReleasePayload> | null = null;

async function fetchLatestReleaseOnce(force = false): Promise<GitHubReleasePayload> {
  if (!force && cachedRelease) return cachedRelease;
  if (!force && inflightPromise) return inflightPromise;

  const run = (async () => {
    const response = await fetch(
      "https://api.github.com/repos/mathesh-gdev/bifrost/releases/latest",
      {
        headers: {
          Accept: "application/vnd.github+json",
        },
      }
    );
    if (!response.ok) {
      throw new Error(`Release info returned HTTP ${response.status}`);
    }
    const data = (await response.json()) as GitHubReleasePayload;
    cachedRelease = data;
    return data;
  })().finally(() => {
    inflightPromise = null;
  });

  inflightPromise = run;
  return run;
}

export function useLatestRelease(): ResolvedReleaseDownloads {
  const [state, setState] = useState<ReleaseFetchState>(
    cachedRelease ? "ready" : "loading"
  );
  const [release, setRelease] = useState<GitHubReleasePayload | null>(cachedRelease);
  const [errorText, setErrorText] = useState<string | null>(null);

  const load = useCallback(async (force: boolean) => {
    try {
      const data = await fetchLatestReleaseOnce(force);
      setRelease(data);
      setErrorText(null);
      setState("ready");
    } catch (err) {
      setErrorText(
        err instanceof Error ? err.message : "Could not check the latest release."
      );
      setState("error");
    }
  }, []);

  const refresh = useCallback(async () => {
    setState("loading");
    setErrorText(null);
    await load(true);
  }, [load]);

  useEffect(() => {
    let active = true;
    fetchLatestReleaseOnce(false)
      .then((data) => {
        if (!active) return;
        setRelease(data);
        setErrorText(null);
        setState("ready");
      })
      .catch((err) => {
        if (!active) return;
        setErrorText(
          err instanceof Error ? err.message : "Could not check the latest release."
        );
        setState("error");
      });
    return () => {
      active = false;
    };
  }, []);

  const assets = release?.assets ?? [];
  const exeAsset =
    findAsset(assets, (n) => n === "bifrost-setup.exe") ??
    findAsset(assets, (n) => n.endsWith("-setup.exe"));
  const msiAsset =
    findAsset(assets, (n) => n === "bifrost-installer.msi") ??
    findAsset(assets, (n) => n.endsWith(".msi"));
  const apkAsset =
    findAsset(assets, (n) => n === "bifrost-android.apk") ??
    findAsset(assets, (n) => n.endsWith(".apk"));
  const sumsAsset = findAsset(assets, (n) => n === "sha256sums.txt");

  return {
    state,
    errorText,
    versionLabel: release?.tag_name ?? "Latest Release",
    releaseUrl: release?.html_url ?? `${REPO_BASE}/releases`,
    exeUrl: exeAsset?.browser_download_url ?? FALLBACK_WINDOWS_EXE,
    exeSizeBytes: exeAsset?.size ?? null,
    msiUrl: msiAsset?.browser_download_url ?? FALLBACK_WINDOWS_MSI,
    msiSizeBytes: msiAsset?.size ?? null,
    apkUrl: apkAsset?.browser_download_url ?? FALLBACK_ANDROID_APK,
    apkSizeBytes: apkAsset?.size ?? null,
    sumsUrl: sumsAsset?.browser_download_url ?? FALLBACK_CHECKSUMS,
    refresh,
  };
}
