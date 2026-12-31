import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const run = (cwd: string, ...args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8" });

function project(): string {
  const dir = mkdtempSync(join(tmpdir(), "rtl-"));
  mkdirSync(join(dir, "src"));
  mkdirSync(join(dir, "node_modules", "pkg"), { recursive: true });
  writeFileSync(join(dir, "src", "page.tsx"), `export const P = () => <div className="ml-4 space-x-2">x</div>;\n`);
  writeFileSync(join(dir, "src", "page.stories.tsx"), `<div className="ml-4" />`);
  writeFileSync(join(dir, "src", "app.css"), `.a { margin-left: 0 }\n`);
  writeFileSync(join(dir, "node_modules", "pkg", "x.css"), `.a { margin-left: 0 }`);
  return dir;
}

describe("cli", () => {
  it("lints the current directory, skips node_modules, and exits 1", () => {
    const dir = project();
    const r = run(dir);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /src[\\/]page\.tsx[\s\S]*ml-4 → ms-4/);
    assert.match(r.stdout, /src[\\/]app\.css[\s\S]*margin-left → margin-inline-start/);
    assert.doesNotMatch(r.stdout, /node_modules/);
    assert.match(r.stdout, /4 problems \(3 errors, 1 warning\)/);
  });

  it("follows the Tailwind version each file resolves to, or --tailwind", () => {
    const dir = mkdtempSync(join(tmpdir(), "rtl-"));
    mkdirSync(join(dir, "old", "node_modules", "tailwindcss"), { recursive: true });
    writeFileSync(join(dir, "old", "node_modules", "tailwindcss", "package.json"), JSON.stringify({ name: "tailwindcss", version: "3.4.17" }));
    writeFileSync(join(dir, "old", "a.tsx"), `<i className="left-0" />`);
    mkdirSync(join(dir, "new"));
    writeFileSync(join(dir, "new", "a.tsx"), `<i className="left-0" />`);
    const out = run(dir).stdout;
    assert.match(out, /old[\\/]a\.tsx\n.*left-0 → start-0/);
    assert.match(out, /new[\\/]a\.tsx\n.*left-0 → inset-s-0/);
    assert.match(run(dir, "--tailwind", "4.0.0", "new").stdout, /left-0 → start-0/);
  });

  it("--ignore skips matching files", () => {
    const r = run(project(), "--ignore", "**/*.stories.tsx");
    assert.match(r.stdout, /3 problems/);
  });

  it("--fix rewrites files and leaves only unfixable warnings", () => {
    const dir = project();
    const r = run(dir, "--fix");
    assert.equal(readFileSync(join(dir, "src", "page.tsx"), "utf8"), `export const P = () => <div className="ms-4 space-x-2">x</div>;\n`);
    assert.equal(readFileSync(join(dir, "src", "app.css"), "utf8"), `.a { margin-inline-start: 0 }\n`);
    assert.equal(r.status, 0, "warnings alone don't fail the run");
    assert.match(r.stdout, /Fixed 3 problems/);
  });

  it("--max-warnings 0 fails on warnings", () => {
    const dir = project();
    run(dir, "--fix");
    assert.equal(run(dir, "--max-warnings", "0").status, 1);
  });

  it("prints GitHub annotations and JSON", () => {
    const dir = project();
    assert.match(run(dir, "--format", "github").stdout, /^::error file=src[\\/]app\.css,line=1,col=6,title=css\/physical-property::margin-left/m);
    const json = JSON.parse(run(dir, "--format", "json").stdout);
    assert.equal(json.length, 4);
    assert.equal(json[0].fixable, true);
  });

  it("checks locales", () => {
    const fixtures = fileURLToPath(new URL("./fixtures/flat", import.meta.url));
    const r = run(process.cwd(), "locales", fixtures, "--quiet");
    assert.equal(r.status, 1);
    assert.match(r.stdout, /placeholder-mismatch/);
    assert.doesNotMatch(r.stdout, /\bwarning {2}/, "--quiet hides warning rows");
  });

  it("exits 2 on usage errors", () => {
    assert.equal(run(process.cwd(), "--format", "xml").status, 2);
    assert.equal(run(process.cwd(), "locales").status, 2);
  });

  it("loads rtl-lint.config.json and lets CLI flags override it", () => {
    const dir = project();
    writeFileSync(
      join(dir, "rtl-lint.config.json"),
      JSON.stringify({
        ignore: ["**/*.stories.tsx"],
        format: "json",
        maxWarnings: 0,
      }),
    );
    const fromConfig = run(dir);
    assert.equal(fromConfig.status, 1);
    const parsed = JSON.parse(fromConfig.stdout);
    assert.equal(parsed.length, 3, "ignore from config skips stories file");

    // CLI flags override config values (--format text and --ignore overriding config ignore)
    const overridden = run(dir, "--format", "text", "--ignore", "**/*.css");
    assert.match(overridden.stdout, /page\.stories\.tsx/);
    assert.doesNotMatch(overridden.stdout, /app\.css/);

    // maxWarnings: 0 from config fails on remaining warning after --fix
    run(dir, "--fix");
    assert.equal(run(dir).status, 1);
    assert.equal(run(dir, "--max-warnings", "5").status, 0);
  });

  it("falls back to package.json tailwind-rtl-lint key and supports locales config", () => {
    const dir = mkdtempSync(join(tmpdir(), "rtl-"));
    mkdirSync(join(dir, "messages"));
    writeFileSync(join(dir, "messages", "en.json"), JSON.stringify({ brand: "Acme", hello: "Hello" }));
    writeFileSync(join(dir, "messages", "ar.json"), JSON.stringify({ brand: "Acme", hello: "مرحبا" }));
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        name: "demo",
        "tailwind-rtl-lint": {
          locales: { dir: "messages", base: "en", allowSame: ["brand"] },
        },
      }),
    );
    const r = run(dir, "locales");
    assert.equal(r.status, 0, r.stdout + r.stderr);
  });

  it("exits 2 on unknown config keys while still allowing --help", () => {
    const dir = project();
    writeFileSync(join(dir, "rtl-lint.config.json"), JSON.stringify({ unknownKey: true }));
    const r = run(dir);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /unknown option "unknownKey"/);
    assert.equal(run(dir, "--help").status, 0);
  });
});
