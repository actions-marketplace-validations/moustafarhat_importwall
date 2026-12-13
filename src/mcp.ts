import path from 'node:path';
import readline from 'node:readline';
import { listSourceFiles } from './files.js';
import { VERSION } from './version.js';
import { loadConfig } from './config.js';
import { loadTsConfigResolver } from './tsconfig.js';
import { extractImports } from './parser.js';
import { checkArchitecture, summarizeCoverage } from './checker.js';
import { filterByBaseline } from './baseline.js';
import type { ExtractedImport } from './types.js';

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, any>;
}

function sendResponse(id: string | number | null | undefined, result: unknown) {
  if (id === undefined) return;
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
}

function sendError(id: string | number | null | undefined, code: number, message: string) {
  if (id === undefined) return;
  process.stdout.write(
    JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n'
  );
}

export function startMcpServer(targetDir: string, configFile?: string) {
  const rl = readline.createInterface({ input: process.stdin, terminal: false });

  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    let req: JsonRpcRequest;
    try {
      req = JSON.parse(trimmed) as JsonRpcRequest;
    } catch {
      return;
    }

    if (req.method === 'initialize') {
      sendResponse(req.id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'importwall', version: VERSION },
      });
      return;
    }

    if (req.method === 'notifications/initialized') {
      return;
    }

    if (req.method === 'tools/list') {
      sendResponse(req.id, {
        tools: [
          {
            name: 'check_import',
            description:
              'Check if importing a given target specifier from a source file violates project architecture boundaries.',
            inputSchema: {
              type: 'object',
              properties: {
                sourceFile: {
                  type: 'string',
                  description: 'Relative path of the file doing the import (e.g. src/components/Button.tsx)',
                },
                importSpecifier: {
                  type: 'string',
                  description: 'The import specifier to validate (e.g. ../api/users or @/api/users)',
                },
              },
              required: ['sourceFile', 'importSpecifier'],
            },
          },
          {
            name: 'scan_architecture',
            description: 'Scan the entire project and return all current architecture boundary violations.',
            inputSchema: {
              type: 'object',
              properties: {},
            },
          },
        ],
      });
      return;
    }

    if (req.method === 'tools/call') {
      try {
        await handleToolCall(req);
      } catch (error) {
        // Tool failures (e.g. a config broken mid-session) go back to the agent, not crash the server.
        const message = error instanceof Error ? error.message : String(error);
        sendResponse(req.id, { content: [{ type: 'text', text: `ERROR: ${message}` }], isError: true });
      }
      return;
    }

    if (req.id !== undefined) {
      sendError(req.id, -32601, `Method not found: ${req.method}`);
    }
  });

  async function handleToolCall(req: JsonRpcRequest) {
    const toolName = req.params?.name;
    const toolArgs = req.params?.arguments ?? {};
    const { config } = loadConfig(targetDir, undefined, configFile);
    const tsResolver = loadTsConfigResolver(targetDir);

    if (toolName === 'check_import') {
      const { sourceFile: rawFile, importSpecifier } = toolArgs;
      if (typeof rawFile !== 'string' || !rawFile || typeof importSpecifier !== 'string' || !importSpecifier) {
        throw new Error(
          'check_import needs "sourceFile" and "importSpecifier" as non-empty strings, ' +
            'e.g. { "sourceFile": "src/features/cart/ui/Cart.tsx", "importSpecifier": "@/entities/user" }.'
        );
      }
      const sourceFile = rawFile.replace(/\\/g, '/');
      const map = new Map<string, ExtractedImport[]>([
        [sourceFile, [{ specifier: importSpecifier, line: 1 }]],
      ]);
      const violations = checkArchitecture(map, config, tsResolver);
      const text =
        violations.length === 0
          ? `ALLOWED: Importing "${importSpecifier}" from "${sourceFile}" complies with all architecture rules.`
          : `FORBIDDEN: ${violations.map((v) => `${v.ruleName}${v.fixHint ? ` (Hint: ${v.fixHint})` : ''}`).join(' | ')}`;

      sendResponse(req.id, { content: [{ type: 'text', text }] });
      return;
    }

    if (toolName === 'scan_architecture') {
      const files = await listSourceFiles(targetDir);
      const fileImports = new Map<string, ExtractedImport[]>();
      for (const f of files) {
        fileImports.set(f, extractImports(path.resolve(targetDir, f)));
      }
      const { active: violations, suppressedCount } = filterByBaseline(
        targetDir,
        checkArchitecture(fileImports, config, tsResolver)
      );
      sendResponse(req.id, {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                totalFiles: files.length,
                baselineSuppressed: suppressedCount,
                ...(tsResolver.warnings.length > 0 ? { tsconfigWarnings: tsResolver.warnings } : {}),
                ...(({ uncoveredCount, byDirectory, unrestrictedCount, unrestrictedPatterns }) => ({
                  notCheckedByAnyRule: { count: uncoveredCount, byDirectory },
                  unrestrictedByConfig: { count: unrestrictedCount, patterns: unrestrictedPatterns },
                }))(summarizeCoverage(files, config)),
                violations,
              },
              null,
              2
            ),
          },
        ],
      });
      return;
    }

    sendError(req.id, -32601, `Unknown tool: ${toolName}`);
  }
}
