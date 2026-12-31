export type { Diagnostic, Fix, LintOptions, Severity } from "./types.ts";
export { applyFixes, lintSource, MARKUP_EXTENSIONS, SOURCE_EXTENSIONS, STYLESHEET_EXTENSIONS } from "./lint.ts";
export { checkClassList, featuresFor, parseClass, type ClassToken, type TailwindFeatures } from "./tailwind.ts";
export { classRegions, tokenize } from "./extract.ts";
export { checkLocales, loadLocales, placeholders, RTL_LANGUAGES, type LocaleOptions } from "./locales.ts";
export { collectFiles, DEFAULT_IGNORES, detectTailwindVersion } from "./files.ts";
export { CONFIG_FILE, ConfigError, loadConfig, PACKAGE_JSON_KEY, parseConfig, type Config, type LocalesConfig } from "./config.ts";
export { format, formatGithub, formatText, FORMATS, summarize, type Format } from "./report.ts";
