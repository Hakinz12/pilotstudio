/*
 * Static checks for AI-written realm code. They cannot compile Gno, so they catch what is cheap to catch:
 * wrong imports, old APIs, missing pieces, and patterns that need a human look (anything that moves GNOT).
 * "gno test" in the deploy script is the real gate.
 */

export type Severity = "error" | "warning";
export interface Finding {
  severity: Severity;
  message: string;
}

export const MAX_CODE_CHARS = 24_000;

/** Standard-library style imports a realm may use. Anything else must be reviewed by hand first. */
export const ALLOWED_IMPORTS = new Set(["chain", "chain/banker", "chain/runtime", "chain/runtime/unsafe", "gno.land/p/nt/avl/v0", "strconv", "strings", "time", "errors", "sort", "unicode"]);
export const ALLOWED_TEST_IMPORTS = new Set([...ALLOWED_IMPORTS, "testing", "gno.land/p/nt/uassert/v0"]);

const importsOf = (src: string): string[] => {
  const found: string[] = [];
  for (const m of src.matchAll(/^import\s*\(([\s\S]*?)\)/gm)) for (const p of (m[1] ?? "").matchAll(/"([^"]+)"/g)) found.push(p[1]!);
  for (const m of src.matchAll(/^import\s+(?:\w+\s+)?"([^"]+)"/gm)) found.push(m[1]!);
  return found;
};

const stripComments = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

/** Names of package-level variables (single `var x` lines and `var ( ... )` blocks). */
function packageVars(src: string): Set<string> {
  const names = new Set<string>();
  for (const m of src.matchAll(/^var\s+([A-Za-z_]\w*)/gm)) names.add(m[1]!);
  for (const m of src.matchAll(/^var\s*\(([\s\S]*?)^\)/gm)) for (const l of (m[1] ?? "").matchAll(/^\s+([A-Za-z_]\w*)\b/gm)) names.add(l[1]!);
  return names;
}

