import { buildCallTx, coerceArg, formatGnot, type CallTx, type GnoArg, type GnoClient } from "@pilotstudio/gno-client";
import { parseBlueprint, serializeBlueprint, validateBlueprint, type Blueprint } from "@pilotstudio/blueprint";

/*
 * The app gallery. Apps are published to the `appstore` realm (templates/realms/appstore) as compact
 * Blueprint JSON, and listed, read and forked from there. Nothing here is stored by PilotStudio.
 */

/** Same limits as the realm, in bytes. */
export const MAX_APP_BYTES = 16_000;
export const MAX_NAME_BYTES = 60;
export const MAX_TAGLINE_BYTES = 140;
/** What the chain charges to keep data: 100 ugnot per byte, locked as a deposit. */
export const DEPOSIT_UGNOT_PER_BYTE = 100n;
export const PAGE_SIZE = 10;
/** Writing 16 KB is heavier than the usual call, so ask for more gas (fee at the usual 1 ugnot per 1,000 gas). */
const PUBLISH_GAS_WANTED = 30_000_000;
const PUBLISH_GAS_FEE = 30_000;

const bytes = (s: string): number => new TextEncoder().encode(s).length;
const CONTROL = /[\u0000-\u001f\u007f]/;

export interface RegistryApp {
  id: number;
  owner: string;
  name: string;
  description: string;
  realmPath: string;
  forkOf: number;
  forks: number;
  likes: number;
  version: number;
  /** Size of the stored app in bytes. */
  size: number;
  updated: number;
}

/** The app as stored: compact JSON, in a stable key order so the same app always gives the same text. */
export function compactJson(blueprint: Blueprint): string {
  return JSON.stringify(JSON.parse(serializeBlueprint(blueprint)));
}

/** The first realm the app talks to, or "" when it has none. The gallery shows it. */
export function realmPathOf(blueprint: Blueprint): string {
  for (const node of Object.values(blueprint.nodes)) {
    const path = (node.props as Record<string, unknown>)["realmPath"];
    if (typeof path === "string" && /^gno\.land\/r\/[A-Za-z0-9_./-]{1,89}$/.test(path)) return path;
  }
  return "";
}

export interface PublishFields {
  name: string;
  tagline: string;
}

/** Everything that would make the realm refuse this app, in plain words. Empty when it can be published. */
export function publishProblems(blueprint: Blueprint, fields: PublishFields): string[] {
  const problems: string[] = [];
  const errors = validateBlueprint(blueprint).errors;
  if (errors.length > 0) problems.push(`The app has ${errors.length} problem${errors.length === 1 ? "" : "s"}. Fix them first so others get a working app.`);
  const name = fields.name.trim();
  if (!name) problems.push("Give the app a name.");
  else if (bytes(name) > MAX_NAME_BYTES || CONTROL.test(name)) problems.push(`The name can be up to ${MAX_NAME_BYTES} characters, on one line.`);
  const tagline = fields.tagline.trim();
  if (bytes(tagline) > MAX_TAGLINE_BYTES || CONTROL.test(tagline)) problems.push(`The tagline can be up to ${MAX_TAGLINE_BYTES} characters, on one line.`);
  const json = compactJson(blueprint);
  if (bytes(json) > MAX_APP_BYTES) problems.push(`The app is ${bytes(json).toLocaleString("en")} bytes; the gallery takes at most ${MAX_APP_BYTES.toLocaleString("en")}. Remove some pages or text.`);
  if (CONTROL.test(json)) problems.push("The app contains a control character, which the gallery does not accept. Remove it from the text.");
  return problems;
}

/** The storage deposit the chain will lock for this app, in ugnot (an estimate: the app plus its name and tagline). */
export function estimateDepositUgnot(blueprint: Blueprint, fields: PublishFields): bigint {
  return BigInt(bytes(compactJson(blueprint)) + bytes(fields.name.trim()) + bytes(fields.tagline.trim())) * DEPOSIT_UGNOT_PER_BYTE;
}

export const formatDeposit = (ugnot: bigint): string => {
  const text = formatGnot(ugnot);
  return text.includes(".") ? text.replace(/(\.\d{1,2})\d*$/, "$1") : text;
};

// ---- when the gallery cannot be reached ------------------------------------------------------------

/** What the chain says when it cannot find or load a realm, as the node and Adena word it. */
const MISSING_REALM = /package not found|is not available|InvalidPkgPath|unexpected node with location/i;

/** True when an error means "the node cannot find the gallery realm", as opposed to a slow or failing node. */
export const isMissingRealm = (message: string): boolean => MISSING_REALM.test(message);

