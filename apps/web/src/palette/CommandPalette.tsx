import { useEffect, useMemo, useRef, useState } from "react";
import { search, type Command } from "./search";

interface Props {
  commands: Command[];
  onClose(): void;
}

export function CommandPalette({ commands, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const results = useMemo(() => search(commands, query), [commands, query]);
  const shown = Math.min(active, Math.max(0, results.length - 1));

  useEffect(() => {
    list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [shown, results]);

  const pick = (c: Command | undefined) => {
    if (!c) return;
    onClose();
    c.run();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive(Math.min(results.length - 1, shown + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(Math.max(0, shown - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); pick(results[shown]); }
    else if (e.key === "Escape") { e.preventDefault(); onClose(); }
  };

  let lastGroup = "";
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center p-4 pt-[12vh]" style={{ background: "rgb(0 0 0 / 0.5)" }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Command palette" className="card w-full max-w-xl overflow-hidden !p-0 shadow-2xl" onKeyDown={onKey}>
        <input
          autoFocus
          className="input !rounded-none !border-0 !border-b !py-3"
          style={{ borderBottom: "1px solid var(--line)" }}
          placeholder="Type a command, screen, node or project…"
          aria-label="Search commands"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setActive(0); }}
        />
        <ul id="palette-list" ref={list} role="listbox" className="scroll-thin max-h-[50vh] overflow-y-auto p-1.5">
          {results.length === 0 && <li className="muted px-3 py-6 text-center text-sm">Nothing matches "{query}".</li>}
          {results.map((c, i) => {
            const heading = c.group !== lastGroup ? c.group : "";
            lastGroup = c.group;
            return (
              <li key={c.id} role="presentation">
                {heading && <div className="muted px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider">{heading}</div>}
                <button
                  role="option"
                  aria-selected={i === shown}
                  className="tree-row w-full justify-between"
                  style={i === shown ? { background: "var(--accent-soft)" } : undefined}
                  onMouseMove={() => setActive(i)}
                  onClick={() => pick(c)}
                >
                  <span className="truncate">{c.title}</span>
                  {c.hint && <span className="muted mono ml-3 shrink-0 text-xs">{c.hint}</span>}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="muted flex gap-4 px-3 py-2 text-xs" style={{ borderTop: "1px solid var(--line)" }}>
          <span>↑↓ move</span><span>Enter run</span><span>Esc close</span>
        </div>
      </div>
    </div>
  );
}
