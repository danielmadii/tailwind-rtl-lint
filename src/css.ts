import { matchBracket } from "./extract.ts";
import type { Region } from "./extract.ts";
import type { RawDiagnostic } from "./types.ts";

const CSS_PROPERTIES: Record<string, string> = {
  "margin-left": "margin-inline-start",
  "margin-right": "margin-inline-end",
  "padding-left": "padding-inline-start",
  "padding-right": "padding-inline-end",
  "border-left": "border-inline-start",
  "border-right": "border-inline-end",
  "border-left-width": "border-inline-start-width",
  "border-right-width": "border-inline-end-width",
  "border-left-color": "border-inline-start-color",
  "border-right-color": "border-inline-end-color",
  "border-left-style": "border-inline-start-style",
  "border-right-style": "border-inline-end-style",
  "border-top-left-radius": "border-start-start-radius",
  "border-top-right-radius": "border-start-end-radius",
  "border-bottom-left-radius": "border-end-start-radius",
  "border-bottom-right-radius": "border-end-end-radius",
  "scroll-margin-left": "scroll-margin-inline-start",
  "scroll-margin-right": "scroll-margin-inline-end",
  "scroll-padding-left": "scroll-padding-inline-start",
  "scroll-padding-right": "scroll-padding-inline-end",
  left: "inset-inline-start",
  right: "inset-inline-end",
};

const VALUE_PROPERTIES: Record<string, Record<string, string>> = {
  "text-align": { left: "start", right: "end" },
  float: { left: "inline-start", right: "inline-end" },
  clear: { left: "inline-start", right: "inline-end" },
};

const DIRECTIONAL_VALUE_PROPERTIES = ["background-position-x", "background-position", "transform-origin"];

const toCamel = (s: string) => s.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
const JS_PROPERTIES = Object.fromEntries(Object.entries(CSS_PROPERTIES).map(([k, v]) => [toCamel(k), toCamel(v)]));
const JS_VALUE_PROPERTIES = Object.fromEntries(Object.entries(VALUE_PROPERTIES).map(([k, v]) => [toCamel(k), v]));

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const longestFirst = (keys: string[]) => [...keys].sort((a, b) => b.length - a.length).map(escape).join("|");

