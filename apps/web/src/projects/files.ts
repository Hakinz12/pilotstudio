import { serializeBlueprint, type Blueprint } from "@pilotstudio/blueprint";

export const MAX_FILE_BYTES = 2 * 1024 * 1024;

export const fileNameFor = (bp: Blueprint): string => `${bp.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "app"}.pilotstudio.json`;

/** Saves the blueprint as a file the person can keep, share, or import again. */
export function downloadBlueprint(bp: Blueprint): void {
  const url = URL.createObjectURL(new Blob([serializeBlueprint(bp)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileNameFor(bp);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
