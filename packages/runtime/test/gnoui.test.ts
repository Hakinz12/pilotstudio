import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyBlueprintPatch, nodesOfType, sequentialIds } from "@pilotstudio/blueprint";
import { compileBlueprint, generateGnoUi, gnoPackageName } from "../src/index.js";
import { crowdfund } from "./helpers.js";

function designed() {
  const bp = crowdfund();
  const home = nodesOfType(bp, "page").find((p) => p.props.route === "/")!;
  const create = nodesOfType(bp, "page").find((p) => p.props.route === "/create")!;
  const app = nodesOfType(bp, "application")[0]!;
  const r = applyBlueprintPatch(
    bp,
    {
      ops: [
        { op: "updateNode", id: app.id, props: { title: 'Q"uote \\ Fund [x]', logo: "✦", tagline: "Back it" } },
        { op: "createNode", ref: "$h", type: "component", name: "Banner", props: { kind: "hero", label: 'Say "hi" \\ [now]', body: "Line one\nLine two", cta: "Go [now]" } },
        { op: "createNode", ref: "$c", type: "component", name: "Notice", props: { kind: "callout", label: "Careful", body: "Two\nlines", tone: "warning" } },
        { op: "createNode", ref: "$i", type: "component", name: "Pic", props: { kind: "image", label: "A pic", image: "https://github.com/x.png" } },
        { op: "createEdge", type: "renders", source: home.id, target: "$h", props: { order: 0 } },
        { op: "createEdge", type: "navigatesTo", source: "$h", target: create.id, props: {} },
        { op: "createEdge", type: "renders", source: home.id, target: "$c", props: { order: 1 } },
        { op: "createEdge", type: "renders", source: home.id, target: "$i", props: { order: 2 } },
      ],
    },
    { ids: sequentialIds() },
  );
  if (!r.ok) throw r.error;
  const c = compileBlueprint(r.blueprint);
  if (!c.ok) throw new Error("compile");
  return c.app;
}

describe("gnoPackageName", () => {
  it("makes a valid, short, lower-case package name", () => {
    expect(gnoPackageName("Fundlight")).toBe("fundlight_ui");
    expect(gnoPackageName("My Cool App!")).toBe("my_cool_app_ui");
    expect(gnoPackageName("123 Go")).toBe("app_123_go_ui");
    expect(gnoPackageName("✦✦")).toBe("app_ui");
    expect(gnoPackageName("A".repeat(60))).toMatch(/^a{24}_ui$/);
  });
});

describe("generateGnoUi", () => {
  const ui = generateGnoUi(designed());

  it("routes every page, home first, with route parameters", () => {
    expect(ui.code).toContain('match("", path)');
    expect(ui.code).toContain('match("campaign/:id", path)');
    expect(ui.code).toContain('match("create", path)');
    expect(ui.code).toContain("func Render(path string) string");
  });

  it("uses only the strings and testing packages, so gno test can run it anywhere", () => {
    expect(ui.code.match(/^import .*$/gm)).toEqual(['import "strings"']);
    expect(ui.test).toContain('"testing"');
  });

  it("writes the app's design and content as Markdown", () => {
    expect(ui.code).toContain('"## Say \\"hi\\" \\\\ [now]"'.slice(0, 0) + 'Say \\"hi\\" \\\\ [now]');
    expect(ui.code).toContain("Line one\\nLine two");
    expect(ui.code).toContain("[!WARNING] Careful\\n> Two\\n> lines");
    expect(ui.code).toContain('"![" + "A pic" + "](" + "https://github.com/x.png" + ")"');
    expect(ui.code).toContain('"# " + "✦ Q\\"uote');
  });

  it("quotes hostile text safely: no raw quote, backslash or newline can end a Go string early", () => {
    const strings = [...ui.code.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)];
    expect(strings.length).toBeGreaterThan(10);
    expect(ui.code).toContain('Q\\"uote \\\\ Fund');
    expect(ui.code).toContain("Go \\\\[now\\\\]");
    for (const line of ui.code.split("\n").filter((l) => !l.trimStart().startsWith("//"))) {
      const stripped = line.replace(/"(?:[^"\\]|\\.)*"/g, "");
      expect(stripped, line).not.toContain('"');
    }
  });

  it("a title with a line break cannot turn text into code", () => {
    const app = designed();
    const evil = generateGnoUi({ ...app, title: "Nice\nfunc init() { panic(1) }" });
    expect(evil.code.split("\n").some((l) => l.startsWith("func init"))).toBe(false);
    expect(evil.code).toContain("// Nice func init()");
  });

  it("links transactions to the function page of the app's own realm, and says so in the notes", () => {
    expect(ui.code).toContain('tx("gno.land/r/');
    expect(ui.code).toContain('"$help&func=" + fn');
    expect(ui.notes.join(" ")).toMatch(/wallet signs/);
    expect(ui.notes.join(" ")).toMatch(/Live data is not copied/);
  });

  it("leaves out links that need a route parameter instead of producing a broken one", () => {
    expect(ui.code).not.toContain('self("campaign/:id")');
  });

  it("the generated Go compiles and its own tests pass (checked with the Go tool when it is installed)", () => {
    const go = spawnSync("go", ["version"]);
    if (go.status !== 0) return;
    const dir = mkdtempSync(join(tmpdir(), "gnoui-"));
    writeFileSync(join(dir, "go.mod"), `module ${ui.name}\n\ngo 1.21\n`);
    writeFileSync(join(dir, `${ui.name}.go`), ui.code);
    writeFileSync(join(dir, `${ui.name}_test.go`), ui.test);
    const out = execFileSync("go", ["test", "./..."], { cwd: dir, encoding: "utf8", env: { ...process.env, GOFLAGS: "-mod=mod" } });
    expect(out).toContain("ok");
  });
});

