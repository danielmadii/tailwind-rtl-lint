import { describe, it, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkLocales, loadLocales } from "../src/locales.ts";

function fixtures(t: TestContext, files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "rtl-locales-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [file, source] of Object.entries(files)) {
    const path = join(dir, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, source);
  }
  return dir;
}

describe("YAML locales", () => {
  it("compares a Rails translation to JSON and reports the YAML source line", (t) => {
    const dir = fixtures(t, {
      "en.json": JSON.stringify({ nav: { home: "Home", hello: "Hello {name}" } }),
      "ar.yml": "---\r\nar:\r\n  nav:\r\n    home: الرئيسية\r\n    hello: مرحبا # greeting\r\n",
    });
    const issues = checkLocales(dir);
    assert.deepEqual(issues.map((d) => [d.rule, d.line]), [["locales/placeholder-mismatch", 5]]);
    assert.match(issues[0]!.message, /"nav.hello"/);
    assert.ok(issues[0]!.file.endsWith("ar.yml"));
  });

  it("keeps quoted punctuation, escapes and non-matching top-level keys", (t) => {
    const dir = fixtures(t, {
      "fr.yaml": `messages:
  "a:b": 'L''accueil #1' # note
  'quote': "dire \\"oui\\""
  url: https://example.org/page#title
  empty: ""
`,
    });
    const fr = loadLocales(dir).get("fr")!;
    assert.equal(fr.get("messages.a:b")?.value, "L'accueil #1");
    assert.equal(fr.get("messages.quote")?.value, 'dire "oui"');
    assert.equal(fr.get("messages.url")?.value, "https://example.org/page#title");
    assert.equal(fr.get("messages.empty")?.value, "");
  });

  it("reads literal and folded blocks in namespace folders", (t) => {
    const dir = fixtures(t, {
      "en/common.yaml": `intro: |
  Hello {name}
  # Welcome
body: >-
  A long
  paragraph.

  More.
next: End
`,
      "ar/common.yml": "intro: مرحباً {name}\nbody: نص\nnext: نهاية\n",
    });
    const en = loadLocales(dir).get("en")!;
    assert.equal(en.get("common.intro")?.value, "Hello {name}\n# Welcome\n");
    assert.equal(en.get("common.body")?.value, "A long paragraph.\nMore.");
    assert.equal(en.get("common.next")?.value, "End");
    assert.deepEqual(checkLocales(dir), []);
  });

  it("identifies unsupported input by file and line", (t) => {
    for (const value of ["&title Hello", "*title", "!tag text", "{a: b}", "[x, y]", "'unfinished"]) {
      const dir = fixtures(t, { "en.yml": `en:\n  title: ${value}\n` });
      assert.throws(() => loadLocales(dir), /en\.yml:2: unsupported YAML/);
    }
  });
});
