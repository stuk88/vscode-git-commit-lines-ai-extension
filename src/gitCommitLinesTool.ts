import * as vscode from 'vscode';
import { exec } from 'child_process';
import { promisify } from 'util';
import * as path from 'path';
import * as fs from 'fs';

const execAsync = promisify(exec);

interface FileRange {
    file: string;
    startLine: number;
    endLine: number;
}

interface GitCommitLinesInput {
    commitMessage: string;
    ranges: FileRange[];
    repoPath?: string;
}

export class GitCommitLinesTool implements vscode.LanguageModelTool<GitCommitLinesInput> {
    
    async invoke(
        options: vscode.LanguageModelToolInvocationOptions<GitCommitLinesInput>,
        _token: vscode.CancellationToken
    ): Promise<vscode.LanguageModelToolResult> {
        const { commitMessage, ranges, repoPath } = options.input;
        
        // Determine repository path
        const workspaceFolders = vscode.workspace.workspaceFolders;
        const gitRepoPath = repoPath || workspaceFolders?.[0]?.uri.fsPath;
        
        if (!gitRepoPath) {
            return new vscode.LanguageModelToolResult([
                new vscode.LanguageModelTextPart('Error: No workspace folder or repository path specified.')
            ]);
        }

        try {
            // Verify it's a git repository
            await execAsync('git rev-parse --git-dir', { cwd: gitRepoPath });
        } catch {
            return new vscode.LanguageModelToolResult([
                new vscode.LanguageModelTextPart(`Error: ${gitRepoPath} is not a git repository.`)
            ]);
        }

        const results: string[] = [];
        let successCount = 0;

        try {
            // Check for existing staged changes
            const { stdout: stagedCheck } = await execAsync('git diff --cached --name-only', { cwd: gitRepoPath });
            if (stagedCheck.trim()) {
                return new vscode.LanguageModelToolResult([
                    new vscode.LanguageModelTextPart('Error: There are already staged changes. Please commit or unstage them first.')
                ]);
            }

            // Group ranges by file to handle multiple ranges for the same file
            const rangesByFile = new Map<string, FileRange[]>();
            for (const range of ranges) {
                const filePath = path.isAbsolute(range.file) 
                    ? range.file 
                    : path.join(gitRepoPath, range.file);
                const relativePath = path.relative(gitRepoPath, filePath);
                
                if (!rangesByFile.has(relativePath)) {
                    rangesByFile.set(relativePath, []);
                }
                rangesByFile.get(relativePath)!.push({ ...range, file: relativePath });
            }

            // Process each file with its ranges
            for (const [relativePath, fileRanges] of rangesByFile) {
                const filePath = path.join(gitRepoPath, relativePath);

                // Check if file exists
                if (!fs.existsSync(filePath)) {
                    results.push(`⚠️ File not found: ${relativePath}`);
                    continue;
                }

                // Get the diff for this file from working directory
                try {
                    const { stdout: diffOutput } = await execAsync(
                        `git diff -- "${relativePath}"`,
                        { cwd: gitRepoPath }
                    );

                    if (!diffOutput.trim()) {
                        results.push(`⚠️ No changes found for: ${relativePath}`);
                        continue;
                    }

                    // Create a combined partial patch for all ranges in this file
                    const partialPatch = this.createPartialPatchMultiRange(diffOutput, fileRanges);
                    
                    if (!partialPatch) {
                        const rangeStr = fileRanges.map(r => `${r.startLine}-${r.endLine}`).join(', ');
                        results.push(`⚠️ No matching lines found for ranges [${rangeStr}] in: ${relativePath}`);
                        continue;
                    }

                    // Use git add -p simulation: reset file, apply partial patch, stage
                    // First, save the current file content
                    const currentContent = fs.readFileSync(filePath, 'utf-8');
                    
                    // Reset file to HEAD version
                    await execAsync(`git checkout HEAD -- "${relativePath}"`, { cwd: gitRepoPath });
                    
                    // Apply the partial patch
                    const patchFile = path.join(gitRepoPath, '.git', 'partial-patch.tmp');
                    fs.writeFileSync(patchFile, partialPatch);
                    
                    try {
                        await execAsync(`git apply "${patchFile}"`, { cwd: gitRepoPath });
                        await execAsync(`git add "${relativePath}"`, { cwd: gitRepoPath });
                        
                        // Restore the original working directory content
                        fs.writeFileSync(filePath, currentContent);
                        
                        for (const range of fileRanges) {
                            results.push(`✅ Staged lines ${range.startLine}-${range.endLine} from: ${relativePath}`);
                        }
                        successCount += fileRanges.length;
                    } catch (applyErr) {
                        // Restore original content on error
                        fs.writeFileSync(filePath, currentContent);
                        results.push(`⚠️ Failed to apply patch for: ${relativePath} - ${applyErr}`);
                    } finally {
                        if (fs.existsSync(patchFile)) {
                            fs.unlinkSync(patchFile);
                        }
                    }
                } catch (err) {
                    results.push(`⚠️ Failed to process: ${relativePath} - ${err}`);
                }
            }

            // Commit if we staged anything
            if (successCount > 0) {
                const escapedMessage = commitMessage.replace(/"/g, '\\"').replace(/\$/g, '\\$');
                await execAsync(`git commit -m "${escapedMessage}"`, { cwd: gitRepoPath });
                results.push(`\n🎉 Successfully committed ${successCount} range(s) with message: "${commitMessage}"`);
            } else {
                results.push('\n❌ No changes were staged. Commit not created.');
            }

            return new vscode.LanguageModelToolResult([
                new vscode.LanguageModelTextPart(results.join('\n'))
            ]);

        } catch (error) {
            return new vscode.LanguageModelToolResult([
                new vscode.LanguageModelTextPart(`Error during commit: ${error}`)
            ]);
        }
    }

    /**
     * Creates a partial patch containing only the specific lines in the given range.
     * This performs true line-by-line filtering, not just hunk selection.
     */
    public createPartialPatch(fullDiff: string, startLine: number, endLine: number): string | null {
        const lines = fullDiff.split('\n');
        const headerLines: string[] = [];
        const hunks: Array<{ header: string; lines: string[]; oldStart: number; newStart: number }> = [];
        
        let currentHunk: { header: string; lines: string[]; oldStart: number; newStart: number } | null = null;

        // Parse the diff into headers and hunks
        for (const line of lines) {
            if (line.startsWith('diff --git') || line.startsWith('index ') || 
                line.startsWith('--- ') || line.startsWith('+++ ')) {
                headerLines.push(line);
                continue;
            }

            const hunkMatch = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
            if (hunkMatch) {
                if (currentHunk) {
                    hunks.push(currentHunk);
                }
                currentHunk = {
                    header: line,
                    lines: [],
                    oldStart: parseInt(hunkMatch[1], 10),
                    newStart: parseInt(hunkMatch[3], 10)
                };
                continue;
            }

            if (currentHunk && (line.startsWith(' ') || line.startsWith('+') || line.startsWith('-') || line === '\\ No newline at end of file')) {
                currentHunk.lines.push(line);
            }
        }
        if (currentHunk) {
            hunks.push(currentHunk);
        }

        // Process each hunk and filter to only include lines in our range
        const filteredHunks: Array<{ header: string; lines: string[] }> = [];

        for (const hunk of hunks) {
            const filteredLines: string[] = [];
            let newLineNum = hunk.newStart;
            let oldLineNum = hunk.oldStart;
            let hasChangesInRange = false;

            // First pass: determine which additions are in range
            const additionsInRange = new Set<number>();
            let tempNewLineNum = hunk.newStart;
            
            for (const line of hunk.lines) {
                if (line.startsWith('+')) {
                    if (tempNewLineNum >= startLine && tempNewLineNum <= endLine) {
                        additionsInRange.add(tempNewLineNum);
                    }
                    tempNewLineNum++;
                } else if (line.startsWith(' ')) {
                    tempNewLineNum++;
                }
                // Deletions don't increment new line number
            }

            if (additionsInRange.size === 0) {
                continue; // No changes in this hunk match our range
            }

            // Second pass: build filtered hunk
            // We need to include context lines and convert out-of-range changes to context
            let newOldLineCount = 0;
            let newNewLineCount = 0;
            newLineNum = hunk.newStart;
            oldLineNum = hunk.oldStart;

            for (let i = 0; i < hunk.lines.length; i++) {
                const line = hunk.lines[i];
                
                if (line.startsWith(' ')) {
                    // Context line - always include
                    filteredLines.push(line);
                    newOldLineCount++;
                    newNewLineCount++;
                    newLineNum++;
                    oldLineNum++;
                } else if (line.startsWith('+')) {
                    if (additionsInRange.has(newLineNum)) {
                        // This addition is in our range - include it
                        filteredLines.push(line);
                        newNewLineCount++;
                        hasChangesInRange = true;
                    } else {
                        // This addition is NOT in our range - convert to context
                        // We skip it entirely (don't include the addition)
                    }
                    newLineNum++;
                } else if (line.startsWith('-')) {
                    // For deletions, we need to check if they're paired with an in-range addition
                    // Look ahead to see if there's a corresponding + line in range
                    let hasMatchingAddition = false;
                    let lookAhead = i + 1;
                    let tempNewLine = newLineNum;
                    
                    // Check if any nearby additions are in range
                    while (lookAhead < hunk.lines.length) {
                        const nextLine = hunk.lines[lookAhead];
                        if (nextLine.startsWith('+')) {
                            if (additionsInRange.has(tempNewLine)) {
                                hasMatchingAddition = true;
                                break;
                            }
                            tempNewLine++;
                        } else if (nextLine.startsWith(' ')) {
                            break; // Hit context, stop looking
                        }
                        lookAhead++;
                    }

                    if (hasMatchingAddition) {
                        // Include the deletion as it's paired with an in-range addition
                        filteredLines.push(line);
                        newOldLineCount++;
                        hasChangesInRange = true;
                    } else {
                        // Convert deletion to context (keep the old line)
                        filteredLines.push(' ' + line.substring(1));
                        newOldLineCount++;
                        newNewLineCount++;
                    }
                    oldLineNum++;
                } else if (line === '\\ No newline at end of file') {
                    filteredLines.push(line);
                }
            }

            if (hasChangesInRange && filteredLines.length > 0) {
                // Recalculate hunk header
                const newHeader = `@@ -${hunk.oldStart},${newOldLineCount} +${hunk.newStart},${newNewLineCount} @@`;
                filteredHunks.push({ header: newHeader, lines: filteredLines });
            }
        }

        if (filteredHunks.length === 0) {
            return null;
        }

        // Reconstruct the patch
        const result: string[] = [...headerLines];
        for (const hunk of filteredHunks) {
            result.push(hunk.header);
            result.push(...hunk.lines);
        }

        return result.join('\n') + '\n';
    }

    /**
     * Creates a partial patch for multiple ranges in the same file.
     * Combines all ranges to build a single patch.
     */
    public createPartialPatchMultiRange(fullDiff: string, ranges: FileRange[]): string | null {
        // Build a set of all line numbers that should be included
        const includedLines = new Set<number>();
        for (const range of ranges) {
            for (let line = range.startLine; line <= range.endLine; line++) {
                includedLines.add(line);
            }
        }

        // Use the same logic as createPartialPatch but with the combined set
        return this.createPartialPatchForLines(fullDiff, includedLines);
    }

    /**
     * Creates a partial patch for specific line numbers (as a Set).
     */
    private createPartialPatchForLines(fullDiff: string, includedLines: Set<number>): string | null {
        const lines = fullDiff.split('\n');
        const headerLines: string[] = [];
        const hunks: Array<{ header: string; lines: string[]; oldStart: number; newStart: number }> = [];
        
        let currentHunk: { header: string; lines: string[]; oldStart: number; newStart: number } | null = null;

        // Parse the diff into headers and hunks
        for (const line of lines) {
            if (line.startsWith('diff --git') || line.startsWith('index ') || 
                line.startsWith('--- ') || line.startsWith('+++ ')) {
                headerLines.push(line);
                continue;
            }

            const hunkMatch = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
            if (hunkMatch) {
                if (currentHunk) {
                    hunks.push(currentHunk);
                }
                currentHunk = {
                    header: line,
                    lines: [],
                    oldStart: parseInt(hunkMatch[1], 10),
                    newStart: parseInt(hunkMatch[3], 10)
                };
                continue;
            }

            if (currentHunk && (line.startsWith(' ') || line.startsWith('+') || line.startsWith('-') || line === '\\ No newline at end of file')) {
                currentHunk.lines.push(line);
            }
        }
        if (currentHunk) {
            hunks.push(currentHunk);
        }

        // Process each hunk and filter to only include specified lines
        const filteredHunks: Array<{ header: string; lines: string[] }> = [];

        for (const hunk of hunks) {
            const filteredLines: string[] = [];
            let hasChangesInRange = false;

            // First pass: determine which additions are in the included set
            const additionsInRange = new Set<number>();
            let tempNewLineNum = hunk.newStart;
            
            for (const line of hunk.lines) {
                if (line.startsWith('+')) {
                    if (includedLines.has(tempNewLineNum)) {
                        additionsInRange.add(tempNewLineNum);
                    }
                    tempNewLineNum++;
                } else if (line.startsWith(' ')) {
                    tempNewLineNum++;
                }
            }

            if (additionsInRange.size === 0) {
                continue;
            }

            // Second pass: build filtered hunk
            let newOldLineCount = 0;
            let newNewLineCount = 0;
            let newLineNum = hunk.newStart;
            let oldLineNum = hunk.oldStart;

            for (let i = 0; i < hunk.lines.length; i++) {
                const line = hunk.lines[i];
                
                if (line.startsWith(' ')) {
                    filteredLines.push(line);
                    newOldLineCount++;
                    newNewLineCount++;
                    newLineNum++;
                    oldLineNum++;
                } else if (line.startsWith('+')) {
                    if (additionsInRange.has(newLineNum)) {
                        filteredLines.push(line);
                        newNewLineCount++;
                        hasChangesInRange = true;
                    }
                    newLineNum++;
                } else if (line.startsWith('-')) {
                    let hasMatchingAddition = false;
                    let lookAhead = i + 1;
                    let tempNewLine = newLineNum;
                    
                    while (lookAhead < hunk.lines.length) {
                        const nextLine = hunk.lines[lookAhead];
                        if (nextLine.startsWith('+')) {
                            if (additionsInRange.has(tempNewLine)) {
                                hasMatchingAddition = true;
                                break;
                            }
                            tempNewLine++;
                        } else if (nextLine.startsWith(' ')) {
                            break;
                        }
                        lookAhead++;
                    }

                    if (hasMatchingAddition) {
                        filteredLines.push(line);
                        newOldLineCount++;
                        hasChangesInRange = true;
                    } else {
                        filteredLines.push(' ' + line.substring(1));
                        newOldLineCount++;
                        newNewLineCount++;
                    }
                    oldLineNum++;
                } else if (line === '\\ No newline at end of file') {
                    filteredLines.push(line);
                }
            }

            if (hasChangesInRange && filteredLines.length > 0) {
                const newHeader = `@@ -${hunk.oldStart},${newOldLineCount} +${hunk.newStart},${newNewLineCount} @@`;
                filteredHunks.push({ header: newHeader, lines: filteredLines });
            }
        }

        if (filteredHunks.length === 0) {
            return null;
        }

        const result: string[] = [...headerLines];
        for (const hunk of filteredHunks) {
            result.push(hunk.header);
            result.push(...hunk.lines);
        }

        return result.join('\n') + '\n';
    }

    async prepareInvocation(
        options: vscode.LanguageModelToolInvocationPrepareOptions<GitCommitLinesInput>,
        _token: vscode.CancellationToken
    ): Promise<vscode.PreparedToolInvocation> {
        const { commitMessage, ranges } = options.input;
        
        const rangeDescriptions = ranges.map(r => 
            `${r.file} (lines ${r.startLine}-${r.endLine})`
        ).join(', ');

        return {
            invocationMessage: `Committing specific lines: ${rangeDescriptions}`,
            confirmationMessages: {
                title: 'Git Commit Lines',
                message: new vscode.MarkdownString(
                    `**Commit Message:** ${commitMessage}\n\n` +
                    `**Files:**\n${ranges.map(r => `- \`${r.file}\` (lines ${r.startLine}-${r.endLine})`).join('\n')}\n\n` +
                    `This will create a git commit with only the specified line ranges.`
                )
            }
        };
    }
}
