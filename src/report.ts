import type { Diagnostic } from "./types.ts";

export const FORMATS = ["text", "json", "github"] as const;
export type Format = (typeof FORMATS)[number];

export function summarize(diagnostics: Diagnostic[]) {
  const errors = diagnostics.filter((d) => d.severity === "error").length;
  return { errors, warnings: diagnostics.length - errors, fixable: diagnostics.filter((d) => d.fix).length };
}

export function formatText(diagnostics: Diagnostic[], color = false): string {
  const c = (code: string, s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
  if (diagnostics.length === 0) return c("32", "No RTL problems found.");
  const byFile = Map.groupBy(diagnostics, (d) => d.file);
  const lines: string[] = [];
  for (const [file, ds] of byFile) {
    lines.push("", c("4", file));
    const width = Math.max(...ds.map((d) => `${d.line}:${d.column}`.length));
    for (const d of ds) {
      const sev = d.severity === "error" ? c("31", "error  ") : c("33", "warning");
      lines.push(`  ${c("2", `${d.line}:${d.column}`.padEnd(width))}  ${sev}  ${d.message}  ${c("2", d.rule)}`);
    }
  }
  const { errors, warnings, fixable } = summarize(diagnostics);
  const total = errors + warnings;
  lines.push(
    "",
    c(errors ? "31;1" : "33;1", `✖ ${total} problem${total === 1 ? "" : "s"} (${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"})`),
  );
  if (fixable) lines.push(c("2", `  ${fixable} fixable with --fix`));
  return lines.join("\n");
}

/** GitHub Actions workflow commands, which show up as annotations on the pull request diff. */
export function formatGithub(diagnostics: Diagnostic[]): string {
  const esc = (s: string) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  const prop = (s: string) => esc(s).replace(/:/g, "%3A").replace(/,/g, "%2C");
  return diagnostics
    .map((d) => `::${d.severity} file=${prop(d.file)},line=${d.line},col=${d.column},title=${prop(d.rule)}::${esc(d.message)}`)
    .join("\n");
}

export function format(diagnostics: Diagnostic[], fmt: Format, color = false): string {
  if (fmt === "json") return JSON.stringify(diagnostics.map(({ fix, ...d }) => ({ ...d, fixable: Boolean(fix) })), null, 2);
  if (fmt === "github") return formatGithub(diagnostics);
  return formatText(diagnostics, color);
}
