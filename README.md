# Git Commit Lines AI

A VS Code extension that provides a **Copilot Chat AI tool** for committing specific line ranges from files. Instead of committing entire files, you can selectively commit only certain lines or sections of code.

![VS Code Version](https://img.shields.io/badge/VS%20Code-1.108%2B-blue)
![License](https://img.shields.io/badge/license-MIT-green)

## Features

- ✅ **Partial Commits**: Commit only specific line ranges from files, not entire files
- ✅ **True Line-by-Line**: Unlike hunk-based tools, this commits exactly the lines you specify
- ✅ **Copilot Integration**: Works as a native Copilot Chat tool - just ask Copilot to commit specific lines
- ✅ **Multi-file Support**: Commit ranges from multiple files in a single commit
- ✅ **Safe Operation**: Uses git stash to safely handle uncommitted changes

## Usage

In Copilot Chat, you can use the `#commitLines` tool reference or just describe what you want:

```
Commit lines 10-25 from src/index.js with message "Add new feature"
```

```
Commit the function on lines 45-60 in utils.ts
```

```
#commitLines commit lines 100-150 from app.js and lines 20-30 from config.js
```

### Input Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `commitMessage` | string | Yes | The commit message |
| `ranges` | array | Yes | Array of file ranges to commit |
| `ranges[].file` | string | Yes | Path to the file |
| `ranges[].startLine` | number | Yes | Starting line number (1-based) |
| `ranges[].endLine` | number | Yes | Ending line number (1-based, inclusive) |
| `repoPath` | string | No | Git repository path (defaults to workspace) |

## Requirements

- VS Code 1.108.0 or later
- Git installed and available in PATH
- GitHub Copilot extension

## How It Works

1. Copilot parses your request and identifies the files and line ranges
2. The extension creates a partial git patch containing only your specified lines
3. You see a confirmation dialog showing what will be committed
4. On confirmation, the changes are committed while preserving other uncommitted work

## Recommended Companion: Pre-Commit Blast-Radius Check (Memoreal MCP)

Before committing partial line ranges with `#commitLines`, verify that your staged changes do not introduce hidden regressions or break upstream callers. Pair this extension with [Memoreal](https://memoreal.kolivri.com/?market=dev&utm_source=vscode-commit-lines) — the cross-session semantic memory and codebase intelligence MCP server (with 1,000 free API calls):

```bash
npx -y @kolivri/memoreal-mcp setup
```

In VS Code Copilot Chat or Claude Code, use Memoreal's `diff_risk` and `explain_diff` tools alongside `#commitLines`:

1. **`diff_risk`**: Evaluates your unstaged or staged diff against the codebase AST to calculate caller blast radius, detect missing updates in downstream modules, and score risk before committing.
2. **`explain_diff`**: Summarizes exact structural changes and affected functions across files to draft accurate, high-context commit messages.
3. **`#commitLines`**: Executes the clean, surgical commit for only the validated lines.

Learn more and explore the developer playground at [memoreal.kolivri.com](https://memoreal.kolivri.com/?market=dev&utm_source=vscode-commit-lines).

## Release Notes

### 0.0.2

- Aligned repository metadata with `stasars/vscode-git-commit-lines-ai-extension`
- Added Memoreal MCP `diff_risk` and `explain_diff` pre-commit companion workflow documentation
- Added packaging and documentation verification test suite (`npm run test:packaging`)

### 0.0.1

Initial release:
- Language Model Tool registration for Copilot Chat
- True line-by-line partial commit support
- Multi-file and multi-range support
- Confirmation dialog before committing

## License

MIT
