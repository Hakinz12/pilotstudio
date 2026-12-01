/** Produces an id such as `page_k3j9x0aa11`. Prefixes are lowercase letters only. */
export type IdGenerator = (prefix: string) => string;

export const randomId: IdGenerator = (prefix) => {
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  const suffix = Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("");
  return `${prefix}_${suffix}`;
};

/** Deterministic ids for tests and reproducible fixtures. */
export function sequentialIds(): IdGenerator {
  let n = 0;
  return (prefix) => {
    n += 1;
    return `${prefix}_${n.toString(36).padStart(4, "0")}`;
  };
}

/** Draws ids until one is unused. Random ids practically never collide; this makes the guarantee explicit. */
export function freshId(prefix: string, generate: IdGenerator, taken: (id: string) => boolean): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    const id = generate(prefix);
    if (!taken(id)) return id;
  }
  throw new Error("could not generate an unused id");
}
