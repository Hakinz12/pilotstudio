import { useSyncExternalStore } from "react";
import { explainFailure } from "./explain";

export type ProblemSource = "Transaction" | "Read" | "Blueprint" | "AI";

export interface Problem {
  id: number;
  at: number;
  source: ProblemSource;
  /** Short name, e.g. the action that failed. */
  subject: string;
  /** The raw message, as received. */
  detail: string;
  title: string;
  meaning: string;
  fixable: boolean;
}

/** Fired on window to make the live app reload its data. */
export const RETRY_EVENT = "pilotstudio:retry";
const MAX = 50;
let list: Problem[] = [];
let next = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Records a failure. The same failure repeated back to back is recorded once. */
export function reportProblem(input: { source: ProblemSource; subject: string; detail: string; title?: string; meaning?: string; fixable?: boolean }): void {
  const known = explainFailure(input.detail);
  const last = list[0];
  if (last && last.source === input.source && last.subject === input.subject && last.detail === input.detail && Date.now() - last.at < 2000) return;
  const problem: Problem = {
    id: next++,
    at: Date.now(),
    source: input.source,
    subject: input.subject,
    detail: input.detail,
    title: input.title ?? known.title,
    meaning: input.meaning ?? known.meaning,
    fixable: input.fixable ?? known.fixable,
  };
  list = [problem, ...list].slice(0, MAX);
  emit();
}

export function clearProblems(): void {
  if (list.length === 0) return;
  list = [];
  emit();
}

export function dismissProblem(id: number): void {
  list = list.filter((p) => p.id !== id);
  emit();
}

export function useProblems(): readonly Problem[] {
  return useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    () => list,
    () => list,
  );
}

/** Test helper: start from an empty log. */
export function resetProblems(): void {
  list = [];
  next = 1;
  emit();
}
