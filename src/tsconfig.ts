import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export interface PathAliasEntry {
  prefix: string;
  suffix: string;
  targets: string[];
}

export interface TsConfigResolver {
  baseUrl: string;
  aliases: PathAliasEntry[];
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

export function loadTsConfigResolver(targetDir: string): TsConfigResolver {
  const configCandidates = ['tsconfig.json', 'tsconfig.app.json', 'jsconfig.json'];
  let baseUrl = '';
  const aliases: PathAliasEntry[] = [];

  for (const filename of configCandidates) {
    const fullPath = path.join(targetDir, filename);
    if (!existsSync(fullPath)) continue;

    try {
      const raw = readFileSync(fullPath, 'utf-8');
      const parsed = JSON.parse(stripJsonComments(raw)) as {
        compilerOptions?: {
          baseUrl?: string;
          paths?: Record<string, string[]>;
        };
      };

      const opts = parsed.compilerOptions;
      if (!opts) continue;

      if (opts.baseUrl) {
        baseUrl = opts.baseUrl.replace(/^\.\//, '').replace(/\/$/, '');
      }

      if (opts.paths) {
        for (const [pattern, targets] of Object.entries(opts.paths)) {
          const starIdx = pattern.indexOf('*');
          const prefix = starIdx === -1 ? pattern : pattern.slice(0, starIdx);
          const suffix = starIdx === -1 ? '' : pattern.slice(starIdx + 1);
          aliases.push({ prefix, suffix, targets });
        }
      }

      break;
    } catch {
      // Ignore malformed tsconfig
    }
  }

  return {
    baseUrl,
    aliases,
    resolve(specifier: string): string | null {
      for (const alias of aliases) {
        if (
          specifier.startsWith(alias.prefix) &&
          specifier.endsWith(alias.suffix) &&
          specifier.length >= alias.prefix.length + alias.suffix.length
        ) {
          const matchedWildcard = specifier.slice(
            alias.prefix.length,
            specifier.length - alias.suffix.length
          );
          const firstTarget = alias.targets[0];
          if (!firstTarget) continue;

          const replaced = firstTarget.replace('*', matchedWildcard);
          const joined = baseUrl
            ? path.posix.normalize(path.posix.join(baseUrl, replaced))
            : path.posix.normalize(replaced);
          return joined.replace(/^\.\//, '');
        }
      }
      return null;
    },
  };
}
