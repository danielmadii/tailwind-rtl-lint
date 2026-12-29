import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONFIG_FILE, ConfigError, loadConfig, parseConfig } from "../src/config.ts";

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "rtl-cfg-"));
}

describe("config", () => {
  it("returns empty config when neither rtl-lint.config.json nor package.json exists", () => {
    assert.deepEqual(loadConfig(tempDir()), {});
  });

  it("returns empty config when package.json has no tailwind-rtl-lint key", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "demo" }));
    assert.deepEqual(loadConfig(dir), {});
  });

  it("reads all supported options from rtl-lint.config.json", () => {
    const dir = tempDir();
    const expected = {
      prefix: "tw-",
      tailwind: "4.0",
      format: "json",
      ignore: ["**/*.stories.tsx"],
      maxWarnings: 0,
      quiet: true,
      locales: { dir: "messages", base: "en", allowSame: ["common.brand"] },
    };
    writeFileSync(join(dir, CONFIG_FILE), JSON.stringify(expected));
    assert.deepEqual(loadConfig(dir), expected);
  });

  it("reads options from package.json tailwind-rtl-lint key", () => {
    const dir = tempDir();
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        name: "demo",
        "tailwind-rtl-lint": { prefix: "tw:", maxWarnings: 2, locales: { base: "fr" } },
      }),
    );
    assert.deepEqual(loadConfig(dir), { prefix: "tw:", maxWarnings: 2, locales: { base: "fr" } });
  });

  it("prefers rtl-lint.config.json over package.json", () => {
    const dir = tempDir();
    writeFileSync(join(dir, CONFIG_FILE), JSON.stringify({ prefix: "from-file-" }));
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "demo", "tailwind-rtl-lint": { prefix: "from-pkg-" } }),
    );
    assert.deepEqual(loadConfig(dir), { prefix: "from-file-" });
  });

  it("throws ConfigError on unknown top-level and locales keys", () => {
    assert.throws(() => parseConfig({ prefx: "tw-" }), (err) => {
      assert.ok(err instanceof ConfigError);
      assert.match(err.message, /unknown option "prefx"/);
      return true;
    });
    assert.throws(() => parseConfig({ locales: { allowSmae: [] } }), (err) => {
      assert.ok(err instanceof ConfigError);
      assert.match(err.message, /unknown option "locales\.allowSmae"/);
      return true;
    });
  });

  it("throws ConfigError on invalid JSON or wrong option types", () => {
    const dir = tempDir();
    writeFileSync(join(dir, CONFIG_FILE), "{ bad json");
    assert.throws(() => loadConfig(dir), (err) => err instanceof ConfigError && /invalid JSON/.test(err.message));

    assert.throws(() => parseConfig(["not-an-object"]), ConfigError);
    assert.throws(() => parseConfig({ prefix: 123 }), ConfigError);
    assert.throws(() => parseConfig({ tailwind: true }), ConfigError);
    assert.throws(() => parseConfig({ format: "xml" }), ConfigError);
    assert.throws(() => parseConfig({ ignore: "**/*.stories.tsx" }), ConfigError);
    assert.throws(() => parseConfig({ ignore: [123] }), ConfigError);
    assert.throws(() => parseConfig({ maxWarnings: -1 }), ConfigError);
    assert.throws(() => parseConfig({ maxWarnings: "0" }), ConfigError);
    assert.throws(() => parseConfig({ quiet: "true" }), ConfigError);
    assert.throws(() => parseConfig({ locales: "messages" }), ConfigError);
    assert.throws(() => parseConfig({ locales: { dir: 42 } }), ConfigError);
    assert.throws(() => parseConfig({ locales: { base: false } }), ConfigError);
    assert.throws(() => parseConfig({ locales: { allowSame: "common.brand" } }), ConfigError);
  });
});
