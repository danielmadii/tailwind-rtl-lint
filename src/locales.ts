import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, relative } from "node:path";
import type { Diagnostic } from "./types.ts";
import { parseYaml } from "./yaml.ts";

/** Scripts written right to left. Locale codes are matched on their language subtag. */
export const RTL_LANGUAGES = ["ar", "arc", "ckb", "dv", "fa", "he", "ku", "ps", "sd", "ug", "ur", "yi"];
const RTL_SCRIPT = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
const LETTER = /\p{L}/u;

export interface LocaleOptions {
  /** Base locale every other locale is compared against. */
  base?: string;
  /** Keys (dotted, `*` wildcards allowed) whose values may legitimately match the base, e.g. brand names. */
  allowSame?: string[];
}

type Flat = Map<string, { value: string; file: string; line: number }>;

/** Line of a key's first occurrence, good enough to put an editor cursor near it. */
function lineOf(source: string, key: string): number {
  const at = source.indexOf(`"${key.split(".").at(-1)}"`);
  return at === -1 ? 1 : source.slice(0, at).split("\n").length;
}

function flatten(value: unknown, prefix: string, file: string, source: string, out: Flat) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value)) flatten(v, prefix ? `${prefix}.${k}` : k, file, source, out);
  } else if (typeof value === "string") {
    out.set(prefix, { value, file, line: lineOf(source, prefix) });
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => flatten(v, `${prefix}.${i}`, file, source, out));
  }
}

const isLocaleFile = (file: string) => [".json", ".yml", ".yaml"].includes(extname(file));

function readLocale(file: string, prefix: string, out: Flat) {
  const source = readFileSync(file, "utf8");
  if (extname(file) !== ".json") {
    for (const { key, value, line } of parseYaml(source, file, basename(file, extname(file)))) {
      out.set(prefix ? `${prefix}.${key}` : key, { value, file, line });
    }
    return;
  }
  try {
    flatten(JSON.parse(source), prefix, file, source, out);
  } catch (err) {
    throw new Error(`${file}: ${(err as Error).message}`);
  }
}

/**
 * Loads JSON or YAML files from either flat locale files or namespace folders,
 * keyed by locale code. Namespaced keys are prefixed with the file name: `common.title`.
 */
export function loadLocales(dir: string): Map<string, Flat> {
  if (!existsSync(dir)) throw new Error(`locale directory not found: ${dir}`);
  const locales = new Map<string, Flat>();
  for (const entry of readdirSync(dir).sort()) {
    const path = join(dir, entry);
    const flat: Flat = new Map();
    if (statSync(path).isDirectory()) {
      for (const f of readdirSync(path).filter(isLocaleFile).sort()) {
        readLocale(join(path, f), basename(f, extname(f)), flat);
      }
      if (flat.size) locales.set(entry, flat);
    } else if (isLocaleFile(entry)) {
      readLocale(path, "", flat);
      locales.set(basename(entry, extname(entry)), flat);
    }
  }
  return locales;
}

/** `{name}`, `{{count}}`, ICU `{count, plural, ...}`, `%s` / `%1$d` and `:name` placeholders. */
export function placeholders(value: string): string[] {
  const found = new Set<string>();
  for (const m of value.matchAll(/\{\{\s*([\w.]+)\s*\}\}|\{\s*([\w.]+)\s*(?:,|\})|%(\d+\$)?[sdif@]|(?<![\w:]):([a-zA-Z_]\w*)/g)) {
    found.add(m[1] ?? m[2] ?? (m[4] ? `:${m[4]}` : m[0]));
  }
  return [...found].sort();
}

const PLURAL_ORDER = ["zero", "one", "two", "few", "many", "other"] as const;
type PluralCategory = { name: string; exact?: string };

function pluralCategories(locale: string): PluralCategory[] {
  // A directory name need not be a locale. Never fall back to the host language.
  try {
    const [tag] = Intl.PluralRules.supportedLocalesOf(locale.replaceAll("_", "-"));
    if (!tag) return [];
    const rules = new Intl.PluralRules(tag);
    // ICU always requires a named "other". Keep an exact selector only until a second integer matches.
    const exact = new Map<string, string | undefined>([["other", undefined]]);
    for (let n = 0; n <= 1000; n++) {
      const category = rules.select(n);
      exact.set(category, exact.has(category) ? undefined : `=${n}`);
    }
    return PLURAL_ORDER.filter((name) => exact.has(name)).map((name) => ({ name, exact: exact.get(name) }));
  } catch (err) {
    if (err instanceof RangeError) return [];
    throw err;
  }
}

