import { validateBlueprint } from "@pilotstudio/blueprint";
import { compileBlueprint } from "@pilotstudio/runtime";
import { expect, test } from "vitest";
import { TEMPLATES, blankBlueprint } from "./templates";

test("the blank app is valid and runs", () => {
  const bp = blankBlueprint("Mine");
  expect(validateBlueprint(bp).errors).toEqual([]);
  expect(compileBlueprint(bp).ok).toBe(true);
});

test("every ready-made template is valid and runs", () => {
  for (const t of TEMPLATES) {
    if ("blueprint" in t.make) {
      const bp = t.make.blueprint();
      expect(validateBlueprint(bp).errors, t.id).toEqual([]);
      expect(compileBlueprint(bp).ok, t.id).toBe(true);
    }
  }
});

test("realm templates have unique ids and well-formed realm paths", () => {
  const ids = TEMPLATES.map((t) => t.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const t of TEMPLATES) {
    if ("importRealm" in t.make) expect(t.make.importRealm, t.id).toMatch(/^gno\.land\/r\/g1[a-z0-9]+\/[a-z0-9_]+$/);
  }
  expect(ids).toEqual(expect.arrayContaining(["blank", "crowdfund", "guestbook", "poll", "tipjar", "rsvp", "bounty", "auction", "escrow", "dao", "site", "appstore"]));
});