// A declaration starts after `{`, `;` or whitespace, which rules out selectors like `.left:hover`.
const CSS_DECL = new RegExp(`(?<=[{;\\s])(${longestFirst(Object.keys(CSS_PROPERTIES))})(\\s*:\\s*)([^;}]*)`, "g");
const CSS_VALUE_DECL = new RegExp(`(?<=[{;\\s])(${Object.keys(VALUE_PROPERTIES).map(escape).join("|")})(\\s*:\\s*)(left|right)\\b`, "g");
const CSS_DIRECTIONAL_VALUE_DECL = new RegExp(`(?<=[{;\\s])(${longestFirst(DIRECTIONAL_VALUE_PROPERTIES)})(\\s*:\\s*)([^;}]*)`, "g");
const SHORTHAND_PROPERTIES = ["margin", "padding", "inset", "scroll-margin", "scroll-padding"];
const CSS_SHORTHAND_DECL = new RegExp(`(?:^|(?<=[{;]))(\\s*)(${longestFirst(SHORTHAND_PROPERTIES)})(\\s*:\\s*)([^;}]*)`, "gi");
const JS_SHORTHAND_DECL = new RegExp(`^(\\s*)(["']?)(${longestFirst(SHORTHAND_PROPERTIES.map(toCamel))})\\2(\\s*:\\s*)(["'])([^"'\\\\\\r\\n]*)\\5\\s*$`);
const PHYSICAL_SIDE_KEYWORD = /(?<![-\w])(left|right)(?![-\w])/i;
const HAS_RTL_OVERRIDE = /:dir\(\s*rtl\s*\)|\[\s*dir\s*=\s*["']?rtl["']?(?:\s+i)?\s*\]/i;
const JS_DECL = new RegExp(`(?<=[{,\\s])(${longestFirst(Object.keys(JS_PROPERTIES))})(\\s*:)`, "g");
const JS_VALUE_DECL = new RegExp(`(?<=[{,\\s])(${Object.keys(JS_VALUE_PROPERTIES).join("|")})(\\s*:\\s*)(["'])(left|right)\\3`, "g");

/** Split only at top-level separators; function arguments and quoted strings stay together. */
function topLevelParts(text: string, separator: "space" | "comma"): { value: string; start: number }[] {
  const parts: { value: string; start: number }[] = [];
  let start = 0;
  const push = (end: number) => {
    const value = text.slice(start, end);
    if (value.trim()) parts.push({ value, start });
    start = end + 1;
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '"' || ch === "'" || ch === "`") {
      while (++i < text.length) {
        if (text[i] === "\\") i++;
        else if (text[i] === ch) break;
      }
    } else if (ch === "(" || ch === "[" || ch === "{") {
      i = matchBracket(text, i) - 1;
    } else if (ch === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 1;
    } else if (ch === "/" && text[i + 1] === "/") {
      const end = text.indexOf("\n", i + 2);
      i = end < 0 ? text.length : end;
    } else if (separator === "space" ? /\s/.test(ch) : ch === ",") {
      push(i);
    }
  }
  push(text.length);
  return parts;
}

/** Mask nested tokens and custom-property payloads for declaration discovery only. */
function shorthandScanText(text: string): string {
  const chars = text.split("");
  const mask = (start: number, end: number) => {
    for (let i = start; i < end; i++) if (chars[i] !== "\n") chars[i] = " ";
  };
  const closer: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
  // CSS functions and bracketed components can contain literal declaration separators.
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "(" && text[i] !== "[") continue;
    const stack = [closer[text[i]!]!];
    let end = i + 1;
    for (; end < text.length && stack.length; end++) {
      const ch = text[end]!;
      if (ch in closer) stack.push(closer[ch]!);
      else if (ch === stack.at(-1)) stack.pop();
    }
    // Conservatively mask the remainder if the group is incomplete.
    mask(i + 1, end);
    i = end - 1;
  }
  const code = chars.join("");
  const custom = /(?:^|(?<=[{;]))\s*--[^\s:;{}]+\s*:/g;
  for (let m = custom.exec(code); m; m = custom.exec(code)) {
    const start = m.index + m[0].length;
    let depth = 0;
    let end = start;
    for (; end < code.length; end++) {
      const ch = code[end]!;
      if (ch === "{") depth++;
      else if (ch === "}" && depth > 0) depth--;
      else if (depth === 0 && (ch === ";" || ch === "}")) break;
    }
    mask(start, end);
    custom.lastIndex = end;
  }
  return chars.join("");
}

