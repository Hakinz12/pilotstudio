import {
  applyBlueprintPatch,
  issueKey,
  summarizeDiff,
  validateBlueprint,
  type Blueprint,
  type BlueprintPatch,
} from "@pilotstudio/blueprint";
import type { Catalog } from "./catalog.js";
import { buildSystemPrompt } from "./prompt.js";
import { PROPOSE_TOOL, PROPOSE_TOOL_NAME, patchFromToolArgs } from "./tools.js";
import type { LlmAdapter, Message, Part } from "./types.js";

export interface Proposal {
  summary: string;
  /** Validated, ready to hand to applyBlueprintPatch once the developer approves. */
  patch: BlueprintPatch;
  /** Plain-language list of what will change. */
  changes: string[];
  /** Problems the change would introduce that are not errors (for example an unreachable page). */
  warnings: string[];
}

export interface TurnInput {
  blueprint: Blueprint;
  history: Message[];
  userMessage: string;
  catalogs: readonly Catalog[];
  llm: LlmAdapter;
  /** How many times the model may try before giving up. Failed attempts are fed back so it can fix them. */
  maxRounds?: number;
  maxHistory?: number;
}

export interface TurnResult {
  text: string;
  proposal?: Proposal;
  history: Message[];
  rounds: number;
}

const MAX_LINES = 100;

/**
 * One conversational turn. The model may propose changes; each proposal is validated against the real
 * blueprint here, and an invalid one is returned to the model as an error so it can correct itself. A valid
 * proposal ends the turn and is shown to the developer. Nothing is ever applied here.
 */
export async function runAssistantTurn(input: TurnInput): Promise<TurnResult> {
  const maxRounds = input.maxRounds ?? 4;
  const system = buildSystemPrompt({ blueprint: input.blueprint, catalogs: input.catalogs });
  let messages = trimHistory(appendUser(input.history, input.userMessage), input.maxHistory ?? 24);
  let lastErrors: string[] = [];

  for (let round = 1; round <= maxRounds; round++) {
    const response = await input.llm.generate({ system, messages, tools: [PROPOSE_TOOL] });
    messages = [...messages, { role: "model", parts: response.parts }];

    const calls = response.parts.filter((p): p is Extract<Part, { type: "tool_call" }> => p.type === "tool_call");
    const said = response.parts
      .filter((p): p is Extract<Part, { type: "text" }> => p.type === "text")
      .map((p) => p.text)
      .join("\n")
      .trim();
    if (calls.length === 0) return { text: said || "I don't have anything to add.", history: messages, rounds: round };

    let proposal: Proposal | undefined;
    const results: Part[] = [];
    for (const call of calls) {
      if (call.name !== PROPOSE_TOOL_NAME) {
        results.push({ type: "tool_result", id: call.id, name: call.name, result: { ok: false, error: `There is no tool named "${call.name.slice(0, 40)}".` } });
      } else if (proposal) {
        results.push({ type: "tool_result", id: call.id, name: call.name, result: { ok: false, error: "Only one proposal can be made per turn. Combine the changes into one call." } });
      } else {
        const checked = evaluate(input.blueprint, call.args);
        if (checked.ok) {
          proposal = checked.proposal;
          results.push({
            type: "tool_result",
            id: call.id,
            name: call.name,
            result: { ok: true, status: "Shown to the developer for approval. Nothing has been applied yet.", changes: checked.proposal.changes },
          });
        } else {
          lastErrors = checked.errors;
          results.push({ type: "tool_result", id: call.id, name: call.name, result: { ok: false, errors: checked.errors } });
        }
      }
    }
    messages = [...messages, { role: "user", parts: results }];

    if (proposal) return { text: said || proposal.summary, proposal, history: messages, rounds: round };
  }

  return {
    text: `I couldn't put together a change that passes the checks${lastErrors[0] ? `: ${lastErrors[0]}` : ""}. Try describing it a little differently, or make the change on the canvas.`,
    history: messages,
    rounds: maxRounds,
  };
}

type Evaluation = { ok: true; proposal: Proposal } | { ok: false; errors: string[] };

function evaluate(bp: Blueprint, args: unknown): Evaluation {
  const parsed = patchFromToolArgs(args);
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  const result = applyBlueprintPatch(bp, parsed.patch);
  if (!result.ok) return { ok: false, errors: [result.error.message] };

  const known = new Set(validateBlueprint(bp).warnings.map(issueKey));
  return {
    ok: true,
    proposal: {
      summary: parsed.summary,
      patch: parsed.patch,
      changes: summarizeDiff(result.diff, result.blueprint, bp).slice(0, MAX_LINES),
      warnings: result.validation.warnings.filter((w) => !known.has(issueKey(w))).map((w) => w.message).slice(0, 10),
    },
  };
}

/** Adds the developer's message. If the history ends with a tool result, the text joins that same turn. */
export function appendUser(history: readonly Message[], text: string): Message[] {
  const last = history[history.length - 1];
  if (last?.role === "user") {
    return [...history.slice(0, -1), { role: "user", parts: [...last.parts, { type: "text", text }] }];
  }
  return [...history, { role: "user", parts: [{ type: "text", text }] }];
}

/**
 * Keeps at most `max` messages, cutting only at the start of a developer message so a tool call is never
 * separated from its result.
 */
export function trimHistory(messages: readonly Message[], max: number): Message[] {
  if (messages.length <= max) return [...messages];
  const startsTurn = (m: Message | undefined) => m?.role === "user" && m.parts[0]?.type === "text";
  for (let i = messages.length - max; i < messages.length; i++) {
    if (startsTurn(messages[i])) return messages.slice(i);
  }
  for (let i = messages.length - 1; i >= 0; i--) {
    if (startsTurn(messages[i])) return messages.slice(i);
  }
  return [...messages];
}
