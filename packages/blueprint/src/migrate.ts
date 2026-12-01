import { BlueprintError, formatZodIssues } from "./errors.js";
import { stableStringify } from "./hash.js";
import { SCHEMA_VERSION, blueprintSchema, type Blueprint } from "./schema.js";

type RawBlueprint = Record<string, unknown>;

/**
 * Upgrades from version N to N + 1. Add an entry here whenever SCHEMA_VERSION is bumped, so
 * blueprints saved by an older PilotStudio keep opening.
 */
const MIGRATIONS: Record<number, (raw: RawBlueprint) => RawBlueprint> = {};

/** Brings raw blueprint data up to the current schema version without validating the rest of it. */
export function migrateBlueprint(raw: unknown): RawBlueprint {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new BlueprintError("SCHEMA_INVALID", "A blueprint must be a JSON object.");
  }
  let current = raw as RawBlueprint;
  const version = current["schemaVersion"];
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    throw new BlueprintError("SCHEMA_INVALID", "schemaVersion is missing or is not a positive integer.");
  }
  if (version > SCHEMA_VERSION) {
    throw new BlueprintError(
      "UNSUPPORTED_VERSION",
      `This blueprint uses schema version ${version}, but this PilotStudio only understands up to ${SCHEMA_VERSION}. Update PilotStudio to open it.`,
      { found: version, supported: SCHEMA_VERSION },
    );
  }
  for (let v = version; v < SCHEMA_VERSION; v++) {
    const step = MIGRATIONS[v];
    if (!step) {
      throw new BlueprintError("UNSUPPORTED_VERSION", `No migration from schema version ${v} to ${v + 1}.`, { found: v });
    }
    current = { ...step(current), schemaVersion: v + 1 };
  }
  return current;
}

/** Parses blueprint JSON (text or an already-parsed value), migrating older versions, and checks its shape. */
export function parseBlueprint(input: unknown): Blueprint {
  let raw = input;
  if (typeof input === "string") {
    try {
      raw = JSON.parse(input);
    } catch (error) {
      throw new BlueprintError("SCHEMA_INVALID", `Not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const migrated = migrateBlueprint(raw);
  const parsed = blueprintSchema.safeParse(migrated);
  if (!parsed.success) {
    const issues = formatZodIssues(parsed.error);
    throw new BlueprintError("SCHEMA_INVALID", `Invalid blueprint: ${issues.slice(0, 5).join("; ")}`, { issues });
  }
  return parsed.data;
}

/** The text written to blueprint.json: sorted keys and two-space indent, so version-control diffs stay small. */
export function serializeBlueprint(bp: Blueprint): string {
  return `${stableStringify(bp, 2)}\n`;
}
