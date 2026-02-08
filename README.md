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

## Release Notes

### 0.0.1

Initial release:
- Language Model Tool registration for Copilot Chat
- True line-by-line partial commit support
- Multi-file and multi-range support
- Confirmation dialog before committing

## License

MIT
