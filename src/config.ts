import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PRESETS, isValidPreset } from './presets.js';
import type { ImportwallConfig, FeatureIsolationConfig, PresetName } from './types.js';

export const CONFIG_FILENAME = 'importwall.json';

function normalizeIsolations(
  iso?: FeatureIsolationConfig | FeatureIsolationConfig[]
): FeatureIsolationConfig[] {
  if (!iso) return [];
  return Array.isArray(iso) ? iso : [iso];
}

export function resolveEffectiveConfig(
  rawConfig: ImportwallConfig,
  cliPreset?: PresetName
): { effective: ImportwallConfig; activePreset?: PresetName } {
  const activePreset = cliPreset ?? rawConfig.preset;
  const presetConfig = activePreset ? PRESETS[activePreset] : undefined;

  if (!presetConfig) {
    return { effective: rawConfig };
  }

  return {
    activePreset,
    effective: {
      preset: activePreset,
      rules: [...(presetConfig.rules ?? []), ...(rawConfig.rules ?? [])],
      isolateFeatures: [
        ...normalizeIsolations(presetConfig.isolateFeatures),
        ...normalizeIsolations(rawConfig.isolateFeatures),
      ],
      ...(rawConfig.crossImports !== undefined ? { crossImports: rawConfig.crossImports } : {}),
      unrestricted: [...(presetConfig.unrestricted ?? []), ...(rawConfig.unrestricted ?? [])],
    },
  };
}

/** A user-facing setup problem (bad config path, invalid JSON, unknown preset). */
export class ConfigError extends Error {}

export function loadConfig(
  targetDir: string,
  cliPreset?: string,
  configFile?: string
): { config: ImportwallConfig; fromFile: boolean; activePreset?: PresetName; configPath?: string } {
  if (cliPreset !== undefined && !isValidPreset(cliPreset)) {
    throw new ConfigError(`Unknown preset "${cliPreset}". Use one of: ${Object.keys(PRESETS).join(', ')}.`);
  }
  const validCliPreset = cliPreset;
  const configPath = configFile ? path.resolve(configFile) : path.join(targetDir, CONFIG_FILENAME);

  if (configFile && !existsSync(configPath)) {
    throw new ConfigError(`Config file not found: ${configPath}`);
  }

  if (existsSync(configPath)) {
    let parsed: ImportwallConfig;
    try {
      parsed = JSON.parse(readFileSync(configPath, 'utf-8')) as ImportwallConfig;
    } catch (error) {
      throw new ConfigError(`Invalid JSON in ${configPath}: ${error instanceof Error ? error.message : error}`);
    }
    if (parsed.preset !== undefined && !isValidPreset(parsed.preset)) {
      throw new ConfigError(
        `Unknown preset "${parsed.preset}" in ${configPath}. Use one of: ${Object.keys(PRESETS).join(', ')}.`
      );
    }
    if (
      parsed.unrestricted !== undefined &&
      !(Array.isArray(parsed.unrestricted) && parsed.unrestricted.every((g) => typeof g === 'string'))
    ) {
      throw new ConfigError(`Invalid "unrestricted" in ${configPath}: expected an array of glob strings.`);
    }
    if (parsed.crossImports !== undefined && parsed.crossImports !== 'forbid' && parsed.crossImports !== 'public-api') {
      throw new ConfigError(
        `Invalid "crossImports": ${JSON.stringify(parsed.crossImports)} in ${configPath}. Use "forbid" or "public-api".`
      );
    }
    const { effective, activePreset } = resolveEffectiveConfig(parsed, validCliPreset);
    return { config: effective, fromFile: true, activePreset, configPath };
  }

  const fallbackPreset: PresetName = validCliPreset ?? 'clean';
  const { effective, activePreset } = resolveEffectiveConfig(
    {
      preset: fallbackPreset,
      rules: [
        {
          name: 'No legacy heavy libraries',
          from: 'src/**',
          deny: ['moment', 'lodash'],
          fixHint: 'Use date-fns/dayjs or native ES methods instead.',
        },
      ],
    },
    validCliPreset
  );

  return { config: effective, fromFile: false, activePreset };
}

/** Writes a starter importwall.json, unless one exists: an existing config is never overwritten. */
export function initConfig(
  targetDir: string,
  preset: PresetName = 'clean'
): { configPath: string; created: boolean } {
  const configPath = path.join(targetDir, CONFIG_FILENAME);
  if (existsSync(configPath)) return { configPath, created: false };
  const starter: ImportwallConfig = {
    preset,
    rules: [
      {
        name: 'No legacy heavy libraries',
        from: 'src/**',
        deny: ['moment', 'lodash'],
        fixHint: 'Use date-fns/dayjs or native ES methods instead.',
      },
    ],
  };
  writeFileSync(configPath, JSON.stringify(starter, null, 2) + '\n', 'utf-8');
  return { configPath, created: true };
}
