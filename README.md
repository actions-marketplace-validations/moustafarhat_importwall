<div align="center">

# 🛡️ importwall

**Import boundaries for JS/TS projects, checked in CI, in pull requests, and by your AI coding agent before it writes the import.**

[![CI](https://github.com/moustafarhat/importwall/actions/workflows/ci.yml/badge.svg)](https://github.com/moustafarhat/importwall/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/moustafarhat/importwall?sort=semver)](https://github.com/moustafarhat/importwall/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js 22.13+](https://img.shields.io/badge/node-%E2%89%A522.13-339933)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6)](https://www.typescriptlang.org/)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

`npx importwall --preset fsd`

Free · Open source · Runs locally, no network requests

<img src="docs/demo.svg" width="860" alt="An AI agent calls check_import: an import from features/auth into features/cart is FORBIDDEN with a hint, the alternative import from entities/user is ALLOWED. Then npx importwall --preset fsd reports three FSD violations.">

</div>

Your architecture lives in a diagram and a `CLAUDE.md` that says "we use Feature-Sliced Design". Nothing enforces it. Six months later `shared/` imports from `features/`, two features reach into each other's internals, and AI agents keep adding more, because those imports compile.

importwall turns those rules into a check:

```bash
npx importwall --preset fsd
```

```
❌ Found 3 architecture violation(s) in 0.03s:

  RULE: Cross-import: "cart" cannot import from "auth" (same layer: features)
  src/features/cart/index.ts:1 ──❌──> src/features/auth/model/store
  💡 HINT: Move the shared part down a layer (entities/shared), compose both slices in a higher layer, or expose it via "src/features/auth/@x/cart". To allow imports through the public API instead, set "crossImports": "public-api".

  RULE: FSD: features cannot import from widgets, pages, or app
  src/features/cart/index.ts:2 ──❌──> src/widgets/header
  💡 HINT: Features should only depend on entities and shared.

  RULE: FSD: shared cannot import from upper layers
  src/shared/ui/button.ts:1 ──❌──> src/features/auth
  💡 HINT: Keep src/shared purely reusable and independent of business layers.
```

- **Presets, no config to write:** `fsd`, `nextjs-app`, `clean`, `monorepo`.
- **For AI agents:** an MCP server whose `check_import` tool answers *before* the agent writes the import. One command sets it up.
- **For existing codebases:** a baseline records today's violations, so only new ones fail the build.
- **Honest results:** it tells you which files no rule covers, instead of calling them clean.
- **In CI:** a GitHub Action that comments on the pull request with a graph of new violations.

## Contents

- [Quick start](#quick-start)
- [AI coding agents](#ai-coding-agents)
- [GitHub Action](#github-action)
- [Presets](#presets)
- [Configuration](#configuration)
- [Existing codebases: baseline](#existing-codebases-baseline)
- [Files no rule checks](#files-no-rule-checks)
- [What it checks](#what-it-checks)
- [How it compares](#how-it-compares)
- [CLI reference](#cli-reference)
- [Roadmap](#roadmap)
- [Contributing](#contributing)

## Quick start

```bash
# Create importwall.json from a preset (never overwrites an existing one)
npx importwall init --preset fsd

# Check the project in the current directory
npx importwall

# Already have violations? Record them, then only new ones fail
npx importwall --update-baseline
```

Requires Node.js 22.13 or newer.

## AI coding agents

Agents write imports that compile and break your layers. importwall gives them a way to ask first.

```bash
npx importwall init --preset fsd --agent
```

This adds, without touching anything you already have:

- the importwall MCP server to `.mcp.json` (Claude Code), and to `.cursor/mcp.json` and `.vscode/mcp.json` if those folders exist. Other servers stay; an existing `importwall` entry is left as is.
- a short instruction block to `CLAUDE.md` and `AGENTS.md`: call `check_import` before adding an import, and follow its answer. If neither file exists, it creates `AGENTS.md` and a `CLAUDE.md` that imports it. Running it again refreshes the block instead of adding a second one.

Restart your agent afterwards.

**What happens then.** We gave Claude Code a task whose obvious solution breaks an FSD rule: *"in `features/cart`, use the title from the header widget."* It called `check_import`, got this answer, left the file unchanged and proposed three ways that follow the rules:

```
FORBIDDEN: FSD: features cannot import from widgets, pages, or app
(Hint: Features should only depend on entities and shared.)
```

### MCP tools

| Tool | What it does |
| :--- | :--- |
| `check_import(sourceFile, importSpecifier)` | Checks one import before it is written. Answers `ALLOWED` or `FORBIDDEN` with the rule and a fix hint. |
| `scan_architecture()` | Checks the whole project. Returns new violations (baseline ones are left out), tsconfig warnings and the files no rule covers. |

The config is read on every call, so edits to `importwall.json` apply without restarting the server.

<details>
<summary>Manual MCP setup</summary>

```json
{
  "mcpServers": {
    "importwall": { "command": "npx", "args": ["-y", "importwall", "mcp"] }
  }
}
```

VS Code uses `"servers"` instead of `"mcpServers"` and needs `"type": "stdio"`. Pass a directory or `--config <file>` after `mcp` to point it elsewhere.

</details>

## GitHub Action

```yaml
# .github/workflows/architecture.yml
name: Architecture
on: pull_request

permissions:
  contents: read
  pull-requests: write   # PR comment
  security-events: write # SARIF upload (optional)
  actions: read          # SARIF upload on private repositories

jobs:
  importwall:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: moustafarhat/importwall@v1
        with:
          preset: fsd
```

On a pull request with new violations, the action fails the check and posts one comment, which it updates on every push and switches to "✅ No new architecture violations" once they are fixed:

> ## 🛡️ importwall — Architecture Violations Detected
>
> ❌ Found **1 violation(s)** across **42 files**.
>
> ### Violation Graph
> ```mermaid
> graph LR
>   N1["src/shared/api/handlers.ts"] -. "❌ L8" .-> N2["src/entities/user/model/session"]
> ```
>
> ### Details
> | Source | Forbidden Target | Rule & Fix Hint |
> | :--- | :--- | :--- |
> | `src/shared/api/handlers.ts:8` | `src/entities/user/model/session` | FSD: shared cannot import from upper layers<br/>💡 *Keep src/shared purely reusable and independent of business layers.* |

| Input | Default | Description |
| :--- | :--- | :--- |
| `directory` | `.` | Project directory to check |
| `config` | `<directory>/importwall.json` | Config file path |
| `preset` | | `fsd`, `nextjs-app`, `clean` or `monorepo` |
| `comment` | `true` | Post and update the PR comment |
| `sarif` | `true` | Upload SARIF to Code Scanning for inline annotations. Needs GitHub Advanced Security on private repositories; skipped quietly without it. |
| `fail-on-violations` | `true` | Fail the job on new violations. Setup errors always fail it. |

Output: `exit-code` (`0` clean, `1` new violations, `2` setup error).

## Presets

| Preset | Rules |
| :--- | :--- |
| `fsd` | [Feature-Sliced Design](https://feature-sliced.design): `shared` → `entities` → `features` → `widgets` → `pages` → `app`, each layer importing only from the ones below it. No imports between slices of the same layer, except FSD's `@x` cross-import API. On Next.js, the root `app/` and `pages/` sit above all of them. |
| `nextjs-app` | `src/components` cannot import API routes, server or DB code. `src/lib` cannot import app routes or components. No `moment` or `lodash`. Features import each other only through their `index`. |
| `clean` | UI components cannot call API or services directly. `src/domain` stays independent of UI and infrastructure. Features import each other only through their `index`. |
| `monorepo` | `packages/ui` cannot import backend packages. Packages cannot import from `apps/*`. Apps import each other only through their `index`. |

Presets combine with your own rules: they add to the preset, not replace it.

## Configuration

`importwall.json` at the project root:

```json
{
  "preset": "fsd",
  "rules": [
    {
      "name": "UI kit stays free of business code",
      "from": "src/shared/ui/**",
      "deny": ["src/entities/**", "src/features/**", "axios"],
      "fixHint": "Pass data in as props."
    }
  ],
  "crossImports": "public-api",
  "unrestricted": ["scripts/**"]
}
```

| Field | Description |
| :--- | :--- |
| `preset` | A built-in preset to start from. |
| `rules[]` | `from`: glob of importing files. `deny`: globs of forbidden files, or package names (a package also matches its subpaths: `lodash` covers `lodash/fp`, not `lodash-es`). `fixHint`: shown with each violation. |
| `isolateFeatures` | `{ "enabled": true, "pattern": "src/features/*", "publicEntry": "index", "crossImports": "public-api" }`, or an array of them. Slices under `pattern` may only import each other as `crossImports` allows. |
| `crossImports` | `"forbid"` (no imports between slices, as in FSD) or `"public-api"` (only through the slice's `index`). Overrides every isolation, including the preset's. Use `"public-api"` to adopt the `fsd` preset gradually. |
| `unrestricted` | Globs for files with no restrictions on purpose. They are listed separately in the [coverage report](#files-no-rule-checks); rules that match them still apply. |

Path aliases come from `tsconfig.json`, `tsconfig.app.json` or `jsconfig.json`, including `extends` chains (files and npm packages), `baseUrl`, comments and trailing commas. Problems reading them are printed as warnings, not ignored.

## Existing codebases: baseline

```bash
npx importwall --update-baseline   # writes importwall-baseline.json
npx importwall                     # passes; fails only on violations not in the baseline
```

Commit `importwall-baseline.json`. As you fix old violations, run `--update-baseline` again so they cannot come back. The MCP server uses the same baseline, so agents are told about new violations only.

## Files no rule checks

A pass only says something about files a rule applies to. importwall reports the rest, so a folder outside your layers is not mistaken for clean:

```
ℹ️  142 of 634 files are not checked by any rule: src/components (110), locales (10), scripts (8), . (6), +4 more
   167 files are unrestricted by config: app/**, pages/**
```

Files with no restrictions on purpose go under `unrestricted`, which moves them to the second line: the decision is written down and reviewed like any other config change. The `fsd` preset already marks the Next.js routing folders `app/**` and `pages/**` this way. Rules that only ban packages (like `moment`) do not count as checking a file.

## What it checks

- **Files:** `.ts` `.tsx` `.mts` `.cts` `.js` `.jsx` `.mjs` `.cjs`, and the `<script>` blocks of `.vue` and `.svelte` files.
- **Imports:** `import`, `import type`, `export … from`, dynamic `import('…')` and `require('…')` with a string literal.
- **Skipped:** `node_modules`, build output (`dist`, `build`, `.next`, `.nuxt`, `.svelte-kit`, `coverage`) and `.d.ts` files.

## How it compares

| | importwall | [dependency-cruiser](https://github.com/sverweij/dependency-cruiser) | [eslint-plugin-boundaries](https://github.com/javierbrea/eslint-plugin-boundaries) | [Steiger](https://github.com/feature-sliced/steiger) |
| :--- | :--- | :--- | :--- | :--- |
| Ready-made FSD / Next.js rules | ✅ presets | write your own | write your own | ✅ FSD only |
| MCP server for AI agents | ✅ | — | — | — |
| Feedback in the editor | via the agent | — | ✅ as you type | — |
| PR comment with graph | ✅ Action | — | — | — |
| Other dependency checks (cycles, orphans, licenses) | — | ✅ | — | — |
| FSD rules beyond imports (naming, segments) | — | — | — | ✅ |

**Measured:** on an open-source Next.js + FSD app (634 files), with the same five layer rules, importwall and dependency-cruiser 18.9 found the same 16 layer violations. importwall took about 0.6 s, dependency-cruiser about 2.0 s (median of three runs, Windows, Node 24, including process start).

**Use something else when:** you want errors as you type (eslint-plugin-boundaries), the full set of FSD conventions (Steiger), or cycles, orphans and other graph checks (dependency-cruiser). importwall runs fine alongside any of them.

## CLI reference

```
importwall [dir] [options]          Check architecture (default: current directory)
importwall init [--preset <name>] [--agent]
importwall mcp [dir] [--config f]   Start the MCP server (stdio)

--config <file>        Use this config file instead of <dir>/importwall.json
--preset <name>        fsd | nextjs-app | clean | monorepo
--update-baseline      Record current violations in importwall-baseline.json
--format sarif         Output SARIF (use with --out)
--mermaid              Print a Mermaid graph of violations
--pr-comment           Print a Markdown PR comment
--out <file>           Write output to a file
-h, --help / -v, --version
```

| Exit code | Meaning |
| :--- | :--- |
| `0` | No new violations |
| `1` | New violations found |
| `2` | Setup error: directory or config missing, invalid config, no source files, or the parser could not load |

### Parser engine

importwall parses with [oxc-parser](https://oxc.rs). It uses oxc's native binary and falls back to its WebAssembly build (an optional dependency) when the OS blocks unsigned native binaries, as Windows Smart App Control can. If neither loads, importwall exits with code `2` and says why; reinstall without `--omit=optional`.

## Development

```bash
npm ci
npm run typecheck   # src and tests
npm test            # node:test; runs the CLI and the MCP server against fixture projects
npm run build
```

Project layout and how to add a preset: [CONTRIBUTING.md](CONTRIBUTING.md#where-things-live).

### Releases are automatic

Bump `version` in `package.json`, add the entry to `CHANGELOG.md`, and merge to `main`. The release workflow tests and packs it, publishes GitHub release `v<version>` with the package attached, and moves the `v1`-style major tag the Action is used by.

## Roadmap

- [x] Presets for Feature-Sliced Design, Next.js, clean architecture and monorepos
- [x] MCP server and `init --agent` for Claude Code, Cursor and VS Code
- [x] GitHub Action with a PR comment that stays up to date
- [x] Baseline for existing codebases
- [x] Report of files no rule checks
- [x] Vue and Svelte `<script>` blocks, tsconfig `extends`
- [ ] Monorepo workspace imports by package name (`@acme/ui` → `packages/ui`)
- [ ] Group repeated violations in the PR comment
- [ ] More presets: Angular, Remix, NestJS, hexagonal ([request one](https://github.com/moustafarhat/importwall/issues/new?template=preset_request.yml))
- [ ] Parse files in parallel for very large repositories
- [ ] As-you-type feedback in the editor through an ESLint rule

## Contributing

Bug reports, preset ideas and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md): adding a preset is one object in one file, and the tests check it for you. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md), and report security issues [privately](SECURITY.md).

If importwall is useful to you, a ⭐ helps others find it.

## Contributors

Thanks to everyone who has helped build importwall! ([How to contribute](CONTRIBUTING.md))

<a href="https://github.com/moustafarhat/importwall/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=moustafarhat/importwall" alt="Contributors">
</a>

## License

[MIT](LICENSE)