/** CSS four-value shorthands are top, right, bottom, left. */
function asymmetricShorthand(value: string): { block: string; inline: string; important: string } | undefined {
  const important = value.match(/\s*!\s*important\s*$/i);
  const raw = (important ? value.slice(0, important.index) : value).trim();
  // Don't try to rewrite escaped, string-valued or incomplete CSS.
  if (/["'\\{};]/.test(raw)) return;
  // Incomplete or mismatched functions are unsafe to auto-fix.
  const open: string[] = [];
  for (const ch of raw) {
    if (ch === "(" || ch === "[") open.push(ch);
    else if (ch === ")" || ch === "]") {
      if (open.pop() !== (ch === ")" ? "(" : "[")) return;
    }
  }
  if (open.length) return;
  const parts = topLevelParts(raw, "space").map((part) => part.value);
  if (parts.length !== 4) return;
  const [top, right, bottom, left] = parts as [string, string, string, string];
  if (right === left) return;
  return { block: top === bottom ? top : `${top} ${bottom}`, inline: `${left} ${right}`, important: important ? " !important" : "" };
}

/** `left: 50%` with `translateX(-50%)` centers the element and is correct in both directions. */
function isCentered(text: string, at: number, value: string): boolean {
  if (!/^50%/.test(value.trim())) return false;
  const blockStart = text.lastIndexOf("{", at);
  const blockEnd = text.indexOf("}", at);
  const block = text.slice(blockStart, blockEnd === -1 ? undefined : blockEnd);
  return /translate(X|3d)?\(\s*-50%/.test(block) || /translate:\s*-50%/.test(block);
}

const mirrorOf = (prop: string) => prop.replace(/left|right/i, (side) => ({ left: "right", right: "left", Left: "Right", Right: "Left" })[side]!);

interface Declaration {
  index: number;
  prop: string;
  value: string;
}

/**
 * Offsets of declarations whose block sets the opposite side to the same value, such as
 * `left: 0; right: 0`. These look the same in both directions. When a property is repeated
 * (fallback values), the whole sequence has to match.
 */
function symmetricOffsets(text: string, declarations: Declaration[]): Set<number> {
  const blocks = new Map<number, Map<string, Declaration[]>>();
  const open = [-1];
  const tokens = text.matchAll(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|[{}]/g);
  let token = tokens.next();
  for (const d of declarations) {
    for (; !token.done && token.value.index < d.index; token = tokens.next()) {
      if (token.value[0] === "{") open.push(token.value.index);
      else if (token.value[0] === "}" && open.length > 1) open.pop();
    }
    const block = open.at(-1)!;
    if (!blocks.has(block)) blocks.set(block, new Map());
    const props = blocks.get(block)!;
    props.set(d.prop, [...(props.get(d.prop) ?? []), d]);
  }

  const offsets = new Set<number>();
  for (const props of blocks.values()) {
    for (const [prop, own] of props) {
      const other = props.get(mirrorOf(prop));
      if (other?.length === own.length && own.every((d, i) => d.value === other[i]!.value)) {
        for (const d of own) offsets.add(d.index);
      }
    }
  }
  return offsets;
}

/** The source of an object property's value, up to the next comma or the end of the object. */
function jsValueAt(text: string, start: number): string {
  let depth = 0;
  for (const m of text.slice(start).matchAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|[([{}\]),]/g)) {
    if (depth === 0 && /^[,)\]}]$/.test(m[0])) return text.slice(start, start + m.index).trim();
    if (/^[([{]$/.test(m[0])) depth++;
    else if (/^[)\]}]$/.test(m[0])) depth--;
  }
  return text.slice(start).trim();
}

/** Checks stylesheet text: `.css` files and `<style>` blocks. */
export function checkCss(text: string, region: Region): RawDiagnostic[] {
  const slice = text.slice(region.start, region.end);
  const out: RawDiagnostic[] = [];
  // Comments are blanked out with spaces so offsets stay valid.
  const code = slice.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));

  const declarations = [...code.matchAll(CSS_DECL)];
  const symmetric = symmetricOffsets(code, declarations.map((m) => ({ index: m.index, prop: m[1]!, value: m[3]!.trim() })));
  for (const m of declarations) {
    const [, prop, , value] = m;
    if (symmetric.has(m.index)) continue;
    if ((prop === "left" || prop === "right") && isCentered(code, m.index, value!)) continue;
    const offset = region.start + m.index;
    out.push({
      offset,
      rule: "css/physical-property",
      severity: "error",
      message: `${prop} → ${CSS_PROPERTIES[prop!]}`,
      fix: { start: offset, end: offset + prop!.length, text: CSS_PROPERTIES[prop!]! },
    });
  }
  // Mask strings too so declarations inside e.g. content: "..." aren't reported.
  const unquotedCode = code.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, (str) => str.replace(/[^\n]/g, " "));
  for (const m of shorthandScanText(unquotedCode).matchAll(CSS_SHORTHAND_DECL)) {
    const [, leading, prop, spacing] = m;
    const start = m.index + leading!.length;
    const offset = region.start + start;
    const valueStart = start + prop!.length + spacing!.length;
    const valueEnd = m.index + m[0].length;
    const value = code.slice(valueStart, valueEnd);
    const values = asymmetricShorthand(value);
    if (!values) continue;
    const property = prop!.toLowerCase();
    const replacement = `${property}-block${spacing}${values.block}${values.important}; ${property}-inline${spacing}${values.inline}${values.important}`;
    // Don't remove or reorder comments from the original declaration.
    const hasComments = slice.slice(start, valueEnd).includes("/*");
    out.push({
      offset,
      rule: "css/physical-property",
      severity: "error",
      message: `${prop} → ${replacement}`,
      ...(hasComments ? {} : { fix: { start: offset, end: region.start + valueEnd - (value.length - value.trimEnd().length), text: replacement } }),
    });
  }
  for (const m of code.matchAll(CSS_VALUE_DECL)) {
    const [whole, prop, , value] = m;
    const replacement = VALUE_PROPERTIES[prop!]![value!]!;
    const valueOffset = region.start + m.index + whole.length - value!.length;
    out.push({
      offset: region.start + m.index,
      rule: "css/physical-value",
      severity: "error",
      message: `${prop}: ${value} → ${prop}: ${replacement}`,
      fix: { start: valueOffset, end: valueOffset + value!.length, text: replacement },
    });
  }
  if (!HAS_RTL_OVERRIDE.test(code)) {
    for (const m of code.matchAll(CSS_DIRECTIONAL_VALUE_DECL)) {
      const [, prop, , value] = m;
      const trimmed = value!.trim();
      if (!PHYSICAL_SIDE_KEYWORD.test(trimmed)) continue;
      out.push({
        offset: region.start + m.index,
        rule: "css/directional-value",
        severity: "warning",
        message: `${prop}: ${trimmed} anchors to a physical side; add a :dir(rtl) or [dir=rtl] override if the position is directional`,
      });
    }
  }
  return out;
}

