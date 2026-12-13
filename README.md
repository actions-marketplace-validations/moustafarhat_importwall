# 🛡️ arch-guard

Zero-config Frontend Architecture Guard CLI with **Built-in Presets (`fsd`, `nextjs-app`, `clean`, `monorepo`)**, **Baseline/Ratchet Mode**, **MCP Server for AI Coding Agents**, **Fix Hints**, **`tsconfig.json` `@/*` Path Alias support**, **Mermaid PR Graphs**, and **SARIF**.

## Quick Start

```bash
npm install
npm run build

# Generate starter config (fsd | nextjs-app | clean | monorepo)
node dist/index.js init --preset fsd

# Run architecture check
node dist/index.js

# Legacy projects: snapshot existing violations into arch-baseline.json
node dist/index.js --update-baseline

# Start as an MCP Server (stdio) for Claude Code / Cursor / VS Code Copilot
node dist/index.js mcp

# Export SARIF for GitHub Code Scanning / inline PR annotations
node dist/index.js --format sarif --out arch-results.sarif

# Use a config file stored somewhere else
node dist/index.js ./apps/web --config ./configs/arch-guard.web.json

# All commands and options
node dist/index.js --help
```

## What it checks

- **Files:** `.ts .tsx .mts .cts .js .jsx .mjs .cjs`, plus the `<script>` blocks of `.vue` and `.svelte` files.
- **Imports:** `import` / `import type`, `export … from`, dynamic `import('…')` and `require('…')` with a string literal.
- **Paths:** relative imports and `tsconfig.json` / `jsconfig.json` `paths` aliases (comments and trailing commas in tsconfig are fine).

## Imports between slices (`fsd` preset)

Like Feature-Sliced Design itself, the `fsd` preset forbids imports between slices of the same layer
(`features/cart` → `features/auth`), even through the slice's `index`. The one exception is FSD's
cross-import API: `entities/user/@x/order` may be imported by `entities/order` only.

On Next.js, the routing folders `app/` and `pages/` at the project root are treated as the top of the
stack: they may import from `src/`, and no layer in `src/` may import from them.

To adopt this gradually, allow imports through each slice's public entry instead:

```json
{ "preset": "fsd", "crossImports": "public-api" }
```

Or keep the strict rule and record today's violations with `--update-baseline`.

## Files no rule checks

A pass only covers files that some rule applies to. arch-guard says how many files are left out, so a
folder outside your layers (for example `src/components` next to FSD layers) is not mistaken for clean:

```
ℹ️  142 of 634 files are not checked by any rule: src/components (110), locales (10), scripts (8), . (6), +4 more
   167 files are unrestricted by config: app/**, pages/**
```

Some files have no restrictions on purpose. List them under `unrestricted` and they move from the warning to
the second line, so the decision is written down and reviewed like any other config change:

```json
{ "preset": "fsd", "unrestricted": ["scripts/**", "emails/**"] }
```

The `fsd` preset already marks the Next.js routing folders `app/**` and `pages/**` as unrestricted.
`unrestricted` only affects this report: a rule whose `from` matches such a file still applies.

The MCP `scan_architecture` result carries the same numbers in `notCheckedByAnyRule` and `unrestrictedByConfig`.

## Exit codes

| Code | Meaning |
| :--- | :--- |
| `0` | No new violations (violations recorded in `arch-baseline.json` are ignored) |
| `1` | New violations found |
| `2` | Setup error: config file missing, invalid JSON, unknown preset, or parser engine failed to load |

## Set up AI coding agents in one command

```bash
npx arch-guard init --preset fsd --agent
```

This writes, without touching anything you already have:

- `arch-guard.json`, only if there is none (init never overwrites it)
- the arch-guard MCP server in `.mcp.json` (Claude Code), and in `.cursor/mcp.json` / `.vscode/mcp.json` if those folders exist. Other servers are kept; an existing `arch-guard` entry is left as is.
- a short instruction block in `CLAUDE.md` and `AGENTS.md` asking the agent to call `check_import` before adding an import. If neither file exists, it creates `AGENTS.md` and a `CLAUDE.md` that imports it. Running it again refreshes the block instead of adding a second one.

Restart your agent afterwards. Claude Code asks you to approve project MCP servers from `.mcp.json` the first time.

In our test, Claude Code given a task whose obvious solution broke an FSD layer rule called `check_import` first, got `FORBIDDEN`, left the file unchanged and proposed allowed alternatives.

## MCP Server Integration (AI Agents)

Add `arch-guard` to your MCP config so AI agents verify imports **before** writing code:

```json
{
  "mcpServers": {
    "arch-guard": {
      "command": "npx",
      "args": ["arch-guard", "mcp"]
    }
  }
}
```

Exposed MCP tools:
- `check_import(sourceFile, importSpecifier)`: Instant pre-flight check for a single import.
- `scan_architecture()`: Runs a full architecture audit and returns new violations + fix hints (violations in `arch-baseline.json` are left out and counted in `baselineSuppressed`).

The config is read on every tool call, so edits to `arch-guard.json` apply without restarting the server. Pass `--config <file>` after `mcp` to use a different file.

## Parser engine

arch-guard parses code with [oxc-parser](https://oxc.rs). It uses oxc's native binary and falls back to its WebAssembly build (`@oxc-parser/binding-wasm32-wasi`, an optional dependency) when the OS blocks unsigned native binaries, such as Windows Smart App Control. If neither loads, arch-guard exits with code `2` and says why; reinstall without `--omit=optional`.

## Development

```bash
npm run typecheck   # src and tests
npm test            # node:test suite, runs the CLI and MCP server against fixture projects
npm run build
```

## License

MIT
