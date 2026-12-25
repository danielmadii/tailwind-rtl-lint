import type { LintOptions, RawDiagnostic } from "./types.ts";

export interface ClassToken {
  value: string;
  /** Offset of the token in the file. */
  offset: number;
}

interface ParsedClass {
  variants: string[];
  /** Everything before the utility: variants, `!`, `-`, the Tailwind prefix. */
  head: string;
  utility: string;
  /** Trailing `!` (Tailwind v4 important syntax). */
  tail: string;
  negative: boolean;
}

/** Splits `md:hover:!-ml-2` into variants and utility, keeping `[...]` arbitrary parts intact. */
export function parseClass(token: string, prefix = ""): ParsedClass | null {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of token) {
    if (ch === "[" || ch === "(") depth++;
    else if (ch === "]" || ch === ")") depth--;
    if (ch === ":" && depth === 0) {
      parts.push(current);
      current = "";
    } else current += ch;
  }
  let last = current;
  const variants = parts;
  // Tailwind v4 prefixes look like a variant: `tw:ml-2`.
  if (prefix.endsWith(":")) {
    if (variants[0] !== prefix.slice(0, -1)) return null;
    variants.shift();
  }
  let head = variants.map((v) => `${v}:`).join("");
  if (prefix.endsWith(":")) head = prefix + head;
  if (last.startsWith("!")) {
    head += "!";
    last = last.slice(1);
  }
  let tail = "";
  if (last.endsWith("!")) {
    tail = "!";
    last = last.slice(0, -1);
  }
  const negative = last.startsWith("-");
  if (negative) {
    head += "-";
    last = last.slice(1);
  }
  if (prefix && !prefix.endsWith(":")) {
    if (!last.startsWith(prefix)) return null;
    head += prefix;
    last = last.slice(prefix.length);
  }
  if (!last) return null;
  return { variants, head, utility: last, tail, negative };
}

type Side = "l" | "r";

/** What the target Tailwind version offers, which decides the suggested replacement. */
export interface TailwindFeatures {
  /** Tailwind 4.2 deprecated `start-*`/`end-*` in favour of `inset-s-*`/`inset-e-*`. */
  inset: Record<Side, string>;
  /** `float-start` and `clear-start` arrived in Tailwind 3.4. */
  logicalFloat: boolean;
  deprecatedStartEnd: boolean;
}

function versionAtLeast(version: string, major: number, minor: number): boolean {
  const [maj = 0, min = 0] = version.split(".").map((n) => Number.parseInt(n, 10));
  return maj > major || (maj === major && min >= minor);
}

/** Features for a Tailwind version; without one, assumes the latest. */
export function featuresFor(version?: string): TailwindFeatures {
  const insetS = !version || versionAtLeast(version, 4, 2);
  return {
    inset: insetS ? { l: "inset-s", r: "inset-e" } : { l: "start", r: "end" },
    logicalFloat: !version || versionAtLeast(version, 3, 4),
    deprecatedStartEnd: insetS,
  };
}

interface PhysicalRule {
  pattern: RegExp;
  /** The logical replacement (`null` when this Tailwind version has none) and the mirrored physical class. */
  match(m: RegExpMatchArray, f: TailwindFeatures): { logical: string | null; mirror: string; note?: string };
}

const SIDE_LOGICAL: Record<Side, string> = { l: "s", r: "e" };
const flip = (s: Side): Side => (s === "l" ? "r" : "l");

const CORNER_LOGICAL: Record<string, string> = { tl: "ss", tr: "se", bl: "es", br: "ee" };
const CORNER_MIRROR: Record<string, string> = { tl: "tr", tr: "tl", bl: "br", br: "bl" };

