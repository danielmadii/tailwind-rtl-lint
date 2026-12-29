import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { FORMATS, type Format } from "./report.ts";

export const CONFIG_FILE = "rtl-lint.config.json";
export const PACKAGE_JSON_KEY = "tailwind-rtl-lint";

export interface LocalesConfig {
  dir?: string;
  base?: string;
  allowSame?: string[];
}

export interface Config {
  prefix?: string;
  tailwind?: string;
  format?: Format;
  ignore?: string[];
  maxWarnings?: number;
  quiet?: boolean;
  locales?: LocalesConfig;
}

export class ConfigError extends Error {}

const TOP_LEVEL_KEYS = new Set(["prefix", "tailwind", "format", "ignore", "maxWarnings", "quiet", "locales"]);
const LOCALES_KEYS = new Set(["dir", "base", "allowSame"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertString(value: unknown, key: string, source: string): string {
  if (typeof value !== "string") throw new ConfigError(`${source}: "${key}" must be a string`);
  return value;
}

function assertStringArray(value: unknown, key: string, source: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    throw new ConfigError(`${source}: "${key}" must be an array of strings`);
  }
  return value;
}

function parseLocalesConfig(raw: unknown, source: string): LocalesConfig {
  if (!isPlainObject(raw)) throw new ConfigError(`${source}: "locales" must be an object`);
  const locales: LocalesConfig = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!LOCALES_KEYS.has(key)) throw new ConfigError(`${source}: unknown option "locales.${key}"`);
    if (key === "dir") locales.dir = assertString(value, "locales.dir", source);
    else if (key === "base") locales.base = assertString(value, "locales.base", source);
    else if (key === "allowSame") locales.allowSame = assertStringArray(value, "locales.allowSame", source);
  }
  return locales;
}

export function parseConfig(raw: unknown, source = CONFIG_FILE): Config {
  if (!isPlainObject(raw)) throw new ConfigError(`${source}: config must be a JSON object`);
  const config: Config = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!TOP_LEVEL_KEYS.has(key)) throw new ConfigError(`${source}: unknown option "${key}"`);
    if (key === "prefix") config.prefix = assertString(value, "prefix", source);
    else if (key === "tailwind") config.tailwind = assertString(value, "tailwind", source);
    else if (key === "format") {
      const fmt = assertString(value, "format", source) as Format;
      if (!FORMATS.includes(fmt)) {
        throw new ConfigError(`${source}: "format" must be one of: ${FORMATS.join(", ")}`);
      }
      config.format = fmt;
    } else if (key === "ignore") config.ignore = assertStringArray(value, "ignore", source);
    else if (key === "maxWarnings") {
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        throw new ConfigError(`${source}: "maxWarnings" must be a number >= 0`);
      }
      config.maxWarnings = value;
    } else if (key === "quiet") {
      if (typeof value !== "boolean") throw new ConfigError(`${source}: "quiet" must be a boolean`);
      config.quiet = value;
    } else if (key === "locales") config.locales = parseLocalesConfig(value, source);
  }
  return config;
}

function readJsonFile(filePath: string, label: string): unknown {
  const raw = readFileSync(filePath, "utf8");
  try {
    return JSON.parse(raw);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new ConfigError(`${label}: invalid JSON (${detail})`);
  }
}

/**
 * Load JSON config from `cwd`, checking:
 * 1. `rtl-lint.config.json`
 * 2. `"tailwind-rtl-lint"` in `package.json`
 */
export function loadConfig(cwd = process.cwd()): Config {
  const configPath = join(cwd, CONFIG_FILE);
  if (existsSync(configPath)) {
    return parseConfig(readJsonFile(configPath, CONFIG_FILE), CONFIG_FILE);
  }

  const pkgPath = join(cwd, "package.json");
  if (existsSync(pkgPath)) {
    const pkg = readJsonFile(pkgPath, "package.json");
    if (isPlainObject(pkg) && Object.hasOwn(pkg, PACKAGE_JSON_KEY)) {
      return parseConfig(pkg[PACKAGE_JSON_KEY], `package.json ("${PACKAGE_JSON_KEY}")`);
    }
  }

  return {};
}
