# Contributing to importwall

Thanks for your interest! Bug reports, ideas and pull requests are all welcome. The easiest way to help is to add a preset for an architecture you use (Angular, Remix, NestJS, …): one object in one file, and the tests check it for you.

## Reporting bugs and ideas

Use the [issue forms](https://github.com/moustafarhat/importwall/issues/new/choose). The most useful bug reports include the command you ran, your `importwall.json`, and the smallest import that is reported wrongly or missed (for example, `src/shared/a.ts` imports `@/features/b`). Report security problems through [private reporting](SECURITY.md), not public issues.

## Getting set up

You need [Node.js](https://nodejs.org/) 22.13 or newer.

```bash
git clone https://github.com/moustafarhat/importwall.git
cd importwall
npm ci
npm test                     # node:test suite
npx tsx src/index.ts --help  # run the CLI from source
```

To try your change on a real project: `npx tsx src/index.ts /path/to/project --preset fsd`.

## Where things live

| Path | What's in it |
| :--- | :--- |
| `src/index.ts` | The CLI: arguments, terminal output, exit codes. The only file that prints in colour. |
| `src/mcp.ts` | The MCP server (JSON-RPC over stdio). Must never print anything but JSON to stdout. |
| `src/checker.ts` | The engine: matches imports against rules, feature isolation, coverage report. |
| `src/parser.ts` | Finds imports in a file with oxc-parser, including Vue and Svelte `<script>` blocks. |
| `src/tsconfig.ts` | Reads `paths` aliases, following `extends`. |
| `src/presets.ts` | The built-in presets. |
| `src/config.ts` | Loads and validates `importwall.json`. |
| `src/agent-setup.ts` | `init --agent`: MCP configs and agent instructions. |
| `src/reporters/` | SARIF, Mermaid and PR comment output. They import only `src/types.ts`. |
| `action.yml` | The GitHub Action. |
| `test/` | Tests. `cli.test.ts` runs the real CLI and MCP server against fixture projects built in a temp folder. |

The engine (`checker`, `parser`, `tsconfig`, `config`, `presets`) does not depend on the CLI, the MCP server or the reporters, so both entry points share it. importwall checks this on itself: see `importwall.json`.

## Adding a preset

1. Add the name to `PresetName` in `src/types.ts`.
2. Add an entry to `PRESETS` in `src/presets.ts`. The `clean` preset is a short example to copy. Each rule has a `name`, a `from` glob, a `deny` list (globs or package names) and, ideally, a `fixHint` that tells people what to do instead.
3. Add a row for it to the **Presets** table in `README.md`.
4. Add a test in `test/checker.test.ts` with one import your preset should forbid and one it should allow (see the `fsd preset …` tests).

`test/presets.test.ts` already checks every preset automatically: unique rule names, valid globs, non-empty `deny` lists, that it loads from `--preset` and `importwall.json`, and that the README documents it.

## Pull requests

1. Fork the repo, then create a branch from `main`.
2. Keep each PR focused on one change.
3. Make sure `npm run typecheck` and `npm test` pass. CI runs them on Linux, Windows and macOS.
4. If you change what users see (output, options, presets), update `README.md` and add a line under `## [Unreleased]` in `CHANGELOG.md`.

Maintainers handle releases, so you don't need to change the version number.

## Good first contributions

Look for issues labelled [`good first issue`](https://github.com/moustafarhat/importwall/labels/good%20first%20issue), or pick an item from the [Roadmap](README.md#roadmap).

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE) and that you'll follow the [Code of Conduct](CODE_OF_CONDUCT.md).
