import path from 'node:path';
import picomatch from 'picomatch';
import type { TsConfigResolver } from './tsconfig.js';
import type { ArchGuardConfig, ExtractedImport, FeatureIsolationConfig, Violation } from './types.js';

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

export function checkArchitecture(
  fileImports: Map<string, ExtractedImport[]>,
  config: ArchGuardConfig,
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
          const targetFeature = getFeatureName(resolvedTarget, iso.featuresRoot);

          if (sourceFeature && targetFeature && sourceFeature !== targetFeature) {
            const targetPrefix = `${iso.featuresRoot}/${targetFeature}`;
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
