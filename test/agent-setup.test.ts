import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGENT_INSTRUCTIONS, setupAgent } from '../src/agent-setup.js';
import { makeProject } from './helpers.js';

const ENTRY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/index.ts');
const read = (dir: string, f: string) => readFileSync(path.join(dir, f), 'utf-8');
const json = (dir: string, f: string) => JSON.parse(read(dir, f));
const actions = (r: ReturnType<typeof setupAgent>) => Object.fromEntries(r.map((x) => [x.file, x.action]));

test('fresh project: creates .mcp.json, AGENTS.md, and a CLAUDE.md that imports it', () => {
  const dir = makeProject({ 'src/a.ts': '' });
  const r = setupAgent(dir);
  assert.deepEqual(actions(r), { '.mcp.json': 'created', 'AGENTS.md': 'created', 'CLAUDE.md': 'created' });
  assert.deepEqual(json(dir, '.mcp.json'), {
    mcpServers: { 'importwall': { command: 'npx', args: ['-y', 'importwall', 'mcp'] } },
  });
  assert.match(read(dir, 'AGENTS.md'), /check_import/);
  assert.equal(read(dir, 'CLAUDE.md'), '@AGENTS.md\n');
});

test('keeps other MCP servers and does not replace an existing importwall entry', () => {
  const dir = makeProject({
    '.mcp.json': JSON.stringify({ mcpServers: { github: { command: 'gh-mcp' } }, other: true }),
  });
  assert.equal(actions(setupAgent(dir))['.mcp.json'], 'updated');
  const after = json(dir, '.mcp.json');
  assert.deepEqual(Object.keys(after.mcpServers), ['github', 'importwall']);
  assert.equal(after.other, true);

  // A user-customised entry stays as it is
  after.mcpServers['importwall'] = { command: 'node', args: ['local/dist/index.js', 'mcp'] };
  writeFileSync(path.join(dir, '.mcp.json'), JSON.stringify(after));
  assert.equal(actions(setupAgent(dir))['.mcp.json'], 'unchanged');
  assert.equal(json(dir, '.mcp.json').mcpServers['importwall'].command, 'node');
});

test('leaves an unparseable MCP config alone and says so', () => {
  const dir = makeProject({ '.mcp.json': '{ not json' });
  const r = setupAgent(dir).find((x) => x.file === '.mcp.json')!;
  assert.equal(r.action, 'skipped');
  assert.equal(read(dir, '.mcp.json'), '{ not json');
});

test('writes Cursor and VS Code configs only when those folders exist, in their formats', () => {
  const none = makeProject({ 'src/a.ts': '' });
  assert.ok(!setupAgent(none).some((x) => x.file.startsWith('.cursor') || x.file.startsWith('.vscode')));

  const both = makeProject({ '.cursor/rules.mdc': '', '.vscode/settings.json': '{}' });
  const r = actions(setupAgent(both));
  assert.equal(r['.cursor/mcp.json'], 'created');
  assert.equal(r['.vscode/mcp.json'], 'created');
  assert.ok(json(both, '.cursor/mcp.json').mcpServers['importwall']);
  assert.deepEqual(json(both, '.vscode/mcp.json').servers['importwall'], {
    type: 'stdio',
    command: 'npx',
    args: ['-y', 'importwall', 'mcp'],
  });
});

test('appends to existing CLAUDE.md and AGENTS.md, keeping their content', () => {
  const dir = makeProject({ 'CLAUDE.md': '# My rules\n\nUse pnpm.\n', 'AGENTS.md': '# Agents\n' });
  const r = actions(setupAgent(dir));
  assert.equal(r['CLAUDE.md'], 'updated');
  assert.equal(r['AGENTS.md'], 'updated');
  assert.equal(read(dir, 'CLAUDE.md'), `# My rules\n\nUse pnpm.\n\n${AGENT_INSTRUCTIONS}\n`);
});

test('running again changes nothing and never duplicates the block', () => {
  const dir = makeProject({ 'CLAUDE.md': '# Rules\n' });
  setupAgent(dir);
  const once = read(dir, 'CLAUDE.md');
  const second = actions(setupAgent(dir));
  assert.equal(second['CLAUDE.md'], 'unchanged');
  assert.equal(second['.mcp.json'], 'unchanged');
  assert.equal(read(dir, 'CLAUDE.md'), once);
  assert.equal(once.split('importwall:start').length - 1, 1);
});

test('refreshes an outdated block in place, keeping text around it', () => {
  const dir = makeProject({
    'AGENTS.md': 'before\n<!-- importwall:start -->\nold text\n<!-- importwall:end -->\nafter\n',
  });
  assert.equal(actions(setupAgent(dir))['AGENTS.md'], 'updated');
  assert.equal(read(dir, 'AGENTS.md'), `before\n${AGENT_INSTRUCTIONS}\nafter\n`);
});

test('does not repeat the block in a CLAUDE.md that imports AGENTS.md', () => {
  const dir = makeProject({ 'CLAUDE.md': '@AGENTS.md\n', 'AGENTS.md': '# Agents\n' });
  const r = actions(setupAgent(dir));
  assert.equal(r['CLAUDE.md'], 'unchanged');
  assert.equal(r['AGENTS.md'], 'updated');
  assert.equal(read(dir, 'CLAUDE.md'), '@AGENTS.md\n');
});

function initIn(dir: string, ...args: string[]) {
  // Resolve tsx from this repo: the temp project has no node_modules.
  const r = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), ENTRY, 'init', ...args], {
    cwd: dir,
    encoding: 'utf-8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  return { code: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') };
}

test('init never overwrites an existing importwall.json', () => {
  const custom = '{ "preset": "fsd", "rules": [] }\n';
  const dir = makeProject({ 'importwall.json': custom });
  const r = initIn(dir, '--preset', 'clean');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Kept the existing/);
  assert.equal(read(dir, 'importwall.json'), custom);
});

test('init --agent sets up config, MCP and instructions in one go', () => {
  const dir = makeProject({ 'src/a.ts': '' });
  const r = initIn(dir, '--preset', 'fsd', '--agent');
  assert.equal(r.code, 0, r.out);
  assert.equal(json(dir, 'importwall.json').preset, 'fsd');
  assert.ok(json(dir, '.mcp.json').mcpServers['importwall']);
  assert.match(read(dir, 'AGENTS.md'), /check_import/);
  assert.match(r.out, /AI agent setup/);
  assert.match(r.out, /\.mcp\.json created/);
});
