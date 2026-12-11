import { applyBlueprintPatch, type Blueprint, type BlueprintDiff } from "@pilotstudio/blueprint";
import type { Message, Proposal } from "@pilotstudio/assistant";
import { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_REALM_PATH } from "../config";
import { reportProblem, type Problem } from "../problems/store";

export type Entry =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string }
  | { kind: "error"; text: string }
  | { kind: "proposal"; proposal: Proposal; status: "pending" | "applied" | "rejected" | "failed"; note?: string };

/** The assistant is told about the demo realm's functions only while the app actually uses that realm. */
const usesDemoRealm = (bp: Blueprint): boolean =>
  Object.values(bp.nodes).some((n) => (n.type === "realmQuery" || n.type === "realmAction") && n.props.realmPath === DEFAULT_REALM_PATH);

export interface FixSession {
  title: string;
  problem: Problem;
}

/** The message that opens a fix session: the error, in the person's terms, and what is wanted. */
export function fixPrompt(problem: Problem): string {
  return [
    `Something went wrong in the live app. Please fix the app so it doesn't happen again.`,
    ``,
    `Where: ${problem.source} (${problem.subject})`,
    `Error: ${problem.detail}`,
    `What it means: ${problem.meaning}`,
    ``,
    `Propose the smallest change to the app that fixes it. If the app can't fix it, say so plainly instead of proposing a change.`,
  ].join("\n");
}

interface Options {
  blueprint: Blueprint;
  onApply(blueprint: Blueprint): void;
  /** Reports what the waiting proposal would change, or undefined when nothing is waiting. */
  onPreview?(preview: { blueprint: Blueprint; diff: BlueprintDiff } | undefined): void;
  /** Set to open a fix session for this problem. `seq` makes repeat requests count. */
  fixRequest?: { problem: Problem; seq: number } | undefined;
}

/** The assistant conversation. Lives above the panels so collapsing the chat never loses it. */
export function useChat({ blueprint, onApply, onPreview, fixRequest }: Options) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [history, setHistory] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [fix, setFix] = useState<FixSession>();

  const supersede = (prev: Entry[]): Entry[] => prev.map((e) => (e.kind === "proposal" && e.status === "pending" ? { ...e, status: "rejected" as const, note: "Superseded" } : e));

  // The newest unanswered proposal is shown ghosted on the canvas until it is applied or rejected.
  const waiting = useMemo(() => {
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i];
      if (e?.kind === "proposal" && e.status === "pending") return { proposal: e.proposal, index: i };
    }
    return undefined;
  }, [entries]);
  const onPreviewRef = useRef(onPreview);
  onPreviewRef.current = onPreview;
  useEffect(() => {
    if (!waiting) return onPreviewRef.current?.(undefined);
    const result = applyBlueprintPatch(blueprint, waiting.proposal.patch);
    onPreviewRef.current?.(result.ok ? { blueprint: result.blueprint, diff: result.diff } : undefined);
  }, [waiting, blueprint]);
  useEffect(() => () => onPreviewRef.current?.(undefined), []);

  const send = async (text: string, session?: FixSession) => {
    const message = text.trim();
    if (!message || busy) return;
    setDraft("");
    setBusy(true);
    // Earlier proposals that were never answered are no longer offered once the conversation moves on.
    setEntries((prev) => [...supersede(prev), { kind: "user", text: session ? `Fix this: ${session.problem.title}` : message }]);
    const fail = (text: string) => {
      setEntries((prev) => [...prev, { kind: "error", text }]);
      reportProblem({ source: "AI", subject: "Assistant", detail: text, title: "The AI assistant could not answer", meaning: "The assistant did not reply. Check your connection or the AI settings, then ask again.", fixable: false });
    };
    try {
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ blueprint, history, message, catalogs: usesDemoRealm(blueprint) ? [{ template: "crowdfund", realmPath: DEFAULT_REALM_PATH }] : [] }),
      });
      const data = (await response.json().catch(() => undefined)) as
        | { ok: true; text: string; proposal?: Proposal; history: Message[] }
        | { ok: false; error: { message: string } }
        | undefined;
      if (!data) throw new Error("The assistant sent an unreadable reply.");
      if (!data.ok) {
        const hint = /isn.t set up/.test(data.error.message) ? " Locally: copy apps/web/env.example to apps/web/.env.local, fill in your AI provider settings, then restart the dev server. When hosted: add the LLM_* variables in the host's project settings." : "";
        fail(data.error.message + hint);
        return;
      }
      setHistory(data.history);
      setEntries((prev) => [
        ...prev,
        ...(data.text ? [{ kind: "assistant" as const, text: data.text }] : []),
        ...(data.proposal ? [{ kind: "proposal" as const, proposal: data.proposal, status: "pending" as const }] : []),
      ]);
    } catch (error) {
      fail(error instanceof Error ? error.message : "Could not reach the assistant.");
    } finally {
      setBusy(false);
    }
  };

  // Open a fix session when asked from outside (the Problems drawer).
  const lastFix = useRef(0);
  useEffect(() => {
    if (!fixRequest || fixRequest.seq <= lastFix.current) return;
    lastFix.current = fixRequest.seq;
    const session: FixSession = { title: "Fix session", problem: fixRequest.problem };
    setEntries([]);
    setHistory([]);
    setFix(session);
    void send(fixPrompt(fixRequest.problem), session);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixRequest]);

  const resolve = (index: number, approve: boolean) => {
    const entry = entries[index];
    if (entry?.kind !== "proposal" || entry.status !== "pending") return;
    if (!approve) {
      setEntries((prev) => prev.map((e, i) => (i === index ? { ...entry, status: "rejected" } : e)));
      return;
    }
    // The blueprint may have been edited since the proposal was made, so it is checked again against the current one.
    const result = applyBlueprintPatch(blueprint, entry.proposal.patch);
    if (!result.ok) {
      setEntries((prev) => prev.map((e, i) => (i === index ? { ...entry, status: "failed", note: result.error.message } : e)));
      reportProblem({ source: "AI", subject: "Proposal", detail: result.error.message, title: "A proposed change could not be applied", meaning: "The app changed after the AI made its proposal, so the change no longer fits. Ask again and the AI will redo it.", fixable: false });
      return;
    }
    onApply(result.blueprint);
    setEntries((prev) => prev.map((e, i) => (i === index ? { ...entry, status: "applied" } : e)));
  };

  const reset = () => {
    setEntries([]);
    setHistory([]);
    setFix(undefined);
  };

  return { entries, draft, setDraft, busy, fix, waiting, send: (t: string) => send(t), resolve, reset };
}

export type ChatApi = ReturnType<typeof useChat>;
