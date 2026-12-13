import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { extractImports } from '../src/parser.js';
import { makeProject } from './helpers.js';

function importsOf(code: string, file = 'a.ts') {
  const dir = makeProject({ [file]: code });
  return extractImports(path.join(dir, file));
}

test('finds static, type-only and re-export specifiers with line numbers', () => {
  const found = importsOf(
    "import a from 'a';\nimport type { B } from 'b';\nexport { c } from 'c';\nexport * from 'd';\n"
  );
  assert.deepEqual(found, [
    { specifier: 'a', line: 1 },
    { specifier: 'b', line: 2 },
    { specifier: 'c', line: 3 },
    { specifier: 'd', line: 4 },
  ]);
});

test('finds dynamic import() and require() with string literals', () => {
  const found = importsOf("const x = () => import('lazy');\nconst y = require('cjs');\n");
  assert.deepEqual(found.map((i) => i.specifier), ['lazy', 'cjs']);
  assert.deepEqual(found.map((i) => i.line), [1, 2]);
});

test('ignores non-literal require/import and other calls', () => {
  const found = importsOf("const n = 'x';\nrequire(n);\nimport(n);\nfoo('bar');\nrequire('a', 'b');\n");
  assert.deepEqual(found, []);
});

test('parses TSX', () => {
  const found = importsOf("import React from 'react';\nexport const C = () => <div />;\n", 'c.tsx');
  assert.deepEqual(found.map((i) => i.specifier), ['react']);
});

test('reads <script> blocks in .vue files with correct line numbers', () => {
  const vue = [
    '<template>',
    '  <div />',
    '</template>',
    '<script setup lang="ts">',
    "import { useUser } from '@/entities/user';",
    'const x = 1;',
    '</script>',
    '<script>',
    "export { default } from './Other.vue';",
    '</script>',
    '',
  ].join('\n');
  assert.deepEqual(importsOf(vue, 'C.vue'), [
    { specifier: '@/entities/user', line: 5 },
    { specifier: './Other.vue', line: 9 },
  ]);
});

test('reads <script> blocks in .svelte files and ignores markup', () => {
  const svelte = [
    '<script context="module">',
    "  import { api } from '../api';",
    '</script>',
    '<script lang="ts">',
    "  import Button from './Button.svelte';",
    '</script>',
    '<p>import fake from "not-an-import"</p>',
    '',
  ].join('\n');
  assert.deepEqual(importsOf(svelte, 'App.svelte'), [
    { specifier: '../api', line: 2 },
    { specifier: './Button.svelte', line: 5 },
  ]);
});

test('accepts whitespace and attributes in a closing </script > tag', () => {
  const vue = [
    '<script>',
    "import a from './a';",
    '</script >',
    '<template><p>{{ x }}</p></template>',
    '<script setup lang="ts">',
    "import b from './b';",
    '</script\n  data-x>',
    '',
  ].join('\n');
  assert.deepEqual(importsOf(vue, 'C.vue'), [
    { specifier: './a', line: 2 },
    { specifier: './b', line: 6 },
  ]);
});
