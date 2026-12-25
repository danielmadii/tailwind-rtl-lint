import { readFileSync } from "node:fs";
import type { ESLint, Linter, Rule } from "eslint";
import { detectTailwindVersion } from "./files.ts";
import { lintSource } from "./lint.ts";
import type { Diagnostic, LintOptions } from "./types.ts";

const VERSION: string = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const DOCS = "https://github.com/danielmadii/tailwind-rtl-lint#what-it-checks";

/** ESLint rule name → the CLI rules it reports. */
const RULES = {
  "physical-class": { cli: ["tailwind/physical-class"], fixable: true, description: "Use logical Tailwind utilities (ms-4, inset-s-0, text-start) instead of physical ones" },
  "directional-class": { cli: ["tailwind/directional-class"], fixable: false, description: "Flag utilities like space-x-* and translate-x-* that need an rtl: counterpart" },
  "deprecated-logical": { cli: ["tailwind/deprecated-logical"], fixable: true, description: "Replace start-*/end-* with inset-s-*/inset-e-* on Tailwind 4.2+" },
  "physical-property": { cli: ["css/physical-property", "style/physical-property"], fixable: true, description: "Use logical CSS properties (margin-inline-start) in stylesheets, <style> blocks and inline styles" },
  "physical-value": { cli: ["css/physical-value", "style/physical-value"], fixable: true, description: "Use logical CSS values (text-align: start, float: inline-end)" },
} as const;

type RuleName = keyof typeof RULES;

/**
 * Every rule lints the same text, so the result is computed once per file. Keyed on the
 * SourceCode object, which ESLint creates fresh for each lint pass (including each --fix pass).
 */
const cache = new WeakMap<object, Diagnostic[]>();

function diagnosticsFor(context: Rule.RuleContext): Diagnostic[] {
  const { sourceCode } = context;
  let found = cache.get(sourceCode);
  if (!found) {
    const settings = (context.settings["tailwind-rtl"] ?? {}) as LintOptions;
    const file = context.physicalFilename || context.filename;
    found = lintSource(sourceCode.text, file, {
      prefix: settings.prefix,
      tailwindVersion: settings.tailwindVersion ?? detectTailwindVersion(file),
    });
    cache.set(sourceCode, found);
  }
  return found;
}

function makeRule(name: RuleName): Rule.RuleModule {
  const { cli, fixable, description } = RULES[name];
  return {
    meta: {
      type: "problem",
      docs: { description, url: DOCS },
      ...(fixable ? { fixable: "code" as const } : {}),
      schema: [],
    },
    create(context) {
      const check = () => {
        for (const d of diagnosticsFor(context)) {
          if (!(cli as readonly string[]).includes(d.rule)) continue;
          const width = d.fix ? d.fix.end - d.fix.start : 1;
          const fix = d.fix;
          context.report({
            loc: { start: { line: d.line, column: d.column - 1 }, end: { line: d.line, column: d.column - 1 + width } },
            message: d.message,
            ...(fix ? { fix: (fixer: Rule.RuleFixer) => fixer.replaceTextRange([fix.start, fix.end], fix.text) } : {}),
          });
        }
      };
      // Program for JS/TS (and the Vue, Svelte and Astro parsers), StyleSheet for @eslint/css.
      return { Program: check, StyleSheet: check } as Rule.RuleListener;
    },
  };
}

const rules = Object.fromEntries((Object.keys(RULES) as RuleName[]).map((name) => [name, makeRule(name)])) as Record<RuleName, Rule.RuleModule>;

const recommendedRules: Linter.RulesRecord = {
  "tailwind-rtl/physical-class": "error",
  "tailwind-rtl/directional-class": "warn",
  "tailwind-rtl/deprecated-logical": "warn",
  "tailwind-rtl/physical-property": "error",
  "tailwind-rtl/physical-value": "error",
};

const plugin = {
  meta: { name: "tailwind-rtl-lint", version: VERSION },
  rules,
  configs: {} as Record<"recommended", Linter.Config>,
} satisfies ESLint.Plugin;

plugin.configs.recommended = {
  name: "tailwind-rtl/recommended",
  plugins: { "tailwind-rtl": plugin },
  rules: recommendedRules,
};

export default plugin;
