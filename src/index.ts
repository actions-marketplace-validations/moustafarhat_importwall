import path from 'node:path';
import { existsSync, statSync, writeFileSync } from 'node:fs';
import pc from 'picocolors';
import { ConfigError, initConfig, loadConfig } from './config.js';
import { listSourceFiles } from './files.js';
import { setupAgent, type SetupResult } from './agent-setup.js';
import { VERSION } from './version.js';
import { PRESET_NAMES, isValidPreset } from './presets.js';
import { loadTsConfigResolver } from './tsconfig.js';
import { extractImports } from './parser.js';
import { checkArchitecture, summarizeCoverage, type CoverageSummary } from './checker.js';
import { filterByBaseline, saveBaseline } from './baseline.js';
import { buildMermaidGraph, buildPrCommentMarkdown } from './reporters/mermaid.js';
import { buildSarifReport } from './reporters/sarif.js';
import { startMcpServer } from './mcp.js';
import type { ExtractedImport } from './types.js';

function getFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx !== -1 && idx + 1 < args.length) {
    return args[idx + 1];
  }
  return undefined;
}

const HELP = `
importwall — architecture boundaries for JS/TS projects

Usage:
  importwall [dir] [options]          Check architecture (default: current directory)
  importwall init [--preset <name>] [--agent]
                                      Create importwall.json (never overwrites); --agent also adds the
                                      MCP server and agent instructions (CLAUDE.md / AGENTS.md)
  importwall mcp [dir] [--config f]   Start the MCP server (stdio) for AI coding agents

Options:
  --config <file>        Use this config file instead of <dir>/importwall.json
  --preset <name>        Use a built-in preset: ${PRESET_NAMES.join(' | ')}
  --update-baseline      Record current violations in importwall-baseline.json and exit
  --format sarif         Output SARIF (use with --out)
  --mermaid              Print a Mermaid graph of violations
  --pr-comment           Print a Markdown PR comment (with Mermaid graph)
  --out <file>           Write output to a file
  -h, --help             Show this help
  -v, --version          Show the version

Exit codes: 0 no new violations · 1 new violations found · 2 setup error
`;

function printAgentSetup(results: SetupResult[]) {
  const icon: Record<SetupResult['action'], string> = { created: '✅', updated: '✏️ ', unchanged: '·', skipped: '⚠️ ' };
  console.log(pc.cyan('\n🤖 AI agent setup'));
  for (const r of results) {
    const line = `   ${icon[r.action]} ${r.file} ${pc.dim(r.action + (r.note ? ` (${r.note})` : ''))}`;
    console.log(r.action === 'skipped' ? pc.yellow(line) : line);
  }
  console.log(pc.dim('   Restart your agent (or reload MCP servers) so it picks up importwall.'));
}

const COVERAGE_GROUPS_SHOWN = 4;

function printCoverage(coverage: CoverageSummary) {
  if (coverage.uncoveredCount > 0) printUncovered(coverage);
  if (coverage.unrestrictedCount > 0) {
    console.log(
      pc.dim(
        `   ${coverage.unrestrictedCount} files are unrestricted by config: ${coverage.unrestrictedPatterns.join(', ')}`
      ) + '\n'
    );
  }
}

function printUncovered(coverage: CoverageSummary) {
  const shown = coverage.byDirectory.slice(0, COVERAGE_GROUPS_SHOWN).map((g) => `${g.directory} (${g.count})`);
  const more = coverage.byDirectory.length - shown.length;
  console.log(
    pc.yellow(
      `ℹ️  ${coverage.uncoveredCount} of ${coverage.totalFiles} files are not checked by any rule: ` +
        shown.join(', ') +
        (more > 0 ? `, +${more} more` : '')
    ) + '\n'
  );
}

