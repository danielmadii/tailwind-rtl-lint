import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Linter } from "eslint";
import plugin from "../src/eslint.ts";

const jsx = { languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } } };

function lint(code: string, filename = "page.jsx", extra: Linter.Config = {}) {
  const linter = new Linter();
  const config: Linter.Config[] = [{ files: ["**/*.{js,jsx}"], ...jsx }, plugin.configs.recommended, extra];
  return { linter, config, messages: linter.verify(code, config, filename) };
}

describe("eslint plugin", () => {
  it("reports physical classes with the CLI's messages and positions", () => {
    const { messages } = lint(`export const A = () => <div className="ml-4 text-left">x</div>;\n`, "page.jsx", {
      settings: { "tailwind-rtl": { tailwindVersion: "4.3.0" } },
    });
    assert.deepEqual(
      messages.map((m) => [m.ruleId, m.message, m.line, m.column, m.endColumn, m.severity]),
      [
        ["tailwind-rtl/physical-class", "ml-4 → ms-4", 1, 40, 44, 2],
        ["tailwind-rtl/physical-class", "text-left → text-start", 1, 45, 54, 2],
      ],
    );
  });

  it("fixes every fixable problem", () => {
    const { linter, config } = lint("");
    const code = `const A = () => <div className={cn("pl-2 rounded-l-lg", open && "right-0")} style={{ marginLeft: 4 }} />;\n`;
    const out = linter.verifyAndFix(code, config, "page.jsx");
    assert.equal(out.output, `const A = () => <div className={cn("ps-2 rounded-s-lg", open && "inset-e-0")} style={{ marginInlineStart: 4 }} />;\n`);
    assert.equal(out.messages.length, 0);
  });

  it("reports directional classes as warnings without a fix", () => {
    const { messages } = lint(`<div className="flex space-x-2" />`);
    assert.equal(messages.length, 1);
    assert.equal(messages[0]!.ruleId, "tailwind-rtl/directional-class");
    assert.equal(messages[0]!.severity, 1);
    assert.equal(messages[0]!.fix, undefined);
  });

  it("uses the Tailwind version from settings", () => {
    const v3 = lint(`<div className="left-0" />`, "a.jsx", { settings: { "tailwind-rtl": { tailwindVersion: "3.4.17" } } });
    assert.equal(v3.messages[0]!.message, "left-0 → start-0");
    const v4 = lint(`<div className="start-0" />`, "a.jsx", { settings: { "tailwind-rtl": { tailwindVersion: "4.2.0" } } });
    assert.equal(v4.messages[0]!.ruleId, "tailwind-rtl/deprecated-logical");
  });

  it("supports a prefix", () => {
    const { messages } = lint(`<div className="tw:ml-4 ml-4" />`, "a.jsx", { settings: { "tailwind-rtl": { prefix: "tw:" } } });
    assert.deepEqual(messages.map((m) => m.message), ["tw:ml-4 → tw:ms-4"]);
  });

  it("only runs the rules that are turned on", () => {
    const { messages } = lint(`<div className="ml-4 space-x-2" />`, "a.jsx", { rules: { "tailwind-rtl/physical-class": "off" } });
    assert.deepEqual(messages.map((m) => m.ruleId), ["tailwind-rtl/directional-class"]);
  });

  it("respects eslint-disable comments", () => {
    const { messages } = lint(`// eslint-disable-next-line tailwind-rtl/physical-class\nconst c = cn("ml-4");\n`, "a.js");
    assert.equal(messages.length, 0);
  });

  it("exposes metadata for every rule", () => {
    for (const [name, rule] of Object.entries(plugin.rules)) {
      assert.ok(rule.meta?.docs?.description, name);
      assert.ok(`tailwind-rtl/${name}` in plugin.configs.recommended.rules!, name);
    }
  });
});
