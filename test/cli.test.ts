import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FSD_PROJECT, FSD_VIOLATIONS, makeProject } from './helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = path.join(ROOT, 'src/index.ts');

function cli(args: string[], input?: string) {
  const r = spawnSync(process.execPath, ['--import', 'tsx', ENTRY, ...args], {
    cwd: ROOT,
    encoding: 'utf-8',
    input,
    env: { ...process.env, NO_COLOR: '1' },
  });
  return { code: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') };
}

const countViolations = (out: string) => (out.match(/──❌──>/g) ?? []).length;

test('finds every violation in the FSD fixture and exits 1', () => {
  const dir = makeProject(FSD_PROJECT);
  const { code, out } = cli([dir]);
  assert.equal(code, 1, out);
  assert.equal(countViolations(out), FSD_VIOLATIONS, out);
});

test('baseline suppresses known violations but still fails on new ones', () => {
  const dir = makeProject(FSD_PROJECT);
  assert.equal(cli([dir, '--update-baseline']).code, 0);
  assert.ok(existsSync(path.join(dir, 'importwall-baseline.json')));

  const clean = cli([dir]);
  assert.equal(clean.code, 0, clean.out);

  writeFileSync(path.join(dir, 'src/widgets/header/extra.ts'), "import { root } from '@/app/root';\n");
  const dirty = cli([dir]);
  assert.equal(dirty.code, 1, dirty.out);
  assert.equal(countViolations(dirty.out), 1, dirty.out);
});

test('writes valid SARIF', () => {
  const dir = makeProject(FSD_PROJECT);
  const outFile = path.join(dir, 'r.sarif');
  cli([dir, '--format', 'sarif', '--out', outFile]);
  const sarif = JSON.parse(readFileSync(outFile, 'utf-8'));
  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.runs[0].results.length, FSD_VIOLATIONS);
});

test('--help and --version print and exit 0 without scanning', () => {
  const help = cli(['--help']);
  assert.equal(help.code, 0);
  assert.match(help.out, /Usage:/);
  const version = cli(['--version']);
  assert.equal(version.code, 0);
  assert.match(version.out.trim(), /^\d+\.\d+\.\d+$/);
});

test('MCP server answers check_import and honours the baseline in scan_architecture', () => {
  const dir = makeProject(FSD_PROJECT);
  cli([dir, '--update-baseline']);
  const requests = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    {
      jsonrpc: '2.0', id: 2, method: 'tools/call',
      params: { name: 'check_import', arguments: { sourceFile: 'src/shared/x.ts', importSpecifier: '@/features/auth' } },
    },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'scan_architecture', arguments: {} } },
  ];
  const { out } = cli(['mcp', dir], requests.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const responses = out.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(responses.map((r) => r.id), [1, 2, 3], 'notification must not get a reply');
  assert.match(responses[1].result.content[0].text, /^FORBIDDEN/);
  const scan = JSON.parse(responses[2].result.content[0].text);
  assert.equal(scan.baselineSuppressed, FSD_VIOLATIONS);
  assert.deepEqual(scan.violations, []);
});

test('--config uses a config file outside the scanned directory', () => {
  const dir = makeProject(FSD_PROJECT);
  const external = path.join(dir, '..', `${path.basename(dir)}-custom.json`);
  renameSync(path.join(dir, 'importwall.json'), external);
  writeFileSync(external, JSON.stringify({ rules: [{ name: 'no app', from: 'src/**', deny: ['src/app/**'] }] }));

  const { code, out } = cli([dir, '--config', external]);
  assert.equal(code, 1, out);
  assert.equal(countViolations(out), 1, out);
  assert.match(out, /no app/);
});

test('setup errors exit 2 with a clear message, not a stack trace', () => {
  const dir = makeProject({ 'importwall.json': '{ broken', 'src/a.ts': '' });
  const cases: [string[], RegExp][] = [
    [[dir], /Invalid JSON/],
    [[dir, '--config', path.join(dir, 'missing.json')], /Config file not found/],
    [[dir, '--preset', 'nope'], /Unknown preset "nope"/],
  ];
  for (const [args, message] of cases) {
    const { code, out } = cli(args);
    assert.equal(code, 2, out);
    assert.match(out, message);
    assert.doesNotMatch(out, /at .*\.ts:\d+/, 'no stack trace');
  }
});

