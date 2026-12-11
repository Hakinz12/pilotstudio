import { useEffect } from "react";
import { clearProblems, dismissProblem, type Problem } from "./store";

const time = (at: number) => (at === 0 ? "now" : new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }));

interface Props {
  /** Stored failures first, then the blueprint's own problems. */
  problems: readonly Problem[];
  onClose(): void;
  onFix(problem: Problem): void;
  onRetry(problem: Problem): void;
}

/** A drawer on the right listing everything that went wrong, in plain words. */
export function ProblemsDrawer({ problems, onClose, onFix, onRetry }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const stored = problems.filter((p) => p.id > 0).length;

  return (
    <aside role="complementary" aria-label="Problems" className="absolute bottom-0 right-0 top-0 z-30 flex w-[min(24rem,100%)] flex-col shadow-2xl" style={{ background: "var(--panel)", borderLeft: "1px solid var(--line)" }}>
      <div className="panel-head">
        <span>Problems</span>
        <span className="count-badge">{problems.length}</span>
        <span className="ml-auto flex items-center gap-1">
          {stored > 0 && <button className="btn-quiet !py-0.5 text-xs" onClick={clearProblems}>Clear all</button>}
          <button className="rail-btn !h-7 !w-7" aria-label="Close problems" onClick={onClose}>✕</button>
        </span>
      </div>
      <div className="scroll-thin min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {problems.length === 0 && <p className="muted text-sm">Nothing has gone wrong. Failed transactions, failed reads and problems in the app's blueprint show up here.</p>}
        {problems.map((p) => (
          <article key={p.id} className="space-y-2 rounded-lg border p-3 text-sm" style={{ borderColor: "var(--line)", background: p.fixable ? "var(--panel)" : "var(--panel-2)" }}>
            <div className="flex items-center gap-2 text-xs">
              <span className="chip">{p.source}</span>
              <span className="muted min-w-0 flex-1 truncate">{p.subject}</span>
              <span className="muted mono">{time(p.at)}</span>
              {p.id > 0 && <button className="muted" aria-label="Dismiss" title="Dismiss" onClick={() => dismissProblem(p.id)}>✕</button>}
            </div>
            <p className="font-semibold">{p.title}</p>
            <p>{p.meaning}</p>
            <details className="muted text-xs">
              <summary className="cursor-pointer">Technical detail</summary>
              <p className="mono mt-1 break-words">{p.detail}</p>
            </details>
            {p.fixable ? (
              <button className="btn" onClick={() => onFix(p)}>Ask AI to fix</button>
            ) : (
              <div className="space-y-1.5">
                <p className="muted text-xs">The AI can't fix this by changing the app.</p>
                {p.source !== "Blueprint" && <button className="btn-quiet" onClick={() => onRetry(p)}>Try again</button>}
              </div>
            )}
          </article>
        ))}
      </div>
    </aside>
  );
}
