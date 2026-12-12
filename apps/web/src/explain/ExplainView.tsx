import { useState } from "react";
import { SourceViewer } from "../shell/SourceViewer";
import type { Explanation } from "./explain";

/** "How this app works": the whole app in plain English, for people who did not build it. */
export function ExplainView({ explanation: e }: { explanation: Explanation }) {
  const [reading, setReading] = useState<{ realmPath: string; fn: string }>();
  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-2xl space-y-5 pb-6">
        <section className="card space-y-1">
          <p className="tree-title">How this app works</p>
          <p className="leading-relaxed">{e.summary}</p>
        </section>

        <section className="space-y-2">
          <h2 className="tree-title px-1">Pages</h2>
          {e.pages.map((p) => (
            <div key={p.route} className="card space-y-2">
              <p className="flex items-center gap-2 font-medium">
                {p.title} <span className="mono muted text-xs">{p.route}</span>
                {p.isHome && <span className="badge" data-tone="live">Home</span>}
              </p>
              {p.points.length === 0 ? <p className="muted text-sm">Nothing on this page yet.</p> : <ul className="muted list-disc space-y-1 pl-5 text-sm">{p.points.map((t, i) => <li key={i}>{t}</li>)}</ul>}
            </div>
          ))}
        </section>

        {e.chain.length > 0 && (
          <section className="space-y-2">
            <h2 className="tree-title px-1">What it does on chain</h2>
            <div className="card divide-y text-sm" style={{ borderColor: "var(--line)" }}>
              {e.chain.map((c, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2 py-2 first:pt-0 last:pb-0" style={{ borderColor: "var(--line)" }}>
                  <span className="badge" data-tone={c.kind === "write" ? "good" : "live"}>{c.kind === "write" ? "Transaction" : "Read"}</span>
                  <code className="mono">{c.fn}</code>
                  <span className="muted text-xs">on {c.realm}{c.sendsFunds ? " · attaches GNOT" : ""}{c.where.length > 0 ? ` · used on ${c.where.join(", ")}` : " · not used on any page"}</span>
                  <button className="ml-auto underline text-xs" style={{ color: "var(--accent)" }} onClick={() => setReading({ realmPath: c.realmPath, fn: c.fn })}>Read the code</button>
                </div>
              ))}
            </div>
          </section>
        )}

        {e.notes.length > 0 && (
          <section className="space-y-1 px-1">
            {e.notes.map((n, i) => <p key={i} className="muted text-xs">{n}</p>)}
          </section>
        )}
      </div>
      {reading && <SourceViewer realmPath={reading.realmPath} functionName={reading.fn} onClose={() => setReading(undefined)} />}
    </div>
  );
}
