import { nodesOfType, type Blueprint } from "@pilotstudio/blueprint";
import type { Proposal } from "@pilotstudio/assistant";

/** A scripted walkthrough for first-time visitors. It never calls an AI: each step is a fixed proposal built from the current app. */
export interface DemoStep {
  prompt: string;
  reply: string;
  proposal: Proposal;
}

export const DEMO_KINDS = ["about", "look", "button"] as const;
export type DemoKind = (typeof DEMO_KINDS)[number];

export function demoStep(kind: DemoKind, bp: Blueprint): DemoStep | undefined {
  const app = nodesOfType(bp, "application")[0];
  if (!app) return undefined;

  if (kind === "about") {
    const menu = nodesOfType(bp, "navigation")[0];
    if (!menu) return undefined;
    return {
      prompt: "Add an About page with a link in the menu",
      reply: "Sure. I'll add an About page, put a short line of text on it, and link it from the main menu.",
      proposal: {
        summary: "Add an About page",
        changes: ["Add page About (/about)", "Add a text block to it", "Link it from the menu"],
        warnings: [],
        patch: {
          ops: [
            { op: "createNode", ref: "$about", type: "page", name: "About", props: { route: "/about", title: "About" } },
            { op: "createNode", ref: "$aboutText", type: "component", name: "About text", props: { kind: "text", label: "Built with PilotStudio and running live on the Gno.land Onyx testnet." } },
            { op: "createEdge", type: "renders", source: "$about", target: "$aboutText" },
            { op: "createEdge", type: "navigatesTo", source: menu.id, target: "$about", props: { order: 2 } },
          ],
        },
      },
    };
  }

  if (kind === "look") {
    return {
      prompt: "Give the app a pink brand with a rocket logo",
      reply: "Done. I'll set a pink accent colour, a rocket logo and a tagline for the finished app.",
      proposal: {
        summary: "Pink brand look",
        changes: ["Accent colour #f472b6", "Logo 🚀", "Tagline: Back ideas you believe in"],
        warnings: [],
        patch: { ops: [{ op: "updateNode", id: app.id, props: { accent: "#f472b6", logo: "🚀", tagline: "Back ideas you believe in" } }] },
      },
    };
  }

  const form = nodesOfType(bp, "form").find((f) => f.name === "Contribute");
  if (!form) return undefined;
  return {
    prompt: "Make the Contribute button say \"Back this campaign\"",
    reply: "Easy. I'll change the label on the Contribute form's submit button.",
    proposal: {
      summary: "Rename the Contribute button",
      changes: ["Contribute form button label: Back this campaign"],
      warnings: [],
      patch: { ops: [{ op: "updateNode", id: form.id, props: { submitLabel: "Back this campaign" } }] },
    },
  };
}
