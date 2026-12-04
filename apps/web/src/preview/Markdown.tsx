import { Fragment, type ReactNode } from "react";

/*
 * A small, safe Markdown renderer for what realms return from Render(): headings, paragraphs, lists,
 * quotes, code, bold, italic, inline code and links. It builds React elements only (never HTML strings),
 * and only http(s) links are clickable.
 */

const SAFE_URL = /^https?:\/\/[^\s]+$/i;

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let key = 0;
  for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
    if (m.index > last) out.push(unescape(text.slice(last, m.index)));
    const token = m[0];
    if (m[1]) out.push(<code key={key++} className="mono rounded px-1 text-[0.85em]" style={{ background: "var(--panel-2)" }}>{token.slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={key++}>{inline(token.slice(2, -2))}</strong>);
    else if (m[3]) out.push(<em key={key++}>{inline(token.slice(1, -1))}</em>);
    else {
      const close = token.indexOf("](");
      const label = token.slice(1, close);
      const url = token.slice(close + 2, -1);
      out.push(SAFE_URL.test(url) ? <a key={key++} href={url} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: "var(--accent)" }}>{label}</a> : <span key={key++}>{label}</span>);
    }
    last = m.index + token.length;
  }
  if (last < text.length) out.push(unescape(text.slice(last)));
  return out;
}

/** Realms escape markdown characters with a backslash; show the character itself. */
const unescape = (s: string): string => s.replace(/\\([\\`*_[\]<>#|()!.-])/g, "$1");

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (line.trim() === "") {
      i++;
      continue;
    }
    if (line.startsWith("```")) {
      const body: string[] = [];
      for (i++; i < lines.length && !lines[i]!.startsWith("```"); i++) body.push(lines[i]!);
      i++;
      blocks.push(<pre key={key++} className="mono scroll-thin overflow-x-auto rounded-lg p-3 text-xs" style={{ background: "var(--panel-2)" }}>{body.join("\n")}</pre>);
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1]!.length;
      const size = ["text-xl font-semibold", "text-lg font-semibold", "font-semibold", "font-medium"][level - 1];
      blocks.push(<p key={key++} role="heading" aria-level={level} className={size}>{inline(heading[2]!)}</p>);
      i++;
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      blocks.push(<hr key={key++} style={{ borderColor: "var(--line)" }} />);
      i++;
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      for (; i < lines.length && /^\s*[-*]\s+/.test(lines[i]!); i++) items.push(lines[i]!.replace(/^\s*[-*]\s+/, ""));
      blocks.push(<ul key={key++} className="list-disc space-y-1 pl-5">{items.map((t, n) => <li key={n}>{inline(t)}</li>)}</ul>);
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      for (; i < lines.length && /^\s*\d+\.\s+/.test(lines[i]!); i++) items.push(lines[i]!.replace(/^\s*\d+\.\s+/, ""));
      blocks.push(<ol key={key++} className="list-decimal space-y-1 pl-5">{items.map((t, n) => <li key={n}>{inline(t)}</li>)}</ol>);
      continue;
    }
    if (line.startsWith(">")) {
      const quote: string[] = [];
      for (; i < lines.length && lines[i]!.startsWith(">"); i++) quote.push(lines[i]!.replace(/^>\s?/, ""));
      blocks.push(<blockquote key={key++} className="muted border-l-2 pl-3" style={{ borderColor: "var(--line-strong)" }}>{inline(quote.join(" "))}</blockquote>);
      continue;
    }
    const para: string[] = [];
    for (; i < lines.length && lines[i]!.trim() !== "" && !/^(#{1,4}\s|```|>|\s*[-*]\s|\s*\d+\.\s)/.test(lines[i]!); i++) para.push(lines[i]!);
    blocks.push(
      <p key={key++}>
        {para.map((t, n) => (
          <Fragment key={n}>{n > 0 && <br />}{inline(t)}</Fragment>
        ))}
      </p>,
    );
  }
  return <div className="space-y-3 text-sm leading-relaxed">{blocks}</div>;
}
