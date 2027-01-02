import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { applyFixes, lintSource } from "../src/lint.ts";

const fix = (src: string, file: string) => applyFixes(src, lintSource(src, file).flatMap((d) => (d.fix ? [d.fix] : [])));

describe("CSS", () => {
  it("rewrites physical properties to logical ones", () => {
    const src = `.a {\n  margin-left: 4px;\n  padding-right: 1rem;\n  border-left-color: red;\n  border-top-right-radius: 4px;\n  left: 0;\n}`;
    assert.equal(
      fix(src, "a.css"),
      `.a {\n  margin-inline-start: 4px;\n  padding-inline-end: 1rem;\n  border-inline-start-color: red;\n  border-start-end-radius: 4px;\n  inset-inline-start: 0;\n}`,
    );
  });
  it("rewrites text-align, float and clear values", () => {
    assert.equal(fix(`.a{text-align:left;float: right;clear:left}`, "a.scss"), `.a{text-align:start;float: inline-end;clear:inline-start}`);
  });
  it("leaves selectors, comments, logical properties and centering alone", () => {
    const src = `.left:hover { margin-inline-start: 0 }\n/* margin-left: 2px */\n.c { position: absolute; left: 50%; transform: translateX(-50%); }`;
    assert.deepEqual(lintSource(src, "a.css"), []);
  });
  it("leaves symmetric pairs alone", () => {
    for (const body of [
      "left: 0; right: 0",
      "margin-right: auto; color: red; margin-left: auto",
      "border-left: 1px solid red; border-right: 1px solid red;",
      "border-top-left-radius: 4px; border-top-right-radius: 4px",
      "padding-left: 1rem; padding-left: 2ch; padding-right: 1rem; padding-right: 2ch",
      `content: "}"; left: 3%; right: 3%`,
      "left: 0; &:hover { color: red } right: 0",
    ]) {
      assert.deepEqual(lintSource(`.a { ${body} }`, "a.scss"), [], body);
    }
  });
  it("still reports sides that differ or belong to different rules", () => {
    for (const src of [
      ".a { left: 0; right: auto }",
      ".a { margin-left: 4px; margin-right: 4px !important }",
      ".a { left: 0 } .b { right: 0 }",
      ".a { left: 0; .b { right: 0 } }",
      ".a { border-top-left-radius: 4px; border-bottom-right-radius: 4px }",
      ".a { padding-left: 0; margin-right: 0 }",
    ]) {
      assert.equal(lintSource(src, "a.scss").length, 2, src);
    }
    assert.equal(lintSource(".a { left: 0; left: 8px; right: 0 }", "a.css").length, 3);
  });
  it("checks <style> blocks in Vue, Svelte, Astro and HTML", () => {
    for (const file of ["a.vue", "a.svelte", "a.astro", "a.html"]) {
      assert.equal(lintSource(`<template></template>\n<style scoped>\n.a { margin-right: 2px }\n</style>`, file)[0]?.line, 3, file);
    }
  });
  it("warns on background-position and transform-origin with left or right without an RTL override", () => {
    const src = `.hero { background-position: right center; }\n.bg { background-position-x: left; }\n.menu { transform-origin: top left; }`;
    const ds = lintSource(src, "a.css");
    assert.equal(ds.length, 3);
    assert.ok(ds.every((d) => d.rule === "css/directional-value" && d.severity === "warning" && !d.fix));
    assert.ok(ds.every((d) => d.message.includes("add a :dir(rtl) or [dir=rtl] override if the position is directional")));
  });
  it("stays quiet when the stylesheet has a :dir(rtl) or [dir=rtl] override or non-directional values", () => {
    assert.deepEqual(
      lintSource(`.hero { background-position: right center; }\n:dir(rtl) .hero { background-position: left center; }`, "a.css"),
      [],
    );
    assert.deepEqual(
      lintSource(`.menu { transform-origin: top left; }\n[dir="rtl"] .menu { transform-origin: top right; }`, "a.css"),
      [],
    );
    assert.deepEqual(
      lintSource(`.hero { background-position: center top; transform-origin: 50% 50%; background-position-x: var(--hero-left-offset); }`, "a.css"),
      [],
    );
  });
  it("ignores commented-out RTL overrides when checking directional values", () => {
    const ds = lintSource(`/* [dir="rtl"] .hero { background-position: left center; } */\n.hero { background-position: right center; }`, "a.css");
    assert.equal(ds.length, 1);
    assert.equal(ds[0]!.rule, "css/directional-value");
  });
});

describe("JSX inline styles", () => {
  it("rewrites camelCase properties and values", () => {
    assert.equal(
      fix(`<p style={{ marginLeft: 8, paddingRight: "1rem", textAlign: 'right', borderBottomLeftRadius: 2 }} />`, "a.tsx"),
      `<p style={{ marginInlineStart: 8, paddingInlineEnd: "1rem", textAlign: 'end', borderEndStartRadius: 2 }} />`,
    );
  });
  it("leaves symmetric pairs alone and reports the rest", () => {
    for (const style of ["left: 0, right: 0", "marginLeft: 'auto', top: 1, marginRight: 'auto'", "paddingLeft: pad(1, 2), paddingRight: pad(1, 2)"]) {
      assert.deepEqual(lintSource(`<p style={{ ${style} }} />`, "a.tsx"), [], style);
    }
    for (const style of ["left: 0, right: 8", "paddingLeft: pad(1, 2), paddingRight: pad(1, 3)", "...(a ? { left: 0 } : { right: 0 })"]) {
      assert.equal(lintSource(`<p style={{ ${style} }} />`, "a.tsx").length, 2, style);
    }
  });
  it("only looks inside style={{ }} objects", () => {
    assert.deepEqual(lintSource(`const pos = { left: 0, marginLeft: 2 };`, "a.ts"), []);
  });
});

