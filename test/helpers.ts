import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** Creates a temp project from a { relativePath: contents } map and returns its root. */
export function makeProject(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'importwall-test-'));
  for (const [rel, contents] of Object.entries(files)) {
    const full = path.join(root, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, contents, 'utf-8');
  }
  return root;
}

/**
 * Violations in FSD_PROJECT under the fsd preset: 6 layer violations plus 2 cross-imports
 * from features/cart into features/auth (one internal, one through its index).
 */
export const FSD_VIOLATIONS = 8;

/** A Feature-Sliced Design project with known violations and several allowed imports. */
export const FSD_PROJECT: Record<string, string> = {
  'tsconfig.json': `{ // inline comment must not break parsing
  "compilerOptions": {
    "baseUrl": ".",
    "paths": { "@/*": ["src/*"] }, /* trailing comma below */
  },
}`,
  'importwall.json': '{ "preset": "fsd" }',
  'src/shared/ui/button.ts': "import { login } from '../../features/auth';\nexport const Button = () => login;\n",
  'src/entities/user/index.ts': "import { Header } from '@/widgets/header';\nexport const User = Header;\n",
  'src/features/auth/index.ts':
    "import { Button } from '@/shared/ui/button';\nexport { authStore } from './model/store';\nexport const login = Button;\n",
  'src/features/auth/model/store.ts': 'export const authStore = 1;\n',
  'src/features/cart/index.ts': [
    "import { authStore } from '@/features/auth/model/store';",
    "import { login } from '@/features/auth';",
    "import type { Page } from '@/pages/home';",
    "export * from '@/app/root';",
    "const lazy = () => import('@/widgets/header');",
    "const cjs = require('../../pages/home');",
    'export const cart = [authStore, login, lazy, cjs];',
    '',
  ].join('\n'),
  'src/widgets/header/index.ts': 'export const Header = 1;\n',
  'src/pages/home/index.ts': "import { Header } from '@/widgets/header';\nexport type Page = typeof Header;\n",
  'src/app/root.ts': 'export const root = 1;\n',
};
