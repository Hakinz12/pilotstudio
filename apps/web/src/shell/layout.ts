import { useCallback, useEffect, useState } from "react";

/** Panel sizes and which side panels are open, remembered per browser. Sizes are clamped, so a damaged saved value can't break the layout. */
export interface Layout {
  chat: number; // px, left assistant panel
  app: number; // px, right live-app panel
  chatOpen: boolean;
  appOpen: boolean;
}

export const DEFAULT_LAYOUT: Layout = { chat: 340, app: 400, chatOpen: true, appOpen: true };
export const LIMITS = { chat: [280, 560], app: [320, 640] } as const;
const KEY = "pilotstudio.layout.v1";

export const clamp = (n: number, [lo, hi]: readonly [number, number]): number => Math.min(hi, Math.max(lo, n));

export function sanitize(raw: unknown): Layout {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
  const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
  return {
    chat: clamp(num(r["chat"], DEFAULT_LAYOUT.chat), LIMITS.chat),
    app: clamp(num(r["app"], DEFAULT_LAYOUT.app), LIMITS.app),
    chatOpen: bool(r["chatOpen"], DEFAULT_LAYOUT.chatOpen),
    appOpen: bool(r["appOpen"], DEFAULT_LAYOUT.appOpen),
  };
}

function load(): Layout {
  try {
    const text = localStorage.getItem(KEY);
    return text ? sanitize(JSON.parse(text)) : DEFAULT_LAYOUT;
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function useLayout() {
  const [layout, setLayout] = useState<Layout>(load);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(layout));
    } catch {
      /* private mode: sizes just won't survive a reload */
    }
  }, [layout]);
  const set = useCallback(<K extends keyof Layout>(key: K, value: Layout[K]) => setLayout((l) => sanitize({ ...l, [key]: value })), []);
  const reset = useCallback((key?: keyof Layout) => setLayout((l) => (key ? { ...l, [key]: DEFAULT_LAYOUT[key] } : DEFAULT_LAYOUT)), []);
  return { layout, set, reset };
}
