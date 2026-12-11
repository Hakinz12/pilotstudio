import { beforeEach, expect, test } from "vitest";
import { explainFailure } from "./explain";
import { clearProblems, dismissProblem, reportProblem, resetProblems, useProblems } from "./store";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

const read = () => {
  let out: readonly unknown[] = [];
  const C = () => { out = useProblems(); return null; };
  renderToString(createElement(C));
  return out as ReturnType<typeof useProblems>;
};

beforeEach(resetProblems);

test("the unobserved-send error is explained and fixable by the AI", () => {
  const m = explainFailure("ERROR: /vm.UnobservedSendError: msg:0,success:false");
  expect(m.fixable).toBe(true);
  expect(m.meaning).toMatch(/Send GNOT/);
});

test("wallet, network and realm problems are not fixable by editing the app", () => {
  expect(explainFailure("insufficient coins").fixable).toBe(false);
  expect(explainFailure("Failed to fetch").fixable).toBe(false);
  expect(explainFailure("User rejected the request").fixable).toBe(false);
  expect(explainFailure("panic: only the owner can do this").fixable).toBe(false);
});

test("a call that does not match the realm is fixable", () => {
  expect(explainFailure("wrong number of arguments").fixable).toBe(true);
});

test("problems are recorded newest first, repeats are merged, and they can be dismissed or cleared", () => {
  reportProblem({ source: "Transaction", subject: "Sign", detail: "Failed to fetch" });
  reportProblem({ source: "Transaction", subject: "Sign", detail: "Failed to fetch" });
  reportProblem({ source: "Read", subject: "Campaigns", detail: "boom" });
  const log = read();
  expect(log.map((p) => p.subject)).toEqual(["Campaigns", "Sign"]);
  dismissProblem(log[0]!.id);
  expect(read()).toHaveLength(1);
  clearProblems();
  expect(read()).toHaveLength(0);
});

test("only the latest 50 are kept", () => {
  for (let i = 0; i < 60; i++) reportProblem({ source: "Read", subject: `r${i}`, detail: `d${i}` });
  expect(read()).toHaveLength(50);
  expect(read()[0]!.subject).toBe("r59");
});
