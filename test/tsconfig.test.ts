import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { loadTsConfigResolver, stripJsonComments } from '../src/tsconfig.js';
import { makeProject } from './helpers.js';

test('stripJsonComments removes inline, line and block comments and trailing commas', () => {
  const input = '{ // c1\n  "a": 1, /* c2 */\n  "b": [1, 2,],\n  // c3\n}';
  assert.deepEqual(JSON.parse(stripJsonComments(input)), { a: 1, b: [1, 2] });
});

test('stripJsonComments keeps // and /* inside strings', () => {
  const input = '{ "url": "https://x.dev/a", "glob": "src/**/*.ts", "q": "say \\"//hi\\"" }';
  assert.deepEqual(JSON.parse(stripJsonComments(input)), {
    url: 'https://x.dev/a',
    glob: 'src/**/*.ts',
    q: 'say "//hi"',
  });
});

test('resolver maps @/* through baseUrl', () => {
  const dir = makeProject({
    'tsconfig.json': '{ // x\n "compilerOptions": { "baseUrl": "./", "paths": { "@/*": ["src/*"] } } }',
  });
  const r = loadTsConfigResolver(dir);
  assert.equal(r.resolve('@/features/auth'), 'src/features/auth');
  assert.equal(r.resolve('react'), null);
});

test('resolver handles "./"-prefixed targets without baseUrl', () => {
  const dir = makeProject({
    'tsconfig.json': '{ "compilerOptions": { "paths": { "@shared/*": ["./src/shared/*"] } } }',
  });
  assert.equal(loadTsConfigResolver(dir).resolve('@shared/types'), 'src/shared/types');
});

test('follows "extends" to a base config and resolves paths relative to it', () => {
  // Typical monorepo: aliases live in the root tsconfig.base.json, the app extends it.
  const root = makeProject({
    'tsconfig.base.json': '{ "compilerOptions": { "baseUrl": ".", "paths": { "@ui/*": ["packages/ui/src/*"] } } }',
    'apps/web/tsconfig.json': '{ "extends": "../../tsconfig.base.json", "compilerOptions": { "strict": true } }',
  });
  const r = loadTsConfigResolver(path.join(root, 'apps/web'));
  assert.deepEqual(r.warnings, []);
  assert.equal(r.resolve('@ui/button'), '../../packages/ui/src/button');
});

test('paths without baseUrl are relative to the config that defines them', () => {
  const root = makeProject({
    'configs/base.json': '{ "compilerOptions": { "paths": { "@/*": ["../src/*"] } } }',
    'tsconfig.json': '{ "extends": "./configs/base" }',
  });
  assert.equal(loadTsConfigResolver(root).resolve('@/x'), 'src/x');
});

test('child paths replace the parent paths, and later extends entries win', () => {
  const root = makeProject({
    'a.json': '{ "compilerOptions": { "paths": { "@a/*": ["a/*"] } } }',
    'b.json': '{ "compilerOptions": { "paths": { "@b/*": ["b/*"] } } }',
    'tsconfig.json': '{ "extends": ["./a.json", "./b.json"] }',
  });
  const r = loadTsConfigResolver(root);
  assert.equal(r.resolve('@b/x'), 'b/x');
  assert.equal(r.resolve('@a/x'), null);
});

test('extends an npm package from node_modules', () => {
  const root = makeProject({
    'node_modules/@acme/tsconfig/base.json': '{ "compilerOptions": { "baseUrl": ".", "paths": { "@acme/*": ["lib/*"] } } }',
    'tsconfig.json': '{ "extends": "@acme/tsconfig/base.json", "compilerOptions": { "baseUrl": "." } }',
  });
  // Child baseUrl overrides the parent's, and paths are relative to the effective baseUrl.
  assert.equal(loadTsConfigResolver(root).resolve('@acme/x'), 'lib/x');
});

test('the longest matching prefix wins regardless of order', () => {
  const root = makeProject({
    'tsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["src/*"], "@/components/*": ["ui/components/*"] } } }',
  });
  const r = loadTsConfigResolver(root);
  assert.equal(r.resolve('@/components/Button'), 'ui/components/Button');
  assert.equal(r.resolve('@/lib/x'), 'src/lib/x');
});

test('an exact alias matches only that specifier', () => {
  const root = makeProject({ 'tsconfig.json': '{ "compilerOptions": { "paths": { "@config": ["src/config.ts"] } } }' });
  const r = loadTsConfigResolver(root);
  assert.equal(r.resolve('@config'), 'src/config.ts');
  assert.equal(r.resolve('@config-extra'), null);
});

test('skips a solution-style tsconfig.json and reads tsconfig.app.json (Vite)', () => {
  const root = makeProject({
    'tsconfig.json': '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }] }',
    'tsconfig.app.json': '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
  });
  assert.equal(loadTsConfigResolver(root).resolve('@/a'), 'src/a');
});

test('reports a missing extends target, a circular extends and an unparseable file', () => {
  const missing = makeProject({ 'tsconfig.json': '{ "extends": "./nope.json" }' });
  assert.match(loadTsConfigResolver(missing).warnings.join(), /Cannot find "\.\/nope\.json"/);

  const circular = makeProject({
    'tsconfig.json': '{ "extends": "./a.json" }',
    'a.json': '{ "extends": "./tsconfig.json" }',
  });
  assert.match(loadTsConfigResolver(circular).warnings.join(), /Circular/);

  const broken = makeProject({ 'tsconfig.json': '{ "compilerOptions": ' });
  assert.match(loadTsConfigResolver(broken).warnings.join(), /Could not parse/);
});