async function run() {
  const args = process.argv.slice(2);

  if (args.includes('--help') || args.includes('-h')) {
    console.log(HELP);
    return;
  }
  if (args.includes('--version') || args.includes('-v')) {
    console.log(VERSION);
    return;
  }

  const presetFlag = getFlagValue(args, '--preset');
  const configFlag = getFlagValue(args, '--config');
  const configFile = configFlag ? path.resolve(process.cwd(), configFlag) : undefined;

  if (args[0] === 'init') {
    if (presetFlag && !isValidPreset(presetFlag)) {
      throw new ConfigError(`Unknown preset "${presetFlag}". Use one of: ${PRESET_NAMES.join(', ')}.`);
    }
    const chosenPreset = presetFlag && isValidPreset(presetFlag) ? presetFlag : 'clean';
    const { configPath, created } = initConfig(process.cwd(), chosenPreset);
    console.log(
      created
        ? pc.green(`\n✅ Created starter config (${chosenPreset} preset) at ${configPath}`)
        : pc.yellow(`\nℹ️  Kept the existing ${configPath} (init never overwrites it)`)
    );
    if (args.includes('--agent')) printAgentSetup(setupAgent(process.cwd()));
    console.log('');
    return;
  }

  if (args[0] === 'mcp') {
    const dirArg = args.slice(1).find((a, i, rest) => !a.startsWith('-') && rest[i - 1] !== '--config');
    const mcpDir = dirArg ? path.resolve(process.cwd(), dirArg) : process.cwd();
    loadConfig(mcpDir, undefined, configFile); // fail fast on a bad config before serving
    startMcpServer(mcpDir, configFile);
    return;
  }

  const mermaidOnly = args.includes('--mermaid');
  const prComment = args.includes('--pr-comment');
  const updateBaseline = args.includes('--update-baseline');
  const format = getFlagValue(args, '--format');
  const outFile = getFlagValue(args, '--out');

  const valueFlagIndices = new Set<number>();
  for (const flag of ['--out', '--preset', '--format', '--config']) {
    const idx = args.indexOf(flag);
    if (idx !== -1) valueFlagIndices.add(idx + 1);
  }

  const targetArg = args.find((a, i) => !a.startsWith('-') && !valueFlagIndices.has(i));
  const targetDir = targetArg ? path.resolve(process.cwd(), targetArg) : process.cwd();
  const start = performance.now();

  if (!existsSync(targetDir) || !statSync(targetDir).isDirectory()) {
    throw new ConfigError(`Directory not found: ${targetDir}`);
  }

  const { config, fromFile, activePreset, configPath } = loadConfig(targetDir, presetFlag, configFile);
  const tsResolver = loadTsConfigResolver(targetDir);
  for (const warning of tsResolver.warnings) {
    // stderr, so SARIF/Markdown written to stdout stays valid
    console.error(pc.yellow(`⚠️  tsconfig: ${warning} (path aliases from it are not applied)`));
  }

  const normalizedFiles = await listSourceFiles(targetDir);
  if (normalizedFiles.length === 0) {
    // Passing on zero files would hide a wrong path or a wrong working directory in CI.
    throw new ConfigError(`No source files found in ${targetDir}. Check the directory argument.`);
  }
  const fileImports = new Map<string, ExtractedImport[]>();

  for (const file of normalizedFiles) {
    const absPath = path.resolve(targetDir, file);
    fileImports.set(file, extractImports(absPath));
  }

  const allViolations = checkArchitecture(fileImports, config, tsResolver);

  if (updateBaseline) {
    const baselinePath = saveBaseline(targetDir, allViolations);
    console.log(
      pc.green(`\n📌 Baseline updated at ${baselinePath} (${allViolations.length} existing violations recorded).\n`)
    );
    return;
  }

  const { active: violations, suppressedCount, hasBaseline } = filterByBaseline(
    targetDir,
    allViolations
  );
  const duration = ((performance.now() - start) / 1000).toFixed(2);

  if (format === 'sarif') {
    const sarif = buildSarifReport(violations);
    if (outFile) {
      writeFileSync(path.resolve(process.cwd(), outFile), sarif + '\n', 'utf-8');
    } else {
      console.log(sarif);
    }
    process.exit(violations.length > 0 ? 1 : 0);
  }

  if (mermaidOnly) {
    const output = buildMermaidGraph(violations);
    if (outFile) {
      writeFileSync(path.resolve(process.cwd(), outFile), output + '\n', 'utf-8');
    } else {
      console.log(output);
    }
    process.exit(violations.length > 0 ? 1 : 0);
  }

  if (prComment) {
    const md = buildPrCommentMarkdown(violations, normalizedFiles.length, suppressedCount);
    if (outFile) {
      const resolvedOut = path.resolve(process.cwd(), outFile);
      writeFileSync(resolvedOut, md + '\n', 'utf-8');
      console.log(pc.cyan(`📝 PR Markdown report written to ${resolvedOut}`));
    } else {
      console.log(md);
    }
    process.exit(violations.length > 0 ? 1 : 0);
  }

  console.log(pc.cyan(`\n🛡️  importwall — Checking architecture in ${targetDir}`));
  const infoParts = [
    fromFile && configPath ? path.relative(targetDir, configPath) || configPath : 'zero-config defaults',
    activePreset ? `preset: ${activePreset}` : null,
    tsResolver.aliases.length > 0 ? `${tsResolver.aliases.length} tsconfig path alias(es)` : null,
    hasBaseline ? `baseline active (${suppressedCount} suppressed)` : null,
  ].filter(Boolean);
  console.log(pc.dim(`   Config: ${infoParts.join(' · ')}`) + '\n');
  printCoverage(summarizeCoverage(normalizedFiles, config));

  if (violations.length === 0) {
    console.log(
      pc.green(`✅ Passed! 0 new architecture violations across ${normalizedFiles.length} files (${duration}s)\n`)
    );
    process.exit(0);
  }

  console.log(pc.red(`❌ Found ${violations.length} architecture violation(s) in ${duration}s:\n`));

  for (const v of violations) {
    console.log(`  ${pc.bold(pc.red('RULE:'))} ${v.ruleName}`);
    console.log(`  ${pc.white(v.sourceFile)}${pc.dim(`:${v.line}`)} ${pc.red('──❌──>')} ${pc.yellow(v.target)}`);
    if (v.fixHint) {
      console.log(`  ${pc.cyan('💡 HINT:')} ${v.fixHint}`);
    }
    console.log('');
  }

  process.exit(1);
}

run().catch((err) => {
  if (err instanceof ConfigError) {
    console.error(pc.red(`importwall: ${err.message}`));
  } else {
    console.error(pc.red('Fatal error in importwall:'), err);
  }
  process.exit(2);
});
