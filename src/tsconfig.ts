import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

export interface PathAliasEntry {
  prefix: string;
  suffix: string;
  /** False for an exact pattern such as "@config" (no `*`). */
  wildcard: boolean;
  targets: string[];
}

export interface TsConfigResolver {
  baseUrl: string;
  aliases: PathAliasEntry[];
  /** Problems found while reading tsconfig files (unparseable file, missing extends target). */
  warnings: string[];
  resolve(specifier: string): string | null;
}

/** Strips // and /* *\/ comments and trailing commas from JSONC, leaving string contents untouched. */
export function stripJsonComments(content: string): string {
  let out = '';
  let inString = false;
  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    const next = content[i + 1];
    if (inString) {
      out += ch;
      if (ch === '\\') {
        out += next ?? '';
        i++;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === '/' && next === '/') {
      while (i < content.length && content[i] !== '\n') i++;
      out += '\n';
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < content.length && !(content[i] === '*' && content[i + 1] === '/')) i++;
      i++;
    } else {
      out += ch;
    }
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

interface RawCompilerOptions {
  baseUrl?: string;
  paths?: Record<string, string[]>;
}

interface RawTsConfig {
  extends?: string | string[];
  compilerOptions?: RawCompilerOptions;
}

/** Effective options after following `extends`, with directories already made absolute. */
interface EffectiveOptions {
  /** Absolute baseUrl, if any config in the chain set one. */
  baseUrl?: string;
  /** paths from the nearest config that defines them, and that config's directory. */
  paths?: { map: Record<string, string[]>; definedIn: string };
}

/** Finds the file an `extends` entry points to: a relative/absolute path or an npm package. */
function resolveExtends(spec: string, fromDir: string): string | null {
  const candidates: string[] = [];
  if (spec.startsWith('.') || path.isAbsolute(spec)) {
    const base = path.resolve(fromDir, spec);
    candidates.push(base, `${base}.json`, path.join(base, 'tsconfig.json'));
  } else {
    for (let dir = fromDir; ; dir = path.dirname(dir)) {
      const base = path.join(dir, 'node_modules', spec);
      candidates.push(base, `${base}.json`, path.join(base, 'tsconfig.json'));
      if (path.dirname(dir) === dir) break;
    }
  }
  return candidates.find((c) => existsSync(c) && !c.endsWith(path.sep) && statIsFile(c)) ?? null;
}

function statIsFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function readEffectiveOptions(file: string, warnings: string[], seen = new Set<string>()): EffectiveOptions {
  if (seen.has(file)) {
    warnings.push(`Circular "extends" in ${file}`);
    return {};
  }
  seen.add(file);

  let raw: RawTsConfig;
  try {
    raw = JSON.parse(stripJsonComments(readFileSync(file, 'utf-8'))) as RawTsConfig;
  } catch (error) {
    warnings.push(`Could not parse ${file}: ${error instanceof Error ? error.message : error}`);
    return {};
  }

  const dir = path.dirname(file);
  let effective: EffectiveOptions = {};

  const parents = raw.extends === undefined ? [] : Array.isArray(raw.extends) ? raw.extends : [raw.extends];
  for (const spec of parents) {
    const parentFile = resolveExtends(spec, dir);
    if (!parentFile) {
      warnings.push(`Cannot find "${spec}" extended by ${file}`);
      continue;
    }
    // Later entries in an extends array override earlier ones, like TypeScript.
    effective = { ...effective, ...withoutUndefined(readEffectiveOptions(parentFile, warnings, seen)) };
  }

  const opts = raw.compilerOptions ?? {};
  if (opts.baseUrl !== undefined) effective.baseUrl = path.resolve(dir, opts.baseUrl);
  if (opts.paths !== undefined) effective.paths = { map: opts.paths, definedIn: dir };
  return effective;
}

function withoutUndefined(o: EffectiveOptions): EffectiveOptions {
  const out: EffectiveOptions = {};
  if (o.baseUrl !== undefined) out.baseUrl = o.baseUrl;
  if (o.paths !== undefined) out.paths = o.paths;
  return out;
}

const toPosix = (p: string) => p.split(path.sep).join('/');

export function loadTsConfigResolver(targetDir: string): TsConfigResolver {
  const configCandidates = ['tsconfig.json', 'tsconfig.app.json', 'jsconfig.json'];
  const warnings: string[] = [];
  let baseUrl = '';
  const aliases: PathAliasEntry[] = [];

  for (const filename of configCandidates) {
    const fullPath = path.join(targetDir, filename);
    if (!existsSync(fullPath)) continue;

    const effective = readEffectiveOptions(fullPath, warnings);
    // A solution-style tsconfig.json (only "references", as in Vite) has no paths: try the next candidate.
    if (!effective.paths && effective.baseUrl === undefined) continue;

    if (effective.baseUrl !== undefined) baseUrl = toPosix(path.relative(targetDir, effective.baseUrl));

    if (effective.paths) {
      // Targets are relative to baseUrl if set, otherwise to the config that defines "paths" (TS 4.1+).
      const targetRoot = effective.baseUrl ?? effective.paths.definedIn;
      for (const [pattern, targets] of Object.entries(effective.paths.map)) {
        const starIdx = pattern.indexOf('*');
        aliases.push({
          prefix: starIdx === -1 ? pattern : pattern.slice(0, starIdx),
          suffix: starIdx === -1 ? '' : pattern.slice(starIdx + 1),
          wildcard: starIdx !== -1,
          targets: targets.map((t) => toPosix(path.relative(targetDir, path.resolve(targetRoot, t)))),
        });
      }
    }
    break;
  }

  // TypeScript picks the pattern with the longest prefix, not the first one listed.
  aliases.sort((a, b) => b.prefix.length - a.prefix.length);

  return {
    baseUrl,
    aliases,
    warnings,
    resolve(specifier: string): string | null {
      for (const alias of aliases) {
        const matches = !alias.wildcard
          ? specifier === alias.prefix
          : specifier.startsWith(alias.prefix) &&
            specifier.endsWith(alias.suffix) &&
            specifier.length >= alias.prefix.length + alias.suffix.length;
        if (!matches) continue;

        const firstTarget = alias.targets[0];
        if (!firstTarget) continue;
        const matched = alias.wildcard ? specifier.slice(alias.prefix.length, specifier.length - alias.suffix.length) : '';
        // tsconfig allows at most one '*' per target; substitute it explicitly.
        const star = firstTarget.indexOf('*');
        const target = star === -1 ? firstTarget : firstTarget.slice(0, star) + matched + firstTarget.slice(star + 1);
        return path.posix.normalize(target).replace(/^\.\//, '');
      }
      return null;
    },
  };
}
