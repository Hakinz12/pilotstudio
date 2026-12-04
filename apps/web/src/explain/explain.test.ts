import { createCrowdfundBlueprint } from "@pilotstudio/blueprint";
import { compileBlueprint } from "@pilotstudio/runtime";
import { expect, test } from "vitest";
import { explainApp } from "./explain";

const app = (() => {
  const compiled = compileBlueprint(createCrowdfundBlueprint({ realmPath: "gno.land/r/g1abc/crowdfund", name: "Crowdfund" }));
  if (!compiled.ok) throw new Error("template must compile");
  return compiled.app;
})();

test("the crowdfund app is explained in plain terms", () => {
  const e = explainApp(app);
  expect(e.summary).toContain('"Crowdfund"');
  expect(e.summary).toContain("g1abc/crowdfund");
  expect(e.pages.some((p) => p.isHome)).toBe(true);
  const text = JSON.stringify(e);
  expect(text).toContain("CreateCampaign");
  expect(text).toContain("Needs a connected wallet");
});

test("every on-chain call says where it is used", () => {
  const e = explainApp(app);
  expect(e.chain.filter((c) => c.kind === "write").length).toBeGreaterThan(0);
  expect(e.chain.some((c) => c.kind === "write" && c.where.length > 0)).toBe(true);
  expect(e.chain.some((c) => c.sendsFunds)).toBe(true);
  expect(e.notes.join(" ")).toContain("signed in the person's own Adena wallet");
});
