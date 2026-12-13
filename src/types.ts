export type PresetName = 'fsd' | 'nextjs-app' | 'clean' | 'monorepo';

export interface BoundaryRule {
  name: string;
  from: string;
  deny: string[];
  fixHint?: string;
}

export interface FeatureIsolationConfig {
  enabled: boolean;
  pattern: string;
  publicEntry?: string;
}

export interface ArchGuardConfig {
  preset?: PresetName;
  rules?: BoundaryRule[];
  isolateFeatures?: FeatureIsolationConfig | FeatureIsolationConfig[];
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
