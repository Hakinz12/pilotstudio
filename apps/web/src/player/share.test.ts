import { createCrowdfundBlueprint, serializeBlueprint } from "@pilotstudio/blueprint";
import { expect, test } from "vitest";
import { decodeBlueprint, encodeBlueprint } from "./share";

test("a blueprint survives the trip through an app link", async () => {
  const bp = createCrowdfundBlueprint({ realmPath: "gno.land/r/g1abc/crowdfund", name: "Crowdfund" });
  const encoded = await encodeBlueprint(bp);
  expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
  expect(serializeBlueprint(await decodeBlueprint(encoded))).toBe(serializeBlueprint(bp));
  console.log("link payload chars:", encoded.length);
});

test("garbage in the link gives an error, not a crash", async () => {
  await expect(decodeBlueprint("not-a-real-payload")).rejects.toThrow();
});
