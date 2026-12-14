import { z } from "zod";

/** Bump when the on-disk shape changes, and add an entry to MIGRATIONS in migrate.ts. */
export const SCHEMA_VERSION = 1;

export const NODE_TYPES = [
  "application",
  "page",
  "component",
  "navigation",
  "form",
  "state",
  "realmQuery",
  "realmAction",
  "wallet",
  "walletGuard",
  "condition",
  "dataDisplay",
] as const;
export type NodeType = (typeof NODE_TYPES)[number];

export const EDGE_TYPES = [
  "renders",
  "navigatesTo",
  "readsFrom",
  "writesTo",
  "invokes",
  "requiresWallet",
  "submitsTo",
  "onSuccess",
  "onError",
  "dependsOn",
  "conditionalTrue",
  "conditionalFalse",
] as const;
export type EdgeType = (typeof EDGE_TYPES)[number];

/** Gno function parameter types the generators can build forms and calls for. Anything else needs manual configuration. */
export const PARAM_TYPES = ["string", "int", "int64", "bool", "address"] as const;
/** Whole-app design choices. The finished app and any exported site read these; the canvas never does. */
export const THEMES = ["studio", "midnight", "paper", "forest", "sunset", "ocean"] as const;
export const FONTS = ["sans", "serif", "rounded", "mono"] as const;
export const RADII = ["sharp", "soft", "round"] as const;
export const WIDTHS = ["narrow", "wide"] as const;
export const COMPONENT_KINDS = ["text", "button", "list", "card", "custom", "hero", "image", "callout"] as const;
export const CALLOUT_TONES = ["info", "success", "warning"] as const;

export const FIELD_KINDS = ["text", "number", "textarea", "gnot", "checkbox", "hidden"] as const;

export const ONYX_NETWORK = {
  chainId: "onyx-1",
  rpcUrl: "https://rpc.onyx.testnets.gno.land:443",
} as const;

// ---- primitives -------------------------------------------------------------

const idSchema = z.string().regex(/^[a-z]+_[A-Za-z0-9]{3,40}$/, "ids look like page_ab12cd34");
const RESERVED = new Set(["__proto__", "constructor", "prototype"]);
const identifier = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "must be a valid identifier")
  .refine((value) => !RESERVED.has(value), "is a reserved name");
const exportedName = z
  .string()
  .regex(/^[A-Z][A-Za-z0-9_]*$/, "must start with an uppercase letter (an exported Gno function)");
const realmPath = z
  .string()
  .regex(/^gno\.land\/r\/[a-z0-9_]+(\/[a-z0-9_]+)+$/, "expected gno.land/r/<namespace>/<name>");
/** `/`, `/create`, `/campaign/:id`. No trailing slash; `:name` segments are route parameters. */
const route = z
  .string()
  .max(120)
  .regex(
    /^\/(?:[a-z0-9-]+|:[a-z][A-Za-z0-9]*)?(?:\/(?:[a-z0-9-]+|:[a-z][A-Za-z0-9]*))*$/,
    "must look like /, /create or /campaign/:id (lowercase, no trailing slash)",
  );
/** A property path such as `campaign.status`. Never evaluated as code. */
const dotPath = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/, "must be a property path like campaign.status")
  .refine((value) => !value.split(".").some((segment) => RESERVED.has(segment)), "contains a reserved name");
const title = z.string().min(1).max(80);
const shortText = z.string().max(80);

export const positionSchema = z.strictObject({ x: z.number(), y: z.number() });
export type Position = z.infer<typeof positionSchema>;

const param = z.strictObject({ name: identifier, type: z.enum(PARAM_TYPES) });
const field = z.strictObject({
  name: identifier,
  label: shortText,
  kind: z.enum(FIELD_KINDS),
  required: z.boolean(),
});

// ---- per-node properties ----------------------------------------------------

