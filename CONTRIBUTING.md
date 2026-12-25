# Contributing

Contributions are welcome, especially from people who build right-to-left interfaces. You know which bugs your users hit.

```bash
npm install
npm test          # node:test, runs the TypeScript sources directly (Node 22.18+)
npm run typecheck
node src/cli.ts path/to/project
```

A good bug report is a snippet plus what you expected: "`<div className="…">` is flagged but is correct in RTL because…". Please add a failing test case in `test/` with your fix. False positives matter more than missed cases, because a linter that cries wolf gets turned off.

## Where things live

| File | What it does |
|---|---|
| `src/tailwind.ts` | Parses a class (variants, prefix, `!`, negatives) and holds the physical → logical rules (`PHYSICAL_RULES`) and the warn-only rules (`DIRECTIONAL_RULES`) |
| `src/extract.ts` | Finds class lists in source files: attributes, `cn()`/`clsx()`/`cva()`/`tv()` calls, `tw` templates, `@apply` |
| `src/css.ts` | Physical CSS properties and values, in stylesheets and inline styles |
| `src/locales.ts` | The `locales` command |
| `src/eslint.ts` | The ESLint plugin, a thin wrapper over `lintSource` |

## Good first contributions

Issues labelled [good first issue](https://github.com/danielmadii/tailwind-rtl-lint/labels/good%20first%20issue) are scoped so they can be done in an afternoon, with a pointer to the file to change. Some recurring kinds:

- **A missed utility.** Add a rule to `PHYSICAL_RULES` or `DIRECTIONAL_RULES` and a test in `test/tailwind.test.ts`.
- **A new place classes appear.** Add a pattern to `src/extract.ts`, such as another framework's class binding syntax, with a test.
- **A new locale file format.** Teach `loadLocales` in `src/locales.ts` to read it and flatten it to dotted keys.
- **A real-world false positive.** Add the snippet to the tests first, then make it pass.

Comment on an issue before starting so two people don't do the same work. If you're unsure where to start, open a discussion.

## Pull requests

- One logical change per PR, with tests.
- `npm test` and `npm run typecheck` must pass. CI also runs the linter on its own sources.
- Add a line to the "Unreleased" section of `CHANGELOG.md` if users would notice the change.
