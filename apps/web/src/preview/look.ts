import type { AppLook } from "@pilotstudio/runtime";
import type { CSSProperties } from "react";

/** Readable text colour (dark or light) for a #rrggbb background. */
export function inkFor(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return luminance > 0.4 ? "#0b0f14" : "#ffffff";
}

/** CSS variables that re-colour the finished app, or nothing when the author kept the default look. */
export function lookStyle(look: AppLook): CSSProperties {
  if (!look.accent || !/^#[0-9a-fA-F]{6}$/.test(look.accent)) return {};
  return {
    "--accent": look.accent,
    "--accent-ink": inkFor(look.accent),
    "--accent-soft": `color-mix(in srgb, ${look.accent} 16%, transparent)`,
  } as CSSProperties;
}

export const ACCENT_PRESETS = ["#2dd4bf", "#60a5fa", "#a78bfa", "#f472b6", "#fb923c", "#facc15", "#4ade80", "#f87171"];
