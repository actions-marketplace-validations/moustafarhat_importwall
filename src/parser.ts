import { readFileSync } from 'node:fs';
import type { ExtractedImport } from './types.js';

// oxc-parser loads a native binary and falls back to its WASI build when the OS blocks
// the native one (e.g. Windows Smart App Control). If both fail, explain instead of a stack trace.
let parseSync: typeof import('oxc-parser').parseSync;
try {
  ({ parseSync } = await import('oxc-parser'));
} catch (error) {
  const cause = error instanceof Error ? error.message : String(error);
  console.error(
    [
      'importwall: could not load the oxc-parser engine (native binary or WebAssembly fallback).',
      `  Reason: ${cause}`,
      '  Try: reinstall without --omit=optional so "@oxc-parser/binding-wasm32-wasi" is present,',
      '       or allow the native "@oxc-parser/binding-*" package in your OS application control policy.',
    ].join('\n')
  );
  process.exit(2);
}

function getLineNumber(code: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < code.length; i++) {
    if (code.charCodeAt(i) === 10) line++;
  }
  return line;
}

const SCRIPT_BLOCK = /<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi;

/** Returns the <script> blocks of a .vue/.svelte file with a parseable virtual filename and line offset. */
export function extractScriptBlocks(source: string): { filename: string; code: string; lineOffset: number }[] {
  const blocks: { filename: string; code: string; lineOffset: number }[] = [];
  for (const match of source.matchAll(SCRIPT_BLOCK)) {
    const attrs = match[1] ?? '';
    const body = match[2] ?? '';
    const lang = /\blang\s*=\s*["']?(tsx|ts|jsx|js)\b/i.exec(attrs)?.[1]?.toLowerCase() ?? 'ts';
    const bodyStart = (match.index ?? 0) + match[0].indexOf('>') + 1;
    blocks.push({ filename: `script.${lang}`, code: body, lineOffset: getLineNumber(source, bodyStart) - 1 });
  }
  return blocks;
}

export function extractImports(absolutePath: string): ExtractedImport[] {
  const source = readFileSync(absolutePath, 'utf-8');
  if (/\.(vue|svelte)$/i.test(absolutePath)) {
    return extractScriptBlocks(source).flatMap((block) =>
      extractImportsFromCode(block.filename, block.code).map((imp) => ({
        ...imp,
        line: imp.line + block.lineOffset,
      }))
    );
  }
  return extractImportsFromCode(absolutePath, source);
}

export function extractImportsFromCode(filename: string, code: string): ExtractedImport[] {
  const imports: ExtractedImport[] = [];

  try {
    const result = parseSync(filename, code);

    function walk(node: unknown) {
      if (!node || typeof node !== 'object') return;
      const record = node as Record<string, unknown>;

      if (
        (record.type === 'ImportDeclaration' ||
          record.type === 'ExportNamedDeclaration' ||
          record.type === 'ExportAllDeclaration') &&
        record.source &&
        typeof record.source === 'object' &&
        'value' in record.source &&
        typeof (record.source as { value?: unknown }).value === 'string'
      ) {
        const specifier = (record.source as { value: string }).value;
        const start = typeof record.start === 'number' ? record.start : 0;
        imports.push({ specifier, line: getLineNumber(code, start) });
      }

      // Dynamic import('x') and CommonJS require('x') with a literal string
      const dynamicSource =
        record.type === 'ImportExpression'
          ? record.source
          : record.type === 'CallExpression' &&
              (record.callee as { type?: string; name?: string } | undefined)?.type === 'Identifier' &&
              (record.callee as { name?: string }).name === 'require' &&
              Array.isArray(record.arguments) &&
              record.arguments.length === 1
            ? record.arguments[0]
            : undefined;
      if (
        dynamicSource &&
        typeof dynamicSource === 'object' &&
        (dynamicSource as { type?: string }).type === 'Literal' &&
        typeof (dynamicSource as { value?: unknown }).value === 'string'
      ) {
        const start = typeof record.start === 'number' ? record.start : 0;
        imports.push({
          specifier: (dynamicSource as { value: string }).value,
          line: getLineNumber(code, start),
        });
      }

      for (const value of Object.values(record)) {
        if (Array.isArray(value)) {
          for (const item of value) walk(item);
        } else if (value && typeof value === 'object' && 'type' in value) {
          walk(value);
        }
      }
    }

    walk(result.program);
  } catch {
    // Skip unparseable edge cases gracefully
  }

  return imports;
}
