import type { RuntimeApp, RuntimeElement, RuntimePage } from "./types.js";

/*
 * The on-chain front door: a small realm whose Render function serves the app's pages as Markdown, so the app can
 * be opened on gno.land with no hosting at all. It shows the app's design and content (headline, notes, pictures,
 * menus, page structure). Anything that needs live data or a signature is a link that opens the app's own realm,
 * because a realm can only read another realm by importing it, and an import cannot be tested before that realm is
 * deployed. The output has no imports besides `strings`, so `gno test` can check it anywhere.
 */

export interface GnoUiOptions {
  /**
   * Show live data: where the app reads a realm, the page imports that realm and shows its own page (its Render
   * function) inside the app's design. Without it the page is self-contained and links to the realm instead.
   */
  live?: boolean;
}

export interface GnoUi {
  /** Package and file name, for example `fundlight_ui`. */
  name: string;
  code: string;
  test: string;
  /** Plain sentences about what the page leaves out or does differently, for the person to read before deploying. */
  notes: string[];
  /** Realms the page imports. They must already be deployed, so `gno test` cannot run on it locally. */
  imports: string[];
}

/** A Go string literal. JSON quoting is valid Go; a lone surrogate is not valid UTF-8, so it is dropped first. */
const q = (text: string): string => JSON.stringify(text.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, ""));

/** One line of plain text for a code comment: a line break would end the comment and let text become code. */
const oneLine = (text: string): string => text.replace(/[\r\n\u2028\u2029]+/g, " ");

/** Link text must not close the link early. */
const mdText = (text: string): string => text.replace(/[\\[\]]/g, (c) => `\\${c}`);

export function gnoPackageName(title: string): string {
  const slug = title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const base = /^[a-z]/.test(slug) ? slug : `app_${slug}`.replace(/_$/, "");
  return `${(base === "app" || base === "" ? "app" : base).slice(0, 24).replace(/_+$/, "")}_ui`;
}

/** A page's path as the Render function sees it: no leading slash, "" for the home page. */
const routePath = (route: string): string => route.replace(/^\/+/, "");
const hasParams = (page: { params: string[] }): boolean => page.params.length > 0;

const CALLOUT: Record<"info" | "success" | "warning", string> = { info: "INFO", success: "SUCCESS", warning: "WARNING" };

