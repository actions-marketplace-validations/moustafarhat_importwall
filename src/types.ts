export type PresetName = 'fsd' | 'nextjs-app' | 'clean' | 'monorepo';

export interface BoundaryRule {
  name: string;
  from: string;
  deny: string[];
  fixHint?: string;
}

/**
 * How slices under the same isolation root may import each other:
 * - "forbid": not at all (Feature-Sliced Design), except through `<slice>/@x/<importer>`
 * - "public-api": only through the slice's public entry (e.g. `features/auth` or `features/auth/index`)
 */
export type CrossImportMode = 'forbid' | 'public-api';

export interface FeatureIsolationConfig {
  enabled: boolean;
  pattern: string;
  publicEntry?: string;
  /** Default: "public-api". The fsd preset sets "forbid". */
  crossImports?: CrossImportMode;
}

export interface ImportwallConfig {
  preset?: PresetName;
  rules?: BoundaryRule[];
  isolateFeatures?: FeatureIsolationConfig | FeatureIsolationConfig[];
  /** Overrides crossImports on every isolation, including the preset's. */
  crossImports?: CrossImportMode;
  /**
   * Globs for files that have no restrictions on purpose (e.g. Next.js app/ above all FSD layers).
   * They are reported as unrestricted by config instead of "not checked". Rules that match them still apply.
   */
  unrestricted?: string[];
}

export interface ExtractedImport {
  specifier: string;
  line: number;
}

export interface Violation {
  ruleName: string;
  sourceFile: string;
  target: string;
  line: number;
  fixHint?: string;
}
