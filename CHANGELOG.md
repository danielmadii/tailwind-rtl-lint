# Changelog

## Unreleased

- Detect and auto-fix physical classes in Laravel Blade `@class([...])` directives.
- Support JSON config files (`rtl-lint.config.json` in cwd, or `"tailwind-rtl-lint"` in `package.json`), with CLI flag overrides and exit code 2 on unknown keys or invalid values.
- Detect and auto-fix physical classes in Angular single-class bindings (e.g. `[class.pl-2]` → `[class.ps-2]`).
- Warn on physical background and object position classes (`bg-left`, `bg-right`, `bg-left-top`, `object-left`, `object-right`, etc.) without an `rtl:` counterpart.

## 0.2.0

- ESLint plugin at `tailwind-rtl-lint/eslint` with a `recommended` config and five rules (`physical-class`, `directional-class`, `deprecated-logical`, `physical-property`, `physical-value`). It works with any parser, including typescript-eslint, vue-eslint-parser and `@eslint/css`, and reads `prefix` and `tailwindVersion` from `settings["tailwind-rtl"]`.

## 0.1.0

- Tailwind physical-class rule with `--fix`, covering margins, padding, inset, text alignment, float, clear, borders, radii and scroll spacing, with variants, negatives, important markers, arbitrary values and v3/v4 prefixes.
- Warnings for `space-x`, `divide-x`, `translate-x`, directional gradients and origins without an `rtl:` counterpart.
- Suggestions follow the Tailwind version each file resolves to (`inset-s-*` on 4.2+, `start-*` before; `float-start` only from 3.4), with a `tailwind/deprecated-logical` warning for `start-*`/`end-*` on 4.2+.
- Skips `rtl:` and `ltr:` variants, symmetric pairs, centering idioms and physical-side variants.
- CSS, `<style>` block and JSX inline style checks with `--fix`.
- `locales` command: missing keys, placeholder mismatches, empty values, untranslated RTL values and extra keys.
- Text, JSON and GitHub annotation output.
