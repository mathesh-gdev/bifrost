import { getAccentContrastText, type AppearanceSettings } from "../../hooks/useAppearance";
import type { MotionSettingsData } from "../../hooks/useSettings";

export interface PillThemeTokens {
  surfacePrimary: string;
  surfaceSecondary: string;
  borderColor: string;
  textPrimary: string;
  textMuted: string;
  accent: string;
  accentForeground: string;
  accentSoft: string;
  shadow: string;
}

export function resolveReducedMotion(override: MotionSettingsData["reduced_motion_override"]): boolean {
  if (override === "on") return true;
  if (override === "off") return false;
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function createPillThemeTokens(appearance: AppearanceSettings): PillThemeTokens {
  const opacity = appearance.opacity / 100;
  const accent = appearance.accentColor;
  return {
    surfacePrimary: `rgba(9, 9, 11, ${opacity})`,
    surfaceSecondary: `rgba(18, 18, 22, ${Math.min(1, opacity * 0.96)})`,
    borderColor: "rgba(255,255,255,0.1)",
    textPrimary: "#FAFAFA",
    textMuted: "rgba(228,228,231,0.68)",
    accent,
    accentForeground: getAccentContrastText(accent),
    accentSoft: `color-mix(in srgb, ${accent} 22%, transparent)`,
    shadow: "0 4px 24px rgba(0, 0, 0, 0.4)",
  };
}
