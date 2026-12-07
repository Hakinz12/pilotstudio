import { applyBlueprintPatch, type Blueprint, type BlueprintDiff } from "@pilotstudio/blueprint";
import type { Message, Proposal } from "@pilotstudio/assistant";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { DEFAULT_REALM_PATH } from "../config";
import { DEMO_KINDS, demoStep } from "./demo";

type Entry =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string }
  | { kind: "error"; text: string }
  | { kind: "proposal"; proposal: Proposal; status: "pending" | "applied" | "rejected" | "failed"; note?: string };

/** The assistant is told about the demo realm's functions only while the app actually uses that realm. */
const usesDemoRealm = (bp: Blueprint): boolean =>
  Object.values(bp.nodes).some((n) => (n.type === "realmQuery" || n.type === "realmAction") && n.props.realmPath === DEFAULT_REALM_PATH);

const SUGGESTIONS = ["What does this app do?", "Add an About page with a link in the menu", "Add a Refund button to the campaign page"];

interface Props {
  blueprint: Blueprint;
  onApply(blueprint: Blueprint): void;
  /** Reports what the waiting proposal would change, or undefined when nothing is waiting. */
  onPreview?(preview: { blueprint: Blueprint; diff: BlueprintDiff } | undefined): void;
  /** Increase to start the scripted demo from outside, for example from the command palette. */
  demoSignal?: number;
}

