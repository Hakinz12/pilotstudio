import { expect, test } from "vitest";
import { DEFAULT_LAYOUT, LIMITS, clamp, sanitize } from "./layout";

test("saved sizes are clamped into range", () => {
  expect(sanitize({ tree: 9999, chat: 1, split: 5 })).toEqual({ tree: LIMITS.tree[1], chat: LIMITS.chat[0], split: LIMITS.split[1] });
});

test("garbage falls back to the defaults", () => {
  expect(sanitize(undefined)).toEqual(DEFAULT_LAYOUT);
  expect(sanitize("nope")).toEqual(DEFAULT_LAYOUT);
  expect(sanitize({ tree: "wide", chat: NaN, split: Infinity })).toEqual(DEFAULT_LAYOUT);
});

test("clamp keeps values inside the limits", () => {
  expect(clamp(10, [20, 30])).toBe(20);
  expect(clamp(40, [20, 30])).toBe(30);
  expect(clamp(25, [20, 30])).toBe(25);
});
