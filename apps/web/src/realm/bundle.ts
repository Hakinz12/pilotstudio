/** What the AI drafted for a realm. */
export interface Draft {
  name: string;
  summary: string;
  code: string;
  test: string;
  /** Deployed realms the code imports. `gno test` cannot fetch them, so the chain's own check stands in for it. */
  imports?: string[];
}

/** A heredoc terminator that does not appear in the text, so the text can never end the heredoc early. */
function terminator(base: string, text: string): string {
  let t = base;
  while (text.split("\n").some((line) => line === t)) t += "_X";
  return t;
}

/**
 * A single bash script that writes the realm's files, runs `gno test`, and only then deploys. A copy of the
 * files is kept in ./realm-<name> so they can be committed. DRY=1 simulates the deploy and sends nothing.
 */
export function deployScript(draft: Draft): string {
  const { name } = draft;
  const mod = `module = "gno.land/r/demo/${name}"\ngno = "0.9"`;
  const parts = [
    { file: "gnomod.toml", text: mod, tag: terminator("PS_GNOMOD", mod) },
    { file: `${name}.gno`, text: draft.code.replace(/\s+$/, ""), tag: terminator("PS_CODE", draft.code) },
    { file: `${name}_test.gno`, text: draft.test.replace(/\s+$/, ""), tag: terminator("PS_TEST", draft.test) },
  ];
  const writes = parts.map((p) => `cat > "$work/${p.file}" <<'${p.tag}'\n${p.text}\n${p.tag}`).join("\n");
  return `#!/usr/bin/env bash
# Written by PilotStudio. Realm "${name}": ${draft.imports && draft.imports.length > 0 ? "checked by a simulated deploy on the chain, then deployed" : "tested first and deployed only if the tests pass"}.
#   bash realm-${name}.sh <your g1 address> <your gnokey key name>
#   DRY=1 bash realm-${name}.sh <g1 address> <key>      tests and simulates, deploys nothing
set -euo pipefail
[ "$#" -eq 2 ] || { echo "Usage: bash $0 <g1 address> <gnokey key name>" >&2; exit 1; }
addr="$1"; key="$2"
case "$addr" in g1*) ;; *) echo "The address should start with g1" >&2; exit 1 ;; esac

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
${writes}

mkdir -p "./realm-${name}" && cp "$work"/* "./realm-${name}/"
path="gno.land/r/$addr/${name}"
sed -i "s#gno.land/r/demo/${name}#$path#g" "$work/gnomod.toml" "$work"/*.gno

cd "$work"
${
    draft.imports && draft.imports.length > 0
      ? `echo "== gno test skipped ($path)"
echo "This realm reads ${draft.imports.length === 1 ? "a realm" : "realms"} that only exist on the chain (${draft.imports.join(", ")}), so it cannot be tested on this computer."
echo "The simulated deploy below checks it against the real ${draft.imports.length === 1 ? "one" : "ones"} instead."`
      : `echo "== gno test ($path)"
gno test ./... -v`
  }

flags=(-pkgpath "$path" -pkgdir . -gas-fee 35000ugnot -gas-wanted 35000000 -chainid onyx-1 -remote https://rpc.onyx.testnets.gno.land:443)
if [ "\${DRY:-}" = "1" ]; then
  echo "== simulate only (nothing is deployed)"
  gnokey maketx addpkg "\${flags[@]}" -simulate only "$key"
else
  echo "== deploy"
  gnokey maketx addpkg "\${flags[@]}" "$key"
  echo
  echo "Deployed. In PilotStudio use Import realm with:"
  echo "  $path"
fi
`;
}

export const realmPathFor = (address: string, name: string): string => `gno.land/r/${address}/${name}`;
export const isG1 = (s: string): boolean => /^g1[a-z0-9]{30,60}$/.test(s);
export const scriptName = (name: string): string => `realm-${name}.sh`;

export const EXAMPLES = [
  "A bulletin board where anyone can post a note and only the owner can delete notes",
  "A raffle: people buy a ticket for 1 GNOT, the owner draws a winner who gets the pot",
  "A simple membership list the owner approves",
];
