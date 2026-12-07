import { useCallback, useEffect, useState } from "react";

/** Panel sizes, remembered per browser. All values are clamped, so a damaged saved value can't break the layout. */
export interface Layout {
  tree: number; // px, left structure panel
  chat: number; // px, right assistant panel
  split: number; // 0-1, share of the centre taken by the graph in the "Graph and app" view
}

export const DEFAULT_LAYOUT: Layout = { tree: 224, chat: 352, split: 0.6 };
export const LIMITS = { tree: [160, 420], chat: [280, 560], split: [0.25, 0.8] } as const;
const KEY = "pilotstudio.layout.v1";

export const clamp = (n: number, [lo, hi]: readonly [number, number]): number => Math.min(hi, Math.max(lo, n));

export function sanitize(raw: unknown): Layout {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
  return {
    tree: clamp(num(r["tree"], DEFAULT_LAYOUT.tree), LIMITS.tree),
    chat: clamp(num(r["chat"], DEFAULT_LAYOUT.chat), LIMITS.chat),
    split: clamp(num(r["split"], DEFAULT_LAYOUT.split), LIMITS.split),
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
  const set = useCallback(<K extends keyof Layout>(key: K, value: number) => setLayout((l) => sanitize({ ...l, [key]: value })), []);
  const reset = useCallback((key?: keyof Layout) => setLayout((l) => (key ? { ...l, [key]: DEFAULT_LAYOUT[key] } : DEFAULT_LAYOUT)), []);
  return { layout, set, reset };
}