const PHYSICAL_RULES: PhysicalRule[] = [
  {
    // ml-4 pr-2 scroll-ml-4 scroll-pr-2
    pattern: /^(scroll-m|scroll-p|m|p)([lr])-(.+)$/,
    match: ([, family, side, value]) => ({
      logical: `${family}${SIDE_LOGICAL[side as Side]}-${value}`,
      mirror: `${family}${flip(side as Side)}-${value}`,
    }),
  },
  {
    pattern: /^(left|right)-(.+)$/,
    match: ([, side, value], f) => ({
      logical: `${f.inset[side === "left" ? "l" : "r"]}-${value}`,
      mirror: `${side === "left" ? "right" : "left"}-${value}`,
    }),
  },
  {
    pattern: /^text-(left|right)$/,
    match: ([, side]) => ({
      logical: `text-${side === "left" ? "start" : "end"}`,
      mirror: `text-${side === "left" ? "right" : "left"}`,
    }),
  },
  {
    pattern: /^(float|clear)-(left|right)$/,
    match: ([, family, side], f) => ({
      logical: f.logicalFloat ? `${family}-${side === "left" ? "start" : "end"}` : null,
      mirror: `${family}-${side === "left" ? "right" : "left"}`,
      note: `${family}-start/end need Tailwind 3.4; pair it with rtl:${family}-${side === "left" ? "right" : "left"}`,
    }),
  },
  {
    // border-l border-r-2 border-l-red-500 rounded-l rounded-r-lg
    pattern: /^(border|rounded)-([lr])(-.+)?$/,
    match: ([, family, side, rest = ""]) => ({
      logical: `${family}-${SIDE_LOGICAL[side as Side]}${rest}`,
      mirror: `${family}-${flip(side as Side)}${rest}`,
    }),
  },
  {
    pattern: /^rounded-(tl|tr|bl|br)(-.+)?$/,
    match: ([, corner, rest = ""]) => ({
      logical: `rounded-${CORNER_LOGICAL[corner!]}${rest}`,
      mirror: `rounded-${CORNER_MIRROR[corner!]}${rest}`,
    }),
  },
];

interface DirectionalRule {
  pattern: RegExp;
  message: (utility: string) => string;
  /** The class list already handles RTL when it contains one of these utilities under an `rtl:` variant. */
  rtlCounterpart: RegExp;
}

