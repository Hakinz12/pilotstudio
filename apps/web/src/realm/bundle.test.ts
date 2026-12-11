/// <reference types="node" />
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { deployScript, isG1, realmPathFor, type Draft } from "./bundle";

const draft: Draft = {
  name: "notes",
  summary: "Notes.",
  code: 'package notes\n\nfunc Render(_ string) string {\n\treturn "# Notes \\"quoted\\" $HOME `tick`"\n}\n',
  test: 'package notes\n\nimport "testing"\n\nfunc TestX(t *testing.T) {}\n',
};

test("the script is valid bash and writes the files exactly as drafted", () => {
  const dir = mkdtempSync(join(tmpdir(), "ps-"));
  const file = join(dir, "realm.sh");
  writeFileSync(file, deployScript(draft));
  execFileSync("bash", ["-n", file]);
  // Run only up to the file writes: stub out gno and gnokey so nothing is tested or sent.
  const bin = join(dir, "bin");
  execFileSync("mkdir", ["-p", bin]);
  for (const tool of ["gno", "gnokey"]) {
    writeFileSync(join(bin, tool), '#!/bin/sh\necho "$0 $@" >> "$STUB_LOG"\n', { mode: 0o755 });
  }
  const log = join(dir, "log");
  execFileSync("bash", [file, "g1abcdefghijklmnopqrstuvwxyz0123", "mykey"], { cwd: dir, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, STUB_LOG: log } });
  expect(readFileSync(join(dir, "realm-notes", "notes.gno"), "utf8")).toBe(draft.code);
  expect(readFileSync(join(dir, "realm-notes", "notes_test.gno"), "utf8")).toBe(draft.test);
  const calls = readFileSync(log, "utf8");
  expect(calls).toContain("gno test");
  expect(calls).toContain("gnokey maketx addpkg");
  expect(calls).toContain("gno.land/r/g1abcdefghijklmnopqrstuvwxyz0123/notes");
});

test("dry run deploys nothing and a bad address is refused", () => {
  const dir = mkdtempSync(join(tmpdir(), "ps-"));
  const file = join(dir, "realm.sh");
  writeFileSync(file, deployScript(draft));
  const bin = join(dir, "bin");
  execFileSync("mkdir", ["-p", bin]);
  for (const tool of ["gno", "gnokey"]) writeFileSync(join(bin, tool), '#!/bin/sh\necho "$0 $@" >> "$STUB_LOG"\n', { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, STUB_LOG: join(dir, "log") };
  execFileSync("bash", [file, "g1abcdefghijklmnopqrstuvwxyz0123", "k"], { cwd: dir, env: { ...env, DRY: "1" } });
  expect(readFileSync(join(dir, "log"), "utf8")).toContain("-simulate only");
  expect(() => execFileSync("bash", [file, "bad", "k"], { cwd: dir, env, stdio: "pipe" })).toThrow();
});

test("code that contains the heredoc end marker cannot break the script", () => {
  const tricky = { ...draft, code: draft.code + "// x\nPS_CODE\n// y\n" };
  const dir = mkdtempSync(join(tmpdir(), "ps-"));
  const file = join(dir, "realm.sh");
  writeFileSync(file, deployScript(tricky));
  const bin = join(dir, "bin");
  execFileSync("mkdir", ["-p", bin]);
  for (const tool of ["gno", "gnokey"]) writeFileSync(join(bin, tool), "#!/bin/sh\n", { mode: 0o755 });
  execFileSync("bash", [file, "g1abcdefghijklmnopqrstuvwxyz0123", "k"], { cwd: dir, env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  expect(readFileSync(join(dir, "realm-notes", "notes.gno"), "utf8").trimEnd()).toBe(tricky.code.trimEnd());
});

test("address and path helpers", () => {
  expect(isG1("g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw")).toBe(true);
  expect(isG1("0x123")).toBe(false);
  expect(realmPathFor("g1x", "notes")).toBe("gno.land/r/g1x/notes");
});
