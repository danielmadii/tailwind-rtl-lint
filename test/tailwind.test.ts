import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { applyFixes, lintSource } from "../src/lint.ts";
import { parseClass } from "../src/tailwind.ts";

const lint = (src: string, file = "a.tsx", prefix?: string, tailwindVersion?: string) => lintSource(src, file, { prefix, tailwindVersion });
const messages = (src: string, file?: string, prefix?: string) => lint(src, file, prefix).map((d) => d.message);
const fix = (src: string, file = "a.tsx", prefix?: string) =>
  applyFixes(src, lint(src, file, prefix).flatMap((d) => (d.fix ? [d.fix] : [])));

describe("physical classes", () => {
  const cases: [string, string][] = [
    ["ml-4", "ms-4"],
    ["mr-auto", "me-auto"],
    ["pl-2", "ps-2"],
    ["pr-[3px]", "pe-[3px]"],
    ["-ml-2", "-ms-2"],
    ["left-0", "inset-s-0"],
    ["right-4", "inset-e-4"],
    ["-right-px", "-inset-e-px"],
    ["text-left", "text-start"],
    ["text-right", "text-end"],
    ["float-left", "float-start"],
    ["clear-right", "clear-end"],
    ["border-l", "border-s"],
    ["border-r-2", "border-e-2"],
    ["border-l-red-500", "border-s-red-500"],
    ["rounded-l", "rounded-s"],
    ["rounded-r-lg", "rounded-e-lg"],
    ["rounded-tl-md", "rounded-ss-md"],
    ["rounded-tr", "rounded-se"],
    ["rounded-bl-xl", "rounded-es-xl"],
    ["rounded-br-none", "rounded-ee-none"],
    ["scroll-ml-4", "scroll-ms-4"],
    ["scroll-pr-2", "scroll-pe-2"],
    ["md:hover:ml-4", "md:hover:ms-4"],
    ["!ml-4", "!ms-4"],
    ["ml-4!", "ms-4!"],
    ["group-hover:-mr-1", "group-hover:-me-1"],
    ["[&>svg]:ml-2", "[&>svg]:ms-2"],
  ];
  for (const [from, to] of cases) {
    it(`${from} → ${to}`, () => {
      assert.equal(fix(`<div className="${from}" />`), `<div className="${to}" />`);
    });
  }

  it("leaves logical, non-directional and look-alike classes alone", () => {
    assert.deepEqual(messages(`<div className="ms-4 mx-2 px-4 max-w-sm place-items-center leading-tight text-center rounded-lg border-x" />`), []);
  });
});

describe("RTL-aware code is not flagged", () => {
  it("skips classes under rtl: and ltr: variants", () => {
    assert.deepEqual(messages(`<div className="ltr:ml-4 rtl:mr-4 [dir=rtl]:pl-2" />`), []);
  });
  it("skips classes whose variant selects a physical side", () => {
    assert.deepEqual(messages(`<div className="data-[side=left]:border-r [&[align=right]]:text-right data-[side=right]:slide-in-from-left-2" />`), []);
  });
  it("skips symmetric pairs", () => {
    assert.deepEqual(messages(`<div className="ml-2 mr-2 left-0 right-0 md:pl-4 md:pr-4 border-l border-r" />`), []);
  });
  it("still flags a pair whose variants differ", () => {
    assert.deepEqual(messages(`<div className="ml-2 md:mr-2" />`), ["ml-2 → ms-2", "md:mr-2 → md:me-2"]);
  });
  it("skips the left-1/2 -translate-x-1/2 centering idiom", () => {
    assert.deepEqual(messages(`<div className="absolute left-1/2 -translate-x-1/2" />`), []);
    assert.deepEqual(messages(`<div className="absolute left-1/2" />`), ["left-1/2 → inset-s-1/2"]);
  });
  it("respects disable comments", () => {
    const src = `// rtl-lint-disable-next-line\nconst a = cn("ml-2");\nconst b = cn("ml-2"); // rtl-lint-disable-line\nconst c = cn("ml-2");`;
    assert.deepEqual(lint(src).map((d) => d.line), [4]);
    assert.deepEqual(lint(`/* rtl-lint-disable-file */\nconst a = cn("ml-2")`), []);
  });
});

