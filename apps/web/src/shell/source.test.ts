import { expect, test } from "vitest";
import { findFunction, withDocComment } from "./source";

const src = `package x

// Sign adds a message.
// It panics on bad input.
func Sign(cur realm, msg string) {
	if msg == "" {
		panic("empty")
	}
}

func Count() int { return 1 }

func (b *Box) Open(n int) {
	_ = n
}
`;

test("finds a function's lines, with the comment above it", () => {
  const r = findFunction(src, "Sign")!;
  expect(r).toEqual({ start: 5, end: 9 });
  expect(withDocComment(src, r)).toEqual({ start: 3, end: 9 });
});

test("handles one-line functions and methods", () => {
  expect(findFunction(src, "Count")).toEqual({ start: 11, end: 11 });
  expect(findFunction(src, "Open")).toEqual({ start: 13, end: 15 });
});

test("a missing function gives nothing, and names with regex characters are safe", () => {
  expect(findFunction(src, "Nope")).toBeUndefined();
  expect(findFunction(src, "S.*")).toBeUndefined();
});
