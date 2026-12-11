import { useEffect, useRef, type FormEvent } from "react";
import type { ChatApi } from "./useChat";

const SUGGESTIONS = ["What does this app do?", "Add an About page with a link in the menu", "Add a Refund button to the campaign page"];

function ProposalCard({ chat, index, compact = false }: { chat: ChatApi; index: number; compact?: boolean }) {
  const entry = chat.entries[index];
  if (entry?.kind !== "proposal") return null;
  const { proposal, status } = entry;
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm" style={{ borderColor: status === "pending" ? "var(--accent)" : "var(--line)", background: "var(--panel)" }}>
      <p className="font-semibold">Proposed change: {proposal.summary}</p>
      <ul className="list-disc space-y-0.5 pl-5">{proposal.changes.slice(0, compact ? 3 : undefined).map((c, k) => <li key={k}>{c}</li>)}</ul>
      {proposal.warnings.length > 0 && (
        <ul className="muted list-disc pl-5">{proposal.warnings.map((w, k) => <li key={k}>Heads up: {w}</li>)}</ul>
      )}
      {status === "pending" ? (
        <div className="flex gap-2">
          <button className="btn" onClick={() => chat.resolve(index, true)}>Apply</button>
          <button className="btn-quiet" onClick={() => chat.resolve(index, false)}>Reject</button>
        </div>
      ) : (
        <p className="muted">
          {status === "applied" ? "Applied." : status === "rejected" ? entry.note ?? "Rejected." : `Could not apply: ${entry.note ?? "the blueprint changed."} Ask again and I'll redo it.`}
        </p>
      )}
    </div>
  );
}

function Composer({ chat, id }: { chat: ChatApi; id?: string }) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void chat.send(chat.draft);
  };
  return (
    <form onSubmit={submit} className="flex gap-2">
      <input id={id} className="input" value={chat.draft} maxLength={2000} placeholder="What should change?" aria-label="Message" onChange={(e) => chat.setDraft(e.target.value)} disabled={chat.busy} />
      <button className="btn" type="submit" disabled={chat.busy || chat.draft.trim() === ""}>Send</button>
    </form>
  );
}

/** The full conversation, shown in the left panel. */
export function Chat({ chat }: { chat: ChatApi }) {
  const { entries, busy, waiting } = chat;
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [entries, busy]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-3">
      {chat.fix && (
        <div className="rounded-lg px-3 py-2 text-xs" style={{ background: "var(--accent-soft)", border: "1px solid var(--line)" }} data-testid="fix-session">
          <p className="font-semibold">{chat.fix.title}</p>
          <p className="muted mt-0.5">{chat.fix.problem.title}</p>
        </div>
      )}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto" role="log" aria-live="polite" aria-label="Conversation with the assistant">
        {entries.length === 0 && (
          <div className="space-y-3 text-sm">
            <p>Describe a change to your app and I'll propose it. Nothing is applied until you approve it, and you'll see the change ghosted on the graph first.</p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="btn-quiet text-left" onClick={() => void chat.send(s)} disabled={busy}>{s}</button>
              ))}
            </div>
            <p className="muted text-xs">I can change screens, forms, navigation and how they connect to the realm's existing functions. For new on-chain code, use the Realm tab.</p>
          </div>
        )}

        {entries.map((entry, i) => {
          if (entry.kind === "user") return <div key={i} className="ml-8 rounded-lg px-3 py-2 text-sm" style={{ background: "var(--accent-soft)" }}>{entry.text}</div>;
          if (entry.kind === "assistant") return <div key={i} className="mr-8 whitespace-pre-wrap text-sm">{entry.text}</div>;
          if (entry.kind === "error") return <div key={i} role="alert" className="text-sm" style={{ color: "var(--danger)" }}>{entry.text}</div>;
          return <ProposalCard key={i} chat={chat} index={i} />;
        })}
        {busy && <p className="muted text-sm">Thinking…</p>}
        <div ref={end} />
      </div>

      <Composer chat={chat} />
      {entries.length > 0 && (
        <button className="muted self-start text-xs underline" onClick={chat.reset}>New conversation</button>
      )}
    </div>
  );
}

/** Shown at the bottom of the graph while the chat panel is collapsed: the waiting proposal, if any, and a one-line composer. */
export function ChatDock({ chat }: { chat: ChatApi }) {
  const { waiting, busy, entries } = chat;
  const last = entries[entries.length - 1];
  return (
    <div className="dock space-y-2" aria-label="Assistant dock">
      {waiting && <ProposalCard chat={chat} index={waiting.index} compact />}
      {!waiting && last?.kind === "assistant" && <p className="card !py-2 text-sm">{last.text}</p>}
      {!waiting && last?.kind === "error" && <p role="alert" className="card !py-2 text-sm" style={{ color: "var(--danger)" }}>{last.text}</p>}
      {busy && <p className="muted text-center text-xs">Thinking…</p>}
      <div className="card !p-2 shadow-lg"><Composer chat={chat} /></div>
    </div>
  );
}
