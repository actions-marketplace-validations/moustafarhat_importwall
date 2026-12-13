# Changelog

All notable changes to importwall are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed

- MCP `check_import` called without `sourceFile` or `importSpecifier` (or with empty or non-string values) answered ALLOWED for an empty import. It now returns a tool error that names the expected arguments.

## [1.0.1] - 2026-12-13

First release on npm: `npx importwall` now works.

### Fixed

- In `.vue` and `.svelte` files, a closing tag with whitespace before `>` (`</script >`) made importwall miss every import in the file.

## [1.0.0] - 2026-12-13

First public release.

### Added

- **Presets** for Feature-Sliced Design (`fsd`), Next.js (`nextjs-app`), clean architecture (`clean`) and monorepos (`monorepo`), which you can extend with your own rules.
- **FSD as specified:** no imports between slices of the same layer, with FSD's `@x` cross-import API allowed. `"crossImports": "public-api"` allows imports through a slice's `index` instead, for gradual adoption. The Next.js `app/` and `pages/` folders at the root sit above all layers.
- **MCP server** (`importwall mcp`) with `check_import` and `scan_architecture`, so AI coding agents can check an import before writing it.
- **`init --agent`** sets up the MCP server for Claude Code, Cursor and VS Code and adds instructions to `CLAUDE.md` / `AGENTS.md`, without overwriting anything.
- **GitHub Action** (`uses: moustafarhat/importwall@v1`) that fails the check on new violations and keeps one PR comment with a Mermaid graph up to date.
- **Baseline** (`--update-baseline`): record existing violations so only new ones fail.
- **Coverage report:** says how many files no rule checks, and lists files marked `unrestricted` on purpose separately.
- **Path aliases** from `tsconfig.json` / `jsconfig.json`, following `extends` (files and npm packages).
- Imports found in `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`, and in `<script>` blocks of `.vue` and `.svelte` files, including `import()` and `require()`.
- Output as terminal report, SARIF, Mermaid graph or Markdown PR comment.
- Clear exit codes: `0` clean, `1` new violations, `2` setup error (with a message, never a stack trace).

## [0.5.0] - 2026-12-13

Internal prototype under the name arch-guard, not published.

[Unreleased]: https://github.com/moustafarhat/importwall/compare/v1.0.1...HEAD
[1.0.1]: https://github.com/moustafarhat/importwall/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/moustafarhat/importwall/releases/tag/v1.0.0
