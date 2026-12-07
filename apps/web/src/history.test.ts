import { describe, expect, it } from "vitest";
import { BURST_MS, MAX_STEPS, emptyHistory, record, redo, undo } from "./history";

describe("history", () => {
  it("undoes and redoes in order", () => {
    let h = record(emptyHistory<number>(), 1, 1000);
    h = record(h, 2, 1000 + BURST_MS + 1);
    const u1 = undo(h, 3)!;
    expect(u1.value).toBe(2);
    const u2 = undo(u1.history, 2)!;
    expect(u2.value).toBe(1);
    expect(undo(u2.history, 1)).toBeUndefined();
    const r1 = redo(u2.history, 1)!;
    expect(r1.value).toBe(2);
    expect(redo(redo(r1.history, 2)!.history, 3)).toBeUndefined();
  });

  it("a new edit clears what could be redone", () => {
    const h = record(emptyHistory<number>(), 1, 0);
    const u = undo(h, 2)!;
    expect(record(u.history, 1, 5000).future).toEqual([]);
  });

  it("counts a burst of edits as one step", () => {
    let h = record(emptyHistory<number>(), 1, 1000);
    h = record(h, 2, 1100);
    h = record(h, 3, 1200);
    expect(h.past).toEqual([1]);
  });

  it("keeps only the newest steps", () => {
    let h = emptyHistory<number>();
    for (let i = 0; i < MAX_STEPS + 20; i++) h = record(h, i, i * 10_000);
    expect(h.past.length).toBe(MAX_STEPS);
    expect(h.past[h.past.length - 1]).toBe(MAX_STEPS + 19);
  });
});
