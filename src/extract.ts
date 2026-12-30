import type { ClassToken } from "./tailwind.ts";

export interface Region {
  start: number;
  end: number;
}

const CLOSER: Record<string, string> = { "{": "}", "(": ")", "[": "]" };

/**
 * Returns the offset just past the bracket that closes the one at `open`, skipping over
 * string literals and comments. Returns the end of the text if it never closes.
 */
export function matchBracket(text: string, open: number): number {
  const opener = text[open]!;
  const closer = CLOSER[opener]!;
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      i = skipString(text, i);
      continue;
    }
    if (ch === "/" && text[i + 1] === "/") {
      const nl = text.indexOf("\n", i);
      i = nl === -1 ? text.length : nl;
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      const close = text.indexOf("*/", i + 2);
      i = close === -1 ? text.length : close + 1;
      continue;
    }
    if (ch === opener) depth++;
    else if (ch === closer && --depth === 0) return i + 1;
  }
  return text.length;
}

function skipString(text: string, start: number): number {
  const quote = text[start];
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === quote) return i;
    else if (quote !== "`" && text[i] === "\n") return i;
  }
  return text.length;
}

const ATTR_QUOTED = /(?:\b|:)(?:class|className|class:list|ngClass|tw)\]?\s*=\s*(["'`])/g;
const ATTR_EXPRESSION = /\b(?:class|className|class:list)\s*=\s*\{/g;
const ANGULAR_CLASS_BINDING = /(?<=\s)\[class\.((?:[^\s\[\]="'`<>]|\[[^\s\[\]"'`<>]+\])+)\]\s*=\s*["']/g;
const SVELTE_CLASS_DIRECTIVE = /(?<=\s)class:((?:[^\s=/>'"`{}(),;]|\/(?!>))+)(?=\s|=|\/?>|$)/g;
const CLASS_HELPER = /\b(?:cn|clsx|classnames|classNames|cva|cx|twMerge|twJoin|tv)\s*\(/g;
const BLADE_CLASS = /(?<![@\w])@class\s*\(\s*\[/g;
const TAGGED_TEMPLATE = /\btw(?:\.\w+)?`/g;
const APPLY = /@apply\s+([^;{}]+)/g;

/**
 * Finds the class lists in the array of a Blade `@class([...])`: an item that is only a string,
 * or the string key of a `'class' => $condition` pair. Strings in a condition aren't classes.
 */
function bladeClassLists(text: string, start: number, end: number): Region[] {
  const regions: Region[] = [];
  let itemStart = true;
  for (let i = start; i < end; i++) {
    const ch = text[i]!;
    if (ch === "'" || ch === '"') {
      const close = skipString(text, i);
      if (itemStart && /^(?:\s|\/\*[\s\S]*?\*\/)*(?:,|=>|$)/.test(text.slice(close + 1, end))) regions.push({ start: i + 1, end: close });
      i = close;
      itemStart = false;
    } else if (text.startsWith("//", i)) {
      const nl = text.indexOf("\n", i);
      i = nl === -1 ? end : nl;
    } else if (text.startsWith("/*", i)) {
      const close = text.indexOf("*/", i + 2);
      i = close === -1 ? end : close + 1;
    } else if (ch in CLOSER) {
      i = matchBracket(text, i) - 1;
      itemStart = false;
    } else if (ch === ",") {
      itemStart = true;
    } else if (ch.trim()) {
      itemStart = false;
    }
  }
  return regions;
}

/** Finds the parts of a file that hold Tailwind class lists. */
export function classRegions(text: string, ext?: string): Region[] {
  const regions: Region[] = [];
  for (const m of text.matchAll(ATTR_QUOTED)) {
    const quoteAt = m.index + m[0].length - 1;
    regions.push({ start: quoteAt + 1, end: skipString(text, quoteAt) });
  }
  for (const re of [ATTR_EXPRESSION, CLASS_HELPER]) {
    for (const m of text.matchAll(re)) {
      const open = m.index + m[0].length - 1;
      regions.push({ start: open + 1, end: matchBracket(text, open) - 1 });
    }
  }
  if (ext === ".php") {
    for (const m of text.matchAll(BLADE_CLASS)) {
      const open = m.index + m[0].length - 1;
      regions.push(...bladeClassLists(text, open + 1, matchBracket(text, open) - 1));
    }
  }
  if (ext === ".html" || ext === ".htm" || ext === ".ts" || ext === ".js") {
    for (const m of text.matchAll(ANGULAR_CLASS_BINDING)) {
      const start = m.index + "[class.".length;
      regions.push({ start, end: start + m[1]!.length });
    }
  }
  if (ext === ".svelte") {
    for (const m of text.matchAll(SVELTE_CLASS_DIRECTIVE)) {
      const name = m[1]!;
      if (name === "list") continue;
      const start = m.index + "class:".length;
      regions.push({ start, end: start + name.length });
    }
  }
  for (const m of text.matchAll(TAGGED_TEMPLATE)) {
    const tick = m.index + m[0].length - 1;
    regions.push({ start: tick + 1, end: skipString(text, tick) });
  }
  for (const m of text.matchAll(APPLY)) {
    regions.push({ start: m.index + m[0].length - m[1]!.length, end: m.index + m[0].length });
  }
  return mergeRegions(regions);
}

/** Overlapping regions (a `cn(...)` inside `className={...}`) are merged so tokens are seen once. */
function mergeRegions(regions: Region[]): Region[] {
  const sorted = regions.filter((r) => r.end > r.start).sort((a, b) => a.start - b.start);
  const merged: Region[] = [];
  for (const r of sorted) {
    const last = merged.at(-1);
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else merged.push({ ...r });
  }
  return merged;
}

/**
 * Splits a region into candidate class tokens. Quotes, braces, parens, commas and semicolons
 * separate tokens, so `cond ? 'ml-2' : ''` and `{ 'mr-2': x }` both yield the class.
 * Square brackets don't, because arbitrary values like `ml-[3px]` contain them.
 */
export function tokenize(text: string, region: Region): ClassToken[] {
  const slice = text.slice(region.start, region.end);
  const tokens: ClassToken[] = [];
  for (const m of slice.matchAll(/[^\s'"`{}(),;]+/g)) {
    let value = m[0];
    let offset = region.start + m.index;
    // Strip array/JS punctuation that sticks to a class: `['ml-2'` or `x]`.
    while (value.startsWith("[") && !value.includes("]")) {
      value = value.slice(1);
      offset++;
    }
    if (value.endsWith("]") && !value.includes("[")) value = value.slice(0, -1);
    if (value.endsWith(":")) value = value.slice(0, -1);
    if (value) tokens.push({ value, offset });
  }
  return tokens;
}

/** `<style>` blocks in HTML, Vue, Svelte and Astro files. */
export function styleBlocks(text: string): Region[] {
  const regions: Region[] = [];
  for (const m of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    const start = m.index + m[0].indexOf(">") + 1;
    regions.push({ start, end: start + m[1]!.length });
  }
  return regions;
}

/** The object inside each JSX `style={{ ... }}`. */
export function inlineStyleObjects(text: string): Region[] {
  const regions: Region[] = [];
  for (const m of text.matchAll(/\bstyle\s*=\s*\{\s*\{/g)) {
    const open = m.index + m[0].length - 1;
    regions.push({ start: open + 1, end: matchBracket(text, open) - 1 });
  }
  return regions;
}
