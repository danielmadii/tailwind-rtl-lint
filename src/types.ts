export type Severity = "error" | "warning";

export interface Fix {
  /** Offsets into the file's text. */
  start: number;
  end: number;
  text: string;
}

export interface Diagnostic {
  file: string;
  line: number;
  column: number;
  rule: string;
  severity: Severity;
  message: string;
  fix?: Fix;
}

/** A diagnostic before it has a file and line, as produced by the individual checks. */
export interface RawDiagnostic {
  offset: number;
  rule: string;
  severity: Severity;
  message: string;
  fix?: Fix;
}

export interface LintOptions {
  /** Tailwind `prefix` option, e.g. "tw-" or "tw:" */
  prefix?: string;
  /** Installed Tailwind version, which decides e.g. `start-4` (< 4.2) vs `inset-s-4`. Latest when unset. */
  tailwindVersion?: string;
}
