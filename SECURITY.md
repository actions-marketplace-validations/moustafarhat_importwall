# Security Policy

## Supported versions

Only the [latest release](https://github.com/moustafarhat/importwall/releases/latest) receives fixes.

## Reporting a vulnerability

Please **don't** open a public issue. Report it privately through [GitHub security advisories](https://github.com/moustafarhat/importwall/security/advisories/new).

Include what you found, how to reproduce it, and its impact. You'll get a reply within a few days, and credit in the release notes if you'd like.

## Scope notes

What importwall touches, and where scrutiny is most useful:

- **Reads** the source files of the project it checks, `importwall.json`, `importwall-baseline.json` and tsconfig files (including ones reached through `extends` in `node_modules`). It parses code; it never runs it.
- **Writes** only when asked: `importwall-baseline.json` (`--update-baseline`), the file given to `--out`, and on `init`: `importwall.json`, MCP config files (`.mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`) and `CLAUDE.md` / `AGENTS.md`. `init` never overwrites an existing config and leaves invalid JSON files untouched.
- **Makes no network requests.** The CLI and the MCP server work offline.
- **MCP server:** runs over stdio for the local agent that started it. Tool arguments (`sourceFile`, `importSpecifier`) are matched against rules as strings and never used to open files, so a crafted argument should not be able to read or write anything. Reports that show otherwise are especially welcome.
- **GitHub Action:** uses the workflow token only to post and update one pull request comment and to upload SARIF. On pull requests from forks, GitHub gives that token read-only access, so the comment step may not run there.