describe("generateGnoUi with live data", () => {
  const app = designed();
  const ui = generateGnoUi(app, { live: true });

  it("imports each realm the app reads, once, and says it cannot be tested locally", () => {
    expect(ui.imports).toHaveLength(1);
    expect(ui.imports[0]).toMatch(/^gno\.land\/r\/[a-z0-9]+\/crowdfund$/);
    expect(ui.code).toContain(`data1 "${ui.imports[0]}"`);
    expect(ui.code.match(/data1 "/g)).toHaveLength(1);
    expect(ui.notes.join(" ")).toMatch(/simulated deploy/);
    expect(ui.test).toBe(`package ${ui.name}\n`);
  });

  it("shows the realm's own page: the list on the home page, and the page for the id on the detail page", () => {
    expect(ui.code).toContain('embed(func() string { return data1.Render("") }');
    expect(ui.code).toContain("data1.Render(params[0])");
    expect(ui.code).toContain("func page2(params []string) string");
  });

  it("the static version stays self-contained", () => {
    const plain = generateGnoUi(app);
    expect(plain.imports).toEqual([]);
    expect(plain.code).not.toContain("embed(");
    expect(plain.code.match(/^import .*$/gm)).toEqual(['import "strings"']);
  });

  it("works with the Go tool against a stand-in for the realm (checked when Go is installed)", () => {
    const go = spawnSync("go", ["version"]);
    if (go.status !== 0) return;
    const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
    const dir = mkdtempSync(join(tmpdir(), "gnoui-live-"));
    const dep = join(dir, "dep");
    mkdirSync(dep);
    const realm = ui.imports[0]!;
    writeFileSync(join(dep, "go.mod"), `module ${realm}\n\ngo 1.21\n`);
    writeFileSync(join(dep, "crowdfund.go"), readFileSync(join(fixtures, "live_realm.go.txt"), "utf8"));
    writeFileSync(join(dir, "go.mod"), `module ${ui.name}\n\ngo 1.21\n\nrequire ${realm} v0.0.0\n\nreplace ${realm} => ./dep\n`);
    writeFileSync(join(dir, `${ui.name}.go`), ui.code);
    writeFileSync(join(dir, `${ui.name}_test.go`), readFileSync(join(fixtures, "live_test.go.txt"), "utf8").replaceAll("PKG", ui.name));
    const out = execFileSync("go", ["test", "./..."], { cwd: dir, encoding: "utf8", env: { ...process.env, GOFLAGS: "-mod=mod" } });
    expect(out).toContain("ok");
  });
});