/** Collect only the text before each direct child brace, so nested choices stay independent. */
function* missingPlurals(value: string, categories: PluralCategory[]) {
  if (!categories.length) return;
  const stack: { start: number; labels: string[] }[] = [];
  // ICU escapes apostrophes as '' and quotes syntax such as '{...}'.
  for (const { 0: token, index } of value.matchAll(/''|'[{}#](?:[^']|'')*'?|[{}]/g)) {
    if (token === "{") {
      const parent = stack.at(-1);
      if (parent) parent.labels.push(value.slice(parent.start, index).trim());
      stack.push({ start: index + 1, labels: [] });
    } else if (token === "}") {
      const block = stack.pop();
      if (!block) continue;
      const parent = stack.at(-1);
      if (parent) parent.start = index + 1;
      const { labels, start } = block;
      if (!labels.length || value.slice(start, index).trim()) continue;
      const header = /^([\w.-]+)\s*,\s*plural\s*,\s*(?:offset:\s*(\d+)\s*)?(\S+)$/.exec(labels[0]!);
      if (!header) continue;
      const [, name, offset, first] = header;
      labels[0] = first!;
      if (!labels.every((s) => /^(zero|one|two|few|many|other|=\d+)$/.test(s))) continue;
      const forms = new Set(labels);
      const missing: string[] = [];
      for (const category of categories) {
        if (forms.has(category.name)) continue;
        if ((!offset || offset === "0") && category.exact && forms.has(category.exact)) continue;
        missing.push(category.name);
      }
      if (missing.length) yield { name, missing };
    }
  }
}

const isRtl = (locale: string) => RTL_LANGUAGES.includes(locale.toLowerCase().split(/[-_]/)[0]!);
const globToRegex = (glob: string) => new RegExp(`^${glob.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`);

export function checkLocales(dir: string, opts: LocaleOptions = {}, cwd = process.cwd()): Diagnostic[] {
  const locales = loadLocales(dir);
  const baseName = opts.base ?? (locales.has("en") ? "en" : [...locales.keys()][0]);
  const base = baseName ? locales.get(baseName) : undefined;
  if (!base) throw new Error(`base locale "${opts.base ?? "en"}" not found in ${dir} (found: ${[...locales.keys()].join(", ") || "none"})`);
  const allowSame = (opts.allowSame ?? []).map(globToRegex);
  const out: Diagnostic[] = [];
  const at = (entry: { file: string; line: number }) => ({ file: relative(cwd, entry.file), line: entry.line, column: 1 });
  const baseFile = [...base.values()][0]?.file ?? dir;

  for (const [locale, entries] of locales) {
    if (locale === baseName) continue;
    let categories: PluralCategory[] | undefined;
    const fallback = [...entries.values()][0] ?? { file: baseFile, line: 1 };
    for (const [key, b] of base) {
      const t = entries.get(key);
      if (!t) {
        out.push({ ...at(fallback), rule: "locales/missing-key", severity: "error", message: `${locale}: missing "${key}" (${baseName}: "${b.value}")` });
        continue;
      }
      if (t.value.trim() === "" && b.value.trim() !== "") {
        out.push({ ...at(t), rule: "locales/empty-value", severity: "error", message: `${locale}: "${key}" is empty` });
        continue;
      }
      const bp = placeholders(b.value).join(", ");
      const tp = placeholders(t.value).join(", ");
      if (bp !== tp) {
        out.push({ ...at(t), rule: "locales/placeholder-mismatch", severity: "error", message: `${locale}: "${key}" has placeholders [${tp}] but ${baseName} has [${bp}]` });
      }
      if (t.value.includes("plural")) {
        categories ??= pluralCategories(locale);
        for (const { name, missing } of missingPlurals(t.value, categories)) {
          out.push({ ...at(t), rule: "locales/plural-categories", severity: "warning", message: `${locale}: "${key}" is missing plural categories for ${name}: ${missing.join(", ")}` });
        }
      }
      if (allowSame.some((re) => re.test(key)) || !LETTER.test(t.value.replace(/\{[^}]*\}|%\w|:\w+/g, ""))) continue;
      if (isRtl(locale) && !RTL_SCRIPT.test(t.value)) {
        out.push({ ...at(t), rule: "locales/untranslated", severity: "warning", message: `${locale}: "${key}" has no ${locale} script, looks untranslated: "${t.value}"` });
      } else if (!isRtl(locale) && t.value === b.value && t.value.length > 3) {
        out.push({ ...at(t), rule: "locales/untranslated", severity: "warning", message: `${locale}: "${key}" is identical to ${baseName}: "${t.value}"` });
      }
    }
    for (const [key, t] of entries) {
      if (!base.has(key)) out.push({ ...at(t), rule: "locales/extra-key", severity: "warning", message: `${locale}: "${key}" is not in ${baseName}` });
    }
  }
  return out;
}