/**
 * A short, plain reason for a failed gallery read or publish. Chain errors are long and mostly say the same
 * thing: the node cannot see the gallery realm. That happens when it is not deployed on this network, and
 * also when the node's view of recent deploys lags behind the chain.
 */
export function explainRegistryError(message: string): string {
  if (MISSING_REALM.test(message)) {
    return "The gallery realm cannot be found on this network right now. It may not be deployed here yet, or the node may be slow to show recent deploys. Try again in a few minutes.";
  }
  if (/did not answer in time|Could not reach|deadline exceeded/i.test(message)) {
    return "The Gno node did not answer in time. It is sometimes slow; try again in a moment.";
  }
  return message;
}

// ---- reading ------------------------------------------------------------------------------------

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

function toSummary(raw: unknown): RegistryApp | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const o = raw as Record<string, unknown>;
  const id = num(o["id"]);
  if (id < 1) return undefined;
  return {
    id,
    owner: str(o["owner"]),
    name: str(o["name"]),
    description: str(o["description"]),
    realmPath: str(o["realmPath"]),
    forkOf: num(o["forkOf"]),
    forks: num(o["forks"]),
    likes: num(o["likes"]),
    version: num(o["version"]),
    size: num(o["size"]),
    updated: num(o["updated"]),
  };
}

/** Reads a JSON array of app summaries from the realm, skipping anything that is not one. */
export function parseSummaries(value: unknown): RegistryApp[] {
  return Array.isArray(value) ? value.flatMap((item) => toSummary(item) ?? []) : [];
}

export type RegistryFetched = { ok: true; app: RegistryApp; blueprint: Blueprint } | { ok: false; message: string };

/** Reads one app with its blueprint. The blueprint is checked in full here: the realm only checks its shape. */
export function parseFetched(value: unknown): RegistryFetched {
  const summary = toSummary(value);
  if (!summary) return { ok: false, message: "That app is not in the gallery. Its publisher may have removed it." };
  const text = (value as Record<string, unknown>)["blueprint"];
  if (typeof text !== "string") return { ok: false, message: "The gallery returned this app without its contents." };
  try {
    return { ok: true, app: summary, blueprint: parseBlueprint(JSON.parse(text)) };
  } catch {
    return { ok: false, message: "This app's stored contents are not a valid PilotStudio app, so it cannot be opened." };
  }
}

/**
 * How many apps the gallery holds, or undefined when it cannot be read. Asking first lets an empty gallery
 * show as empty without a list call, and keeps one odd reply from hiding the whole gallery.
 */
async function appCount(client: GnoClient, realmPath: string): Promise<number | undefined> {
  try {
    const [n] = await client.read(realmPath, "AppCount");
    return typeof n === "number" ? n : undefined;
  } catch {
    return undefined;
  }
}

export async function listApps(client: GnoClient, realmPath: string, offset: number, count: number): Promise<RegistryApp[]> {
  const total = await appCount(client, realmPath);
  if (total !== undefined && offset >= total) return [];
  const args: GnoArg[] = [coerceArg("int", offset), coerceArg("int", count)];
  return parseSummaries(await client.readJson(realmPath, "ListJSON", args));
}

export async function ownerApps(client: GnoClient, realmPath: string, owner: string): Promise<RegistryApp[]> {
  return parseSummaries(await client.readJson(realmPath, "OwnerJSON", [coerceArg("string", owner)]));
}

export async function fetchApp(client: GnoClient, realmPath: string, id: number): Promise<RegistryFetched> {
  return parseFetched(await client.readJson(realmPath, "AppJSON", [coerceArg("int", id)]));
}

// ---- writing ------------------------------------------------------------------------------------

interface Base {
  caller: string;
  realmPath: string;
}

const call = (base: Base, functionName: string, args: GnoArg[], heavy = false): CallTx =>
  buildCallTx({ caller: base.caller, realmPath: base.realmPath, functionName, args, ...(heavy ? { gasFee: PUBLISH_GAS_FEE, gasWanted: PUBLISH_GAS_WANTED } : {}) });

export function publishTx(base: Base, blueprint: Blueprint, fields: PublishFields): CallTx {
  return call(base, "Publish", [coerceArg("string", fields.name.trim()), coerceArg("string", fields.tagline.trim()), coerceArg("string", realmPathOf(blueprint)), coerceArg("string", compactJson(blueprint))], true);
}