/** Checks a JSX `style={{ ... }}` object. */
export function checkInlineStyle(text: string, region: Region): RawDiagnostic[] {
  const slice = text.slice(region.start, region.end);
  const out: RawDiagnostic[] = [];
  const declarations = [...slice.matchAll(JS_DECL)];
  const symmetric = symmetricOffsets(
    slice,
    declarations.map((m) => ({ index: m.index, prop: m[1]!, value: jsValueAt(slice, m.index + m[0].length) })),
  );
  for (const m of declarations) {
    if (symmetric.has(m.index)) continue;
    const prop = m[1]!;
    const offset = region.start + m.index;
    out.push({
      offset,
      rule: "style/physical-property",
      severity: "error",
      message: `${prop} → ${JS_PROPERTIES[prop]}`,
      fix: { start: offset, end: offset + prop.length, text: JS_PROPERTIES[prop]! },
    });
  }
  const properties = topLevelParts(slice, "comma");
  for (const part of properties) {
    const m = JS_SHORTHAND_DECL.exec(part.value);
    if (!m) continue;
    const [, leading, keyQuote, prop, spacing, quote, value] = m;
    const values = asymmetricShorthand(value!);
    if (!values || values.important) continue;
    const offset = region.start + part.start + leading!.length;
    const block = `${prop}Block`, inline = `${prop}Inline`;
    const replacement = `${keyQuote}${block}${keyQuote}${spacing}${quote}${values.block}${quote}, ${keyQuote}${inline}${keyQuote}${spacing}${quote}${values.inline}${quote}`;
    // Avoid introducing duplicate keys when logical shorthands are already present.
    const duplicate = properties.some(({ value }) => new RegExp(`^\\s*["']?(?:${block}|${inline})["']?\\s*:`).test(value));
    out.push({
      offset,
      rule: "style/physical-property",
      severity: "error",
      message: `${prop} → ${replacement}`,
      ...(duplicate ? {} : { fix: { start: offset, end: region.start + part.start + part.value.trimEnd().length, text: replacement } }),
    });
  }
  for (const m of slice.matchAll(JS_VALUE_DECL)) {
    const [whole, prop, , , value] = m;
    const replacement = JS_VALUE_PROPERTIES[prop!]![value!]!;
    const valueOffset = region.start + m.index + whole.length - value!.length - 1;
    out.push({
      offset: region.start + m.index,
      rule: "style/physical-value",
      severity: "error",
      message: `${prop}: '${value}' → ${prop}: '${replacement}'`,
      fix: { start: valueOffset, end: valueOffset + value!.length, text: replacement },
    });
  }
  return out;
}
