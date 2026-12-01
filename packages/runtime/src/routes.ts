import type { RuntimeApp, RuntimePage } from "./types.js";

export interface RouteMatch {
  page: RuntimePage;
  params: Record<string, string>;
}

function segments(route: string): string[] {
  return route.split("/").filter((s) => s !== "");
}

/** Static segments beat parameters: `/campaign/new` is preferred over `/campaign/:id`. */
function specificity(route: string): number {
  return segments(route).reduce((score, s) => score * 2 + (s.startsWith(":") ? 0 : 1), 1);
}

export function matchRoute(app: Pick<RuntimeApp, "pages">, pathname: string): RouteMatch | undefined {
  const path = segments(pathname.split("?")[0]?.split("#")[0] ?? "");
  const candidates = [...app.pages].sort((a, b) => specificity(b.route) - specificity(a.route));
  for (const page of candidates) {
    const pattern = segments(page.route);
    if (pattern.length !== path.length) continue;
    const params: Record<string, string> = Object.create(null) as Record<string, string>;
    let matched = true;
    for (const [i, part] of pattern.entries()) {
      const actual = path[i] as string;
      if (part.startsWith(":")) {
        try {
          params[part.slice(1)] = decodeURIComponent(actual);
        } catch {
          matched = false;
          break;
        }
      } else if (part !== actual) {
        matched = false;
        break;
      }
    }
    if (matched) return { page, params: { ...params } };
  }
  return undefined;
}

/** Fills a route's parameters. Throws if one is missing. Values are percent-encoded, so `/` cannot escape a segment. */
export function buildPath(route: string, params: Readonly<Record<string, string | number>> = {}): string {
  const built = segments(route).map((part) => {
    if (!part.startsWith(":")) return part;
    const name = part.slice(1);
    if (!Object.hasOwn(params, name)) throw new Error(`Missing route parameter "${name}" for ${route}.`);
    return encodeURIComponent(String(params[name]));
  });
  return `/${built.join("/")}`;
}
