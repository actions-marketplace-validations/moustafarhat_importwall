import fg from 'fast-glob';

export const SOURCE_EXTENSIONS = ['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs', 'vue', 'svelte'];

const IGNORE = [
  '**/node_modules/**',
  '**/dist/**',
  '**/build/**',
  '**/.next/**',
  '**/.nuxt/**',
  '**/.svelte-kit/**',
  '**/coverage/**',
  '**/*.d.ts',
  '**/*.d.mts',
  '**/*.d.cts',
];

/** Lists project source files relative to `dir`, with forward slashes. */
export async function listSourceFiles(dir: string): Promise<string[]> {
  const files = await fg([`**/*.{${SOURCE_EXTENSIONS.join(',')}}`], { cwd: dir, ignore: IGNORE });
  return files.map((f) => f.replace(/\\/g, '/')).sort();
}
