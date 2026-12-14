import { applyBlueprintPatch, createBlueprint, createCrowdfundBlueprint, getApplication, nodesOfType, type Blueprint } from "@pilotstudio/blueprint";
import { DEFAULT_REALM_PATH, templateRealmPath } from "./config";

export interface Template {
  id: string;
  title: string;
  blurb: string;
  /** Shown as a small note, for templates that need something deployed first. */
  note?: string;
  /** Either a ready blueprint, or a realm to read from the chain. */
  make: { blueprint(): Blueprint } | { importRealm: string };
}

/** One home page and nothing else: the smallest app that runs. */
export function blankBlueprint(name = "My app"): Blueprint {
  const base = createBlueprint({ name });
  const app = getApplication(base);
  const result = applyBlueprintPatch(base, {
    ops: [
      { op: "createNode", ref: "$home", type: "page", name: "Home", props: { route: "/", title: "Home" } },
      { op: "updateNode", id: app.id, props: { homePageId: "$home" } },
    ],
  }, { requireValid: true });
  if (!result.ok) throw result.error;
  return result.blueprint;
}

/**
 * The crowdfunding app with a finished look: a dark colour scheme, a serif font, rounded corners and a wide page,
 * a banner with a call to action on the home page, and a short note about how refunds work.
 */
export function designedCrowdfundBlueprint(): Blueprint {
  const base = createCrowdfundBlueprint({ realmPath: DEFAULT_REALM_PATH, name: "Fundlight" });
  const app = getApplication(base);
  const home = nodesOfType(base, "page").find((p) => p.props.route === "/");
  const create = nodesOfType(base, "page").find((p) => p.props.route === "/create");
  if (!home || !create) throw new Error("The crowdfunding example changed shape.");
  const result = applyBlueprintPatch(base, {
    ops: [
      { op: "updateNode", id: app.id, props: { theme: "midnight", font: "serif", radius: "round", width: "wide", accent: "#fbbf24", logo: "✦", tagline: "Back what you believe in" } },
      {
        op: "createNode", ref: "$banner", type: "component", name: "Banner",
        props: { kind: "hero", label: "Fund ideas that matter", body: "Every campaign is all-or-nothing, held by a Gno realm. Reach the goal and the creator is paid. Miss it and every GNOT goes back.", cta: "Start a campaign" },
        position: { x: 640, y: -160 },
      },
      { op: "createEdge", type: "renders", source: home.id, target: "$banner", props: { order: 0 } },
      { op: "createEdge", type: "navigatesTo", source: "$banner", target: create.id, props: {} },
      {
        op: "createNode", ref: "$notice", type: "component", name: "Notice",
        props: { kind: "callout", label: "Safe by design", body: "Nobody holds your money. The realm does, and only the rules in its code can move it.", tone: "success" },
        position: { x: 640, y: 160 },
      },
      { op: "createEdge", type: "renders", source: home.id, target: "$notice", props: { order: 1 } },
    ],
  }, { requireValid: true });
  if (!result.ok) throw result.error;
  return result.blueprint;
}

/** A template whose app is built by reading its realm from the chain, so it always matches what is deployed. */
const realmTemplate = (name: string, title: string, blurb: string): Template => ({
  id: name,
  title,
  blurb,
  note: `Reads the ${name} realm from the chain. Deploy it first with templates/realms/deploy.sh.`,
  make: { importRealm: templateRealmPath(name) },
});

export const TEMPLATES: Template[] = [
  { id: "blank", title: "Blank app", blurb: "One home page. Build the rest with the AI chat, the graph or the code view.", make: { blueprint: () => blankBlueprint() } },
  { id: "crowdfund", title: "Crowdfunding", blurb: "All-or-nothing campaigns in GNOT: create, contribute, withdraw, refund. Live on Onyx.", make: { blueprint: () => createCrowdfundBlueprint({ realmPath: DEFAULT_REALM_PATH, name: "Crowdfund" }) } },
  { id: "crowdfund-designed", title: "Crowdfunding, designed", blurb: "The same live crowdfunding app with a finished look: colour scheme, serif type, a banner and a note. A starting point for design.", make: { blueprint: () => designedCrowdfundBlueprint() } },
  realmTemplate("guestbook", "Guestbook", "Anyone signs with a name and a message. No funds involved."),
  realmTemplate("poll", "Poll", "Ask a question with 2-6 options. One vote per account; the creator can close it."),
  realmTemplate("tipjar", "Tip jar", "Open a jar, collect GNOT tips with a message, withdraw whenever you like."),
  realmTemplate("rsvp", "Event RSVP", "Create an event with limited places. People sign up and can give their place back."),
  realmTemplate("bounty", "Bounty board", "Post a task and lock a GNOT reward. People submit work; you pick the winner or take the reward back."),
  realmTemplate("auction", "Auction", "Sell something to the highest bidder. Outbid bidders are refunded, late bids extend the clock."),
  realmTemplate("escrow", "Escrow marketplace", "Buyer's GNOT is held until delivery is confirmed. Timeouts protect both sides. No arbiter."),
  realmTemplate("site", "Website", "A small site that lives on chain: you write the pages, anyone reads them. Only the owner can edit."),
  realmTemplate("appstore", "App gallery", "The on-chain gallery PilotStudio publishes to: publish an app, fork one, like one. Browse it in the Studio too."),
  realmTemplate("dao", "DAO treasury", "Fund a shared treasury, propose grants, vote by weight, and pay out what passes."),
];
