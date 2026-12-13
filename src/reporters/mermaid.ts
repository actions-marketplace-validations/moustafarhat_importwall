import type { Violation } from '../types.js';

function sanitizeId(input: string, indexMap: Map<string, string>): string {
  const existing = indexMap.get(input);
  if (existing) return existing;
  const id = `N${indexMap.size + 1}`;
  indexMap.set(input, id);
  return id;
}

function escapeLabel(label: string): string {
  return label.replace(/"/g, "'");
}

export function buildMermaidGraph(violations: Violation[]): string {
  const nodeIds = new Map<string, string>();
  const lines: string[] = ['graph LR'];

  const sourceNodes = new Set<string>();
  const targetNodes = new Set<string>();

  for (const v of violations) {
    const srcId = sanitizeId(v.sourceFile, nodeIds);
    const tgtId = sanitizeId(v.target, nodeIds);
    sourceNodes.add(srcId);
    targetNodes.add(tgtId);

    lines.push(
      `  ${srcId}["${escapeLabel(v.sourceFile)}"] -. "❌ L${v.line}" .-> ${tgtId}["${escapeLabel(v.target)}"]`
    );
  }

  if (sourceNodes.size > 0) {
    lines.push('  classDef source fill:#1e293b,stroke:#f43f5e,stroke-width:2px,color:#f8fafc;');
    lines.push('  classDef target fill:#3b0764,stroke:#f59e0b,stroke-width:2px,color:#fef3c7;');
    lines.push(`  class ${Array.from(sourceNodes).join(',')} source;`);
    lines.push(`  class ${Array.from(targetNodes).join(',')} target;`);
  }

  return lines.join('\n');
}

export function buildPrCommentMarkdown(
  violations: Violation[],
  totalFiles: number,
  suppressedCount = 0
): string {
  if (violations.length === 0) {
    return [
      '## 🛡️ arch-guard — Architecture Check Passed',
      '',
      `✅ **0 new violations** detected across **${totalFiles} files**` +
        (suppressedCount > 0 ? ` *(+ ${suppressedCount} baseline-suppressed)*` : '') +
        '. All layer boundaries and feature isolations are intact.',
    ].join('\n');
  }

  const mermaid = buildMermaidGraph(violations);
  const rows = violations
    .map(
      (v) =>
        `| \`${v.sourceFile}:${v.line}\` | \`${v.target}\` | ${v.ruleName}${v.fixHint ? `<br/>💡 *${v.fixHint}*` : ''} |`
    )
    .join('\n');

  return [
    '## 🛡️ arch-guard — Architecture Violations Detected',
    '',
    `❌ Found **${violations.length} violation(s)** across **${totalFiles} files**` +
      (suppressedCount > 0 ? ` *(+ ${suppressedCount} baseline-suppressed)*` : '') +
      '.',
    '',
    '### Violation Graph',
    '```mermaid',
    mermaid,
    '```',
    '',
    '### Details',
    '| Source | Forbidden Target | Rule & Fix Hint |',
    '| :--- | :--- | :--- |',
    rows,
    '',
  ].join('\n');
}