export function forkTx(base: Base, parentId: number, blueprint: Blueprint, fields: PublishFields): CallTx {
  return call(base, "Fork", [coerceArg("int", parentId), coerceArg("string", fields.name.trim()), coerceArg("string", fields.tagline.trim()), coerceArg("string", compactJson(blueprint))], true);
}

export function updateTx(base: Base, id: number, blueprint: Blueprint, fields: PublishFields): CallTx {
  return call(base, "Update", [coerceArg("int", id), coerceArg("string", fields.name.trim()), coerceArg("string", fields.tagline.trim()), coerceArg("string", compactJson(blueprint))], true);
}

export const unpublishTx = (base: Base, id: number): CallTx => call(base, "Unpublish", [coerceArg("int", id)]);
export const likeTx = (base: Base, id: number): CallTx => call(base, "Like", [coerceArg("int", id)]);

// ---- where an app came from -----------------------------------------------------------------------

const PARENTS_KEY = "pilotstudio.registryParents.v1";
const PUBLISHED_KEY = "pilotstudio.registryPublished.v1";
export interface Parent {
  id: number;
  name: string;
}

function readMap(key: string): Record<string, Parent> {
  try {
    const raw: unknown = JSON.parse(globalThis.localStorage?.getItem(key) ?? "{}");
    return typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, Parent>) : {};
  } catch {
    return {};
  }
}

function readEntry(key: string, projectId: string): Parent | undefined {
  const p = readMap(key)[projectId];
  return p && typeof p.id === "number" && Number.isSafeInteger(p.id) && p.id > 0 && typeof p.name === "string" ? p : undefined;
}

function writeEntry(key: string, projectId: string, entry: Parent | undefined): void {
  try {
    const all = readMap(key);
    if (entry) all[projectId] = entry;
    else delete all[projectId];
    const keep = Object.fromEntries(Object.entries(all).slice(-100));
    globalThis.localStorage?.setItem(key, JSON.stringify(keep));
  } catch {
    // Without storage the link is simply not kept.
  }
}

/** The gallery app a project was opened from, so publishing it again can be a fork that links back. */
export const parentOf = (projectId: string): Parent | undefined => readEntry(PARENTS_KEY, projectId);
export const rememberParent = (projectId: string, parent: Parent): void => writeEntry(PARENTS_KEY, projectId, parent);

/**
 * The gallery app this project was published as. It is kept because the name in the gallery can differ from the
 * project's name (the publish form lets you rename it), so the two cannot be matched by name alone.
 */
export const publishedOf = (projectId: string): Parent | undefined => readEntry(PUBLISHED_KEY, projectId);
export const rememberPublished = (projectId: string, app: Parent): void => writeEntry(PUBLISHED_KEY, projectId, app);
export const forgetPublished = (projectId: string): void => writeEntry(PUBLISHED_KEY, projectId, undefined);

/** The address of the realm page for an app, on the explorer. */
export const appPageUrl = (explorerBase: string, realmPath: string, id: number): string => `${explorerBase}${realmPath.replace(/^gno\.land/, "")}:app/${id}`;

/** The readable part of a short link: the app's name as lower-case words joined by hyphens. */
export function appSlug(name: string): string {
  const slug = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  return slug || "app";
}

/**
 * Short address of a published app, such as https://host/a/fundlight-7. The words are for people; the number at
 * the end is what picks the app, because names in the gallery are not unique and a later app must never be able to
 * take over an earlier app's link.
 */
export const shortAppUrl = (origin: string, id: number, name: string): string => `${origin.replace(/\/+$/, "")}/a/${appSlug(name)}-${id}`;

/** Which gallery app an address of the player asks for: `/a/fundlight-7` or `/a/7` (hosted), or `?app=7` (any server). */
export function appIdFromLocation(pathname: string, search: string): number | undefined {
  const m = pathname.match(/^\/a\/(?:[a-z0-9-]*-)?(\d{1,9})\/?$/) ?? search.match(/[?&]app=(\d{1,9})(?:&|$)/);
  const id = m ? Number(m[1]) : NaN;
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

/** The app with this exact name among a person's published apps, newest first, if any. */
export const publishedAs = (apps: RegistryApp[], name: string): RegistryApp | undefined =>
  [...apps].sort((a, b) => b.id - a.id).find((a) => a.name === name.trim());

/**
 * The published app that belongs to the project that is open: the one remembered from publishing it if it is still
 * in the list, otherwise the newest with the same name. The chain's name is used, since it may have been edited.
 */
export function pickPublished(apps: RegistryApp[], name: string, remembered?: Parent): RegistryApp | undefined {
  return (remembered && apps.find((a) => a.id === remembered.id)) || publishedAs(apps, name);
}
