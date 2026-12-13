import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export type SetupAction = 'created' | 'updated' | 'unchanged' | 'skipped';

export interface SetupResult {
  file: string;
  action: SetupAction;
  /** Why a file was skipped, or what changed. */
  note?: string;
}

const SERVER_NAME = 'arch-guard';
const SERVER = { command: 'npx', args: ['-y', 'arch-guard', 'mcp'] };

const START = '<!-- arch-guard:start -->';
const END = '<!-- arch-guard:end -->';

/** Tested with Claude Code: with this in CLAUDE.md the agent calls check_import before writing an import. */
export const AGENT_INSTRUCTIONS = `${START}
## Architecture rules (arch-guard)

This project's import boundaries are checked by arch-guard (\`arch-guard.json\`).

- Before adding or changing an import, call the arch-guard MCP tool \`check_import\` with the file and the import, and follow its answer.
- If it answers FORBIDDEN, do not add the import. Use its hint (move code down a layer, compose in a higher layer), or ask.
- After a larger change, call \`scan_architecture\` and fix any new violations it reports.
${END}`;

const isDir = (p: string) => existsSync(p) && statSync(p).isDirectory();

/** Adds the arch-guard server to an MCP config file, keeping everything else in it. */
function addMcpServer(file: string, key: 'mcpServers' | 'servers', entry: object): SetupResult {
  const rel = file;
  if (!existsSync(file)) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ [key]: { [SERVER_NAME]: entry } }, null, 2) + '\n', 'utf-8');
    return { file: rel, action: 'created' };
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf-8')) as Record<string, unknown>;
  } catch {
    return { file: rel, action: 'skipped', note: 'not valid JSON; add the server by hand' };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { file: rel, action: 'skipped', note: 'unexpected format; add the server by hand' };
  }

  const servers = (parsed[key] ?? {}) as Record<string, unknown>;
  if (servers[SERVER_NAME] !== undefined) {
    return { file: rel, action: 'unchanged', note: 'already has an arch-guard server' };
  }
  parsed[key] = { ...servers, [SERVER_NAME]: entry };
  writeFileSync(file, JSON.stringify(parsed, null, 2) + '\n', 'utf-8');
  return { file: rel, action: 'updated' };
}

/** Inserts or refreshes the marked instruction block in a Markdown file. */
function upsertInstructions(file: string): SetupResult {
  const current = readFileSync(file, 'utf-8');
  const start = current.indexOf(START);
  const end = current.indexOf(END);

  let next: string;
  if (start !== -1 && end > start) {
    next = current.slice(0, start) + AGENT_INSTRUCTIONS + current.slice(end + END.length);
  } else {
    next = current.replace(/\s*$/, '') + (current.trim() ? '\n\n' : '') + AGENT_INSTRUCTIONS + '\n';
  }
  if (next === current) return { file, action: 'unchanged' };
  writeFileSync(file, next, 'utf-8');
  return { file, action: 'updated' };
}

/**
 * Wires arch-guard into AI coding agents in `dir`: MCP server configs and an instruction block.
 * Never removes or rewrites anything the user wrote; re-running only refreshes arch-guard's own block.
 */
export function setupAgent(dir: string): SetupResult[] {
  const results: SetupResult[] = [];
  const at = (...p: string[]) => path.join(dir, ...p);

  // Claude Code reads .mcp.json at the project root.
  results.push(addMcpServer(at('.mcp.json'), 'mcpServers', SERVER));
  // Only touch editor folders the project already uses.
  if (isDir(at('.cursor'))) results.push(addMcpServer(at('.cursor', 'mcp.json'), 'mcpServers', SERVER));
  if (isDir(at('.vscode'))) {
    results.push(addMcpServer(at('.vscode', 'mcp.json'), 'servers', { type: 'stdio', ...SERVER }));
  }

  const instructionFiles = ['CLAUDE.md', 'AGENTS.md'].map((f) => at(f)).filter((f) => existsSync(f));
  if (instructionFiles.length > 0) {
    for (const file of instructionFiles) {
      // A CLAUDE.md that imports AGENTS.md gets the block from there; adding it twice would repeat it.
      const importsAgents = /^@AGENTS\.md\s*$/m.test(readFileSync(file, 'utf-8'));
      if (path.basename(file) === 'CLAUDE.md' && importsAgents && existsSync(at('AGENTS.md'))) {
        results.push({ file, action: 'unchanged', note: 'imports AGENTS.md' });
        continue;
      }
      results.push(upsertInstructions(file));
    }
  } else {
    // AGENTS.md is read by most agents; CLAUDE.md imports it so Claude Code sees the same text.
    writeFileSync(at('AGENTS.md'), AGENT_INSTRUCTIONS + '\n', 'utf-8');
    results.push({ file: at('AGENTS.md'), action: 'created' });
    writeFileSync(at('CLAUDE.md'), '@AGENTS.md\n', 'utf-8');
    results.push({ file: at('CLAUDE.md'), action: 'created', note: 'imports AGENTS.md' });
  }

  return results.map((r) => ({ ...r, file: path.relative(dir, r.file).split(path.sep).join('/') }));
}
