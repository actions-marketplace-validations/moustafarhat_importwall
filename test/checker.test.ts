import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkArchitecture, summarizeCoverage } from '../src/checker.js';
import { PRESETS } from '../src/presets.js';
import type { ImportwallConfig, ExtractedImport } from '../src/types.js';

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

const publicApiConfig: ImportwallConfig = {
  isolateFeatures: { enabled: true, pattern: 'src/features/*', publicEntry: 'index' },
};

test('public-api mode (the default) allows the public entry and blocks internals', () => {
  const map = new Map([['src/features/cart/x.ts', at('../auth', '../auth/index', '../auth/model/store')]]);
  const v = checkArchitecture(map, publicApiConfig);
  assert.deepEqual(v.map((x) => x.target), ['src/features/auth/model/store']);
  assert.match(v[0]!.ruleName, /Feature isolation/);
});

test('fsd preset forbids any import between slices of the same layer', () => {
  const map = new Map([
    ['src/features/cart/x.ts', at('../auth', '../auth/index', '../auth/model/store', '@/features/auth')],
    ['src/entities/order/x.ts', at('../user')],
    ['src/widgets/header/x.ts', at('../footer')],
  ]);
  const resolver = { baseUrl: '', aliases: [], warnings: [], resolve: (s: string) => (s.startsWith('@/') ? `src/${s.slice(2)}` : null) };
  const v = checkArchitecture(map, PRESETS.fsd, resolver);
  assert.equal(v.length, 6);
  assert.ok(v.every((x) => /^Cross-import:/.test(x.ruleName)), v.map((x) => x.ruleName).join('\n'));
  assert.match(v[0]!.ruleName, /"cart" cannot import from "auth" \(same layer: features\)/);
});

test('fsd preset allows the @x cross-import API meant for the importer only', () => {
  const map = new Map([
    ['src/entities/order/x.ts', at('../user/@x/order', '../user/@x/order.ts')],
    ['src/entities/cart/x.ts', at('../user/@x/order')],
  ]);
  const v = checkArchitecture(map, PRESETS.fsd);
  assert.deepEqual(v.map((x) => `${x.sourceFile} -> ${x.target}`), ['src/entities/cart/x.ts -> src/entities/user/@x/order']);
});

test('"crossImports": "public-api" relaxes the fsd preset', () => {
  const map = new Map([['src/features/cart/x.ts', at('../auth', '../auth/model/store')]]);
  const v = checkArchitecture(map, { ...PRESETS.fsd, crossImports: 'public-api' });
  assert.deepEqual(v.map((x) => x.target), ['src/features/auth/model/store']);
});

test('a feature may import its own internals', () => {
  const map = new Map([['src/features/auth/index.ts', at('./model/store')]]);
  assert.deepEqual(checkArchitecture(map, PRESETS.fsd), []);
});

test('package deny matches the package and its subpaths, not lookalikes', () => {
  const config: ImportwallConfig = { rules: [{ name: 'no moment', from: 'src/**', deny: ['moment'] }] };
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

test('fsd preset: Next.js app/ and pages/ at the root sit above every src layer', () => {
  const map = new Map([
    ['src/shared/x.ts', at('../../app/layout')],
    ['src/features/cart/x.ts', at('../../../pages/_app')],
    ['src/app/providers.ts', at('../../app/layout')],
    // The routing folders may import anything from src/
    ['app/page.tsx', at('../src/pages/home', '../src/shared/ui/button')],
    ['pages/_app.tsx', at('../src/app/providers')],
  ]);
  const v = checkArchitecture(map, PRESETS.fsd);
  assert.deepEqual(
    v.map((x) => `${x.sourceFile} -> ${x.target}`),
    ['src/shared/x.ts -> app/layout', 'src/features/cart/x.ts -> pages/_app', 'src/app/providers.ts -> app/layout']
  );
});

test('fsd preset: src/app and src/pages are layers, not the Next.js routing folders', () => {
  // A src/pages slice importing src/widgets is a normal downward import.
  const map = new Map([['src/pages/home/x.ts', at('../../widgets/header')]]);
  assert.deepEqual(checkArchitecture(map, PRESETS.fsd), []);
});

test('summarizeCoverage lists files no rule applies to, grouped by directory', () => {
  const files = [
    'src/shared/ui/button.ts', // rule "from"
    'src/features/cart/index.ts', // isolated slice
    'src/components/ui/a.tsx',
    'src/components/ui/b.tsx',
    'src/components/c.tsx',
    'app/page.tsx',
    'next.config.ts',
  ];
  assert.deepEqual(summarizeCoverage(files, PRESETS.fsd), {
    totalFiles: 7,
    uncoveredCount: 4,
    byDirectory: [
      { directory: 'src/components', count: 3 },
      { directory: '.', count: 1 },
    ],
    // app/page.tsx: the fsd preset marks Next.js routing folders as unrestricted on purpose
    unrestrictedCount: 1,
    unrestrictedPatterns: ['app/**', 'pages/**'],
  });
});

test('summarizeCoverage reports nothing when every file is covered', () => {
  const config: ImportwallConfig = { rules: [{ name: 'all', from: '**', deny: ['src/x/**'] }] };
  assert.equal(summarizeCoverage(['a.ts', 'src/b.ts'], config).uncoveredCount, 0);
});

test('summarizeCoverage ignores rules that only ban packages', () => {
  // The zero-config default adds a src/** rule against moment/lodash; it must not make src/components look checked.
  const config: ImportwallConfig = {
    ...PRESETS.fsd,
    rules: [...(PRESETS.fsd.rules ?? []), { name: 'No legacy heavy libraries', from: 'src/**', deny: ['moment', 'lodash'] }],
  };
  const summary = summarizeCoverage(['src/shared/a.ts', 'src/components/b.tsx'], config);
  assert.deepEqual(summary.byDirectory, [{ directory: 'src/components', count: 1 }]);
});

test('rules still apply to files marked unrestricted', () => {
  const config: ImportwallConfig = {
    ...PRESETS.fsd,
    rules: [...(PRESETS.fsd.rules ?? []), { name: 'thin routes', from: 'app/**', deny: ['src/features/**'] }],
  };
  const v = checkArchitecture(new Map([['app/page.tsx', at('../src/features/cart')]]), config);
  assert.deepEqual(v.map((x) => x.ruleName), ['thin routes']);
  // ...and a file a rule applies to counts as checked, not as unrestricted
  assert.equal(summarizeCoverage(['app/page.tsx'], config).unrestrictedCount, 0);
});
