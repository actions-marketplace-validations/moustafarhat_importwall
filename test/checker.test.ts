import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkArchitecture } from '../src/checker.js';
import { PRESETS } from '../src/presets.js';
import type { ArchGuardConfig, ExtractedImport } from '../src/types.js';

const at = (...specifiers: string[]): ExtractedImport[] => specifiers.map((specifier, i) => ({ specifier, line: i + 1 }));

test('FSD preset blocks upward layer imports and allows downward ones', () => {
  const map = new Map([
    ['src/shared/ui/x.ts', at('../../features/auth')],
    ['src/features/cart/x.ts', at('../../shared/ui/button', '../../entities/user')],
    ['src/pages/home/x.ts', at('../../widgets/header')],
  ]);
  const v = checkArchitecture(map, PRESETS.fsd);
  assert.equal(v.length, 1);
  assert.equal(v[0]!.sourceFile, 'src/shared/ui/x.ts');
  assert.equal(v[0]!.target, 'src/features/auth');
});

test('feature isolation allows the public entry and blocks internals', () => {
  const map = new Map([['src/features/cart/x.ts', at('../auth', '../auth/index', '../auth/model/store')]]);
  const v = checkArchitecture(map, PRESETS.fsd);
  assert.deepEqual(v.map((x) => x.target), ['src/features/auth/model/store']);
  assert.match(v[0]!.ruleName, /Feature isolation/);
});

test('a feature may import its own internals', () => {
  const map = new Map([['src/features/auth/index.ts', at('./model/store')]]);
  assert.deepEqual(checkArchitecture(map, PRESETS.fsd), []);
});

test('package deny matches the package and its subpaths, not lookalikes', () => {
  const config: ArchGuardConfig = { rules: [{ name: 'no moment', from: 'src/**', deny: ['moment'] }] };
  const map = new Map([['src/a.ts', at('moment', 'moment/locale/de', 'moment-timezone')]]);
  assert.deepEqual(checkArchitecture(map, config).map((x) => x.target), ['moment', 'moment/locale/de']);
});

test('aliases are resolved before matching', () => {
  const resolver = {
    baseUrl: '',
    aliases: [],
    warnings: [],
    resolve: (s: string) => (s.startsWith('@/') ? `src/${s.slice(2)}` : null),
  };
  const map = new Map([['src/entities/user/x.ts', at('@/widgets/header')]]);
  const v = checkArchitecture(map, PRESETS.fsd, resolver);
  assert.equal(v.length, 1);
  assert.equal(v[0]!.target, 'src/widgets/header');
});
