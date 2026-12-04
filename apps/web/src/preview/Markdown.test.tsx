import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Markdown } from "./Markdown";

const html = (text: string) => renderToStaticMarkup(<Markdown text={text} />);

test("headings, emphasis, lists and code render as elements", () => {
  const out = html("# Guestbook\n\n2 message(s).\n\n- **Al**: hi\n- `x`\n");
  expect(out).toContain('aria-level="1"');
  expect(out).toContain("<strong>Al</strong>");
  expect(out).toContain("<li>");
  expect(out).toContain("<code");
});

test("scripts and unsafe links never become live HTML or links", () => {
  const out = html('<img src=x onerror=alert(1)> [click](javascript:alert(1)) [ok](https://gno.land)');
  expect(out).not.toContain("<img");
  expect(out).not.toContain("javascript:alert(1)\"");
  expect(out).not.toMatch(/href="javascript/);
  expect(out).toContain('href="https://gno.land"');
  expect(out).toContain('rel="noopener noreferrer"');
});

test("backslash-escaped characters from realms show as plain characters", () => {
  expect(html("**A**: \\[click\\]\\(http://evil\\)")).toContain("[click](http://evil)");
  expect(html("\\[click\\]\\(http://evil\\)")).not.toContain("<a ");
});
