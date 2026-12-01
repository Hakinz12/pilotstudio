import type { ParamType } from "@pilotstudio/gno-client";

/** What the assistant is allowed to wire a Blueprint to: the real functions of a realm. */
export interface CatalogFunction {
  name: string;
  kind: "query" | "action";
  params: { name: string; type: ParamType }[];
  /** For queries: how the result is read. */
  resultKind?: "render" | "string" | "json";
  /** For actions: the call attaches GNOT. */
  sendsFunds?: boolean;
  description: string;
}

export interface Catalog {
  realmPath: string;
  title: string;
  description: string;
  functions: CatalogFunction[];
}

export type CatalogTemplate = "crowdfund" | "counter";

export function crowdfundCatalog(realmPath: string): Catalog {
  return {
    realmPath,
    title: "Crowdfund",
    description:
      "All-or-nothing crowdfunding in GNOT. Campaign JSON fields: id, owner, title, description, goal and raised (both in ugnot, 1 GNOT = 1,000,000 ugnot), contributors, deadline (unix seconds), secondsRemaining, status (active | succeeded | failed | withdrawn).",
    functions: [
      { name: "ListJSON", kind: "query", params: [], resultKind: "json", description: "The newest 20 campaigns as a JSON array." },
      { name: "CampaignJSON", kind: "query", params: [{ name: "id", type: "int" }], resultKind: "json", description: "One campaign as a JSON object." },
      { name: "CampaignCount", kind: "query", params: [], resultKind: "string", description: "How many campaigns exist." },
      { name: "Render", kind: "query", params: [{ name: "path", type: "string" }], resultKind: "render", description: "Markdown page: the campaign list for an empty path, one campaign for its id." },
      {
        name: "CreateCampaign",
        kind: "action",
        params: [
          { name: "title", type: "string" },
          { name: "description", type: "string" },
          { name: "goal", type: "int64" },
          { name: "durationSecs", type: "int64" },
        ],
        description: "Opens a campaign owned by the caller. goal is in ugnot; durationSecs is between 60 and 7,776,000.",
      },
      { name: "Contribute", kind: "action", params: [{ name: "id", type: "int" }], sendsFunds: true, description: "Contributes the attached GNOT to campaign id while it is active." },
      { name: "Withdraw", kind: "action", params: [{ name: "id", type: "int" }], description: "Owner only, after the deadline, if the goal was met." },
      { name: "Refund", kind: "action", params: [{ name: "id", type: "int" }], description: "Contributor only, after the deadline, if the goal was missed." },
    ],
  };
}

export function counterCatalog(realmPath: string): Catalog {
  return {
    realmPath,
    title: "Counter",
    description: "The official Gno counter example.",
    functions: [
      { name: "Render", kind: "query", params: [{ name: "path", type: "string" }], resultKind: "render", description: "Shows the current count." },
      { name: "Increment", kind: "action", params: [], description: "Adds one to the counter." },
    ],
  };
}

export function catalogForTemplate(template: CatalogTemplate, realmPath: string): Catalog {
  return template === "crowdfund" ? crowdfundCatalog(realmPath) : counterCatalog(realmPath);
}
