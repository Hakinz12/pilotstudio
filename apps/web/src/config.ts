/** The crowdfund realm deployed to the Onyx testnet by the project owner. */
export const DEFAULT_REALM_PATH = "gno.land/r/g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw/crowdfund";

/** Same-origin proxy to the Onyx RPC (see vite.config.ts and vercel.json). */
export const RPC_URL = import.meta.env["VITE_RPC_URL"] ?? "/rpc";

export const EXPLORER_BASE = "https://onyx.testnets.gno.land";

/** Gas for a realm call from the browser. Generous on purpose; refine after watching real GAS USED. */
export const CALL_GAS_WANTED = 10_000_000;
export const CALL_GAS_FEE_UGNOT = 10_000;

/** Where the guestbook template looks for its realm. Deploy templates/realms/guestbook under your own address. */
export const GUESTBOOK_REALM_PATH = "gno.land/r/g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw/guestbook";
