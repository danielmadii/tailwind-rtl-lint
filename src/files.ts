import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, join, relative, resolve, sep } from "node:path";

export const DEFAULT_IGNORES = ["node_modules", ".git", ".next", ".nuxt", ".svelte-kit", ".astro", ".turbo", ".vercel", "dist", "build", "out", "coverage", "vendor"];

/** Minimal glob support: `**` crosses directories, `*` and `?` don't. */
export function globToRegExp(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i]!;
    if (ch === "*" && glob[i + 1] === "*") {
      re += ".*";
      i++;
      if (glob[i + 1] === "/") i++;
    } else if (ch === "*") re += "[^/]*";
    else if (ch === "?") re += "[^/]";
    else re += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

export function collectFiles(paths: string[], extensions: string[], ignore: string[] = [], cwd = process.cwd()): string[] {
  const patterns = ignore.map(globToRegExp);
  const ignored = (path: string) => {
    const rel = relative(cwd, path).split(sep).join("/");
    return patterns.some((p) => p.test(rel) || p.test(rel.split("/").at(-1)!));
  };
  const files: string[] = [];
  const walk = (path: string, explicit: boolean) => {
    if (!explicit && ignored(path)) return;
    const stat = statSync(path);
    if (stat.isDirectory()) {
      for (const entry of readdirSync(path).sort()) {
        if (DEFAULT_IGNORES.includes(entry)) continue;
        walk(join(path, entry), false);
      }
    } else if (explicit || extensions.includes(extname(path).toLowerCase())) {
      files.push(path);
    }
  };
  for (const p of paths) walk(p, true);
  return [...new Set(files)];
}

const versionCache = new Map<string, string | undefined>();

/** Version of the `tailwindcss` package that a file resolves to, found the way Node would find it. */
export function detectTailwindVersion(file: string): string | undefined {
  const dir = dirname(resolve(file));
  if (versionCache.has(dir)) return versionCache.get(dir);
  let version: string | undefined;
  try {
    const pkg = createRequire(join(dir, "noop.js")).resolve("tailwindcss/package.json");
    version = JSON.parse(readFileSync(pkg, "utf8")).version;
  } catch {
    version = undefined;
  }
  versionCache.set(dir, version);
  return version;
}
