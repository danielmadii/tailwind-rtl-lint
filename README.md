# tailwind-rtl-lint

[![CI](https://github.com/danielmadii/tailwind-rtl-lint/actions/workflows/ci.yml/badge.svg)](https://github.com/danielmadii/tailwind-rtl-lint/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/tailwind-rtl-lint)](https://www.npmjs.com/package/tailwind-rtl-lint)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/danielmadii/tailwind-rtl-lint/badge)](https://scorecard.dev/viewer/?uri=github.com/danielmadii/tailwind-rtl-lint)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

**Find and fix right-to-left layout bugs before your Arabic or Persian users do.**

```bash
npx tailwind-rtl-lint            # check
npx tailwind-rtl-lint --fix      # rewrite ml-4 → ms-4, text-left → text-start, margin-left → margin-inline-start
npx tailwind-rtl-lint locales messages   # find missing and untranslated keys
```

```
$ npx tailwind-rtl-lint examples

examples/Sheet.tsx
  5:39  error    right-0 → inset-e-0  tailwind/physical-class
  5:52  error    border-l → border-s  tailwind/physical-class
  6:41  error    right-4 → inset-e-4  tailwind/physical-class
  7:22  error    pr-8 → pe-8  tailwind/physical-class
  7:27  error    text-left → text-start  tailwind/physical-class
  8:33  warning  space-x-2 spaces children with margin-left; add rtl:space-x-reverse or use gap-x-* on a flex/grid parent  tailwind/directional-class
  9:28  error    ml-auto → ms-auto  tailwind/physical-class
  9:36  error    rounded-l-full → rounded-s-full  tailwind/physical-class

examples/sheet.css
  2:3  error    margin-left → margin-inline-start  css/physical-property
  3:3  error    text-align: right → text-align: end  css/physical-value

✖ 10 problems (9 errors, 1 warning)
  9 fixable with --fix
```

Try it on [`examples/`](examples/), which also has a pair of locale files for the `locales` command.

No config needed and no dependencies. Also available as an [ESLint plugin](#eslint). It works on `.tsx`, `.jsx`, `.vue`, `.svelte`, `.astro`, `.html`, `.mdx`, `.css`, `.scss` and `.less` files.

## Why

`dir="rtl"` flips text and flexbox, but it doesn't flip `ml-4`, `left-0`, `rounded-l-lg` or `text-left`. These are physical: they mean the left side in every language. In an Arabic UI that puts the close button over the title, the icon gap on the wrong side of the label, and the sidebar border on the outside edge.

Logical utilities (`ms-4`, `inset-s-0`, `rounded-s-lg`, `text-start`) follow the reading direction, so one class works for both directions. Tailwind has had most of them since v3.3, but codebases, UI kits and generated code still mostly use the physical ones. For example, on the `apps/` folder of [shadcn/ui](https://github.com/shadcn-ui/ui) (4,200+ files, December 2026) it reports 2,838 problems in about 1.5 seconds, 2,697 of them auto-fixable.

## What it checks

### Tailwind classes (`tailwind/physical-class`, fixable)

| Physical | Logical |
|---|---|
| `ml-*` `mr-*` `pl-*` `pr-*` | `ms-*` `me-*` `ps-*` `pe-*` |
| `scroll-ml-*` `scroll-pr-*` … | `scroll-ms-*` `scroll-pe-*` … |
| `left-*` `right-*` | `inset-s-*` `inset-e-*` (Tailwind 4.2+), `start-*` `end-*` (3.3–4.1) |
| `text-left` `text-right` | `text-start` `text-end` |
| `float-left` `clear-right` … | `float-start` `clear-end` … (Tailwind 3.4+) |
| `border-l*` `border-r*` | `border-s*` `border-e*` |
| `rounded-l*` `rounded-r*` | `rounded-s*` `rounded-e*` |
| `rounded-tl*` `rounded-tr*` `rounded-bl*` `rounded-br*` | `rounded-ss*` `rounded-se*` `rounded-es*` `rounded-ee*` |

Variants, negatives, important markers (`!ml-2` and `ml-2!`), arbitrary values (`pl-[3px]`) and prefixes (`--prefix tw-` or `--prefix tw:`) are all handled.

Suggestions match the Tailwind version each file resolves to, found the way Node would find it, so monorepos with mixed versions work. Pass `--tailwind 3.4` to override, and with no Tailwind installed the latest is assumed. Tailwind 4.2 deprecated `start-*`/`end-*` in favour of `inset-s-*`/`inset-e-*`, so on 4.2+ existing `start-*` classes get a fixable `tailwind/deprecated-logical` warning. On 3.3, `float-left` is reported without a fix, because `float-start` doesn't exist there yet.

### Directional utilities (`tailwind/directional-class`, warnings)

These have no logical form, so the linter tells you what to add instead: `space-x-*` and `divide-x-*` (add `rtl:space-x-reverse`), `translate-x-*` (add a mirrored `rtl:` translate, for example on a switch thumb), `bg-linear-to-r` and `bg-gradient-to-r`, `origin-left`, `bg-left`/`bg-right` and `object-left`/`object-right`. A class list that already has the `rtl:` counterpart passes.

### CSS and inline styles (`css/*`, `style/*`, fixable)

`margin-left`, `padding-right`, `border-left(-width|-color|-style)`, the four corner radii, `left`, `right`, `scroll-margin-*` and `scroll-padding-*`, plus `text-align`, `float` and `clear` values. These are checked in stylesheets, in `<style>` blocks, and in JSX `style={{ marginLeft: 8 }}` objects. In stylesheets, `background-position` and `transform-origin` values anchored to `left` or `right` get a `css/directional-value` warning unless the file already has a `:dir(rtl)` or `[dir=rtl]` override.

### What it deliberately leaves alone

Not every physical class is a bug. These are skipped:

- **`rtl:` / `ltr:` / `[dir=rtl]` variants.** You've already handled direction.
- **Symmetric pairs** like `ml-2 mr-2`, `left-0 right-0` or `border-l border-r`, which look the same in both directions. This also covers RTL-aware ternaries like `isRtl ? "mr-2" : "ml-2"`.
- **Centering**: `left-1/2 -translate-x-1/2`, and `left: 50%` with `translateX(-50%)`.
- **Physical-side variants** such as `data-[side=left]:border-r` (Radix positions popovers by physical side) or `[&[align=right]]:text-right`.
- **Strings outside class contexts**: `const branch = "pr-42"` isn't a class.

Classes are found in `class`, `className`, `:class`, `class:list`, `[ngClass]`, `[class.name]` (Angular), `class:name` (Svelte) and `tw` attributes, in `cn()`, `clsx()`, `classnames()`, `cva()`, `cx()`, `twMerge()`, `twJoin()` and `tv()` calls, in Blade `@class([...])` directives, in `` tw`…` `` templates, and in `@apply`.

To silence a line, use `// rtl-lint-disable-next-line` or `// rtl-lint-disable-line`. Put `/* rtl-lint-disable-file */` near the top of a file to skip it entirely.

## Locale files

```bash
npx tailwind-rtl-lint locales messages --base en
```

The command reads JSON, `.yml` and `.yaml` files. Use flat files such as `messages/en.json` and `messages/ar.yml`, or namespace folders such as `locales/en/common.yaml` and `locales/ar/common.yaml`.

For Rails, a single outer key matching the filename is optional. In `config/locales/ar.yml`, this translation is checked as `nav.home`.

```yaml
ar:
  nav:
    home: "الرئيسية"
```

YAML support covers nested maps of strings, plain or quoted values, and literal (`|`) and folded (`>`) blocks. Quote a value that starts with a placeholder such as `"{name}"`. Sequences, anchors, aliases, tags and flow collections are unsupported. The error includes the file and line.

| Rule | Severity | Example |
|---|---|---|
| `locales/missing-key` | error | `ar: missing "checkout.cta" (en: "Pay now")` |
| `locales/placeholder-mismatch` | error | `ar: "greeting" has placeholders [] but en has [name]` |
| `locales/empty-value` | error | `he: "footer.legal" is empty` |
| `locales/plural-categories` | warning | `ar: "items" is missing plural categories for count: zero, two, few, many` |
| `locales/untranslated` | warning | `ar: "nav.settings" has no ar script, looks untranslated: "Settings"` |
| `locales/extra-key` | warning | `ar: "old.banner" is not in en` |

For each ICU `plural`, the checker requires `other` plus the cardinal categories that `Intl.PluralRules` selects for integers from 0 through 1000 in the target locale. This skips categories used only for larger numbers or fractions, such as French `many` at one million.

Without an offset, an exact selector can cover a category only if a single integer in that range selects it. For example, `=1` covers Arabic `one`. Russian still needs `one` because it also applies to 21, 31 and other counts.

For RTL locales (`ar`, `he`, `fa`, `ur`, `ps`, `ckb` and others), "untranslated" means the value has letters but none in an RTL script. That catches English copied into `ar.json`, which is the most common Arabic i18n bug. For other locales, it means the value is identical to the base. Placeholders are compared as sets across `{name}`, `{{name}}`, ICU `{count, plural, …}`, `%s`/`%1$d` and `:name`, so Arabic's six plural categories don't trigger false alarms. Brand names and other values that should stay as they are can be exempted with `--allow-same "common.brand" --allow-same "legal.*"`.

## ESLint

The same checks ship as an ESLint plugin, so problems show up in your editor as you type and `eslint --fix` fixes them. It works with any parser: typescript-eslint for `.tsx`, vue-eslint-parser, svelte-eslint-parser, astro-eslint-parser, and `@eslint/css` for stylesheets.

```js
// eslint.config.js
import rtl from "tailwind-rtl-lint/eslint";

export default [
  // ...your existing config
  rtl.configs.recommended,
];
```

| Rule | Default | Fixable |
|---|---|---|
| `tailwind-rtl/physical-class` | error | yes |
| `tailwind-rtl/directional-class` | warn | |
| `tailwind-rtl/deprecated-logical` | warn | yes |
| `tailwind-rtl/physical-property` | error | yes |
| `tailwind-rtl/physical-value` | error | yes |

The Tailwind version is detected per file, as with the CLI. To set it or a prefix explicitly:

```js
{ settings: { "tailwind-rtl": { tailwindVersion: "3.4.17", prefix: "tw-" } } }
```

The locale checks stay in the CLI, because they compare whole folders, not single files.

## CI

```yaml
- run: npx tailwind-rtl-lint --format github
- run: npx tailwind-rtl-lint locales messages --format github
```

`--format github` turns each problem into an annotation on the pull request diff. The exit status is 1 when there are errors, or more warnings than `--max-warnings`, and 2 on a usage error. `--format json` gives machine-readable output.

## Options

```
tailwind-rtl-lint [paths...]        default: .
  --fix                 rewrite fixable problems in place
  --format <name>       text | json | github
  --prefix <prefix>     Tailwind prefix: tw- (v3) or tw: (v4)
  --tailwind <version>  target version (default: detected per file, else latest)
  --ignore <glob>       skip paths, e.g. "**/*.stories.tsx" (repeatable)
  --max-warnings <n>    fail when warnings exceed n
  --quiet               errors only

tailwind-rtl-lint locales [dir]
  --base <locale>       default: en
  --allow-same <key>    keys allowed to match the base, * wildcards (repeatable)
```

`node_modules`, `.git`, `.next`, `dist`, `build`, `out`, `coverage` and similar folders are always skipped.

## Config file

To check options into your repository, add `rtl-lint.config.json` in the working directory or a `"tailwind-rtl-lint"` key in `package.json` (`rtl-lint.config.json` takes precedence). CLI flags override config values, and unknown keys exit with status 2.

```json
{
  "prefix": "tw-",
  "ignore": ["**/*.stories.tsx"],
  "maxWarnings": 0,
  "locales": {
    "dir": "messages",
    "base": "en",
    "allowSame": ["common.brand"]
  }
}
```

Supported top-level keys: `prefix`, `tailwind`, `format`, `ignore`, `maxWarnings`, `quiet`, and `locales` (`dir`, `base`, `allowSame`).

## API

```ts
import { applyFixes, checkLocales, lintSource } from "tailwind-rtl-lint";

const diagnostics = lintSource(source, "page.tsx", { prefix: "tw-" });
const fixed = applyFixes(source, diagnostics.flatMap((d) => (d.fix ? [d.fix] : [])));
```

## Compared to eslint-plugin-rtl-friendly

[eslint-plugin-rtl-friendly](https://github.com/AhmedBaset/eslint-plugin-rtl-friendly) is a good choice if you only need Tailwind classes in JSX. This tool also covers Vue, Svelte, Astro, HTML and CSS files, inline styles and translation files, follows the installed Tailwind version, and skips the symmetric, centering and physical-side cases described above. It runs with or without ESLint.

## Contributing

Bug reports with a snippet are the most useful thing you can send. See [CONTRIBUTING.md](CONTRIBUTING.md) and the [good first issues](https://github.com/danielmadii/tailwind-rtl-lint/labels/good%20first%20issue).

## License

[MIT](LICENSE) © Daniel Madi
