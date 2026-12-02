import { z } from "zod";
import { calculateBlueprintDiff, type BlueprintDiff } from "./diff.js";
import { BlueprintError, formatZodIssues } from "./errors.js";
import type { IdGenerator } from "./ids.js";
import { randomId } from "./ids.js";
import {
  createEdge,
  createNode,
  deleteEdge,
  deleteNode,
  moveNode,
  renameBlueprint,
  updateEdge,
  updateNode,
} from "./ops.js";
import { EDGE_TYPES, NODE_TYPES, edgePropsSchema, positionSchema, type Blueprint } from "./schema.js";
import { issueKey, validateBlueprint, type ValidationResult } from "./validate.js";

/*
 * A patch is the only way the AI assistant (or any other automated caller) changes a blueprint.
 * It is a list of operations, validated as a whole and applied atomically: either every
 * operation succeeds and the result introduces no new validation errors, or nothing changes.
 *
 * Operations may refer to nodes created earlier in the same patch with a local `$ref`.
 */

const localRef = z.string().regex(/^\$[A-Za-z0-9_]{1,30}$/, "refs look like $home");
const idOrRef = z.string().min(1).max(60);
const name = z.string().min(1).max(80);
const props = z.record(z.string(), z.unknown());

export const patchOpSchema = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("createNode"),
    ref: localRef.optional(),
    type: z.enum(NODE_TYPES),
    name: name.optional(),
    props: props.optional(),
    position: positionSchema.optional(),
  }),
  z.strictObject({ op: z.literal("updateNode"), id: idOrRef, name: name.optional(), props: props.optional() }),
  z.strictObject({ op: z.literal("deleteNode"), id: idOrRef }),
  z.strictObject({
    op: z.literal("createEdge"),
    ref: localRef.optional(),
    type: z.enum(EDGE_TYPES),
    source: idOrRef,
    target: idOrRef,
    props: edgePropsSchema.optional(),
  }),
  z.strictObject({ op: z.literal("updateEdge"), id: idOrRef, props: edgePropsSchema }),
  z.strictObject({ op: z.literal("deleteEdge"), id: idOrRef }),
  z.strictObject({ op: z.literal("moveNode"), id: idOrRef, position: positionSchema }),
  z.strictObject({ op: z.literal("renameBlueprint"), name }),
]);
export type PatchOp = z.infer<typeof patchOpSchema>;

/** Patches from the assistant are capped at this many operations; trusted generators can raise it with `maxOps`. */
export const DEFAULT_MAX_OPS = 100;
const patchSchemaFor = (maxOps: number) => z.strictObject({ ops: z.array(patchOpSchema).min(1).max(maxOps) });
export const patchSchema = patchSchemaFor(DEFAULT_MAX_OPS);
export type BlueprintPatch = z.infer<typeof patchSchema>;

export function parsePatch(input: unknown, maxOps: number = DEFAULT_MAX_OPS): BlueprintPatch {
  const parsed = (maxOps === DEFAULT_MAX_OPS ? patchSchema : patchSchemaFor(maxOps)).safeParse(input);
  if (!parsed.success) {
    throw new BlueprintError("PATCH_INVALID", `Invalid patch: ${formatZodIssues(parsed.error).join("; ")}`, {
      issues: formatZodIssues(parsed.error),
    });
  }
  return parsed.data;
}

export interface ApplyPatchOptions {
  ids?: IdGenerator;
  /** Reject the patch if the result has any validation error, not just new ones. */
  requireValid?: boolean;
  /** Raise the operation limit (default 100). For code that builds patches itself, never for assistant output. */
  maxOps?: number;
}

export type PatchResult =
  | {
      ok: true;
      blueprint: Blueprint;
      diff: BlueprintDiff;
      /** Maps each `$ref` used in the patch to the id it was given. */
      created: Record<string, string>;
      validation: ValidationResult;
    }
  | { ok: false; error: BlueprintError; opIndex?: number };

/**
 * Applies a patch atomically. The input blueprint is never modified; on failure the caller simply
 * keeps using it. A patch is rejected if it introduces validation errors that were not already present.
 */
