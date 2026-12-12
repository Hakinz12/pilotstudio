/** The 1-based line range of `func Name(...) {` ... `}` in a Gno source file, or undefined when it is not there. */
export function findFunction(source: string, name: string): { start: number; end: number } | undefined {
  const lines = source.split("\n");
  const head = new RegExp(`^func\\s+(?:\\([^)]*\\)\\s*)?${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\(`);
  const start = lines.findIndex((l) => head.test(l));
  if (start === -1) return undefined;
  if (/\}\s*$/.test(lines[start] ?? "") && /\{.*\}\s*$/.test(lines[start] ?? "")) return { start: start + 1, end: start + 1 };
  for (let i = start + 1; i < lines.length; i++) if (lines[i] === "}") return { start: start + 1, end: i + 1 };
  return { start: start + 1, end: lines.length };
}

/** Comment lines directly above a function, so its description is highlighted with it. */
export function withDocComment(source: string, range: { start: number; end: number }): { start: number; end: number } {
  const lines = source.split("\n");
  let start = range.start;
  while (start > 1 && /^\s*\/\//.test(lines[start - 2] ?? "")) start--;
  return { start, end: range.end };
}
