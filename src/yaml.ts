/** The string-map subset used by locale files. Keep the source line of each translation. */
type Translation = { key: string; value: string; line: number };

export function parseYaml(source: string, file: string, stem: string): Translation[] {
  const lines = source.replace(/^\uFEFF/, "").split(/\r\n?|\n/);
  const finalBreak = lines.at(-1) === "";
  if (finalBreak) lines.pop();
  const entries: Translation[] = [];
  let i = 0;

  function fail(line: number, reason: string): never {
    throw new Error(`${file}:${line}: unsupported YAML (${reason})`);
  }

  function scalar(text: string, line: number): string {
    if (text.startsWith("'") || text.startsWith('"')) {
      const quoted = /^(?:'(?:[^']|'')*'|"(?:[^"\\]|\\.)*")(?=$|\s+#)/.exec(text)?.[0];
      if (!quoted) return fail(line, "invalid quoted string");
      if (quoted.startsWith("'")) return quoted.slice(1, -1).replaceAll("''", "'");
      try {
        return JSON.parse(quoted);
      } catch {
        return fail(line, "invalid double-quoted escape");
      }
    }
    const plain = text.replace(/\s+#.*$/, "");
    if (/^[&*!{\[\]}|>]|^-(?:\s|$)|:\s/.test(plain)) fail(line, "expected a string");
    return plain;
  }

  function block(indent: number, marker: string): string {
    let margin: number | undefined;
    let value = "";
    let blanks = 0;
    let indented = false;
    while (i < lines.length) {
      const row = lines[i]!;
      if (!row.trim()) {
        blanks++;
        i++;
        continue;
      }
      const spaces = row.search(/[^ ]|$/);
      if (spaces <= indent) break;
      margin ??= spaces;
      if (spaces < margin) fail(i + 1, "inconsistent block indentation");
      const text = row.slice(margin);
      // Fold between ordinary lines only. Blank lines and indented examples stay distinct.
      if (marker[0] === ">" && value && !indented && !text.startsWith(" ")) {
        value += blanks ? "\n".repeat(blanks) : " ";
      } else {
        value += "\n".repeat(blanks + (value ? 1 : 0));
      }
      value += text;
      indented = text.startsWith(" ");
      blanks = 0;
      i++;
    }
    if (marker.endsWith("-")) return value;
    const end = i < lines.length || finalBreak;
    if (marker.endsWith("+")) return value + "\n".repeat(blanks + (end && value ? 1 : 0));
    return value && (end || blanks) ? value + "\n" : value;
  }

  function skipComments() {
    while (i < lines.length && /^\s*(?:#.*)?$/.test(lines[i]!)) i++;
  }

  function mapping(indent: number, prefix: string): Set<string> {
    const seen = new Set<string>();
    while (i < lines.length) {
      const row = lines[i]!;
      const line = i + 1;
      const spaces = row.search(/[^ ]|$/);
      if (spaces < indent) break;
      if (spaces > indent || row[spaces] === "\t") fail(line, "unexpected indentation");
      const pair = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^'"].*?)\s*:(?:\s+|$)(.*)$/.exec(row.slice(indent));
      if (!pair) return fail(line, "expected key: value");
      const key = scalar(pair[1]!, line);
      if (seen.has(key)) fail(line, `duplicate key ${key}`);
      seen.add(key);
      const path = prefix ? `${prefix}.${key}` : key;
      const raw = pair[2]!.trimEnd();
      i++;
      if (!raw || raw.startsWith("#")) {
        skipComments();
        const next = lines[i]?.search(/[^ ]|$/) ?? 0;
        if (next > indent) {
          mapping(next, path);
          continue;
        }
        entries.push({ key: path, value: "", line });
      } else {
        const marker = /^([|>][+-]?)(?:\s+#.*)?$/.exec(raw);
        entries.push({ key: path, value: marker ? block(indent, marker[1]!) : scalar(raw, line), line });
      }
      skipComments();
    }
    return seen;
  }

  skipComments();
  if (/^---\s*(?:#.*)?$/.test(lines[i] ?? "")) {
    i++;
    skipComments();
  }
  const roots = mapping(0, "");
  if (roots.size === 1 && roots.has(stem)) {
    for (const entry of entries) {
      if (entry.key.startsWith(stem + ".")) entry.key = entry.key.slice(stem.length + 1);
    }
  }
  return entries;
}
