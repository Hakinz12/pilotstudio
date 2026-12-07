/** Undo and redo for one project. Pure functions so they can be tested without a browser. */
export interface History<T> {
  past: T[];
  future: T[];
  /** When the newest entry was recorded, so a burst of edits (typing in the JSON editor) counts as one step. */
  at: number;
}

export const MAX_STEPS = 60;
export const BURST_MS = 700;

export const emptyHistory = <T>(): History<T> => ({ past: [], future: [], at: 0 });

/** Records `before` as an undo step because the project is about to change to something else. */
export function record<T>(h: History<T>, before: T, now: number): History<T> {
  const burst = h.past.length > 0 && now - h.at < BURST_MS;
  const past = burst ? h.past : [...h.past, before].slice(-MAX_STEPS);
  return { past, future: [], at: now };
}

export function undo<T>(h: History<T>, current: T): { history: History<T>; value: T } | undefined {
  const value = h.past[h.past.length - 1];
  if (value === undefined) return undefined;
  return { value, history: { past: h.past.slice(0, -1), future: [current, ...h.future], at: 0 } };
}

export function redo<T>(h: History<T>, current: T): { history: History<T>; value: T } | undefined {
  const value = h.future[0];
  if (value === undefined) return undefined;
  return { value, history: { past: [...h.past, current], future: h.future.slice(1), at: 0 } };
}
