import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  BlueprintError,
  EDGE_LABELS,
  NODE_REGISTRY,
  NODE_TYPES,
  allowedEdgeTypes,
  allowedTargetTypes,
  EDGE_TYPES,
  checkConnection,
  createEdge,
  createNode,
  deleteEdge,
  deleteNode,
  explainConnection,
  moveNode,
  sortedEdges,
  sortedNodes,
  updateEdge,
  updateNode,
  validateBlueprint,
  type Blueprint,
  type BlueprintDiff,
  type BlueprintNode,
  type EdgeType,
  type NodeType,
  type ValidationIssue,
} from "@pilotstudio/blueprint";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NODE_COLORS, subtitle, typeLabel } from "./describe";
import { LookEditor } from "./Look";

interface NodeData extends Record<string, unknown> {
  node: BlueprintNode;
  errors: number;
  warnings: number;
  /** Set while an assistant proposal is being previewed. */
  ghost?: "added" | "changed" | "removed";
}
type FlowNode = Node<NodeData, "bp">;

function BlueprintNodeView({ data, selected }: NodeProps<FlowNode>) {
  const { node, errors, warnings, ghost } = data;
  const color = NODE_COLORS[node.type];
  const ghostColor = ghost === "added" ? "var(--ok, #22a06b)" : ghost === "removed" ? "var(--danger)" : "#d99a00";
  return (
    <div
      className="w-44 overflow-hidden rounded-lg text-left shadow-sm"
      style={{
        background: "var(--panel)",
        border: ghost ? `2px dashed ${ghostColor}` : `2px solid ${errors > 0 ? "var(--danger)" : selected ? "var(--accent)" : "var(--line)"}`,
        color: "var(--ink)",
        opacity: ghost === "removed" ? 0.6 : 1,
        boxShadow: ghost ? `0 0 0 3px color-mix(in srgb, ${ghostColor} 25%, transparent)` : undefined,
      }}
      data-ghost={ghost}
    >
      <Handle type="target" position={Position.Left} />
      <div className="flex items-center justify-between px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-white" style={{ background: color }}>
        <span>{typeLabel(node.type)}</span>
        {ghost && <span className="rounded bg-white/90 px-1 text-[10px]" style={{ color: ghostColor }}>{ghost === "added" ? "NEW" : ghost === "removed" ? "REMOVED" : "CHANGED"}</span>}
        {!ghost && (errors > 0 || warnings > 0) && (
          <span title={`${errors} error(s), ${warnings} warning(s)`} className="rounded bg-white/90 px-1 text-[10px]" style={{ color: errors > 0 ? "#b42318" : "#7a5b00" }}>
            {errors > 0 ? `${errors} !` : `${warnings} ?`}
          </span>
        )}
      </div>
      <div className="px-2 py-1.5">
        <div className="truncate text-sm font-semibold">{node.name}</div>
        <div className="muted truncate text-xs">{subtitle(node)}</div>
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { bp: BlueprintNodeView };

interface Props {
  blueprint: Blueprint;
  onChange(blueprint: Blueprint): void;
  /** Ask the canvas to select and centre a node (used by the tree panel). `seq` makes repeat requests count. */
  focus?: { id: string; seq: number };
  /** A proposed change shown on top of the blueprint. While set, the canvas is read-only. */
  ghost?: { blueprint: Blueprint; diff: BlueprintDiff };
}

export function Canvas(props: Props) {
  return (
    <ReactFlowProvider>
      <Inner {...props} />
    </ReactFlowProvider>
  );
}

type Selection = { kind: "node"; id: string } | { kind: "edge"; id: string } | undefined;

function Inner({ blueprint: real, onChange, focus, ghost }: Props) {
  // While previewing, the canvas draws the proposed blueprint plus the nodes and links it would remove.
  const blueprint = ghost ? ghost.blueprint : real;
  const rf = useReactFlow();
  const wrapper = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState<{ kind: "error" | "info"; text: string }>();
  const [pick, setPick] = useState<{ source: string; target: string; options: EdgeType[] }>();
  const [selection, setSelection] = useState<Selection>();

  useEffect(() => {
    if (!focus || !blueprint.nodes[focus.id]) return;
    setSelection({ kind: "node", id: focus.id });
    setNodes((list) => list.map((n) => ({ ...n, selected: n.id === focus.id })));
    const timer = setTimeout(() => void rf.fitView({ nodes: [{ id: focus.id }], duration: 300, maxZoom: 1.1, padding: 1.5 }), 50);
    return () => clearTimeout(timer);
    // Only a new request should re-run this, not every blueprint edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.seq]);

  const issues = useMemo(() => validateBlueprint(blueprint), [blueprint]);
  const byNode = useMemo(() => {
    const map = new Map<string, { errors: number; warnings: number }>();
    for (const i of [...issues.errors, ...issues.warnings]) {
      if (!i.nodeId) continue;
      const entry = map.get(i.nodeId) ?? { errors: 0, warnings: 0 };
      if (i.severity === "error") entry.errors++;
      else entry.warnings++;
      map.set(i.nodeId, entry);
    }
    return map;
  }, [issues]);

  // Canvas state mirrors the blueprint. Positions are applied while dragging and saved when the drag ends.
  const derived = useMemo<FlowNode[]>(() => {
    const status = new Map<string, "added" | "changed" | "removed">();
    if (ghost) {
      for (const n of ghost.diff.nodes.added) status.set(n.id, "added");
      for (const c of ghost.diff.nodes.changed) status.set(c.id, "changed");
      for (const n of ghost.diff.nodes.removed) status.set(n.id, "removed");
    }
    const list = [...sortedNodes(blueprint), ...(ghost ? ghost.diff.nodes.removed : [])];
    return list.map((node, index) => ({
      id: node.id,
      type: "bp",
      position: blueprint.layout[node.id] ?? real.layout[node.id] ?? { x: (index % 5) * 260, y: Math.floor(index / 5) * 130 },
      data: { node, errors: byNode.get(node.id)?.errors ?? 0, warnings: byNode.get(node.id)?.warnings ?? 0, ...(status.has(node.id) ? { ghost: status.get(node.id) } : {}) },
      deletable: !ghost && node.type !== "application",
      draggable: !ghost,
      connectable: !ghost,
    }));
  }, [blueprint, byNode, ghost, real]);
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(derived);
  useEffect(() => {
    setNodes(derived);
  }, [derived, setNodes]);

  const edges = useMemo<Edge[]>(() => {
    const added = new Set(ghost?.diff.edges.added.map((e) => e.id));
    const removed = new Set(ghost?.diff.edges.removed.map((e) => e.id));
    return [...sortedEdges(blueprint), ...(ghost ? ghost.diff.edges.removed : [])].map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      label: edge.props.label ?? `${EDGE_LABELS[edge.type]}${edge.props.order !== undefined ? ` #${edge.props.order}` : ""}`,
      animated: edge.type === "requiresWallet",
      style: added.has(edge.id) ? { strokeWidth: 2, stroke: "var(--ok, #22a06b)", strokeDasharray: "6 4" } : removed.has(edge.id) ? { strokeWidth: 2, stroke: "var(--danger)", strokeDasharray: "2 4", opacity: 0.6 } : { strokeWidth: 1.5 },
      labelStyle: { fontSize: 10 },
    }));
  }, [blueprint, ghost]);

  const run = useCallback(
    (fn: (bp: Blueprint) => Blueprint) => {
      try {
        onChange(fn(blueprint));
        setMessage(undefined);
      } catch (error) {
        setMessage({ kind: "error", text: error instanceof BlueprintError ? error.message : "That change could not be made." });
        setNodes(derived); // undo any local drag or removal that did not make it into the blueprint
      }
    },
    [blueprint, onChange, derived, setNodes],
  );

  const connectOptions = useCallback(
    (sourceId: string, targetId: string): EdgeType[] => {
      const s = blueprint.nodes[sourceId];
      const t = blueprint.nodes[targetId];
      if (!s || !t) return [];
      return allowedEdgeTypes(s.type, t.type).filter((type) => checkConnection(blueprint, type, sourceId, targetId).ok);
    },
    [blueprint],
  );

  const isValidConnection = useCallback(
    (c: Connection | Edge) => (c.source && c.target ? connectOptions(c.source, c.target).length > 0 : false),
    [connectOptions],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      const options = connectOptions(c.source, c.target);
      const s = blueprint.nodes[c.source];
      const t = blueprint.nodes[c.target];
      if (options.length === 0) {
        const why = s && t ? (allowedEdgeTypes(s.type, t.type).length === 0 ? explainConnection("renders", s.type, t.type) : "That connection already exists, or would create a loop.") : "Unknown node.";
        setMessage({ kind: "error", text: why ?? "That connection is not allowed." });
      } else if (options.length === 1) {
        run((bp) => createEdge(bp, { type: options[0] as EdgeType, source: c.source, target: c.target }).blueprint);
      } else {
        setPick({ source: c.source, target: c.target, options });
      }
    },
    [blueprint, connectOptions, run],
  );

  const add = (type: NodeType) => {
    const box = wrapper.current?.getBoundingClientRect();
    const position = box ? rf.screenToFlowPosition({ x: box.left + box.width / 2 + Math.random() * 80 - 40, y: box.top + box.height / 2 + Math.random() * 80 - 40 }) : { x: 0, y: 0 };
    run((bp) => {
      const { blueprint: next, node } = createNode(bp, { type, position });
      setSelection({ kind: "node", id: node.id });
      return next;
    });
  };

  const selectedNode = selection?.kind === "node" ? blueprint.nodes[selection.id] : undefined;
  const selectedEdge = selection?.kind === "edge" ? blueprint.edges[selection.id] : undefined;
  const singletons = useMemo(() => new Set(Object.values(blueprint.nodes).filter((n) => NODE_REGISTRY[n.type].singleton).map((n) => n.type)), [blueprint]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="scroll-thin flex gap-1.5 overflow-x-auto pb-1" role="toolbar" aria-label="Add a node">
        {NODE_TYPES.filter((t) => t !== "application").map((type) => (
          <button key={type} className="btn-quiet shrink-0 !px-2 !py-1 text-xs" disabled={singletons.has(type)} title={NODE_REGISTRY[type].description} onClick={() => add(type)}>
            <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: NODE_COLORS[type] }} />
            {typeLabel(type)}
          </button>
        ))}
      </div>

      {message && (
        <p role="alert" className="card text-sm" style={{ borderColor: message.kind === "error" ? "var(--danger)" : "var(--line)" }}>
          {message.text}
        </p>
      )}

      <div ref={wrapper} className="card relative min-h-[22rem] flex-1 overflow-hidden !p-0">
        {ghost && (
          <div role="status" className="absolute left-3 top-3 z-10 rounded-lg px-3 py-1.5 text-xs font-semibold shadow-lg" style={{ background: "var(--panel)", border: "1px solid var(--accent)" }}>
            Previewing a proposed change: <span style={{ color: "var(--ok, #22a06b)" }}>+{ghost.diff.nodes.added.length} new</span> · <span style={{ color: "#d99a00" }}>{ghost.diff.nodes.changed.length} changed</span> · <span style={{ color: "var(--danger)" }}>−{ghost.diff.nodes.removed.length} removed</span>
          </div>
        )}
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          nodesDraggable={!ghost}
          nodesConnectable={!ghost}
          elementsSelectable={!ghost}
          onNodeClick={(_, node) => setSelection({ kind: "node", id: node.id })}
          onNodeDragStop={(_, node) => run((bp) => moveNode(bp, node.id, node.position))}
          onConnect={onConnect}
          onConnectEnd={(_, state) => {
            // A drop on a node that the rules refuse never reaches onConnect, so explain it here.
            if (state.isValid === false && state.fromNode && state.toNode && state.fromNode.id !== state.toNode.id) {
              const from = blueprint.nodes[state.fromNode.id];
              const to = blueprint.nodes[state.toNode.id];
              if (!from || !to) return;
              if (allowedEdgeTypes(from.type, to.type).length === 0) {
                const targets = [...new Set(EDGE_TYPES.flatMap((e) => allowedTargetTypes(e, from.type)))].map(typeLabel);
                setMessage({ kind: "error", text: `A ${typeLabel(from.type)} cannot be connected directly to a ${typeLabel(to.type)}. A ${typeLabel(from.type)} can connect to: ${targets.join(", ") || "nothing"}.` });
              } else {
                setMessage({ kind: "error", text: `"${from.name}" is already connected to "${to.name}" in every way the rules allow, or the link would create a loop.` });
              }
            }
          }}
          isValidConnection={isValidConnection}
          onNodesDelete={(list) => run((bp) => list.reduce((acc, n) => deleteNode(acc, n.id), bp))}
          onEdgesDelete={(list) => run((bp) => list.reduce((acc, e) => deleteEdge(acc, e.id), bp))}
          onEdgeClick={(_, edge) => setSelection({ kind: "edge", id: edge.id })}
          onPaneClick={() => setSelection(undefined)}
          fitView
          fitViewOptions={{ padding: 0.1, minZoom: 0.5, maxZoom: 1 }}
          minZoom={0.2}
          deleteKeyCode={ghost ? null : ["Delete", "Backspace"]}
        >
          <Background gap={24} size={1} color="var(--line)" />
          <Controls showInteractive={false} />
        </ReactFlow>

        {!ghost && (selectedNode || selectedEdge) && (
          <div className="absolute bottom-3 right-3 top-3 z-10 w-72 max-w-[85%] overflow-y-auto shadow-lg" style={{ borderRadius: "0.75rem" }}>
            <Inspector
              blueprint={blueprint}
              node={selectedNode}
              edge={selectedEdge}
              issues={selectedNode ? [...issues.errors, ...issues.warnings].filter((i) => i.nodeId === selectedNode.id) : []}
              run={run}
              clear={() => setSelection(undefined)}
            />
          </div>
        )}

        {pick && (
          <div role="dialog" aria-label="Choose connection type" className="card absolute left-1/2 top-4 z-10 w-72 -translate-x-1/2 space-y-2 shadow-lg">
            <p className="text-sm font-semibold">What does this connection mean?</p>
            <ul className="space-y-1">
              {pick.options.map((type) => (
                <li key={type}>
                  <button
                    className="btn-quiet w-full text-left"
                    onClick={() => {
                      run((bp) => createEdge(bp, { type, source: pick.source, target: pick.target }).blueprint);
                      setPick(undefined);
                    }}
                  >
                    {EDGE_LABELS[type]}
                  </button>
                </li>
              ))}
            </ul>
            <button className="muted text-xs underline" onClick={() => setPick(undefined)}>Cancel</button>
          </div>
        )}
      </div>

      <p className="muted text-xs">Drag from a node's right dot to another's left dot to connect them. Click a node or connection to edit it. Press Delete to remove the selection.</p>
    </div>
  );
}

