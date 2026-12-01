import { BlueprintError, EDGE_TYPES, NODE_TYPES, parsePatch, type BlueprintPatch } from "@pilotstudio/blueprint";
import type { ToolDeclaration } from "./types.js";

export const PROPOSE_TOOL_NAME = "propose_blueprint_changes";

/**
 * The assistant's only way to change anything. It does not apply changes: it proposes a patch, which is
 * validated here and then shown to the developer for approval.
 */
export const PROPOSE_TOOL: ToolDeclaration = {
  name: PROPOSE_TOOL_NAME,
  description:
    "Propose a set of changes to the application Blueprint. The changes are checked and shown to the developer, who approves them before anything is applied. Use refs like $home to refer to nodes and edges created earlier in the same call. Make all related changes in one call.",
  parameters: {
    type: "object",
    properties: {
      summary: { type: "string", description: "One or two plain sentences saying what these changes do, for the developer." },
      operations: {
        type: "array",
        description: "Operations applied in order, all or nothing.",
        items: {
          type: "object",
          properties: {
            op: {
              type: "string",
              enum: ["createNode", "updateNode", "deleteNode", "createEdge", "updateEdge", "deleteEdge", "moveNode", "renameBlueprint"],
              description: "The operation.",
            },
            ref: { type: "string", description: "createNode / createEdge: a local name starting with $, e.g. $home." },
            type: { type: "string", enum: [...NODE_TYPES], description: "createNode: the node type." },
            edgeType: { type: "string", enum: [...EDGE_TYPES], description: "createEdge: the connection type." },
            id: { type: "string", description: "updateNode / deleteNode / updateEdge / deleteEdge / moveNode: an existing id from the blueprint, or a $ref." },
            source: { type: "string", description: "createEdge: id or $ref of the node the edge starts at." },
            target: { type: "string", description: "createEdge: id or $ref of the node the edge points to." },
            name: { type: "string", description: "createNode / updateNode / renameBlueprint: display name." },
            propsJson: {
              type: "string",
              description: 'createNode / updateNode: a JSON object as text with the node properties, e.g. {"route":"/about","title":"About"}. For updateNode only the properties to change.',
            },
            order: { type: "integer", description: "createEdge / updateEdge: position among siblings (0 first), for renders and navigatesTo." },
            label: { type: "string", description: "createEdge / updateEdge: optional label." },
            x: { type: "number", description: "createNode / moveNode: canvas x." },
            y: { type: "number", description: "createNode / moveNode: canvas y." },
          },
          required: ["op"],
        },
      },
    },
    required: ["summary", "operations"],
  },
};

type Raw = Record<string, unknown>;

const isRecord = (v: unknown): v is Raw => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);
const num = (v: unknown): number | undefined => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v);
  return undefined;
};

export type ToolArgsResult = { ok: true; summary: string; patch: BlueprintPatch } | { ok: false; errors: string[] };

/** Converts the model's flat tool arguments into a strictly validated Blueprint patch. */
export function patchFromToolArgs(args: unknown): ToolArgsResult {
  if (!isRecord(args)) return { ok: false, errors: ["The arguments must be an object with summary and operations."] };
  const summary = text(args["summary"]) ?? "Update the blueprint.";
  const operations = args["operations"];
  if (!Array.isArray(operations) || operations.length === 0) {
    return { ok: false, errors: ["operations must be a non-empty list."] };
  }

  const errors: string[] = [];
  const ops: Raw[] = [];
  for (const [index, entry] of operations.entries()) {
    const n = index + 1;
    if (!isRecord(entry) || typeof entry["op"] !== "string") {
      errors.push(`Operation ${n}: it must be an object with an "op".`);
      continue;
    }
    let props: Raw | undefined;
    const rawProps = entry["propsJson"];
    if (rawProps !== undefined && rawProps !== "") {
      try {
        const parsed: unknown = typeof rawProps === "string" ? JSON.parse(rawProps) : rawProps;
        if (!isRecord(parsed)) throw new Error("not an object");
        props = parsed;
      } catch {
        errors.push(`Operation ${n}: propsJson must be a JSON object written as text, for example {"title":"Home"}.`);
        continue;
      }
    }
    const position = num(entry["x"]) !== undefined && num(entry["y"]) !== undefined ? { x: num(entry["x"]) as number, y: num(entry["y"]) as number } : undefined;
    const order = num(entry["order"]);
    const label = text(entry["label"]);
    const edgeProps = order !== undefined || label !== undefined ? { ...(order !== undefined ? { order } : {}), ...(label !== undefined ? { label } : {}) } : undefined;

    const drop = (o: Raw): Raw => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
    switch (entry["op"]) {
      case "createNode":
        ops.push(drop({ op: "createNode", ref: text(entry["ref"]), type: text(entry["type"]), name: text(entry["name"]), props, position }));
        break;
      case "updateNode":
        ops.push(drop({ op: "updateNode", id: text(entry["id"]), name: text(entry["name"]), props }));
        break;
      case "deleteNode":
        ops.push(drop({ op: "deleteNode", id: text(entry["id"]) }));
        break;
      case "createEdge":
        ops.push(drop({ op: "createEdge", ref: text(entry["ref"]), type: text(entry["edgeType"]), source: text(entry["source"]), target: text(entry["target"]), props: edgeProps }));
        break;
      case "updateEdge":
        ops.push(drop({ op: "updateEdge", id: text(entry["id"]), props: edgeProps ?? {} }));
        break;
      case "deleteEdge":
        ops.push(drop({ op: "deleteEdge", id: text(entry["id"]) }));
        break;
      case "moveNode":
        ops.push(drop({ op: "moveNode", id: text(entry["id"]), position }));
        break;
      case "renameBlueprint":
        ops.push(drop({ op: "renameBlueprint", name: text(entry["name"]) }));
        break;
      default:
        errors.push(`Operation ${n}: unknown op "${String(entry["op"]).slice(0, 40)}".`);
    }
  }
  if (errors.length > 0) return { ok: false, errors };

  try {
    return { ok: true, summary: summary.slice(0, 500), patch: parsePatch({ ops }) };
  } catch (error) {
    if (error instanceof BlueprintError) {
      const issues = (error.details?.["issues"] as string[] | undefined) ?? [error.message];
      return { ok: false, errors: issues.slice(0, 8) };
    }
    throw error;
  }
}
