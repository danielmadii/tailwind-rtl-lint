# Contributing

```bash
npm install
npm test          # node:test, runs the TypeScript sources directly (Node 22.18+)
npm run typecheck
node src/cli.ts path/to/project
```

A good bug report is a snippet plus what you expected: "`<div className="…">` is flagged but is correct in RTL because…". Please add a failing test case in `test/` with your fix. False positives matter more than missed cases, because a linter that cries wolf gets turned off.
