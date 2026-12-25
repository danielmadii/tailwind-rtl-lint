import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { checkLocales, placeholders } from "../src/locales.ts";

const dir = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const summary = (name: string, opts = {}) => checkLocales(dir(name), opts).map((d) => `${d.rule} ${d.message}`);

describe("placeholders", () => {
  it("recognises the common interpolation syntaxes", () => {
    assert.deepEqual(placeholders("Hi {name}, {{count}} new, %s and %1$d, :user"), ["%1$d", "%s", ":user", "count", "name"]);
    assert.deepEqual(placeholders("{count, plural, one {# item} other {# items}}"), ["count"]);
    assert.deepEqual(placeholders("Time: 10:30, https://x.io"), []);
  });
});

describe("namespaced folders (en/common.json)", () => {
  const found = summary("locales");
  it("finds missing keys, extra keys and dropped placeholders", () => {
    assert.ok(found.includes(`locales/missing-key ar: missing "common.cta" (en: "Book now")`));
    assert.ok(found.includes(`locales/extra-key ar: "common.old" is not in en`));
    assert.ok(found.includes(`locales/placeholder-mismatch ar: "common.title" has placeholders [] but en has [name]`));
  });
  it("flags Arabic values with no Arabic script as untranslated", () => {
    assert.ok(found.includes(`locales/untranslated ar: "common.nav.settings" has no ar script, looks untranslated: "Settings"`));
  });
  it("accepts ICU plurals with extra Arabic categories", () => {
    assert.ok(!found.some((f) => f.includes("common.items")));
  });
  it("lets --allow-same exempt brand names", () => {
    assert.ok(found.some((f) => f.includes("common.brand")));
    assert.ok(!summary("locales", { allowSame: ["common.brand"] }).some((f) => f.includes("common.brand")));
  });
});

describe("flat files (en.json)", () => {
  const found = summary("flat");
  it("flags values identical to the base in non-RTL locales", () => {
    assert.ok(found.includes(`locales/untranslated fr: "save" is identical to en: "Save"`));
  });
  it("flags renamed placeholders and empty values", () => {
    assert.ok(found.includes(`locales/placeholder-mismatch fr: "hello" has placeholders [nom] but en has [name]`));
    assert.ok(found.includes(`locales/empty-value he: "url" is empty`));
  });
  it("passes a correct Hebrew translation", () => {
    assert.ok(!found.some((f) => f.startsWith("locales/") && f.includes(`he: "save"`)));
  });
  it("reports a clear error for an unknown base locale", () => {
    assert.throws(() => checkLocales(dir("flat"), { base: "de" }), /base locale "de" not found .*found: en, fr, he/);
  });
});