describe("directional warnings", () => {
  it("warns on space-x, divide-x, translate-x, gradients, origins, bg and object positions without an rtl: counterpart", () => {
    const ds = lint(`<div className="space-x-2 divide-x translate-x-4 bg-linear-to-r origin-top-left bg-right object-left" />`);
    assert.equal(ds.length, 7);
    assert.ok(ds.every((d) => d.rule === "tailwind/directional-class" && d.severity === "warning" && !d.fix));
  });
  it("warns on compound v3 and v4 bg-* and object-* physical positions", () => {
    const ds = lint(
      `<div className="bg-left-top bg-right-bottom bg-top-left bg-bottom-right object-left-bottom object-right-top object-top-right object-bottom-left" />`,
    );
    assert.equal(ds.length, 8);
    assert.ok(ds.every((d) => d.rule === "tailwind/directional-class" && d.severity === "warning" && !d.fix));
  });
  it("leaves non-directional bg-* and object-* classes alone", () => {
    assert.deepEqual(messages(`<div className="bg-center bg-top bg-red-500 bg-cover object-center object-top object-cover" />`), []);
  });
  it("is satisfied by the rtl: counterpart", () => {
    assert.deepEqual(
      messages(
        `<div className="space-x-2 rtl:space-x-reverse translate-x-4 rtl:-translate-x-4 bg-[url(/hero.svg)] bg-right rtl:bg-left object-left-top rtl:object-right-top" />`,
      ),
      [],
    );
  });
  it("does not treat unrelated rtl:bg-* or rtl:object-* utilities as position counterparts", () => {
    assert.equal(lint(`<div className="bg-right rtl:bg-red-500" />`).length, 1);
    assert.equal(lint(`<div className="object-left rtl:object-cover" />`).length, 1);
  });
});

describe("where classes are found", () => {
  it("reads class, className, :class, class:list, ngClass and tw attributes", () => {
    const html = `<a class="ml-1"></a><b :class="{ 'ml-2': on }"></b><c class:list={["ml-3"]}></c><d [ngClass]="'ml-4'"></d><e tw="ml-5"></e>`;
    assert.deepEqual(messages(html, "a.vue"), ["ml-1 → ms-1", "ml-2 → ms-2", "ml-3 → ms-3", "ml-4 → ms-4", "ml-5 → ms-5"]);
  });
  it("reads and fixes Angular single-class bindings without editing their expressions", () => {
    const src = `<div
  [class.pl-2]="isOpen"
  [class.md:pr-4]="wide"
  [class.ml-[3px]]="active"
  [class.left-1/2]="position"
  [class.ms-2]="logical"
  [class.rtl:mr-4]="rtl"
  [class]="dynamicClass"
  [attr.data-name]="'ml-9'"
></div>`;
    assert.deepEqual(messages(src, "a.html"), [
      "pl-2 → ps-2", "md:pr-4 → md:pe-4", "ml-[3px] → ms-[3px]", "left-1/2 → inset-s-1/2",
    ]);
    assert.deepEqual(lint(src, "a.html").map(d => [d.line, d.column]), [[2, 10], [3, 10], [4, 10], [5, 10]]);
    const expected = src.replace("[class.pl-2]", "[class.ps-2]")
      .replace("[class.md:pr-4]", "[class.md:pe-4]")
      .replace("[class.ml-[3px]]", "[class.ms-[3px]]")
      .replace("[class.left-1/2]", "[class.inset-s-1/2]");
    assert.equal(fix(src, "a.html"), expected);
    assert.equal(fix(expected, "a.html"), expected);
    const inline = 'const template = `<p [class.ml-4]="name === \'mr-2\'"></p>`;';
    assert.equal(fix(inline, "a.ts"), inline.replace("[class.ml-4]", "[class.ms-4]"));
  });
  it("reads cn, clsx, cva, twMerge calls and className expressions, including nested ones", () => {
    const src = `const b = cva("ml-1", { variants: { size: { sm: "pl-2" } } });\n<div className={cn(clsx("ml-3"), active && "mr-4", \`pl-5 \${x}\`)} />\ntwMerge('text-left')`;
    assert.deepEqual(messages(src), ["ml-1 → ms-1", "pl-2 → ps-2", "ml-3 → ms-3", "mr-4 → me-4", "pl-5 → ps-5", "text-left → text-start"]);
  });
  it("reads and fixes the class lists of Blade @class directives", () => {
    const src = [
      `<div @class([`,
      `  "ml-4 p-2",`,
      `  'pr-2' => $active && check($user, ['mr-3', "mr-3"]),`,
      `  // it's the 'ml-1' side, /* not closed`,
      `  'pl-4' /* 'ml-2' */ => $side === 'pl-4',`,
      `  'text-left' => $active ? 'pr-5' : 'mr-6', 'border-l'`,
      `])></div>`,
    ].join("\n");
    assert.deepEqual(lint(src, "a.blade.php").map((d) => `${d.line}:${d.column} ${d.message}`), [
      "2:4 ml-4 → ms-4",
      "3:4 pr-2 → pe-2",
      "5:4 pl-4 → ps-4",
      "6:4 text-left → text-start",
      "6:46 border-l → border-s",
    ]);
    assert.equal(
      fix(src, "a.blade.php"),
      src.replace("ml-4 p-2", "ms-4 p-2").replace("'pr-2' =>", "'pe-2' =>").replace("'pl-4' /*", "'ps-4' /*")
        .replace("'text-left'", "'text-start'").replace("'border-l'", "'border-s'"),
    );
  });
  it("leaves other @class text alone", () => {
    for (const src of [`@@class(['ml-4'])`, `@classes(['ml-4'])`, `@class($styles['ml-4'])`, `@class([$prefix . 'ml-4', 'ml-4' . $suffix])`]) {
      assert.deepEqual(messages(src, "a.blade.php"), [], src);
    }
  });
  it("reads @apply in stylesheets and <style> blocks", () => {
    assert.deepEqual(messages(`.btn { @apply ml-2 px-4; }`, "a.css"), ["ml-2 → ms-2"]);
    assert.deepEqual(messages(`<style>.x { @apply pr-2; }</style>`, "a.svelte"), ["pr-2 → pe-2"]);
  });
  it("reads and fixes Svelte class: directives without treating class:list as a class", () => {
    const src = `<div class:ml-4={open} class:md:pr-2={wide} class:left-1/2={pos} class:rtl:mr-4={open} class="flex"></div>`;
    assert.deepEqual(messages(src, "a.svelte"), ["ml-4 → ms-4", "md:pr-2 → md:pe-2", "left-1/2 → inset-s-1/2"]);
    assert.equal(
      fix(src, "a.svelte"),
      `<div class:ms-4={open} class:md:pe-2={wide} class:inset-s-1/2={pos} class:rtl:mr-4={open} class="flex"></div>`,
    );
    assert.equal(fix(`<div class:text-left/>`, "a.svelte"), `<div class:text-start/>`);
    assert.deepEqual(messages(`<div class:list={["ml-3"]} />`, "a.astro"), ["ml-3 → ms-3"]);
    assert.deepEqual(messages(`<div class:list={["ml-3"]} />`, "a.svelte"), ["ml-3 → ms-3"]);
  });
  it("ignores look-alike strings outside class contexts", () => {
    assert.deepEqual(messages(`const branch = "pr-42"; const side = "left-0";`), []);
  });
  it("reports 1-based line and column of the class", () => {
    const [d] = lint(`<div>\n  <p className="flex ml-4" />\n</div>`);
    assert.deepEqual([d!.line, d!.column], [2, 22]);
  });
});

