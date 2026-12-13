import path from 'node:path';
import picomatch from 'picomatch';
import type { TsConfigResolver } from './tsconfig.js';
import type { ImportwallConfig, ExtractedImport, FeatureIsolationConfig, Violation } from './types.js';

function resolveTarget(
  sourceFile: string,
  specifier: string,
  tsResolver?: TsConfigResolver
): { resolved: string; isInternal: boolean } {
  if (specifier.startsWith('.')) {
    const dir = path.posix.dirname(sourceFile);
    return {
      resolved: path.posix.normalize(path.posix.join(dir, specifier)).replace(/^\.\//, ''),
      isInternal: true,
    };
  }

  if (tsResolver) {
    const aliased = tsResolver.resolve(specifier);
    if (aliased) {
      return { resolved: aliased, isInternal: true };
    }
  }

  return { resolved: specifier, isInternal: false };
}

function getFeatureName(filePath: string, featuresRoot: string): string | null {
  const prefix = featuresRoot.endsWith('/') ? featuresRoot : `${featuresRoot}/`;
  if (!filePath.startsWith(prefix)) return null;
  const rest = filePath.slice(prefix.length);
  const slashIdx = rest.indexOf('/');
  return slashIdx === -1 ? null : rest.slice(0, slashIdx);
}

/** Like getFeatureName, but an import of the slice root itself (`features/auth`) also names the slice. */
function getTargetFeatureName(target: string, featuresRoot: string): string | null {
  const prefix = featuresRoot.endsWith('/') ? featuresRoot : `${featuresRoot}/`;
  if (!target.startsWith(prefix)) return null;
  const rest = target.slice(prefix.length);
  if (!rest) return null;
  const slashIdx = rest.indexOf('/');
  return slashIdx === -1 ? rest : rest.slice(0, slashIdx);
}

export function checkArchitecture(
  fileImports: Map<string, ExtractedImport[]>,
  config: ImportwallConfig,
  tsResolver?: TsConfigResolver
): Violation[] {
  const violations: Violation[] = [];

  const compiledRules = (config.rules ?? []).map((rule) => ({
    name: rule.name,
    fixHint: rule.fixHint,
    fromMatcher: picomatch(rule.from),
    denyMatchers: rule.deny.map((pattern) => ({
      pattern,
      isMatch: picomatch(pattern),
    })),
  }));

  const isolations: FeatureIsolationConfig[] = Array.isArray(config.isolateFeatures)
    ? config.isolateFeatures
    : config.isolateFeatures
      ? [config.isolateFeatures]
      : [];

  const activeIsolations = isolations
    .filter((iso) => iso.enabled)
    .map((iso) => ({
      featuresRoot: iso.pattern.replace(/\/\*.*$/, ''),
      publicEntry: iso.publicEntry ?? 'index',
      crossImports: config.crossImports ?? iso.crossImports ?? 'public-api',
    }));

  for (const [sourceFile, imports] of fileImports.entries()) {
    for (const imp of imports) {
      const { resolved: resolvedTarget, isInternal } = resolveTarget(
        sourceFile,
        imp.specifier,
        tsResolver
      );

      for (const rule of compiledRules) {
        if (!rule.fromMatcher(sourceFile)) continue;

        for (const deny of rule.denyMatchers) {
          const matchesExactPkg =
            !isInternal &&
            (imp.specifier === deny.pattern || imp.specifier.startsWith(`${deny.pattern}/`));
          const matchesPath = deny.isMatch(resolvedTarget) || deny.isMatch(imp.specifier);

          if (matchesExactPkg || matchesPath) {
            violations.push({
              ruleName: rule.name,
              sourceFile,
              target: resolvedTarget,
              line: imp.line,
              fixHint: rule.fixHint,
            });
          }
        }
      }

      if (isInternal) {
        for (const iso of activeIsolations) {
          const sourceFeature = getFeatureName(sourceFile, iso.featuresRoot);
          const targetFeature = getTargetFeatureName(resolvedTarget, iso.featuresRoot);

          if (sourceFeature && targetFeature && sourceFeature !== targetFeature) {
            const targetPrefix = `${iso.featuresRoot}/${targetFeature}`;

            // FSD's explicit cross-import API: entities/user/@x/order is meant for entities/order.
            const crossApi = `${targetPrefix}/@x/${sourceFeature}`;
            if (resolvedTarget === crossApi || resolvedTarget.startsWith(`${crossApi}.`)) continue;

            if (iso.crossImports === 'forbid') {
              const layer = iso.featuresRoot.split('/').pop();
              violations.push({
                ruleName: `Cross-import: "${sourceFeature}" cannot import from "${targetFeature}" (same layer: ${layer})`,
                sourceFile,
                target: resolvedTarget,
                line: imp.line,
                fixHint:
                  'Move the shared part down a layer (entities/shared), compose both slices in a higher layer, ' +
                  `or expose it via "${targetPrefix}/@x/${sourceFeature}". ` +
                  'To allow imports through the public API instead, set "crossImports": "public-api".',
              });
              continue;
            }

            const isPublicApi =
              resolvedTarget === targetPrefix ||
              resolvedTarget === `${targetPrefix}/${iso.publicEntry}` ||
              resolvedTarget.startsWith(`${targetPrefix}/${iso.publicEntry}.`);

            if (!isPublicApi) {
              violations.push({
                ruleName: `Feature isolation: "${sourceFeature}" cannot import internals of "${targetFeature}"`,
                sourceFile,
                target: resolvedTarget,
                line: imp.line,
                fixHint: `Import from "${targetPrefix}/${iso.publicEntry}" (the public API) instead of internal files.`,
              });
            }
          }
        }
      }
    }
  }

  return violations;
}

export interface CoverageSummary {
  totalFiles: number;
  uncoveredCount: number;
  /** Uncovered files grouped by their first two path segments, largest group first. */
  byDirectory: { directory: string; count: number }[];
  /** Files no rule checks that the config marks as unrestricted on purpose. */
  unrestrictedCount: number;
  unrestrictedPatterns: string[];
}

/** A deny entry with glob characters (src/features/**) targets project files; a bare name targets a package. */
function isPathPattern(pattern: string): boolean {
  return /[*?[{]/.test(pattern);
}

/**
 * Finds files that no boundary rule applies to: not matched by any rule's `from`, and not inside an isolated slice.
 * A pass says nothing about them, so the report should say how many there are.
 */
export function summarizeCoverage(files: string[], config: ImportwallConfig): CoverageSummary {
  // Only boundary rules count: a rule that just bans packages (moment, lodash) says nothing about architecture.
  const fromMatchers = (config.rules ?? [])
    .filter((rule) => rule.deny.some(isPathPattern))
    .map((rule) => picomatch(rule.from));
  const isolations = Array.isArray(config.isolateFeatures)
    ? config.isolateFeatures
    : config.isolateFeatures
      ? [config.isolateFeatures]
      : [];
  const sliceRoots = isolations
    .filter((iso) => iso.enabled)
    .map((iso) => iso.pattern.replace(/\/\*.*$/, ''));

  const unrestrictedPatterns = config.unrestricted ?? [];
  const isUnrestricted = unrestrictedPatterns.length > 0 ? picomatch(unrestrictedPatterns) : () => false;

  const notChecked = files.filter(
    (file) =>
      !fromMatchers.some((isMatch) => isMatch(file)) &&
      !sliceRoots.some((root) => getFeatureName(file, root) !== null)
  );
  const uncovered = notChecked.filter((file) => !isUnrestricted(file));

  const counts = new Map<string, number>();
  for (const file of uncovered) {
    const parts = file.split('/');
    const directory = parts.length > 2 ? parts.slice(0, 2).join('/') : parts.length === 2 ? parts[0]! : '.';
    counts.set(directory, (counts.get(directory) ?? 0) + 1);
  }

  return {
    totalFiles: files.length,
    uncoveredCount: uncovered.length,
    byDirectory: [...counts.entries()]
      .map(([directory, count]) => ({ directory, count }))
      .sort((a, b) => b.count - a.count || a.directory.localeCompare(b.directory)),
    unrestrictedCount: notChecked.length - uncovered.length,
    unrestrictedPatterns,
  };
}