export function Chat({ blueprint, onApply, onPreview, demoSignal = 0 }: Props) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [history, setHistory] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  // Scripted demo: how many of its steps have been played, or undefined when it is not running.
  const [demoAt, setDemoAt] = useState<number>();

  const playDemo = (index: number) => {
    const kind = DEMO_KINDS[index];
    const step = kind ? demoStep(kind, blueprint) : undefined;
    if (!step) return setDemoAt(undefined);
    setDemoAt(index + 1);
    setEntries((prev) => [
      ...prev.map((e) => (e.kind === "proposal" && e.status === "pending" ? { ...e, status: "rejected" as const, note: "Superseded" } : e)),
      { kind: "user", text: step.prompt },
      { kind: "assistant", text: step.reply },
      { kind: "proposal", proposal: step.proposal, status: "pending" },
    ]);
  };
  const lastDemoId = useRef(0);
  useEffect(() => {
    if (demoSignal > lastDemoId.current) {
      lastDemoId.current = demoSignal;
      setEntries([]);
      setHistory([]);
      playDemo(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoSignal]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [entries, busy]);

  // The newest unanswered proposal is shown ghosted on the canvas until it is applied or rejected.
  const waiting = useMemo(() => {
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i];
      if (e?.kind === "proposal" && e.status === "pending") return e.proposal;
    }
    return undefined;
  }, [entries]);
  const onPreviewRef = useRef(onPreview);
  onPreviewRef.current = onPreview;
  useEffect(() => {
    if (!waiting) return onPreviewRef.current?.(undefined);
    const result = applyBlueprintPatch(blueprint, waiting.patch);
    onPreviewRef.current?.(result.ok ? { blueprint: result.blueprint, diff: result.diff } : undefined);
  }, [waiting, blueprint]);
  useEffect(() => () => onPreviewRef.current?.(undefined), []);

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || busy) return;
    setDraft("");
    setBusy(true);
    // Earlier proposals that were never answered are no longer offered once the conversation moves on.
    setEntries((prev) => [...prev.map((e) => (e.kind === "proposal" && e.status === "pending" ? { ...e, status: "rejected" as const, note: "Superseded" } : e)), { kind: "user", text: message }]);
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
        setEntries((prev) => [...prev, { kind: "error", text: data.error.message + hint }]);
        return;
      }
      setHistory(data.history);
      setEntries((prev) => [
        ...prev,
        ...(data.text ? [{ kind: "assistant" as const, text: data.text }] : []),
        ...(data.proposal ? [{ kind: "proposal" as const, proposal: data.proposal, status: "pending" as const }] : []),
      ]);
    } catch (error) {
      setEntries((prev) => [...prev, { kind: "error", text: error instanceof Error ? error.message : "Could not reach the assistant." }]);
    } finally {
      setBusy(false);
    }
  };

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
      return;
    }
    onApply(result.blueprint);
    setEntries((prev) => prev.map((e, i) => (i === index ? { ...entry, status: "applied" } : e)));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send(draft);
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="card min-h-[18rem] flex-1 space-y-3 overflow-y-auto" role="log" aria-live="polite" aria-label="Conversation with the assistant">
        {entries.length === 0 && (
          <div className="space-y-3 text-sm">
            <p>Describe a change to your app and I'll propose it. Nothing is applied until you approve it, and you'll see the change ghosted on the graph first.</p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="btn-quiet text-left" onClick={() => void send(s)} disabled={busy}>{s}</button>
              ))}
            </div>
            <button className="btn-accent" onClick={() => playDemo(0)} disabled={busy}>▶ Play the guided demo</button>
            <p className="muted text-xs">I can change screens, forms, navigation and how they connect to the realm's existing functions. I can't write new on-chain code.</p>
          </div>
        )}

        {entries.map((entry, i) => {
          if (entry.kind === "user") return <div key={i} className="ml-8 rounded-lg px-3 py-2 text-sm" style={{ background: "color-mix(in srgb, var(--accent) 14%, transparent)" }}>{entry.text}</div>;
          if (entry.kind === "assistant") return <div key={i} className="mr-8 whitespace-pre-wrap text-sm">{entry.text}</div>;
          if (entry.kind === "error") return <div key={i} role="alert" className="text-sm" style={{ color: "var(--danger)" }}>{entry.text}</div>;
          const { proposal, status } = entry;
          return (
            <div key={i} className="space-y-2 rounded-lg border p-3 text-sm" style={{ borderColor: status === "pending" ? "var(--accent)" : "var(--line)" }}>
              <p className="font-semibold">Proposed change: {proposal.summary}</p>
              <ul className="list-disc space-y-0.5 pl-5">{proposal.changes.map((c, k) => <li key={k}>{c}</li>)}</ul>
              {proposal.warnings.length > 0 && (
                <ul className="muted list-disc pl-5">{proposal.warnings.map((w, k) => <li key={k}>Heads up: {w}</li>)}</ul>
              )}
              {status === "pending" ? (
                <div className="flex gap-2">
                  <button className="btn" onClick={() => resolve(i, true)}>Apply</button>
                  <button className="btn-quiet" onClick={() => resolve(i, false)}>Reject</button>
                </div>
              ) : (
                <p className="muted">
                  {status === "applied" ? "Applied." : status === "rejected" ? entry.note ?? "Rejected." : `Could not apply: ${entry.note ?? "the blueprint changed."} Ask again and I'll redo it.`}
                </p>
              )}
            </div>
          );
        })}
        {demoAt !== undefined && !waiting && entries.length > 0 && (
          <div className="space-y-2 rounded-lg border p-3 text-sm" style={{ borderColor: "var(--line)", background: "var(--panel-2)" }}>
            {demoAt < DEMO_KINDS.length ? (
              <>
                <p className="muted text-xs">Guided demo: step {demoAt + 1} of {DEMO_KINDS.length}. These replies are scripted; type your own request to talk to the real AI.</p>
                <button className="btn-accent" onClick={() => playDemo(demoAt)}>Next demo step</button>
              </>
            ) : (
              <p>That's the tour. Now type your own request below and the real AI will propose it.</p>
            )}
          </div>
        )}
        {busy && <p className="muted text-sm">Thinking…</p>}
        <div ref={end} />
      </div>

      <form onSubmit={submit} className="flex gap-2">
        <input className="input" value={draft} maxLength={2000} placeholder="What should change?" aria-label="Message" onChange={(e) => setDraft(e.target.value)} disabled={busy} />
        <button className="btn" type="submit" disabled={busy || draft.trim() === ""}>Send</button>
      </form>
      {entries.length > 0 && (
        <button className="muted self-start text-xs underline" onClick={() => { setEntries([]); setHistory([]); setDemoAt(undefined); }}>New conversation</button>
      )}
    </div>
  );
}