export function checkRealm(input: { name: string; code: string; test: string }): Finding[] {
  const out: Finding[] = [];
  const err = (message: string) => out.push({ severity: "error", message });
  const warn = (message: string) => out.push({ severity: "warning", message });
  const { code, test } = input;

  if (!/^[a-z][a-z0-9_]{1,29}$/.test(input.name)) err("The realm name must be 2-30 characters: lowercase letters, digits and underscores, starting with a letter.");
  if (code.trim() === "") return [...out, { severity: "error", message: "The realm code is empty." }];
  if (code.length > MAX_CODE_CHARS || test.length > MAX_CODE_CHARS) err(`Code and tests must each be under ${MAX_CODE_CHARS} characters.`);

  const pkg = /^\s*package\s+([a-z][a-z0-9_]*)/m.exec(stripComments(code))?.[1];
  const testPkg = /^\s*package\s+([a-z][a-z0-9_]*)/m.exec(stripComments(test))?.[1];
  if (!pkg) err("The code needs a package line, such as `package mything`.");
  else if (pkg !== input.name) err(`The package is "${pkg}" but the realm name is "${input.name}". They must match.`);
  if (test.trim() === "") err("There are no tests. Every realm needs tests; the deploy script runs them before anything is deployed.");
  else if (testPkg && pkg && testPkg !== pkg) err(`The test file's package "${testPkg}" must match the code's package "${pkg}".`);

  const bare = stripComments(code);
  const bareTest = stripComments(test);

  for (const path of importsOf(bare)) if (!ALLOWED_IMPORTS.has(path)) err(`Import "${path}" is not on the allowed list (${[...ALLOWED_IMPORTS].join(", ")}).`);
  for (const path of importsOf(bareTest)) if (!ALLOWED_TEST_IMPORTS.has(path)) err(`The tests import "${path}", which is not on the allowed list.`);

  if (!/\bfunc\s+Render\s*\(/.test(bare)) err("The realm needs a `func Render(path string) string` so it shows a page on gno.land.");
  if (/\bstd\./.test(bare) || importsOf(bare).includes("std")) err("The old `std` package is gone. Use `chain`, `chain/banker` and `chain/runtime/unsafe` instead.");
  if (/\bgo\s+func\b|\bgo\s+\w+\(/.test(bare)) err("Goroutines are not available in Gno.");
  if (/unsafe\.Pointer|\breflect\./.test(bare)) err("unsafe.Pointer and reflect cannot be used in a realm.");
  if (/\bos\.|\bnet\/http\b|\bio\/ioutil\b/.test(bare)) err("Files, network and the operating system are not available in a realm.");

  // Crossing functions: any function that takes `cur realm` must take it first.
  for (const m of bare.matchAll(/\bfunc\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\(([^)]*)\)/g)) {
    const params = m[2] ?? "";
    if (/\brealm\b/.test(params) && !/^\s*cur\s+realm\b/.test(params)) err(`Function ${m[1]} takes a realm parameter, but it must be the first parameter and be named \`cur\`.`);
  }
  // Exported functions that change package-level state should be crossing. Reads (Render, ...JSON, Get..., ...Count) are exempt.
  const globals = packageVars(bare);
  for (const m of bare.matchAll(/\bfunc\s+([A-Z]\w*)\s*\(([^)]*)\)[^{\n]*\{([\s\S]*?)\n\}/g)) {
    const [, name, params, body] = m as unknown as [string, string, string, string];
    if (/^\s*cur\s+realm\b/.test(params)) continue;
    if (name === "Render" || /JSON$|Count$|^Get|^List|^Is|^Has/.test(name)) continue;
    const changes = [...globals].some((g) => new RegExp(`(^|[^\\w.])${g}(\\[[^\\]]*\\])?(\\.\\w+)*\\s*(=|\\+=|-=|\\+\\+|--)(?!=)`, "m").test(body) || new RegExp(`\\b${g}\\s*=\\s*append\\(`).test(body));
    if (changes) warn(`${name} looks like it changes state but is not a crossing function. Write it as \`func ${name}(cur realm, ...)\`.`);
  }

  if (!/\bcur\.Previous\(\)/.test(bare)) warn("No function checks who the caller is (`cur.Previous().Address()`). If only some people should be allowed to act, add that check.");
  if (/SendCoins|banker\./.test(bare)) warn("This realm sends GNOT out of its own balance. Read every path that reaches it: who can trigger it, how often, and whether the amount is checked.");
  if (/OriginSend\(\)/.test(bare) && !/IsUserCall\(\)/.test(bare)) warn("A function reads the attached coins (`OriginSend`) without checking `cur.Previous().IsUserCall()`. Keep those two checks together.");
  if (/\bfor\b[^\n{]*range\s+\w+\s*\{/.test(bare) && !/(Limit|limit|max|Max)\w*/.test(bare)) warn("A loop runs over stored data with no visible limit. Large lists can make a transaction run out of gas.");

  // Test file habits that failed under the real tool.
  const testFuncs = [...bareTest.matchAll(/\bfunc\s+(\w+)\s*\(([^)]*)\)\s*\{([\s\S]*?)\n\}/g)];
  if (test.trim() !== "" && !testFuncs.some((m) => /^Test/.test(m[1] ?? ""))) err("The test file has no `func TestXxx` functions.");
  for (const m of testFuncs) if (!/^Test/.test(m[1] ?? "") && /testing\.SetRealm/.test(m[3] ?? "")) warn(`Test helper ${m[1]} calls testing.SetRealm. A helper loses the caller when it returns, so set the realm inside each test body instead.`);

  if (code.split("\n").length > 600) warn("This is a long realm. Longer code is harder to review before you put funds into it.");
  return out;
}

export const hasErrors = (findings: readonly Finding[]): boolean => findings.some((f) => f.severity === "error");