test('scans .vue and .svelte files', () => {
  const dir = makeProject({
    'importwall.json': '{ "preset": "fsd" }',
    'src/shared/ui/Button.vue': "<script setup lang=\"ts\">\nimport { x } from '../../pages/home';\n</script>\n",
    'src/entities/user/Card.svelte': "<script>\n  import { y } from '../../features/auth';\n</script>\n",
    'src/pages/home/index.ts': 'export const x = 1;',
    'src/features/auth/index.ts': 'export const y = 1;',
  });
  const { code, out } = cli([dir]);
  assert.equal(code, 1, out);
  assert.equal(countViolations(out), 2, out);
  assert.match(out, /Button\.vue/);
  assert.match(out, /Card\.svelte/);
});

test('MCP reports a config broken mid-session as a tool error and keeps serving', async () => {
  const dir = makeProject(FSD_PROJECT);
  const server = spawn(process.execPath, ['--import', 'tsx', ENTRY, 'mcp', dir], { cwd: ROOT });
  const lines = createInterface({ input: server.stdout });
  const pending = new Map<number, (r: any) => void>();
  lines.on('line', (l) => {
    const msg = JSON.parse(l);
    pending.get(msg.id)?.(msg);
  });
  const call = (id: number, method: string, params: object = {}) =>
    new Promise<any>((resolve) => {
      pending.set(id, resolve);
      server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });

  try {
    const ok = await call(1, 'tools/call', { name: 'scan_architecture', arguments: {} });
    assert.equal(ok.result.isError, undefined);

    writeFileSync(path.join(dir, 'importwall.json'), '{ broken');
    const failed = await call(2, 'tools/call', { name: 'scan_architecture', arguments: {} });
    assert.equal(failed.result.isError, true);
    assert.match(failed.result.content[0].text, /^ERROR: Invalid JSON/);

    const stillAlive = await call(3, 'tools/list');
    assert.equal(stillAlive.result.tools.length, 2);
  } finally {
    server.kill();
  }
});

test('MCP startup rejects a broken config', () => {
  const dir = makeProject({ ...FSD_PROJECT, 'importwall.json': '{ broken' });
  const { code, out } = cli(['mcp', dir], '');
  assert.equal(code, 2, out);
  assert.match(out, /Invalid JSON/);
});

