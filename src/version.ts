import { readFileSync } from 'node:fs';

// Resolves from both dist/index.js and src/version.ts, since package.json is one level up from each.
export const VERSION = (
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf-8')) as { version: string }
).version;
