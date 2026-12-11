import { expect, test } from "vitest";
import { DEFAULT_LAYOUT, LIMITS, clamp, sanitize } from "./layout";

test("saved sizes are clamped into range", () => {
  expect(sanitize({ chat: 1, app: 9999 })).toMatchObject({ chat: LIMITS.chat[0], app: LIMITS.app[1] });
});

test("garbage falls back to the defaults", () => {
  expect(sanitize(undefined)).toEqual(DEFAULT_LAYOUT);
  expect(sanitize("nope")).toEqual(DEFAULT_LAYOUT);
  expect(sanitize({ chat: NaN, app: Infinity, chatOpen: "yes", appOpen: 1 })).toEqual(DEFAULT_LAYOUT);
});

test("collapsed panels are remembered", () => {
  expect(sanitize({ chatOpen: false, appOpen: false })).toMatchObject({ chatOpen: false, appOpen: false });
});

test("clamp keeps values inside the limits", () => {
  expect(clamp(10, [20, 30])).toBe(20);
  expect(clamp(40, [20, 30])).toBe(30);
  expect(clamp(25, [20, 30])).toBe(25);
});
