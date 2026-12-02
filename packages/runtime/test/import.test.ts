import { blueprintFromRealm, sequentialIds, type RealmFunctionInfo } from "@pilotstudio/blueprint";
import { describe, expect, it } from "vitest";
import { compileBlueprint, prepareSubmission } from "../src/index.js";

const fn = (name: string, params: [string, string][], crossing: boolean, results: string[] = []): RealmFunctionInfo => ({
  name,
  crossing,
  params: params.map(([n, t]) => ({ name: n, type: t })),
  results,
});
const functions = [
  fn("Contribute", [["id", "int"]], true),
  fn("Withdraw", [["id", "int"]], true),
  fn("ListJSON", [], false, ["string"]),
  fn("Render", [["path", "string"]], false, ["string"]),
];

describe("an app imported from a realm", () => {
  const { blueprint } = blueprintFromRealm({ realmPath: "gno.land/r/g1abc/crowdfund", functions, ids: sequentialIds() });
  const compiled = compileBlueprint(blueprint);

  it("compiles to a runnable app", () => {
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    expect(compiled.app.pages.map((p) => p.route).sort()).toEqual(["/", "/contribute", "/withdraw"]);
    expect(Object.values(compiled.app.queries).map((q) => q.functionName).sort()).toEqual(["ListJSON", "Render"]);
    expect(Object.keys(compiled.app.actions)).toHaveLength(2);
  });

  it("sends no funds when the optional amount is left blank, and sends them when filled", () => {
    if (!compiled.ok) throw new Error("did not compile");
    const page = compiled.app.pages.find((p) => p.route === "/contribute")!;
    const form = findForm(page.body);
    const action = compiled.app.actions[form.actionId!]!;

    const blank = prepareSubmission(action, form.fields, { id: "3", amount: "" });
    expect(blank.ok).toBe(true);
    if (blank.ok) {
      expect(blank.sendUgnot).toBeUndefined();
      expect(blank.args).toHaveLength(1);
    }

    const sent = prepareSubmission(action, form.fields, { id: "3", amount: "1.5" });
    expect(sent.ok && sent.sendUgnot).toBe(1_500_000n);

    const bad = prepareSubmission(action, form.fields, { id: "3", amount: "abc" });
    expect(bad.ok).toBe(false);
    const missing = prepareSubmission(action, form.fields, { amount: "" });
    expect(missing.ok).toBe(false);
  });
});

function findForm(elements: readonly unknown[]): { fields: never[]; actionId?: string } {
  for (const el of elements as { kind: string; children?: unknown[]; fields?: unknown[]; actionId?: string }[]) {
    if (el.kind === "form") return el as never;
    if (el.kind === "guard" && el.children) return findForm(el.children);
  }
  throw new Error("no form");
}
