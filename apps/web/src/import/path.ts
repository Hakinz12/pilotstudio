/**
 * Turns whatever a person pastes into a realm path: a plain path, a path starting with /r/ or r/,
 * or a link copied from a Gno explorer such as https://onyx.testnets.gno.land/r/g1abc/crowdfund?help.
 * Returns undefined when it does not look like a realm.
 */
export function normalizeRealmPath(input: string): string | undefined {
  let text = input.trim();
  if (text === "") return undefined;
  const url = /^https?:\/\/[^/]+\/(r\/.*)$/i.exec(text);
  if (url) text = `gno.land/${url[1]}`;
  else if (/^\/?r\//.test(text)) text = `gno.land/${text.replace(/^\//, "")}`;
  text = text.replace(/[?#].*$/, "").replace(/:.*$/, "").replace(/\/+$/, "");
  return /^gno\.land\/r\/[a-z0-9_]+(\/[a-z0-9_]+)+$/.test(text) ? text : undefined;
}
