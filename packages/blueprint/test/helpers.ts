import { createBlueprint, createNode, sequentialIds, type Blueprint, type CreateNodeInput } from "../src/index.js";

export function setup() {
  const ids = sequentialIds();
  const bp = createBlueprint({ name: "Test app", ids });
  return { ids, bp };
}

/** Adds a node and returns both the new blueprint and the node's id. */
export function add(bp: Blueprint, ids: ReturnType<typeof sequentialIds>, input: CreateNodeInput) {
  const { blueprint, node } = createNode(bp, input, ids);
  return { bp: blueprint, id: node.id };
}

export function codes(issues: { code: string }[]): string[] {
  return issues.map((i) => i.code);
}

/** Runs fn and returns the thrown value, failing the test if nothing was thrown. */
export function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the function to throw");
}
