import { NODE_TYPES, sortedNodes, validateBlueprint, type Blueprint } from "@pilotstudio/blueprint";
import { useMemo } from "react";
import { NODE_COLORS, subtitle, typeLabel } from "../canvas/describe";

interface Props {
  blueprint: Blueprint;
  selectedId?: string | undefined;
  onSelect(id: string): void;
}

/** Everything in the app, grouped by kind. Clicking a row jumps to it on the canvas. */
export function Tree({ blueprint, selectedId, onSelect }: Props) {
  const groups = useMemo(() => {
    const bad = new Set(validateBlueprint(blueprint).errors.map((e) => e.nodeId).filter(Boolean));
    return NODE_TYPES.map((type) => ({
      type,
      nodes: sortedNodes(blueprint).filter((n) => n.type === type).map((n) => ({ node: n, bad: bad.has(n.id) })),
    })).filter((g) => g.nodes.length > 0);
  }, [blueprint]);

  return (
    <nav aria-label="App structure" className="scroll-thin h-full overflow-y-auto p-2">
      <p className="tree-title px-2 pb-1 pt-2">Structure</p>
      {groups.map((g) => (
        <div key={g.type} className="mb-2">
          <p className="tree-title flex items-center gap-1.5 px-2 py-1">
            <span className="dot" style={{ background: NODE_COLORS[g.type] }} />
            {typeLabel(g.type)}
            <span className="ml-auto">{g.nodes.length}</span>
          </p>
          {g.nodes.map(({ node, bad }) => (
            <button key={node.id} className="tree-row" aria-current={selectedId === node.id} onClick={() => onSelect(node.id)} title={subtitle(node)}>
              <span className="min-w-0 flex-1 truncate">{node.name}</span>
              {bad && <span className="dot dot-bad" role="img" aria-label="Has a problem" />}
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}
