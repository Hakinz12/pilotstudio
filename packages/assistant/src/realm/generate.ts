import type { LlmAdapter, Message, Part, ToolDeclaration } from "../types.js";
import { checkRealm, hasErrors, type Finding } from "./check.js";
import { REALM_SYSTEM_PROMPT, REALM_TOOL_NAME } from "./prompt.js";

export interface RealmDraft {
  name: string;
  summary: string;
  code: string;
  test: string;
}

export interface RealmTurnResult {
  text: string;
  draft?: RealmDraft;
  findings: Finding[];
  history: Message[];
}

export const REALM_TOOL: ToolDeclaration = {
  name: REALM_TOOL_NAME,
  description: "Submit the realm: its name, a short plain-language summary, the realm source file and its test file. The code is checked and shown to the developer; nothing is deployed.",
  parameters: {
    type: "object",
    properties: {
      name: { type: "string", description: "Realm name: lowercase letters, digits, underscores. It is also the package name." },
      summary: { type: "string", description: "Two or three plain sentences: what the realm does and who can do what." },
      code: { type: "string", description: "The complete realm source file (name.gno), starting with the package line." },
      test: { type: "string", description: "The complete test file (name_test.gno), same package." },
    },
    required: ["name", "summary", "code", "test"],
  },
};

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");

/**
 * One request to write or change a realm. A draft with errors is returned to the model so it can fix it;
 * a draft that passes (warnings allowed) ends the turn. Nothing is ever deployed here.
 */
export async function runRealmTurn(input: { message: string; previous?: RealmDraft; history: Message[]; llm: LlmAdapter; maxRounds?: number }): Promise<RealmTurnResult> {
  const maxRounds = input.maxRounds ?? 3;
  const existing = input.previous
    ? `\n\n<existing>\nname: ${input.previous.name}\n\n${input.previous.code}\n\n--- tests ---\n${input.previous.test}\n</existing>`
    : "";
  const last = input.history[input.history.length - 1];
  const userParts: Part[] = [{ type: "text", text: input.message + existing }];
  let messages: Message[] = last?.role === "user" ? [...input.history.slice(0, -1), { role: "user", parts: [...last.parts, ...userParts] }] : [...input.history, { role: "user", parts: userParts }];
  let lastFindings: Finding[] = [];

  for (let round = 1; round <= maxRounds; round++) {
    const response = await input.llm.generate({ system: REALM_SYSTEM_PROMPT, messages, tools: [REALM_TOOL] });
    messages = [...messages, { role: "model", parts: response.parts }];
    const said = response.parts.filter((p): p is Extract<Part, { type: "text" }> => p.type === "text").map((p) => p.text).join("\n").trim();
    const call = response.parts.find((p): p is Extract<Part, { type: "tool_call" }> => p.type === "tool_call" && p.name === REALM_TOOL_NAME);
    if (!call) return { text: said || "I don't have anything to add.", findings: [], history: messages };

    const draft: RealmDraft = { name: str(call.args["name"], 40), summary: str(call.args["summary"], 800), code: str(call.args["code"], 30_000), test: str(call.args["test"], 30_000) };
    const findings = checkRealm(draft);
    lastFindings = findings;
    const errors = findings.filter((f) => f.severity === "error").map((f) => f.message);
    messages = [
      ...messages,
      {
        role: "user",
        parts: [{ type: "tool_result", id: call.id, name: call.name, result: hasErrors(findings) ? { ok: false, errors } : { ok: true, status: "Shown to the developer. Nothing is deployed.", warnings: findings.map((f) => f.message) } }],
      },
    ];
    if (!hasErrors(findings)) return { text: said || draft.summary, draft, findings, history: messages };
  }
  return {
    text: `I couldn't write a realm that passes the checks${lastFindings[0] ? `: ${lastFindings.find((f) => f.severity === "error")?.message ?? lastFindings[0].message}` : ""}. Try describing it more simply.`,
    findings: lastFindings,
    history: messages,
  };
}
