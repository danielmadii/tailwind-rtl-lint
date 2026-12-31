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

describe("ICU plural categories", () => {
  const warnings = checkLocales(dir("plurals"));
  const selectors = summary("plural-selectors");
  it("skips French million-only many but always requires other, even for Polish", () => {
    assert.ok(!selectors.some((s) => s.includes(" fr:")));
    assert.ok(selectors.includes('locales/plural-categories pl: "books" is missing plural categories for n: other'));
  });
  it("still requires Russian one for 21 and Latvian zero for 10 despite =1 and =0", () => {
    assert.ok(selectors.includes('locales/plural-categories ru: "books" is missing plural categories for n: one'));
    assert.ok(selectors.includes('locales/plural-categories lv: "books" is missing plural categories for n: zero'));
  });
  it("reports missing categories for the target locale, including regional tags", () => {
    const items = warnings.filter((d) => d.message.includes('"items"'));
    assert.deepEqual(items.map((d) => d.message), [
      'ar: "items" is missing plural categories for count: zero, two, few, many',
      'pl_PL: "items" is missing plural categories for count: few, many',
    ]);
    assert.ok(warnings.every((d) => d.rule === "locales/plural-categories" && d.severity === "warning" && !d.fix));
    assert.ok(items.every((d) => d.line === 2));
  });
  it("checks each nested plural without borrowing selectors from another level", () => {
    assert.deepEqual(warnings.filter((d) => d.message.includes('"nested"')).map((d) => d.message).sort(), [
      'ar: "nested" is missing plural categories for a: zero, two, few, many',
      'ar: "nested" is missing plural categories for b: one',
    ]);
  });
  it("accepts exact matches and ignores quoted literals, select and selectordinal", () => {
    assert.ok(!warnings.some((d) => /"exact"|"literal"/.test(d.message)));
  });
  it("keeps exact values separate from categories when the count is offset", () => {
    assert.deepEqual(warnings.filter((d) => d.message.includes('"offset"')).map((d) => d.message), [
      'ar: "offset" is missing plural categories for n: one',
    ]);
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