const DIRECTIONAL_RULES: DirectionalRule[] = [
  {
    pattern: /^space-x-(?!reverse$).+/,
    message: (u) => `${u} spaces children with margin-left; add rtl:space-x-reverse or use gap-x-* on a flex/grid parent`,
    rtlCounterpart: /^space-x-reverse$/,
  },
  {
    pattern: /^divide-x(-(?!reverse$).+)?$/,
    message: (u) => `${u} draws borders on the physical left; add rtl:divide-x-reverse`,
    rtlCounterpart: /^divide-x-reverse$/,
  },
  {
    pattern: /^translate-x-.+/,
    message: (u) => `${u} moves along the physical x axis; add a mirrored rtl: translate if the movement is directional`,
    rtlCounterpart: /^translate-x-/,
  },
  {
    pattern: /^bg-(gradient|linear)-to-(l|r|tl|tr|bl|br)$/,
    message: (u) => `${u} points in a physical direction; add an rtl: variant with the mirrored direction if it matters`,
    rtlCounterpart: /^bg-(gradient|linear)-to-/,
  },
  {
    pattern: /^origin-(left|right|top-left|top-right|bottom-left|bottom-right)$/,
    message: (u) => `${u} anchors transforms to a physical side; add an rtl: variant with the mirrored origin if it matters`,
    rtlCounterpart: /^origin-/,
  },
  {
    pattern: /^bg-(left|right|left-top|left-bottom|right-top|right-bottom|top-left|top-right|bottom-left|bottom-right)$/,
    message: (u) => `${u} positions the background on a physical side; add an rtl: variant with the mirrored position if it matters`,
    rtlCounterpart: /^bg-(left|right|center|top|bottom|left-top|left-bottom|right-top|right-bottom|top-left|top-right|bottom-left|bottom-right)$|^bg-\[position:/,
  },
  {
    pattern: /^object-(left|right|left-top|left-bottom|right-top|right-bottom|top-left|top-right|bottom-left|bottom-right)$/,
    message: (u) => `${u} positions replaced content on a physical side; add an rtl: variant with the mirrored position if it matters`,
    rtlCounterpart: /^object-(left|right|center|top|bottom|left-top|left-bottom|right-top|right-bottom|top-left|top-right|bottom-left|bottom-right)$|^object-\[/,
  },
];

const isDirectionVariant = (v: string) => /^(rtl|ltr)$|\[dir=|:dir\(/.test(v);
/**
 * Variants such as `data-[side=left]` (Radix popovers) or `[&[align=right]]` select on a
 * physical side, so the physical utility under them is intentional.
 */
const isPhysicalSideVariant = (v: string) => /\b(left|right)\b/.test(v);

/**
 * Checks one class list (the classes of one attribute, call or string). The whole list is
 * needed to recognise symmetric pairs like `ml-2 mr-2` and the `left-1/2 -translate-x-1/2`
 * centering idiom, which are correct in both directions.
 */
export function checkClassList(tokens: ClassToken[], opts: LintOptions = {}): RawDiagnostic[] {
  const features = featuresFor(opts.tailwindVersion);
  const parsed = tokens.map((t) => ({ token: t, cls: parseClass(t.value, opts.prefix) }));
  const present = new Set(tokens.map((t) => t.value));
  const rtlUtilities = parsed.filter((p) => p.cls?.variants.some(isDirectionVariant)).map((p) => p.cls!.utility);
  const out: RawDiagnostic[] = [];

  const centered = (utility: string) =>
    /^(left|right)-1\/2$/.test(utility) && parsed.some((p) => p.cls && /^translate-x-1\/2$/.test(p.cls.utility) && p.cls.negative);

  for (const { token, cls } of parsed) {
    if (!cls || cls.variants.some((v) => isDirectionVariant(v) || isPhysicalSideVariant(v))) continue;

    for (const rule of PHYSICAL_RULES) {
      const m = cls.utility.match(rule.pattern);
      if (!m) continue;
      const { logical, mirror, note } = rule.match(m, features);
      if (present.has(cls.head + mirror + cls.tail) || centered(cls.utility)) break;
      if (logical === null) {
        out.push({ offset: token.offset, rule: "tailwind/physical-class", severity: "error", message: `${token.value} is physical; ${note}` });
        break;
      }
      const replacement = cls.head + logical + cls.tail;
      out.push({
        offset: token.offset,
        rule: "tailwind/physical-class",
        severity: "error",
        message: `${token.value} → ${replacement}`,
        fix: { start: token.offset, end: token.offset + token.value.length, text: replacement },
      });
      break;
    }

    const legacy = features.deprecatedStartEnd ? cls.utility.match(/^(start|end)-(.+)$/) : null;
    if (legacy) {
      const replacement = `${cls.head}inset-${legacy[1] === "start" ? "s" : "e"}-${legacy[2]}${cls.tail}`;
      out.push({
        offset: token.offset,
        rule: "tailwind/deprecated-logical",
        severity: "warning",
        message: `${token.value} is deprecated since Tailwind 4.2 → ${replacement}`,
        fix: { start: token.offset, end: token.offset + token.value.length, text: replacement },
      });
    }

    for (const rule of DIRECTIONAL_RULES) {
      if (!rule.pattern.test(cls.utility)) continue;
      if (rule.pattern.source.startsWith("^translate") && parsed.some((p) => p.cls && centered(p.cls.utility))) break;
      if (rtlUtilities.some((u) => rule.rtlCounterpart.test(u))) break;
      out.push({ offset: token.offset, rule: "tailwind/directional-class", severity: "warning", message: rule.message(token.value) });
      break;
    }
  }
  return out;
}
