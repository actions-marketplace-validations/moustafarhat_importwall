import { test } from 'node:test';
import assert from 'node:assert/strict';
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
