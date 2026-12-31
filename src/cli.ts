#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { relative } from "node:path";
import { parseArgs } from "node:util";
import { ConfigError, loadConfig } from "./config.ts";
import { collectFiles, detectTailwindVersion } from "./files.ts";
import { applyFixes, lintSource, SOURCE_EXTENSIONS } from "./lint.ts";
import { checkLocales } from "./locales.ts";
import { format, FORMATS, summarize, type Format } from "./report.ts";
import type { Diagnostic } from "./types.ts";

const VERSION: string = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

const HELP = `tailwind-rtl-lint ${VERSION}: find and fix right-to-left layout bugs

Usage
  tailwind-rtl-lint [paths...] [options]       Check Tailwind classes and CSS (default: .)
  tailwind-rtl-lint locales [dir] [options]    Check translation files against a base locale

Options
  --fix                 Rewrite physical classes and properties to logical ones
  --format <name>       text | json | github  (github prints PR annotations in Actions)
  --prefix <prefix>     Tailwind prefix, e.g. tw- (v3) or tw: (v4)
  --tailwind <version>  Tailwind version to target (default: the one each file resolves to, else latest)
  --ignore <glob>       Skip matching paths (repeatable), e.g. "**/*.stories.tsx"
  --max-warnings <n>    Exit 1 if there are more than n warnings
  --quiet               Report errors only

Locale options
  --base <locale>       Locale to compare against (default: en)
  --allow-same <key>    Key allowed to match the base or lack RTL script, * wildcards (repeatable)

Config
  Reads rtl-lint.config.json in cwd, or "tailwind-rtl-lint" in package.json. CLI flags override config.

Exit status: 0 clean, 1 problems found, 2 usage error.
`;

class UsageError extends Error {}

function main(argv: string[]): number {
  const { values: v, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      fix: { type: "boolean" },
      format: { type: "string" },
      prefix: { type: "string" },
      tailwind: { type: "string" },
      ignore: { type: "string", multiple: true },
      "max-warnings": { type: "string" },
      quiet: { type: "boolean" },
      base: { type: "string" },
      "allow-same": { type: "string", multiple: true },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });
  if (v.help) {
    console.log(HELP);
    return 0;
  }
  if (v.version) {
    console.log(VERSION);
    return 0;
  }
  const config = loadConfig(process.cwd());
  const fmt = (v.format ?? config.format ?? "text") as Format;
  if (!FORMATS.includes(fmt)) throw new UsageError(`--format must be one of: ${FORMATS.join(", ")}`);
  const maxWarnings = v["max-warnings"] !== undefined ? Number(v["max-warnings"]) : (config.maxWarnings ?? Infinity);
  if (!(maxWarnings >= 0)) throw new UsageError("--max-warnings must be a number >= 0");
  const quiet = v.quiet ?? config.quiet ?? false;

  let diagnostics: Diagnostic[];
  let fixed = 0;
  if (positionals[0] === "locales") {
    const localesDir = positionals[1] ?? config.locales?.dir;
    if (!localesDir) throw new UsageError("locales needs a directory, e.g. tailwind-rtl-lint locales messages");
    if (v.fix) throw new UsageError("--fix doesn't apply to locales");
    diagnostics = checkLocales(localesDir, {
      base: v.base ?? config.locales?.base,
      allowSame: v["allow-same"] ?? config.locales?.allowSame,
    });
  } else {
    const ignore = v.ignore ?? config.ignore;
    const prefix = v.prefix ?? config.prefix;
    const tailwind = v.tailwind ?? config.tailwind;
    const files = collectFiles(positionals.length ? positionals : ["."], SOURCE_EXTENSIONS, ignore);
    diagnostics = [];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      const name = relative(process.cwd(), file) || file;
      const found = lintSource(text, name, { prefix, tailwindVersion: tailwind ?? detectTailwindVersion(file) });
      if (v.fix) {
        const fixes = found.flatMap((d) => (d.fix ? [d.fix] : []));
        if (fixes.length) {
          writeFileSync(file, applyFixes(text, fixes));
          fixed += fixes.length;
        }
        diagnostics.push(...found.filter((d) => !d.fix));
      } else diagnostics.push(...found);
    }
  }

  const shown = quiet ? diagnostics.filter((d) => d.severity === "error") : diagnostics;
  const output = format(shown, fmt, fmt === "text" && process.stdout.isTTY === true && !process.env.NO_COLOR);
  if (output) console.log(output);
  if (fixed && fmt === "text") console.log(`\nFixed ${fixed} problem${fixed === 1 ? "" : "s"}.`);
  const { errors, warnings } = summarize(diagnostics);
  return errors > 0 || warnings > maxWarnings ? 1 : 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (err) {
  console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
  if (!(err instanceof UsageError) && !(err instanceof ConfigError)) console.error("Run with --help for usage.");
  process.exitCode = 2;
}