export function applyBlueprintPatch(bp: Blueprint, input: unknown, options: ApplyPatchOptions = {}): PatchResult {
  let patch: BlueprintPatch;
  try {
    patch = parsePatch(input, options.maxOps);
  } catch (error) {
    if (error instanceof BlueprintError) return { ok: false, error };
    throw error;
  }

  const ids = options.ids ?? randomId;
  const refs = new Map<string, string>();
  let working = bp;

  for (const [index, op] of patch.ops.entries()) {
    try {
      working = applyOp(working, op, refs, ids);
    } catch (error) {
      if (error instanceof BlueprintError) {
        return {
          ok: false,
          opIndex: index,
          error: new BlueprintError(error.code, `Operation ${index + 1} (${op.op}): ${error.message}`, {
            ...error.details,
            opIndex: index,
          }),
        };
      }
      throw error;
    }
  }

  const before = validateBlueprint(bp);
  const after = validateBlueprint(working);
  const existing = new Set(before.errors.map(issueKey));
  const introduced = options.requireValid ? after.errors : after.errors.filter((i) => !existing.has(issueKey(i)));
  if (introduced.length > 0) {
    return {
      ok: false,
      error: new BlueprintError(
        "PATCH_RESULT_INVALID",
        `The patch would leave the blueprint invalid: ${introduced.map((i) => i.message).join(" ")}`,
        { issues: introduced },
      ),
    };
  }

  return {
    ok: true,
    blueprint: working,
    diff: calculateBlueprintDiff(bp, working),
    created: Object.fromEntries(refs),
    validation: after,
  };
}

function resolve(value: string, refs: Map<string, string>): string {
  if (!value.startsWith("$")) return value;
  const id = refs.get(value);
  if (!id) throw new BlueprintError("UNKNOWN_REF", `"${value}" does not refer to anything created earlier in this patch.`);
  return id;
}

function remember(refs: Map<string, string>, ref: string | undefined, id: string): void {
  if (ref === undefined) return;
  if (refs.has(ref)) throw new BlueprintError("DUPLICATE_ID", `The ref "${ref}" is used more than once in this patch.`);
  refs.set(ref, id);
}

function applyOp(bp: Blueprint, op: PatchOp, refs: Map<string, string>, ids: IdGenerator): Blueprint {
  switch (op.op) {
    case "createNode": {
      if (op.ref !== undefined && refs.has(op.ref)) {
        throw new BlueprintError("DUPLICATE_ID", `The ref "${op.ref}" is used more than once in this patch.`);
      }
      const created = createNode(
        bp,
        { type: op.type, name: op.name, props: op.props, position: op.position },
        ids,
      );
      remember(refs, op.ref, created.node.id);
      return created.blueprint;
    }
    case "updateNode": {
      const homePage = op.props?.["homePageId"];
      const resolvedProps =
        typeof homePage === "string" ? { ...op.props, homePageId: resolve(homePage, refs) } : op.props;
      return updateNode(bp, resolve(op.id, refs), { name: op.name, props: resolvedProps });
    }
    case "deleteNode":
      return deleteNode(bp, resolve(op.id, refs));
    case "createEdge": {
      if (op.ref !== undefined && refs.has(op.ref)) {
        throw new BlueprintError("DUPLICATE_ID", `The ref "${op.ref}" is used more than once in this patch.`);
      }
      const created = createEdge(
        bp,
        { type: op.type, source: resolve(op.source, refs), target: resolve(op.target, refs), props: op.props },
        ids,
      );
      remember(refs, op.ref, created.edge.id);
      return created.blueprint;
    }
    case "updateEdge":
      return updateEdge(bp, resolve(op.id, refs), { props: op.props });
    case "deleteEdge":
      return deleteEdge(bp, resolve(op.id, refs));
    case "moveNode":
      return moveNode(bp, resolve(op.id, refs), op.position);
    case "renameBlueprint":
      return renameBlueprint(bp, op.name);
  }
}
