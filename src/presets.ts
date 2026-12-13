import type { ImportwallConfig, PresetName } from './types.js';

/**
 * Next.js routing folders at the project root. With FSD on Next.js they sit above every layer in src/:
 * they import from src/, and nothing in src/ imports from them.
 */
const NEXT_ROUTING = ['app/**', 'pages/**'];

export const PRESETS: Record<PresetName, ImportwallConfig> = {
  fsd: {
    rules: [
      {
        name: 'FSD: shared cannot import from upper layers',
        from: 'src/shared/**',
        deny: ['src/entities/**', 'src/features/**', 'src/widgets/**', 'src/pages/**', 'src/app/**', ...NEXT_ROUTING],
        fixHint: 'Keep src/shared purely reusable and independent of business layers.',
      },
      {
        name: 'FSD: entities cannot import from features, widgets, pages, or app',
        from: 'src/entities/**',
        deny: ['src/features/**', 'src/widgets/**', 'src/pages/**', 'src/app/**', ...NEXT_ROUTING],
        fixHint: 'Move shared domain logic down to entities or compose them in widgets/pages.',
      },
      {
        name: 'FSD: features cannot import from widgets, pages, or app',
        from: 'src/features/**',
        deny: ['src/widgets/**', 'src/pages/**', 'src/app/**', ...NEXT_ROUTING],
        fixHint: 'Features should only depend on entities and shared.',
      },
      {
        name: 'FSD: widgets cannot import from pages or app',
        from: 'src/widgets/**',
        deny: ['src/pages/**', 'src/app/**', ...NEXT_ROUTING],
      },
      {
        name: 'FSD: app layer cannot import Next.js routing folders',
        from: 'src/app/**',
        deny: NEXT_ROUTING,
        fixHint: 'Next.js app/ and pages/ at the project root should only re-export from src/, never the reverse.',
      },
      {
        name: 'FSD: pages cannot import from app',
        from: 'src/pages/**',
        deny: ['src/app/**', ...NEXT_ROUTING],
      },
    ],
    // FSD forbids imports between slices of the same layer (use @x for entities).
    isolateFeatures: [
      { enabled: true, pattern: 'src/features/*', publicEntry: 'index', crossImports: 'forbid' },
      { enabled: true, pattern: 'src/entities/*', publicEntry: 'index', crossImports: 'forbid' },
      { enabled: true, pattern: 'src/widgets/*', publicEntry: 'index', crossImports: 'forbid' },
      { enabled: true, pattern: 'src/pages/*', publicEntry: 'index', crossImports: 'forbid' },
    ],
    // The routing folders are the top of the stack: they may import anything, by design.
    unrestricted: NEXT_ROUTING,
  },

  'nextjs-app': {
    rules: [
      {
        name: 'Next.js: UI components cannot import API routes, server, or DB modules directly',
        from: 'src/components/**',
        deny: ['src/app/api/**', 'src/server/**', 'src/db/**', 'app/api/**', 'server/**', 'db/**'],
        fixHint: 'Pass server data as props from Server Components or call a Server Action / API hook.',
      },
      {
        name: 'Next.js: shared/lib utilities cannot import app routes or components',
        from: 'src/lib/**',
        deny: ['src/app/**', 'src/components/**'],
      },
      {
        name: 'Next.js: avoid legacy heavy date/utility packages',
        from: '**',
        deny: ['moment', 'lodash'],
        fixHint: 'Prefer date-fns/dayjs or native Intl APIs.',
      },
    ],
    isolateFeatures: {
      enabled: true,
      pattern: 'src/features/*',
      publicEntry: 'index',
    },
  },

  clean: {
    rules: [
      {
        name: 'Clean: UI components cannot import API or services directly',
        from: 'src/components/**',
        deny: ['src/api/**', 'src/services/**', 'src/infrastructure/**'],
        fixHint: 'Use a custom hook or state layer instead of calling API/services directly from UI.',
      },
      {
        name: 'Clean: domain layer must stay independent from UI and API layers',
        from: 'src/domain/**',
        deny: ['src/components/**', 'src/pages/**', 'src/api/**', 'src/infrastructure/**'],
        fixHint: 'Invert dependencies using interfaces in src/domain.',
      },
    ],
    isolateFeatures: {
      enabled: true,
      pattern: 'src/features/*',
      publicEntry: 'index',
    },
  },

  monorepo: {
    rules: [
      {
        name: 'Monorepo: UI package cannot import backend/server packages',
        from: 'packages/ui/**',
        deny: ['packages/backend/**', 'packages/server/**', 'packages/api/**', 'apps/**'],
        fixHint: 'Keep packages/ui strictly presentational and decoupled from apps or backend packages.',
      },
      {
        name: 'Monorepo: shared packages cannot import from apps/*',
        from: 'packages/**',
        deny: ['apps/**'],
        fixHint: 'Move reusable code into a shared package under packages/.',
      },
    ],
    isolateFeatures: {
      enabled: true,
      pattern: 'apps/*',
      publicEntry: 'index',
    },
  },
};

export const PRESET_NAMES = Object.keys(PRESETS) as PresetName[];

export function isValidPreset(name: string): name is PresetName {
  return Object.prototype.hasOwnProperty.call(PRESETS, name);
}