export function generateGnoUi(app: RuntimeApp, options: GnoUiOptions = {}): GnoUi {
  const live = options.live === true;
  const name = gnoPackageName(app.title);
  const notes = new Set<string>();
  const aliases = new Map<string, string>();
  const aliasFor = (realmPath: string): string => {
    let a = aliases.get(realmPath);
    if (!a) {
      a = `data${aliases.size + 1}`;
      aliases.set(realmPath, a);
    }
    return a;
  };

  // ---- elements to Go expressions that produce Markdown ----
  const selfRoute = (route: string): string => `self(${q(routePath(route))})`;
  const linkTo = (label: string, url: string): string => `link(${q(mdText(label))}, ${url})`;

  const sourceLink = (el: Extract<RuntimeElement, { kind: "list" | "card" | "display" }>, page: RuntimePage): string | undefined => {
    if (!el.source || el.source.type !== "query") return undefined;
    const query = app.queries[el.source.queryId];
    if (!query) return undefined;
    const sub = query.resultKind === "render" && page.params.length === 1 ? "params[0]" : q("");
    return `view(${q(query.realmPath)}, ${sub})`;
  };

  /** The route value a query reads: the page parameter that has the same name as one of its parameters. */
  const subFor = (query: { params: { name: string }[] }, page: RuntimePage): string => {
    const hit = query.params.map((p) => page.params.indexOf(p.name)).find((i) => i >= 0);
    return hit === undefined ? q("") : `params[${hit}]`;
  };

  const render = (els: RuntimeElement[], page: RuntimePage, uses: { params: boolean; seen: Set<string> }): string[] => {
    const out: string[] = [];
    for (const el of els) {
      switch (el.kind) {
        case "text":
        case "custom":
          if (el.label.trim()) out.push(q(el.label));
          out.push(...render(el.children, page, uses));
          break;
        case "hero": {
          const parts = [q(`## ${el.label}`)];
          if (el.body) parts.push(q(el.body));
          if (el.cta && el.navigateTo && !el.navigateTo.route.includes(":")) parts.push(`"**" + ${linkTo(el.cta, selfRoute(el.navigateTo.route))} + "**"`);
          out.push(parts.join(' + "\\n\\n" + '));
          if (el.image) notes.add("The banner picture is not shown on chain. gnoweb only displays pictures from a short list of hosts, so add a picture block only if its address is on that list.");
          break;
        }
        case "image":
          if (el.image) {
            out.push(`"![" + ${q(mdText(el.label))} + "](" + ${q(el.image)} + ")"`);
            notes.add("gnoweb only displays pictures from a short list of hosts (for example github.com, githubusercontent.com, imgur.com and ipfs.io). A picture from another host will not appear.");
          }
          break;
        case "callout": {
          const body = el.body ? el.body.split("\n").map((l) => `> ${l}`).join("\n") : "";
          out.push(q(`> [!${CALLOUT[el.tone]}] ${el.label}${body ? `\n${body}` : ""}`));
          break;
        }
        case "nav": {
          const links = el.links.filter((l) => !l.route.includes(":")).map((l) => linkTo(l.label, selfRoute(l.route)));
          if (links.length > 0) out.push(links.join(' + " · " + '));
          break;
        }
        case "button": {
          if (el.navigateTo && !el.navigateTo.route.includes(":")) out.push(`"**" + ${linkTo(el.label, selfRoute(el.navigateTo.route))} + "**"`);
          else if (el.invokeActionId && app.actions[el.invokeActionId]) {
            const action = app.actions[el.invokeActionId]!;
            out.push(`"**" + ${linkTo(el.label, `tx(${q(action.realmPath)}, ${q(action.functionName)})`)} + "**"`);
            notes.add("Buttons that send a transaction open the function's page on the app's own realm, where the wallet signs it.");
          }
          out.push(...render(el.children, page, uses));
          break;
        }
        case "list":
        case "card":
        case "display": {
          const title = el.kind === "display" ? el.title : el.label;
          const query = el.source?.type === "query" ? app.queries[el.source.queryId] : undefined;
          if (live && query) {
            const sub = subFor(query, page);
            if (sub.startsWith("params[")) uses.params = true;
            const key = `${query.realmPath}|${sub}`;
            if (title) out.push(q(`### ${title}`));
            if (!uses.seen.has(key)) {
              uses.seen.add(key);
              out.push(`embed(func() string { return ${aliasFor(query.realmPath)}.Render(${sub}) }, ${q(query.realmPath)})`);
            }
            notes.add("Live data: each list or detail shows the app's realm's own page, read when the page is opened. It must have a Render function, as every PilotStudio template does.");
            if (el.kind !== "display") out.push(...render(el.children, page, uses));
            break;
          }
          const url = sourceLink(el, page);
          if (url) {
            if (url.includes("params[0]")) uses.params = true;
            out.push(`${q(title ? `**${title}.** ` : "")} + ${linkTo("See it live", url)}`);
            notes.add("Live data is not copied into the page. Lists and details link to the app's own realm, which shows the current values.");
          } else if (title) out.push(q(`**${title}**`));
          if (el.kind !== "display") out.push(...render(el.children, page, uses));
          break;
        }
        case "form": {
          const action = el.actionId ? app.actions[el.actionId] : undefined;
          const rows = el.fields.filter((f) => f.kind !== "hidden").map((f) => `- ${f.label}${f.required ? " (required)" : ""}`);
          out.push(q([`### ${el.title}`, ...rows].join("\n")));
          if (action) {
            out.push(`"**" + ${linkTo(el.submitLabel, `tx(${q(action.realmPath)}, ${q(action.functionName)})`)} + "**"`);
            notes.add("Forms open the function's page on the app's own realm, where you fill the fields and the wallet signs. gnoweb forms on a Render page cannot send transactions.");
          }
          break;
        }
        case "wallet":
          break;
        case "guard":
          out.push(...render(el.children, page, uses));
          break;
        case "condition":
          notes.add("Conditions that depend on live data are left out of the on-chain page.");
          break;
      }
    }
    return out;
  };

  const chrome = render(app.chrome, app.pages[0] ?? ({ params: [] } as unknown as RuntimePage), { params: false, seen: new Set() });

  // ---- pages ----
  const pageFns: string[] = [];
  const routes: string[] = [];
  const checks: { path: string; want: string }[] = [];
  app.pages.forEach((page, i) => {
    const uses = { params: false, seen: new Set<string>() };
    const body = render(page.body, page, uses);
    const first = page.body[0];
    const heroFirst = first?.kind === "hero";
    const headline = heroFirst && first.kind === "hero" ? first.label : page.title;
    const parts = heroFirst ? body : [q(`## ${page.title}`), ...body];
    const fn = `page${i + 1}`;
    pageFns.push(
      `// ${page.route}\nfunc ${fn}(${uses.params ? "params" : "_"} []string) string {\n\treturn strings.Join([]string{\n${parts.map((p) => `\t\t${p},`).join("\n")}\n\t}, "\\n\\n")\n}`,
    );
    const path = routePath(page.route);
    routes.push(
      `\tif ${hasParams(page) ? "params" : "_"}, ok := match(${q(path)}, path); ok {\n\t\treturn layout(${page.params.length > 0 ? `${fn}(params)` : `${fn}(nil)`})\n\t}`,
    );
    checks.push({ path: path.replace(/:[A-Za-z0-9_]+/g, "1"), want: headline });
  });

  const header = [`"# " + ${q(`${app.look.logo ? `${app.look.logo} ` : ""}${app.title}`)}`];
  if (app.look.tagline) header.push(q(`*${app.look.tagline}*`));

  const importBlock = aliases.size === 0
    ? 'import "strings"'
    : `import (\n\t"strings"\n${[...aliases].map(([path, alias]) => `\t${alias} ${q(path)}`).join("\n")}\n)`;
  const liveHelpers = aliases.size === 0 ? "" : `
// embed shows another realm's own page inside this one. Its relative links are pointed back at that realm, its
// headings move one level down so they sit under this page's, and a failure there shows a note instead of
// taking this whole page down.
func embed(read func() string, realm string) (out string) {
	defer func() {
		if r := recover(); r != nil {
			out = "*This part could not be loaded right now.*"
		}
	}()
	base := strings.TrimPrefix(realm, "gno.land")
	return demote(strings.ReplaceAll(read(), "](:", "](" + base + ":"))
}

func demote(md string) string {
	lines := strings.Split(md, "\\n")
	inCode := false
	for i, line := range lines {
		if strings.HasPrefix(line, "\`\`\`") {
			inCode = !inCode
			continue
		}
		n := 0
		for n < len(line) && line[n] == '#' {
			n++
		}
		if !inCode && n > 0 && n < 6 && n < len(line) && line[n] == ' ' {
			lines[i] = "#" + line
		}
	}
	return strings.Join(lines, "\\n")
}
`;
  const code = `package ${name}

${importBlock}

// ${oneLine(app.title)}: the front page of this app, served by the realm itself.
// Generated by PilotStudio from the app's blueprint. Open it at https://gno.land${"/r/<address>/" + name} once deployed.

const realmPath = "gno.land/r/demo/${name}"

// self is a link to a page of this realm; the home page is the realm's own address.
func self(path string) string {
	base := strings.TrimPrefix(realmPath, "gno.land")
	if path == "" {
		return base
	}
	return base + ":" + path
}

// view is a link to a page of another realm. An empty sub path is that realm's own front page.
func view(realm, sub string) string {
	base := strings.TrimPrefix(realm, "gno.land")
	if sub == "" {
		return base
	}
	return base + ":" + sub
}

// tx is a link to the page where a function of another realm is called from the wallet.
func tx(realm, fn string) string {
	return strings.TrimPrefix(realm, "gno.land") + "$help&func=" + fn
}

func link(label, url string) string {
	return "[" + label + "](" + url + ")"
}
${liveHelpers}
// match compares a page path such as "campaign/7" with a pattern such as "campaign/:id" and returns the values.
func match(pattern, path string) ([]string, bool) {
	want := strings.Split(pattern, "/")
	got := strings.Split(path, "/")
	if len(want) != len(got) {
		return nil, false
	}
	var values []string
	for i, part := range want {
		if strings.HasPrefix(part, ":") {
			if got[i] == "" {
				return nil, false
			}
			values = append(values, got[i])
		} else if part != got[i] {
			return nil, false
		}
	}
	return values, true
}

// layout puts the app's name and menu above and a footer below every page.
func layout(body string) string {
	top := []string{
${[...header, ...chrome].map((p) => `\t\t${p},`).join("\n")}
	}
	return strings.Join(top, "\\n\\n") + "\\n\\n---\\n\\n" + body + "\\n\\n---\\n\\n*Served by this realm on gno.land. Made with PilotStudio.*\\n"
}

func Render(path string) string {
	path = strings.Trim(path, "/")
${routes.join("\n")}
	return layout("## Page not found\\n\\nThere is no page called " + "\\"" + path + "\\"" + ". Try the menu above.")
}

${pageFns.join("\n\n")}
`;

  const test = aliases.size > 0 ? `package ${name}\n` : `package ${name}

import (
	"strings"
	"testing"
)

func contains(t *testing.T, where, got string, wants ...string) {
	for _, want := range wants {
		if !strings.Contains(got, want) {
			t.Fatalf("%s should contain %q, got:\\n%s", where, want, got)
		}
	}
}

func TestEveryPageRenders(t *testing.T) {
${checks.map((c) => `\tcontains(t, ${q(`page ${c.path || "(home)"}`)}, Render(${q(c.path)}), ${q(app.title)}, ${q(c.want)})`).join("\n")}
}

func TestAddressesWithSlashesStillWork(t *testing.T) {
	contains(t, "home with slashes", Render("/"), ${q(app.title)})
}

func TestAnUnknownPageSaysSo(t *testing.T) {
	contains(t, "unknown page", Render("no/such/page"), "Page not found", ${q(app.title)})
}

func TestLinksPointAtThisRealm(t *testing.T) {
	if !strings.HasPrefix(self("x"), "/r/") || !strings.HasSuffix(self("x"), ":x") {
		t.Fatalf("self link is %q", self("x"))
	}
	if tx("gno.land/r/demo/other", "Do") != "/r/demo/other$help&func=Do" {
		t.Fatalf("tx link is %q", tx("gno.land/r/demo/other", "Do"))
	}
}
`;
  if (aliases.size > 0) notes.add("This page imports the realms it reads, so it can only be checked against the chain: the deploy script skips the local test and uses a simulated deploy instead.");
  return { name, code, test, notes: [...notes], imports: [...aliases.keys()] };
}
