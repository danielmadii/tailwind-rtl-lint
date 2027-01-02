# Changelog

## Unreleased

- Detect asymmetric four-value CSS and JSX margin, padding, inset and scroll-spacing shorthands; suggest logical block and inline values.
- Warn when an ICU plural in a translation is missing categories used by its locale (`locales/plural-categories`).
- Symmetric pairs in CSS and JSX inline styles, such as `left: 0; right: 0` or `margin-left: auto; margin-right: auto`, are no longer reported, matching how Tailwind classes work.

## 0.3.0

- Config file: `rtl-lint.config.json` in the working directory, or a `"tailwind-rtl-lint"` key in `package.json`. CLI flags override it, and unknown keys or invalid values exit with status 2. (#25, @aliraza254)
- Detect and auto-fix physical classes in Laravel Blade `@class([...])` directives. (#26, @sar-kaar)
- Detect and auto-fix physical classes in Angular single-class bindings (e.g. `[class.pl-2]` → `[class.ps-2]`). (#22, @askarthemasss)
- Detect and auto-fix physical classes in Svelte `class:` directives (e.g. `class:ml-2={active}`). (#20, @moaedsamer)
- Warn on physical background and object position classes (`bg-left`, `bg-right`, `bg-left-top`, `object-left`, `object-right`, etc.) without an `rtl:` counterpart. (#19, @moaedsamer)
- New `css/directional-value` warning for `background-position`, `background-position-x` and `transform-origin` values anchored to `left` or `right`, unless the file has a `:dir(rtl)` or `[dir=rtl]` override. (#21, @moaedsamer)
- The CLI tests now pass on Windows and in directories with spaces. (#24, @hodosbuild)

Thanks to @aliraza254, @askarthemasss, @hodosbuild, @moaedsamer and @sar-kaar, who all contributed to this release.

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
