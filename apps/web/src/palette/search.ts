export interface Command {
  id: string;
  title: string;
  /** Group heading, e.g. "Go to", "Node", "Action". */
  group: string;
  /** Extra words that should also match. */
  keywords?: string;
  hint?: string;
  run(): void;
}

/** Scores how well `query` matches `text`: higher is better, 0 means no match. Every word of the query must match. */
export function score(query: string, text: string, fuzzy = true): number {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 1;
  const hay = text.toLowerCase();
  let total = 0;
  for (const w of words) {
    const at = hay.indexOf(w);
    if (at >= 0) {
      total += at === 0 ? 4 : hay[at - 1] === " " ? 3 : 2;
      continue;
    }
    if (!fuzzy) return 0;
    // Letters in order ("ccamp" finds "Create campaign").
    let i = 0;
    for (const ch of hay) if (ch === w[i]) i++;
    if (i < w.length) return 0;
    total += 1;
  }
  return total;
}

export function search(commands: Command[], query: string, limit = 30): Command[] {
  return commands
    .map((c, order) => {
      // Words must appear as written in the title, keywords or group; scattered letters only count within the title.
      const exact = score(query, `${c.title} ${c.keywords ?? ""} ${c.group}`, false);
      const title = score(query, c.title);
      return { c, order, s: Math.max(exact, title) + (title > 0 ? 2 : 0) };
    })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.order - b.order)
    .slice(0, limit)
    .map((x) => x.c);
}