test('MCP server reports the package version', () => {
  const dir = makeProject(FSD_PROJECT);
  const { out } = cli(['mcp', dir], JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n');
  const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
  assert.equal(JSON.parse(out.trim()).result.serverInfo.version, pkg.version);
});

test('fails instead of passing when there is nothing to check', () => {
  const empty = makeProject({ 'README.md': '# nothing here' });
  const noFiles = cli([empty]);
  assert.equal(noFiles.code, 2, noFiles.out);
  assert.match(noFiles.out, /No source files found/);

  const wrongDir = cli([path.join(empty, 'does-not-exist')]);
  assert.equal(wrongDir.code, 2, wrongDir.out);
  assert.match(wrongDir.out, /Directory not found/);
});

test('warns on stderr when tsconfig cannot be read, keeping SARIF on stdout valid', () => {
  const dir = makeProject({ ...FSD_PROJECT, 'tsconfig.json': '{ "extends": "./missing-base.json" }' });
  const r = spawnSync(process.execPath, ['--import', 'tsx', ENTRY, dir, '--format', 'sarif'], {
    cwd: ROOT,
    encoding: 'utf-8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  assert.match(r.stderr, /tsconfig: Cannot find "\.\/missing-base\.json"/);
  assert.equal(JSON.parse(r.stdout).version, '2.1.0');
});

test('"crossImports" in importwall.json reaches the fsd preset, and bad values are rejected', () => {
  const relaxed = makeProject({ ...FSD_PROJECT, 'importwall.json': '{ "preset": "fsd", "crossImports": "public-api" }' });
  const r = cli([relaxed]);
  // The cart -> auth import through auth's index is allowed again; the internal one still is not.
  assert.equal(countViolations(r.out), FSD_VIOLATIONS - 1, r.out);

  const bad = makeProject({ ...FSD_PROJECT, 'importwall.json': '{ "preset": "fsd", "crossImports": "sometimes" }' });
  const b = cli([bad]);
  assert.equal(b.code, 2, b.out);
  assert.match(b.out, /Invalid "crossImports": "sometimes"/);
});

test('says how many files no rule checked, in the CLI and in MCP', () => {
  const dir = makeProject({
    ...FSD_PROJECT,
    'src/components/ui/card.tsx': 'export const Card = 1;\n',
    'src/components/ui/list.tsx': 'export const List = 1;\n',
  });
  const r = cli([dir]);
  assert.match(r.out, /2 of 10 files are not checked by any rule: src\/components \(2\)/, r.out);

  const fullyCovered = cli([makeProject(FSD_PROJECT)]);
  assert.doesNotMatch(fullyCovered.out, /not checked by any rule/);

  const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'scan_architecture', arguments: {} } };
  const scan = JSON.parse(JSON.parse(cli(['mcp', dir], JSON.stringify(request) + '\n').out.trim()).result.content[0].text);
  assert.deepEqual(scan.notCheckedByAnyRule, { count: 2, byDirectory: [{ directory: 'src/components', count: 2 }] });
});

test('"unrestricted" in importwall.json adds to the preset and moves files out of the warning', () => {
  const dir = makeProject({
    ...FSD_PROJECT,
    'importwall.json': '{ "preset": "fsd", "unrestricted": ["scripts/**"] }',
    'app/page.tsx': "import { HomePage } from '../src/pages/home';\nexport default HomePage;\n",
    'scripts/seed.ts': 'export {};\n',
    'src/components/card.tsx': 'export const Card = 1;\n',
  });
  const r = cli([dir]);
  assert.match(r.out, /1 of 11 files are not checked by any rule: src\/components \(1\)/, r.out);
  assert.match(r.out, /2 files are unrestricted by config: app\/\*\*, pages\/\*\*, scripts\/\*\*/, r.out);

  const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'scan_architecture', arguments: {} } };
  const scan = JSON.parse(JSON.parse(cli(['mcp', dir], JSON.stringify(request) + '\n').out.trim()).result.content[0].text);
  assert.deepEqual(scan.unrestrictedByConfig, { count: 2, patterns: ['app/**', 'pages/**', 'scripts/**'] });
  assert.equal(scan.notCheckedByAnyRule.count, 1);

  const bad = makeProject({ ...FSD_PROJECT, 'importwall.json': '{ "preset": "fsd", "unrestricted": "scripts/**" }' });
  const b = cli([bad]);
  assert.equal(b.code, 2, b.out);
  assert.match(b.out, /Invalid "unrestricted"/);
});

test('check_import with a missing or empty argument is a tool error, not ALLOWED', () => {
  const dir = makeProject(FSD_PROJECT);
  const call = (id: number, args: Record<string, unknown>) => ({
    jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'check_import', arguments: args },
  });
  const requests = [
    call(1, {}),
    call(2, { sourceFile: 'src/shared/x.ts' }),
    call(3, { sourceFile: '', importSpecifier: '@/features/auth' }),
    call(4, { sourceFile: 'src/shared/x.ts', importSpecifier: 42 }),
    call(5, { sourceFile: 'src/shared/x.ts', importSpecifier: '@/features/auth' }),
  ];
  const { out } = cli(['mcp', dir], requests.map((r) => JSON.stringify(r)).join('\n') + '\n');
  // Tool calls are handled concurrently, so replies may arrive in any order.
  const responses = out.trim().split('\n').map((l) => JSON.parse(l)).sort((a, b) => a.id - b.id);
  for (const r of responses.slice(0, 4)) {
    assert.equal(r.result.isError, true, `request ${r.id} should be a tool error`);
    assert.match(r.result.content[0].text, /^ERROR: check_import needs "sourceFile" and "importSpecifier"/);
  }
  assert.match(responses[4].result.content[0].text, /^FORBIDDEN/);
});
