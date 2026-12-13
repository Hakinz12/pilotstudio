/** The crowdfund realm deployed to the Onyx testnet by the project owner. */
export const DEFAULT_REALM_PATH = "gno.land/r/g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw/crowdfund";

/** Same-origin proxy to the Onyx RPC (see vite.config.ts and vercel.json). */
export const RPC_URL = import.meta.env["VITE_RPC_URL"] ?? "/rpc";

export const EXPLORER_BASE = "https://onyx.testnets.gno.land";

/** Gas for a realm call from the browser. Generous on purpose; refine after watching real GAS USED. */
export const CALL_GAS_WANTED = 10_000_000;
export const CALL_GAS_FEE_UGNOT = 10_000;

/** The account the realm templates are deployed under (see templates/realms/deploy.sh). */
export const TEMPLATE_REALM_OWNER = "g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw";
export const templateRealmPath = (name: string): string => `gno.land/r/${TEMPLATE_REALM_OWNER}/${name}`;
export const GUESTBOOK_REALM_PATH = templateRealmPath("guestbook");
/** The on-chain gallery the Studio publishes apps to and browses (templates/realms/appstore). */
export const APPSTORE_REALM_PATH = templateRealmPath("appstore");

/** The chain the studio's apps talk to, and how Adena should reach it. */
export const ONYX_CHAIN_ID = "onyx-1";
export const ONYX_CHAIN_NAME = "Gno Onyx Testnet";
export const ONYX_RPC_PUBLIC = "https://rpc.onyx.testnets.gno.land:443";

/** Which functions of the project's own template realms take payment. Only these get a "Send GNOT" box. */
export const TEMPLATE_PAYABLE: Readonly<Record<string, readonly string[]>> = {
  crowdfund: ["Contribute"],
  tipjar: ["Tip"],
  bounty: ["Post"],
  auction: ["Bid"],
  escrow: ["Buy"],
  dao: ["Fund"],
  guestbook: [],
  poll: [],
  rsvp: [],
  site: [],
  appstore: [],
};

/** The payable functions of one of the project's own realms, or undefined for any other realm. */
export function payableFor(realmPath: string): readonly string[] | undefined {
  const prefix = `gno.land/r/${TEMPLATE_REALM_OWNER}/`;
  return realmPath.startsWith(prefix) ? TEMPLATE_PAYABLE[realmPath.slice(prefix.length)] : undefined;
}
