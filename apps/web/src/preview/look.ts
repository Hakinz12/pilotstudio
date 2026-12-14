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

interface Palette {
  label: string;
  dark: boolean;
  bg: string;
  panel: string;
  panel2: string;
  ink: string;
  muted: string;
  line: string;
  lineStrong: string;
  accent: string;
}

/** The colour schemes an app can pick. `studio` is absent on purpose: it keeps whatever the surrounding page uses. */
export const PALETTES: Record<Exclude<NonNullable<AppLook["theme"]>, "studio">, Palette> = {
  midnight: { label: "Midnight", dark: true, bg: "#0b1020", panel: "#121a30", panel2: "#19223f", ink: "#eef2ff", muted: "#9aa7c7", line: "#243056", lineStrong: "#34427a", accent: "#818cf8" },
  paper: { label: "Paper", dark: false, bg: "#f7f3ea", panel: "#fffdf8", panel2: "#f0ebdd", ink: "#2b2418", muted: "#7a6f5a", line: "#e4dcc8", lineStrong: "#d2c7ac", accent: "#b45309" },
  forest: { label: "Forest", dark: true, bg: "#0f1a14", panel: "#15241b", panel2: "#1c3025", ink: "#ecf5ee", muted: "#93b09c", line: "#23402f", lineStrong: "#2f5a41", accent: "#4ade80" },
  sunset: { label: "Sunset", dark: true, bg: "#1a0f14", panel: "#25141c", panel2: "#301a24", ink: "#fff1ec", muted: "#c79a8f", line: "#3f2230", lineStrong: "#583044", accent: "#fb923c" },
  ocean: { label: "Ocean", dark: false, bg: "#f1f7fb", panel: "#ffffff", panel2: "#e6f0f7", ink: "#0b2536", muted: "#5a7488", line: "#d3e3ee", lineStrong: "#b9d1e2", accent: "#0284c7" },
};

export const THEME_CHOICES: { id: NonNullable<AppLook["theme"]>; label: string }[] = [
  { id: "studio", label: "Match the studio" },
  ...(Object.entries(PALETTES).map(([id, p]) => ({ id, label: p.label })) as { id: NonNullable<AppLook["theme"]>; label: string }[]),
];

export const FONT_STACKS: Record<NonNullable<AppLook["font"]>, string> = {
  sans: '"Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  serif: 'Georgia, "Iowan Old Style", "Times New Roman", serif',
  rounded: 'ui-rounded, "Trebuchet MS", "Segoe UI", system-ui, sans-serif',
  mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
};

export const RADIUS_VALUES: Record<NonNullable<AppLook["radius"]>, string> = { sharp: "0.125rem", soft: "0.5rem", round: "1rem" };

const isHex = (v: string | undefined): v is string => v !== undefined && /^#[0-9a-fA-F]{6}$/.test(v);

/** True when the look changes anything about the surface of the page (not only the brand colour). */
export const themed = (look: AppLook): boolean => look.theme !== undefined && look.theme !== "studio";

/** CSS variables that restyle the finished app, or nothing when the author kept the default look. */
export function lookStyle(look: AppLook): CSSProperties {
  const vars: Record<string, string> = {};
  const palette = look.theme && look.theme !== "studio" ? PALETTES[look.theme] : undefined;
  if (palette) {
    Object.assign(vars, {
      "--bg": palette.bg,
      "--panel": palette.panel,
      "--panel-2": palette.panel2,
      "--ink": palette.ink,
      "--muted": palette.muted,
      "--line": palette.line,
      "--line-strong": palette.lineStrong,
      "--accent": palette.accent,
      "--accent-ink": inkFor(palette.accent),
      "--accent-soft": `color-mix(in srgb, ${palette.accent} 16%, transparent)`,
      "--danger": palette.dark ? "#F87171" : "#B91C1C",
      "--danger-bg": palette.dark ? "#2A1212" : "#FEF2F2",
      "--ok": palette.dark ? "#34D399" : "#15803D",
      "--ok-bg": palette.dark ? "#0B1F17" : "#F0FDF4",
      colorScheme: palette.dark ? "dark" : "light",
    });
  }
  if (isHex(look.accent)) {
    Object.assign(vars, {
      "--accent": look.accent,
      "--accent-ink": inkFor(look.accent),
      "--accent-soft": `color-mix(in srgb, ${look.accent} 16%, transparent)`,
    });
  }
  if (look.font) vars["--font-sans"] = FONT_STACKS[look.font];
  if (look.radius) vars["--radius"] = RADIUS_VALUES[look.radius];
  return vars as CSSProperties;
}

/** Extra style for the app's outer box: the theme's background and text, and the chosen font. */
export function surfaceStyle(look: AppLook): CSSProperties {
  return {
    ...lookStyle(look),
    ...(themed(look) ? { background: "var(--bg)", color: "var(--ink)" } : {}),
    ...(look.font ? { fontFamily: "var(--font-sans)" } : {}),
  };
}

export const ACCENT_PRESETS = ["#2dd4bf", "#60a5fa", "#a78bfa", "#f472b6", "#fb923c", "#facc15", "#4ade80", "#f87171"];