export const propsSchemas = {
  application: z.strictObject({
    title,
    homePageId: idSchema.optional(),
    /** Brand colour of the finished app, as #rrggbb. */
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #2dd4bf").optional(),
    /** A short line under the app name. */
    tagline: shortText.optional(),
    /** One emoji or a few letters shown beside the name. Plain text only. */
    logo: z.string().max(8).optional(),
    /** Colour scheme of the finished app: surfaces, text and lines. `accent` still sets the brand colour on top. */
    theme: z.enum(THEMES).optional(),
    font: z.enum(FONTS).optional(),
    /** Corner roundness of cards, buttons and inputs. */
    radius: z.enum(RADII).optional(),
    /** `wide` lets the site use a desktop-sized column instead of a narrow one. */
    width: z.enum(WIDTHS).optional(),
  }),
  page: z.strictObject({ route, title }),
  component: z.strictObject({
    kind: z.enum(COMPONENT_KINDS),
    /** The text of a text or button; the headline of a hero; the title of a callout; the alt text of an image. */
    label: shortText,
    /** Supporting paragraph of a hero or callout. Plain text. */
    body: z.string().max(400).optional(),
    /** An https address of a picture, for an image or the backdrop of a hero. */
    image: z
      .string()
      .max(300)
      .regex(/^https:\/\/[^\s"'<>()]+$/, "must be an https:// address")
      .optional(),
    /** Label of the button on a hero. It opens the page the component navigates to. */
    cta: shortText.optional(),
    tone: z.enum(CALLOUT_TONES).optional(),
  }),
  navigation: z.strictObject({ label: shortText }),
  form: z.strictObject({ fields: z.array(field).max(20), submitLabel: title }),
  state: z.strictObject({ key: identifier, valueType: z.enum(["string", "number", "boolean", "json"]) }),
  realmQuery: z.strictObject({
    realmPath,
    functionName: exportedName,
    params: z.array(param).max(10),
    resultKind: z.enum(["render", "string", "json"]),
  }),
  realmAction: z.strictObject({
    realmPath,
    functionName: exportedName,
    params: z.array(param).max(10),
    /** Name of a `gnot` form field whose amount is attached to the call as ugnot. */
    sendFromField: identifier.optional(),
  }),
  wallet: z.strictObject({ provider: z.literal("adena") }),
  walletGuard: z.strictObject({ message: z.string().max(200) }),
  condition: z.strictObject({
    left: dotPath,
    op: z.enum(["eq", "neq", "gt", "lt", "truthy"]),
    right: z.union([z.string(), z.number(), z.boolean()]).optional(),
  }),
  dataDisplay: z.strictObject({
    format: z.enum(["text", "markdown", "list", "progress", "table"]),
    title: shortText.optional(),
  }),
} as const;

export type PropsOf<T extends NodeType> = z.infer<(typeof propsSchemas)[T]>;

// ---- nodes ------------------------------------------------------------------

function variant<T extends NodeType, P extends z.ZodType>(type: T, props: P) {
  return z.strictObject({ id: idSchema, type: z.literal(type), name: title, props });
}

export const nodeSchema = z.discriminatedUnion("type", [
  variant("application", propsSchemas.application),
  variant("page", propsSchemas.page),
  variant("component", propsSchemas.component),
  variant("navigation", propsSchemas.navigation),
  variant("form", propsSchemas.form),
  variant("state", propsSchemas.state),
  variant("realmQuery", propsSchemas.realmQuery),
  variant("realmAction", propsSchemas.realmAction),
  variant("wallet", propsSchemas.wallet),
  variant("walletGuard", propsSchemas.walletGuard),
  variant("condition", propsSchemas.condition),
  variant("dataDisplay", propsSchemas.dataDisplay),
]);
export type BlueprintNode = z.infer<typeof nodeSchema>;
export type NodeOfType<T extends NodeType> = Extract<BlueprintNode, { type: T }>;

// ---- edges ------------------------------------------------------------------

/** `order` sets the position among siblings of the same source (e.g. what a page renders first). Lower comes first. */
export const edgePropsSchema = z.strictObject({
  label: shortText.optional(),
  order: z.number().int().min(0).max(999).optional(),
});
export type EdgeProps = z.infer<typeof edgePropsSchema>;

export const edgeSchema = z.strictObject({
  id: idSchema,
  type: z.enum(EDGE_TYPES),
  source: idSchema,
  target: idSchema,
  props: edgePropsSchema,
});
export type BlueprintEdge = z.infer<typeof edgeSchema>;

// ---- blueprint --------------------------------------------------------------

export const networkSchema = z.strictObject({ chainId: z.string().min(1), rpcUrl: z.url() });
export type NetworkConfig = z.infer<typeof networkSchema>;

/**
 * The canonical application model. Semantics live in `nodes`, `edges` and the
 * metadata; `layout` is canvas-only and never affects generated code.
 */
export const blueprintSchema = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: z.string().min(1).max(64),
  name: title,
  network: networkSchema,
  nodes: z.record(idSchema, nodeSchema),
  edges: z.record(idSchema, edgeSchema),
  layout: z.record(idSchema, positionSchema),
});
export type Blueprint = z.infer<typeof blueprintSchema>;

export { idSchema };
