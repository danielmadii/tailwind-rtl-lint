import { extname } from "node:path";
import { checkCss, checkInlineStyle } from "./css.ts";
import { classRegions, inlineStyleObjects, styleBlocks, tokenize } from "./extract.ts";
import { checkClassList } from "./tailwind.ts";
import type { Diagnostic, Fix, LintOptions, RawDiagnostic } from "./types.ts";

export const STYLESHEET_EXTENSIONS = [".css", ".scss", ".sass", ".less", ".pcss", ".postcss"];
export const MARKUP_EXTENSIONS = [".html", ".htm", ".vue", ".svelte", ".astro", ".jsx", ".tsx", ".js", ".ts", ".mjs", ".cjs", ".mdx", ".php", ".erb", ".twig", ".hbs", ".njk", ".liquid"];
export const SOURCE_EXTENSIONS = [...STYLESHEET_EXTENSIONS, ...MARKUP_EXTENSIONS];

/** Maps offsets to 1-based line and column. */
export function lineIndex(text: string): (offset: number) => { line: number; column: number } {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid]! <= offset) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo + 1, column: offset - starts[lo]! + 1 };
  };
}

/** Lines silenced by `rtl-lint-disable-line` / `rtl-lint-disable-next-line` comments. */
function disabledLines(text: string): Set<number> {
  const lines = text.split("\n");
  const off = new Set<number>();
  lines.forEach((l, i) => {
    if (l.includes("rtl-lint-disable-line")) off.add(i + 1);
    if (l.includes("rtl-lint-disable-next-line")) off.add(i + 2);
  });
  return off;
}

export function lintSource(text: string, file: string, opts: LintOptions = {}): Diagnostic[] {
  if (/rtl-lint-disable-file/.test(text.slice(0, 500))) return [];
  const ext = extname(file).toLowerCase();
  const raw: RawDiagnostic[] = [];

  if (STYLESHEET_EXTENSIONS.includes(ext)) {
    raw.push(...checkCss(text, { start: 0, end: text.length }));
    // @apply lists in stylesheets.
    for (const region of classRegions(text)) raw.push(...checkClassList(tokenize(text, region), opts));
  } else {
    for (const region of classRegions(text, ext)) raw.push(...checkClassList(tokenize(text, region), opts));
    for (const region of styleBlocks(text)) raw.push(...checkCss(text, region));
    if ([".jsx", ".tsx", ".js", ".ts", ".mjs", ".cjs", ".mdx", ".astro"].includes(ext)) {
      for (const region of inlineStyleObjects(text)) raw.push(...checkInlineStyle(text, region));
    }
  }

  const position = lineIndex(text);
  const off = disabledLines(text);
  const seen = new Set<string>();
  return raw
    .map((d) => ({ file, ...position(d.offset), rule: d.rule, severity: d.severity, message: d.message, fix: d.fix }))
    .filter((d) => {
      const key = `${d.line}:${d.column}:${d.rule}`;
      if (off.has(d.line) || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.line - b.line || a.column - b.column);
}

/** Applies non-overlapping fixes from the end of the file backwards so offsets stay valid. */
export function applyFixes(text: string, fixes: Fix[]): string {
  const sorted = [...fixes].sort((a, b) => b.start - a.start);
  let out = text;
  let lastStart = Infinity;
  for (const f of sorted) {
    if (f.end > lastStart) continue;
    out = out.slice(0, f.start) + f.text + out.slice(f.end);
    lastStart = f.start;
  }
  return out;
}