describe("Tailwind prefix", () => {
  it("handles v3 prefixes like tw-", () => {
    assert.equal(fix(`<i className="tw-ml-2 md:-tw-pr-1 ml-4" />`, "a.tsx", "tw-"), `<i className="tw-ms-2 md:-tw-pe-1 ml-4" />`);
  });
  it("handles v4 prefixes like tw:", () => {
    assert.equal(fix(`<i className="tw:ml-2 tw:md:pr-1 ml-4" />`, "a.tsx", "tw:"), `<i className="tw:ms-2 tw:md:pe-1 ml-4" />`);
  });
  it("parses variants without splitting inside brackets", () => {
    assert.deepEqual(parseClass("[&:hover]:md:ml-2")?.variants, ["[&:hover]", "md"]);
  });
});

describe("Tailwind versions", () => {
  const at = (version: string, src: string) => lint(src, "a.tsx", undefined, version);
  it("suggests start-*/end-* before 4.2 and inset-s-*/inset-e-* from 4.2", () => {
    assert.deepEqual(at("3.4.17", `<i className="left-0" />`).map((d) => d.message), ["left-0 → start-0"]);
    assert.deepEqual(at("4.1.0", `<i className="left-0" />`).map((d) => d.message), ["left-0 → start-0"]);
    assert.deepEqual(at("4.2.0", `<i className="left-0" />`).map((d) => d.message), ["left-0 → inset-s-0"]);
  });
  it("flags start-*/end-* as deprecated from 4.2, with a fix", () => {
    const [d] = at("4.3.5", `<i className="md:-start-2" />`);
    assert.equal(d!.rule, "tailwind/deprecated-logical");
    assert.equal(d!.fix!.text, "md:-inset-s-2");
    assert.deepEqual(at("4.1.0", `<i className="start-2 col-start-2" />`), []);
  });
  it("reports float/clear on 3.3 without suggesting classes that don't exist yet", () => {
    const [d] = at("3.3.7", `<i className="float-left" />`);
    assert.equal(d!.fix, undefined);
    assert.match(d!.message, /need Tailwind 3\.4/);
    assert.equal(at("3.4.0", `<i className="float-left" />`)[0]!.fix!.text, "float-start");
  });
});
