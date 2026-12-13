import { describe, expect, it } from "vitest";
import { TEMPLATE_REALM_OWNER, payableFor } from "./config";

describe("payableFor", () => {
  it("knows which functions of the project's own realms take payment", () => {
    expect(payableFor(`gno.land/r/${TEMPLATE_REALM_OWNER}/escrow`)).toEqual(["Buy"]);
    expect(payableFor(`gno.land/r/${TEMPLATE_REALM_OWNER}/guestbook`)).toEqual([]);
    expect(payableFor(`gno.land/r/${TEMPLATE_REALM_OWNER}/dao`)).toEqual(["Fund"]);
    expect(payableFor(`gno.land/r/${TEMPLATE_REALM_OWNER}/appstore`)).toEqual([]);
  });

  it("says nothing about other realms or unknown names", () => {
    expect(payableFor("gno.land/r/g1ecely4gjy0yl6s9kt409ll330q9hk2lj9ls3ec/escrow")).toBeUndefined();
    expect(payableFor(`gno.land/r/${TEMPLATE_REALM_OWNER}/other`)).toBeUndefined();
  });
});