describe("asymmetric physical shorthands", () => {
  it("converts all five four-value shorthands in block/inline order", () => {
    for (const prop of ["margin", "padding", "inset", "scroll-margin", "scroll-padding"]) {
      const source = `.a { ${prop}: 8px 16px 8px 24px; }`;
      const ds = lintSource(source, "a.css");
      assert.equal(ds.length, 1, prop);
      assert.equal(ds[0]!.rule, "css/physical-property");
      assert.equal(fix(source, "a.css"), `.a { ${prop}-block: 8px; ${prop}-inline: 24px 16px; }`);
    }
  });

  it("leaves symmetric and shorter forms alone", () => {
    const source = ".a { margin: 8px; padding: 8px 16px; scroll-margin: 8px 16px 12px; inset: 0 auto 8px auto; }";
    assert.deepEqual(lintSource(source, "a.css"), []);
  });

  it("keeps nested functions, important flags, spacing and offsets", () => {
    const source = ".a { padding: calc(1px + 2px) var(--r, 8px) 0 12px !important; }";
    const ds = lintSource(source, "a.css");
    assert.equal(ds[0]!.column, source.indexOf("padding") + 1);
    assert.equal(fix(source, "a.css"), ".a { padding-block: calc(1px + 2px) 0 !important; padding-inline: 12px var(--r, 8px) !important; }");
  });

  it("does not corrupt quoted text or remove comments when fixing", () => {
    const quoted = '.a { content: " padding: 1px 2px 3px 4px"; }';
    assert.deepEqual(lintSource(quoted, "a.css"), []);
    const commented = ".a { margin: 1px /* outer */ 2px 3px 4px; }";
    const ds = lintSource(commented, "a.css");
    assert.equal(ds.length, 1);
    assert.equal(ds[0]!.fix, undefined);
  });

  it("converts JSX literal values, including the first key", () => {
    const source = '<div style={{padding: "8px 16px 8px 24px", scrollMargin: \'1px 2px 3px 4px\'}} />';
    assert.ok(lintSource(source, "a.tsx").every((d) => d.rule === "style/physical-property"));
    assert.equal(fix(source, "a.tsx"), '<div style={{paddingBlock: "8px", paddingInline: "24px 16px", scrollMarginBlock: \'1px 3px\', scrollMarginInline: \'4px 2px\'}} />');
  });

  it("reports without fixing when JSX already has a logical shorthand", () => {
    const source = '<div style={{padding: "1px 2px 3px 4px", paddingBlock: "5px"}} />';
    const ds = lintSource(source, "a.tsx");
    assert.equal(ds.length, 1);
    assert.equal(ds[0]!.fix, undefined);
  });

  it("keeps the upstream symmetric-side suppression while reporting a shorthand", () => {
    const css = ".a { left: 0; right: 0; padding: 1px 2px 3px 4px; }";
    const jsx = '<div style={{ left: 0, right: 0, padding: "1px 2px 3px 4px" }} />';
    assert.equal(lintSource(css, "a.css").length, 1);
    assert.equal(lintSource(jsx, "a.tsx").length, 1);
    assert.equal(fix(css, "a.css"), ".a { left: 0; right: 0; padding-block: 1px 3px; padding-inline: 4px 2px; }");
    assert.equal(fix(jsx, "a.tsx"), '<div style={{ left: 0, right: 0, paddingBlock: "1px 3px", paddingInline: "4px 2px" }} />');
  });

  it("does not rewrite declaration-like custom payloads or malformed functions", () => {
    for (const source of [
      ".a { --label: padding: 1px 2px 3px 4px; }",
      ".a { --label: { padding: 1px 2px 3px 4px }; }",
      ".a { padding: 1px 2px 3px calc(4px; }",
    ]) assert.deepEqual(lintSource(source, "a.css"), []);
    const source = ".a { --label: { padding: 1px 2px 3px 4px }; padding: 1px 2px 3px 4px; }";
    assert.equal(fix(source, "a.css"), ".a { --label: { padding: 1px 2px 3px 4px }; padding-block: 1px 3px; padding-inline: 4px 2px; }");
  });

  it("also fixes quoted JSX keys and avoids introducing quoted duplicate keys", () => {
    const source = "<div style={{'padding': '1px 2px 3px 4px'}}/>";
    assert.equal(fix(source, "a.tsx"), "<div style={{'paddingBlock': '1px 3px', 'paddingInline': '4px 2px'}}/>");
    const duplicate = "<div style={{'padding': '1px 2px 3px 4px', 'paddingInline': '5px'}}/>";
    assert.equal(lintSource(duplicate, "a.tsx").length, 1);
    assert.equal(lintSource(duplicate, "a.tsx")[0]!.fix, undefined);
  });

  it("skips dynamic, non-property and symmetric JSX values", () => {
    const source = '<div style={{padding: getPadding(), margin: "1px 2px 3px 2px", content: "margin: \'1px 2px 3px 4px\'", other: { inset: "0 auto 0 0" }}} />';
    assert.deepEqual(lintSource(source, "a.tsx"), []);
  });
});
