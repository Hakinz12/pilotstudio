import { expect, test as base, type Page } from "@playwright/test";

const OWNER = "g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw";

export const CAMPAIGNS = [
  { id: 2, owner: OWNER, title: "Open-source realm audit", description: "Review of popular realms.", goal: 800000000, raised: 800000000, contributors: 31, deadline: 1800000000, secondsRemaining: 259200, status: "funded" },
  { id: 1, owner: OWNER, title: "Tavern meetup", description: "Pizza for the meetup.", goal: 100000000, raised: 45000000, contributors: 6, deadline: 1800000000, secondsRemaining: 864000, status: "active" },
];

const CROWDFUND_SOURCE = `package crowdfund

// Contribute adds the attached GNOT to a campaign.
func Contribute(cur realm, id int) {
	if id < 1 {
		panic("unknown campaign")
	}
}

func CampaignCount() int { return 2 }
`;

const SOMEONE = "g1dmt3sa5ucvecxuhf3j6ne5r0e3z4x7h6c03xc0";
const app = (id: number, name: string, owner: string, extra: Record<string, unknown> = {}) => ({ id, owner, name, description: `${name} for the tavern`, realmPath: "gno.land/r/g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw/tipjar", forkOf: 0, forks: 0, likes: 0, version: 1, size: 4200, updated: 1, ...extra });

/** What the Onyx node answers to a JSON read: one string value holding the JSON text. */
const readReply = (payload: unknown) => JSON.stringify([{ T: { "@type": "/gno.PrimitiveType", value: "16" }, V: { "@type": "/gno.StringValue", value: JSON.stringify(payload) } }]);

export interface Fakes {
  /** Calls the page made to the fake wallet. */
  wallet: { network: string; calls: unknown[] };
  /** How many times the AI endpoint was called. */
  ai: { calls: number };
  /** The apps the fake app gallery holds, and the text its AppJSON hands out (a tests sets it to a real app). */
  gallery: { apps: Record<string, unknown>[]; blueprint: string; /** Answers every gallery query like a node that cannot find the realm. */ missing: boolean };
}

export const test = base.extend<{ fakes: Fakes }>({
  fakes: [async ({ context }, use) => {
    const fakes: Fakes = {
      wallet: { network: "onyx-1", calls: [] },
      ai: { calls: 0 },
      gallery: { apps: [app(2, "Tavern tips", SOMEONE, { likes: 3, forkOf: 1 }), app(1, "Crowdfund", OWNER, { forks: 1 })], blueprint: "{}", missing: false },
    };
    await context.route("**/rpc", async (route) => {
      const body = JSON.parse(route.request().postData() ?? "{}") as { id?: number; params?: { path?: string; data?: string } };
      // The query names the function being read, e.g. "...crowdfund.CampaignJSON(1)".
      const query = Buffer.from(body.params?.data ?? "", "base64").toString();
      if (body.params?.path === "vm/qfile") {
        const text = query.endsWith(".gno") ? CROWDFUND_SOURCE : "crowdfund.gno\ncrowdfund_test.gno\n";
        const reply = Buffer.from(text).toString("base64");
        await route.fulfill({ json: { jsonrpc: "2.0", id: body.id, result: { response: { ResponseBase: { Data: reply } } } } });
        return;
      }
      if (fakes.gallery.missing && /appstore\./.test(query)) {
        const log = `--= Error =--\nData: vm.InvalidPkgPathError{abciError:vm.abciError{}}\nMsg Traces:\n    0  /gnoroot/errors.go:89 - package not found: ${query.split(".")[0]}\nStack Trace:\n--= /Error =--`;
        await route.fulfill({ json: { jsonrpc: "2.0", id: body.id, result: { response: { ResponseBase: { Error: { "@type": "/std.Error" }, Data: null, Log: log } } } } });
        return;
      }
      const reply = async (payload: unknown) => {
        const data = Buffer.from(readReply(payload)).toString("base64");
        await route.fulfill({ json: { jsonrpc: "2.0", id: body.id, result: { response: { ResponseBase: { Data: data } } } } });
      };
      if (/\.AppCount\(\)/.test(query)) {
        const count = JSON.stringify([{ T: { "@type": "/gno.PrimitiveType", value: "32" }, V: { "@type": "/gno.StringValue", value: String(fakes.gallery.apps.length) } }]);
        await route.fulfill({ json: { jsonrpc: "2.0", id: body.id, result: { response: { ResponseBase: { Data: Buffer.from(count).toString("base64") } } } } });
        return;
      }
      const list = /\.ListJSON\((\d+),\s*(\d+)\)/.exec(query);
      if (list) return reply(fakes.gallery.apps.slice(Number(list[1]), Number(list[1]) + Number(list[2])));
      const mine = /\.OwnerJSON\("([^"]*)"\)/.exec(query);
      if (mine) return reply(fakes.gallery.apps.filter((a) => a["owner"] === mine[1]));
      const full = /\.AppJSON\((\d+)\)/.exec(query);
      if (full) {
        const found = fakes.gallery.apps.find((a) => a["id"] === Number(full[1]));
        return reply(found ? { ...found, blueprint: fakes.gallery.blueprint } : null);
      }
      const one = /CampaignJSON\((\d+)\)/.exec(query);
      const payload = one ? CAMPAIGNS.find((c) => c.id === Number(one[1])) ?? null : CAMPAIGNS;
      const data = Buffer.from(readReply(payload)).toString("base64");
      await route.fulfill({ json: { jsonrpc: "2.0", id: body.id, result: { response: { ResponseBase: { Data: data } } } } });
    });
    await context.route("**/api/assistant", async (route) => {
      fakes.ai.calls++;
      await route.fulfill({ status: 503, json: { ok: false, error: { message: "The assistant isn't set up in tests." } } });
    });
    await context.addInitScript((owner) => {
      try { localStorage.setItem("pilotstudio.welcomed", "1"); } catch { /* storage unavailable */ }
      const state = { network: "onyx-1", calls: [] as unknown[] };
      (window as unknown as { __wallet: typeof state }).__wallet = state;
      (window as unknown as { adena: unknown }).adena = {
        AddEstablish: async () => ({ status: "success" }),
        GetAccount: async () => ({ status: "success", data: { address: owner } }),
        GetNetwork: async () => ({ status: "success", data: { chainId: state.network } }),
        AddNetwork: async () => ({ status: "success" }),
        SwitchNetwork: async (id: string) => ((state.network = id), { status: "success" }),
        DoContract: async (tx: unknown) => (state.calls.push(tx), { status: "success", data: { hash: "ABC123DEF456GHI789" } }),
      };
    }, OWNER);
    await use(fakes);
  }, { auto: true }],
});

export { expect };
export const waitForStudio = async (page: Page) => page.waitForSelector("header");
