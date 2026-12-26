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
const PHYSICAL_SIDE_KEYWORD = /(?<![-\w])(left|right)(?![-\w])/i;
const HAS_RTL_OVERRIDE = /:dir\(\s*rtl\s*\)|\[\s*dir\s*=\s*["']?rtl["']?(?:\s+i)?\s*\]/i;
const JS_DECL = new RegExp(`(?<=[{,\\s])(${longestFirst(Object.keys(JS_PROPERTIES))})(\\s*:)`, "g");
const JS_VALUE_DECL = new RegExp(`(?<=[{,\\s])(${Object.keys(JS_VALUE_PROPERTIES).join("|")})(\\s*:\\s*)(["'])(left|right)\\3`, "g");

/** `left: 50%` with `translateX(-50%)` centers the element and is correct in both directions. */
function isCentered(text: string, at: number, value: string): boolean {
  if (!/^50%/.test(value.trim())) return false;
  const blockStart = text.lastIndexOf("{", at);
  const blockEnd = text.indexOf("}", at);
  const block = text.slice(blockStart, blockEnd === -1 ? undefined : blockEnd);
  return /translate(X|3d)?\(\s*-50%/.test(block) || /translate:\s*-50%/.test(block);
}

/** Checks stylesheet text: `.css` files and `<style>` blocks. */
export function checkCss(text: string, region: Region): RawDiagnostic[] {
  const slice = text.slice(region.start, region.end);
  const out: RawDiagnostic[] = [];
  // Comments are blanked out with spaces so offsets stay valid.
  const code = slice.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));

  for (const m of code.matchAll(CSS_DECL)) {
    const [, prop, , value] = m;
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
  for (const m of slice.matchAll(JS_DECL)) {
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
