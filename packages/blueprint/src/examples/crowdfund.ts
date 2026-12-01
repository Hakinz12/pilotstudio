import { getApplication } from "../graph.js";
import { randomId, type IdGenerator } from "../ids.js";
import { createBlueprint } from "../ops.js";
import { applyBlueprintPatch, type PatchOp } from "../patch.js";
import type { Blueprint, EdgeType, NodeType } from "../schema.js";

export interface CrowdfundOptions {
  /** Where the crowdfund realm lives. Defaults to a placeholder; set it to the deployed path. */
  realmPath?: string;
  name?: string;
  ids?: IdGenerator;
}

/**
 * The flagship example: a crowdfunding app over the `crowdfund` realm template. It is built with a
 * single patch (the same path the AI assistant uses) and validates with no errors and no warnings.
 */
export function createCrowdfundBlueprint(options: CrowdfundOptions = {}): Blueprint {
  const realmPath = options.realmPath ?? "gno.land/r/demo/crowdfund";
  const ids = options.ids ?? randomId;
  const base = createBlueprint({ name: options.name ?? "Crowdfund", ids });
  const appId = getApplication(base).id;

  const node = (ref: string, type: NodeType, name: string, props: Record<string, unknown>, x: number, y: number): PatchOp => ({
    op: "createNode",
    ref,
    type,
    name,
    props,
    position: { x, y },
  });
  const edge = (type: EdgeType, source: string, target: string, order?: number): PatchOp => ({
    op: "createEdge",
    type,
    source,
    target,
    ...(order === undefined ? {} : { props: { order } }),
  });

  const idParam = [{ name: "id", type: "int" as const }];

  const ops: PatchOp[] = [
    { op: "moveNode", id: appId, position: { x: 0, y: 240 } },

    // Global elements
    node("$wallet", "wallet", "Adena wallet", { provider: "adena" }, 0, 480),
    node("$nav", "navigation", "Main menu", { label: "Menu" }, 0, 0),

    // Pages
    node("$home", "page", "Campaigns", { route: "/", title: "Campaigns" }, 320, 0),
    node("$create", "page", "Create campaign", { route: "/create", title: "Create a campaign" }, 320, 300),
    node("$detail", "page", "Campaign", { route: "/campaign/:id", title: "Campaign" }, 320, 600),

    // Home: list of campaigns
    node("$list", "component", "Campaign list", { kind: "list", label: "Campaigns" }, 640, 0),
    node(
      "$qList",
      "realmQuery",
      "List campaigns",
      { realmPath, functionName: "ListJSON", params: [], resultKind: "json" },
      960,
      0,
    ),

    // Create: form behind a wallet guard
    node("$guardCreate", "walletGuard", "Connect to create", { message: "Connect your wallet to create a campaign." }, 640, 300),
    node(
      "$formCreate",
      "form",
      "New campaign",
      {
        submitLabel: "Create campaign",
        fields: [
          { name: "title", label: "Title", kind: "text", required: true },
          { name: "description", label: "Description", kind: "textarea", required: true },
          { name: "goal", label: "Goal (ugnot)", kind: "number", required: true },
          { name: "durationSecs", label: "Duration (seconds)", kind: "number", required: true },
        ],
      },
      960,
      300,
    ),
    node(
      "$actCreate",
      "realmAction",
      "Create campaign",
      {
        realmPath,
        functionName: "CreateCampaign",
        params: [
          { name: "title", type: "string" },
          { name: "description", type: "string" },
          { name: "goal", type: "int64" },
          { name: "durationSecs", type: "int64" },
        ],
      },
      1280,
      300,
    ),

    // Detail: progress, contribute, withdraw, refund
    node("$show", "dataDisplay", "Campaign details", { format: "progress", title: "Progress" }, 640, 560),
    node("$qOne", "realmQuery", "Get campaign", { realmPath, functionName: "CampaignJSON", params: idParam, resultKind: "json" }, 960, 560),
    node("$guardJoin", "walletGuard", "Connect to take part", { message: "Connect your wallet to contribute, withdraw or refund." }, 640, 760),
    node(
      "$formGive",
      "form",
      "Contribute",
      {
        submitLabel: "Contribute",
        fields: [
          { name: "id", label: "Campaign", kind: "hidden", required: true },
          { name: "amount", label: "Amount (GNOT)", kind: "gnot", required: true },
        ],
      },
      960,
      760,
    ),
    node("$actGive", "realmAction", "Contribute", { realmPath, functionName: "Contribute", params: idParam, sendFromField: "amount" }, 1280, 760),
    node("$btnWithdraw", "component", "Withdraw button", { kind: "button", label: "Withdraw funds" }, 960, 920),
    node("$actWithdraw", "realmAction", "Withdraw", { realmPath, functionName: "Withdraw", params: idParam }, 1280, 920),
    node("$btnRefund", "component", "Refund button", { kind: "button", label: "Claim refund" }, 960, 1080),
    node("$actRefund", "realmAction", "Refund", { realmPath, functionName: "Refund", params: idParam }, 1280, 1080),

    { op: "updateNode", id: appId, props: { homePageId: "$home" } },

    // Application-level
    edge("renders", appId, "$nav", 0),
    edge("renders", appId, "$wallet", 1),
    edge("navigatesTo", "$nav", "$home", 0),
    edge("navigatesTo", "$nav", "$create", 1),

    // Home
    edge("renders", "$home", "$list"),
    edge("readsFrom", "$list", "$qList"),
    edge("navigatesTo", "$list", "$detail"),

    // Create
    edge("renders", "$create", "$guardCreate"),
    edge("requiresWallet", "$guardCreate", "$wallet"),
    edge("renders", "$guardCreate", "$formCreate"),
    edge("submitsTo", "$formCreate", "$actCreate"),
    edge("requiresWallet", "$actCreate", "$wallet"),
    edge("onSuccess", "$formCreate", "$home"),

    // Detail
    edge("renders", "$detail", "$show", 0),
    edge("readsFrom", "$show", "$qOne"),
    edge("renders", "$detail", "$guardJoin", 1),
    edge("requiresWallet", "$guardJoin", "$wallet"),
    edge("renders", "$guardJoin", "$formGive", 0),
    edge("renders", "$guardJoin", "$btnWithdraw", 1),
    edge("renders", "$guardJoin", "$btnRefund", 2),
    edge("submitsTo", "$formGive", "$actGive"),
    edge("requiresWallet", "$actGive", "$wallet"),
    edge("onSuccess", "$formGive", "$qOne"),
    edge("invokes", "$btnWithdraw", "$actWithdraw"),
    edge("requiresWallet", "$actWithdraw", "$wallet"),
    edge("onSuccess", "$actWithdraw", "$qOne"),
    edge("invokes", "$btnRefund", "$actRefund"),
    edge("requiresWallet", "$actRefund", "$wallet"),
    edge("onSuccess", "$actRefund", "$qOne"),
  ];

  const result = applyBlueprintPatch(base, { ops }, { ids, requireValid: true });
  if (!result.ok) throw result.error;
  return result.blueprint;
}