// ---- inspector ---------------------------------------------------------------

function Inspector({
  blueprint,
  node,
  edge,
  issues,
  run,
  clear,
}: {
  blueprint: Blueprint;
  node: BlueprintNode | undefined;
  edge: Blueprint["edges"][string] | undefined;
  issues: ValidationIssue[];
  run(fn: (bp: Blueprint) => Blueprint): void;
  clear(): void;
}) {
  if (!node && !edge) return null;
  if (edge) {
    const s = blueprint.nodes[edge.source];
    const t = blueprint.nodes[edge.target];
    return (
      <div className="card space-y-2 text-sm">
        <p className="font-semibold">{EDGE_LABELS[edge.type]}: {s?.name} → {t?.name}</p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1">
            <span className="muted block text-xs">Order (0 first)</span>
            <input className="input !w-24" type="number" min={0} max={999} defaultValue={edge.props.order ?? ""} key={`o-${edge.id}`}
              onBlur={(e) => run((bp) => updateEdge(bp, edge.id, { props: { order: e.target.value === "" ? undefined : Number(e.target.value) } }))} />
          </label>
          <label className="space-y-1">
            <span className="muted block text-xs">Label</span>
            <input className="input !w-48" defaultValue={edge.props.label ?? ""} key={`l-${edge.id}`}
              onBlur={(e) => run((bp) => updateEdge(bp, edge.id, { props: { label: e.target.value === "" ? undefined : e.target.value } }))} />
          </label>
          <button className="btn-quiet" onClick={() => { run((bp) => deleteEdge(bp, edge.id)); clear(); }}>Delete connection</button>
        </div>
      </div>
    );
  }
  return <NodeInspector key={node!.type === "application" ? `${node!.id}:${JSON.stringify(node!.props)}` : node!.id} node={node!} issues={issues} run={run} clear={clear} />;
}

