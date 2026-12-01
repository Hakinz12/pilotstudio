import { createCrowdfundBlueprint, sequentialIds, type Blueprint } from "@pilotstudio/blueprint";
import { crowdfundCatalog } from "../src/index.js";
import type { LlmAdapter, LlmRequest, LlmResponse, Part } from "../src/index.js";

export const REALM = "gno.land/r/demo/crowdfund";

export function blueprint(): Blueprint {
  return createCrowdfundBlueprint({ ids: sequentialIds(), realmPath: REALM });
}

export const catalogs = [crowdfundCatalog(REALM)];

/** A fake model that replays scripted responses and records every request it receives. */
export function scripted(...responses: (Part[] | Error)[]): LlmAdapter & { requests: LlmRequest[] } {
  const requests: LlmRequest[] = [];
  let i = 0;
  return {
    requests,
    async generate(request: LlmRequest): Promise<LlmResponse> {
      requests.push(structuredClone(request));
      const next = responses[Math.min(i++, responses.length - 1)];
      if (next instanceof Error) throw next;
      return { parts: next ?? [] };
    },
  };
}

export const say = (text: string): Part[] => [{ type: "text", text }];
export const call = (args: unknown, id = "c1"): Part[] => [{ type: "tool_call", id, name: "propose_blueprint_changes", args: args as Record<string, unknown> }];

/** A small valid proposal: add an About page with a text component. */
export const aboutProposal = {
  summary: "Add an About page.",
  operations: [
    { op: "createNode", ref: "$about", type: "page", name: "About", propsJson: '{"route":"/about","title":"About"}' },
  ],
};
