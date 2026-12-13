import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Violation } from './types.js';

export const BASELINE_FILENAME = 'importwall-baseline.json';

export function violationKey(v: Violation): string {
  return `${v.sourceFile}::${v.target}::${v.ruleName}`;
}

export function saveBaseline(targetDir: string, violations: Violation[]): string {
  const baselinePath = path.join(targetDir, BASELINE_FILENAME);
  const keys = Array.from(new Set(violations.map(violationKey))).sort();
  const payload = {
    generatedAt: new Date().toISOString(),
    count: keys.length,
    violations: keys,
  };
  writeFileSync(baselinePath, JSON.stringify(payload, null, 2) + '\n', 'utf-8');
  return baselinePath;
}

export function filterByBaseline(
  targetDir: string,
  violations: Violation[]
): { active: Violation[]; suppressedCount: number; hasBaseline: boolean } {
  const baselinePath = path.join(targetDir, BASELINE_FILENAME);
  if (!existsSync(baselinePath)) {
    return { active: violations, suppressedCount: 0, hasBaseline: false };
  }

  try {
    const raw = readFileSync(baselinePath, 'utf-8');
    const parsed = JSON.parse(raw) as { violations?: string[] };
    const known = new Set(parsed.violations ?? []);
    const active = violations.filter((v) => !known.has(violationKey(v)));
    return {
      active,
      suppressedCount: violations.length - active.length,
      hasBaseline: true,
    };
  } catch {
    return { active: violations, suppressedCount: 0, hasBaseline: false };
  }
}