function NodeInspector({ node, issues, run, clear }: { node: BlueprintNode; issues: ValidationIssue[]; run(fn: (bp: Blueprint) => Blueprint): void; clear(): void }) {
  const [name, setName] = useState(node.name);
  const [props, setProps] = useState(JSON.stringify(node.props, null, 2));
  const [error, setError] = useState<string>();

  const save = () => {
    let parsed: Record<string, unknown>;
    try {
      const value: unknown = JSON.parse(props);
      if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("Properties must be a JSON object.");
      parsed = value as Record<string, unknown>;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Not valid JSON.");
      return;
    }
    try {
      // Replace, not merge: keys left out of the text are removed.
      const removed = Object.fromEntries(Object.keys(node.props).filter((k) => !(k in parsed)).map((k) => [k, undefined]));
      run((bp) => updateNode(bp, node.id, { name, props: { ...removed, ...parsed } }));
      setError(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    }
  };

  return (
    <div className="card space-y-2 text-sm">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <p className="font-semibold">{typeLabel(node.type)} <span className="muted font-normal">· {node.id}</span></p>
        <button className="muted text-xs underline" onClick={clear}>Close</button>
        {node.type !== "application" && (
          <button className="btn-quiet" onClick={() => { run((bp) => deleteNode(bp, node.id)); clear(); }}>Delete node</button>
        )}
      </div>
      <label className="block space-y-1">
        <span className="muted text-xs">Name</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      {node.type === "application" && (
        <LookEditor
          value={{ accent: node.props.accent, tagline: node.props.tagline ?? "", logo: node.props.logo ?? "", theme: node.props.theme, font: node.props.font, radius: node.props.radius, width: node.props.width }}
          onChange={(next) => {
            const clean = Object.fromEntries(Object.entries(next).map(([k, v]) => [k, v === "" ? undefined : v]));
            run((bp) => updateNode(bp, node.id, { props: clean }));
          }}
        />
      )}
      <label className="block space-y-1">
        <span className="muted text-xs">Properties (JSON)</span>
        <textarea className="input font-mono text-xs" rows={Math.min(12, props.split("\n").length + 1)} value={props} onChange={(e) => setProps(e.target.value)} spellCheck={false} />
      </label>
      {error && <p role="alert" style={{ color: "var(--danger)" }}>{error}</p>}
      <button className="btn" onClick={save}>Save changes</button>
      {issues.length > 0 && (
        <ul className="space-y-1 border-t pt-2" style={{ borderColor: "var(--line)" }}>
          {issues.map((i, k) => (
            <li key={k}><span style={{ color: i.severity === "error" ? "var(--danger)" : "var(--muted)" }}>{i.severity === "error" ? "Error" : "Warning"}</span> — {i.message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
