import { applyBlueprintPatch, createBlueprint, createCrowdfundBlueprint, getApplication, type Blueprint } from "@pilotstudio/blueprint";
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
  realmTemplate("guestbook", "Guestbook", "Anyone signs with a name and a message. No funds involved."),
  realmTemplate("poll", "Poll", "Ask a question with 2-6 options. One vote per account; the creator can close it."),
  realmTemplate("tipjar", "Tip jar", "Open a jar, collect GNOT tips with a message, withdraw whenever you like."),
  realmTemplate("rsvp", "Event RSVP", "Create an event with limited places. People sign up and can give their place back."),
];
