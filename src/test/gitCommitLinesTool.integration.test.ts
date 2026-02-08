import * as assert from 'assert';
import * as vscode from 'vscode';
import { GitCommitLinesTool } from '../gitCommitLinesTool';
import {
    createTestRepo,
    createAndCommitFile,
    modifyFile,
    getLastCommitMessage,
    getCommitCount,
    getFileAtLastCommit,
    hasUnstagedChanges,
    getStashList,
    TestRepo
} from './testUtils';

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

// Helper to create mock invocation options
function createMockOptions(input: GitCommitLinesInput): vscode.LanguageModelToolInvocationOptions<GitCommitLinesInput> {
    return {
        input,
        toolInvocationToken: undefined
    };
}

suite('GitCommitLinesTool Integration Tests', () => {
    let tool: GitCommitLinesTool;
    let testRepo: TestRepo;

    const mockToken: vscode.CancellationToken = {
        isCancellationRequested: false,
        onCancellationRequested: new vscode.EventEmitter<void>().event
    };

    setup(async () => {
        tool = new GitCommitLinesTool();
        testRepo = await createTestRepo();
    });

    teardown(async () => {
        if (testRepo) {
            await testRepo.cleanup();
        }
    });

    suite('Basic Functionality', () => {
        test('should commit specific lines from a single file', async () => {
            // Create initial file with 10 lines
            const initialContent = Array.from({ length: 10 }, (_, i) => `Line ${i + 1}`).join('\n');
            await createAndCommitFile(testRepo.path, 'test.txt', initialContent);

            // Modify lines 3-5
            const modifiedContent = initialContent
                .split('\n')
                .map((line, i) => (i >= 2 && i <= 4) ? `Modified ${line}` : line)
                .join('\n');
            modifyFile(testRepo.path, 'test.txt', modifiedContent);

            const initialCommitCount = await getCommitCount(testRepo.path);

            // Commit lines 3-5
            const result = await tool.invoke(createMockOptions({
                commitMessage: 'Update lines 3-5',
                ranges: [{ file: 'test.txt', startLine: 3, endLine: 5 }],
                repoPath: testRepo.path
            }), mockToken);

            // Verify commit was created
            const newCommitCount = await getCommitCount(testRepo.path);
            assert.strictEqual(newCommitCount, initialCommitCount + 1, 'Should have one more commit');

            // Verify commit message
            const lastMessage = await getLastCommitMessage(testRepo.path);
            assert.strictEqual(lastMessage, 'Update lines 3-5');

            // Verify result message indicates success
            const resultText = (result.content[0] as vscode.LanguageModelTextPart).value;
            assert.ok(resultText.includes('✅'), 'Should indicate success');
            assert.ok(resultText.includes('Successfully committed'), 'Should confirm commit');
        });

        test('should handle multiple file ranges in one commit', async () => {
            // Create two files
            const content1 = Array.from({ length: 5 }, (_, i) => `File1 Line ${i + 1}`).join('\n');
            const content2 = Array.from({ length: 5 }, (_, i) => `File2 Line ${i + 1}`).join('\n');
            
            await createAndCommitFile(testRepo.path, 'file1.txt', content1);
            await createAndCommitFile(testRepo.path, 'file2.txt', content2, 'Add file2');

            // Modify both files
            const modified1 = content1.replace('File1 Line 2', 'MODIFIED File1 Line 2');
            const modified2 = content2.replace('File2 Line 4', 'MODIFIED File2 Line 4');
            modifyFile(testRepo.path, 'file1.txt', modified1);
            modifyFile(testRepo.path, 'file2.txt', modified2);

            const result = await tool.invoke(createMockOptions({
                commitMessage: 'Update both files',
                ranges: [
                    { file: 'file1.txt', startLine: 2, endLine: 2 },
                    { file: 'file2.txt', startLine: 4, endLine: 4 }
                ],
                repoPath: testRepo.path
            }), mockToken);

            const resultText = (result.content[0] as vscode.LanguageModelTextPart).value;
            assert.ok(resultText.includes('2 range(s)'), 'Should commit 2 ranges');
        });

        test('should commit only specific lines within same hunk (true line-by-line)', async () => {
            // Create file with 5 lines
            const initialContent = 'Line 1\nLine 2\nLine 3\nLine 4\nLine 5';
            await createAndCommitFile(testRepo.path, 'test.txt', initialContent);

            // Modify lines 2 AND 4 (both in same hunk typically)
            const modifiedContent = 'Line 1\nModified Line 2\nLine 3\nModified Line 4\nLine 5';
            modifyFile(testRepo.path, 'test.txt', modifiedContent);

            // Commit ONLY line 2
            const result = await tool.invoke(createMockOptions({
                commitMessage: 'Update only line 2',
                ranges: [{ file: 'test.txt', startLine: 2, endLine: 2 }],
                repoPath: testRepo.path
            }), mockToken);

            const resultText = (result.content[0] as vscode.LanguageModelTextPart).value;
            assert.ok(resultText.includes('✅'), 'Should succeed');

            // Verify committed content has ONLY line 2 change
            const committedContent = await getFileAtLastCommit(testRepo.path, 'test.txt');
            assert.ok(committedContent.includes('Modified Line 2'), 'Committed should have line 2 change');
            assert.ok(!committedContent.includes('Modified Line 4'), 'Committed should NOT have line 4 change');
            assert.ok(committedContent.includes('Line 4'), 'Committed should have original Line 4');

            // Verify line 4 change is still in working directory
            const fs = require('fs');
            const path = require('path');
            const currentContent = fs.readFileSync(path.join(testRepo.path, 'test.txt'), 'utf-8');
            assert.ok(currentContent.includes('Modified Line 4'), 'Working dir should still have line 4 change');
        });
    });

    suite('Error Handling', () => {
        test('should error when path is not a git repository', async () => {
            const result = await tool.invoke(createMockOptions({
                commitMessage: 'Test commit',
                ranges: [{ file: 'test.txt', startLine: 1, endLine: 5 }],
                repoPath: '/tmp/not-a-git-repo-' + Date.now()
            }), mockToken);

            const resultText = (result.content[0] as vscode.LanguageModelTextPart).value;
            assert.ok(resultText.includes('Error'), 'Should return error');
            assert.ok(resultText.includes('not a git repository'), 'Should specify repo error');
        });

        test('should error when there are already staged changes', async () => {
            const content = 'Initial content';
            await createAndCommitFile(testRepo.path, 'test.txt', content);

            // Stage a change
            modifyFile(testRepo.path, 'test.txt', 'Modified content');
            const { exec } = require('child_process');
            const { promisify } = require('util');
            const execAsync = promisify(exec);
            await execAsync('git add test.txt', { cwd: testRepo.path });

            // Create another file with changes
            modifyFile(testRepo.path, 'test.txt', 'More modifications');

            const result = await tool.invoke(createMockOptions({
                commitMessage: 'Test commit',
                ranges: [{ file: 'test.txt', startLine: 1, endLine: 1 }],
                repoPath: testRepo.path
            }), mockToken);

            const resultText = (result.content[0] as vscode.LanguageModelTextPart).value;
            assert.ok(resultText.includes('staged changes'), 'Should warn about staged changes');
        });

        test('should handle non-existent file gracefully', async () => {
            const content = 'Test content';
            await createAndCommitFile(testRepo.path, 'existing.txt', content);
            modifyFile(testRepo.path, 'existing.txt', 'Modified content');

            const result = await tool.invoke(createMockOptions({
                commitMessage: 'Test commit',
                ranges: [{ file: 'nonexistent.txt', startLine: 1, endLine: 5 }],
                repoPath: testRepo.path
            }), mockToken);

            const resultText = (result.content[0] as vscode.LanguageModelTextPart).value;
            assert.ok(resultText.includes('File not found') || resultText.includes('No changes'), 
                'Should handle missing file');
        });

        test('should handle lines outside of changes gracefully', async () => {
            const content = Array.from({ length: 10 }, (_, i) => `Line ${i + 1}`).join('\n');
            await createAndCommitFile(testRepo.path, 'test.txt', content);

            // Only modify line 5
            const modified = content.replace('Line 5', 'Modified Line 5');
            modifyFile(testRepo.path, 'test.txt', modified);

            const result = await tool.invoke(createMockOptions({
                commitMessage: 'Test commit',
                ranges: [{ file: 'test.txt', startLine: 1, endLine: 2 }], // Lines without changes
                repoPath: testRepo.path
            }), mockToken);

            const resultText = (result.content[0] as vscode.LanguageModelTextPart).value;
            assert.ok(
                resultText.includes('No matching hunks') || resultText.includes('No changes were staged'),
                'Should indicate no matching changes'
            );
        });
    });

    suite('State Preservation', () => {
        test('should preserve working directory content after commit', async () => {
            // Changes in separate hunks (far apart) can be committed independently
            // Changes in the same hunk will be committed together
            const initialContent = Array.from({ length: 20 }, (_, i) => `Line ${i + 1}`).join('\n');
            await createAndCommitFile(testRepo.path, 'test.txt', initialContent);

            // Make changes at line 2 and line 18 (far apart, should create separate hunks)
            let modifiedContent = initialContent.split('\n');
            modifiedContent[1] = 'Modified Line 2';  // Line 2
            modifiedContent[17] = 'Modified Line 18'; // Line 18
            modifyFile(testRepo.path, 'test.txt', modifiedContent.join('\n'));

            // Commit only line 2 changes
            await tool.invoke(createMockOptions({
                commitMessage: 'Update line 2 only',
                ranges: [{ file: 'test.txt', startLine: 2, endLine: 2 }],
                repoPath: testRepo.path
            }), mockToken);

            // Verify committed content has line 2 change
            const committedContent = await getFileAtLastCommit(testRepo.path, 'test.txt');
            assert.ok(committedContent.includes('Modified Line 2'), 'Committed version should have line 2 change');

            // Line 18 change should still be in working directory
            const currentContent = require('fs').readFileSync(
                require('path').join(testRepo.path, 'test.txt'), 'utf-8'
            );
            assert.ok(currentContent.includes('Modified Line 18'), 'Working directory should still have line 18 change');
        });

        test('should not leave stash entries after successful commit', async () => {
            const content = 'Line 1\nLine 2';
            await createAndCommitFile(testRepo.path, 'test.txt', content);
            modifyFile(testRepo.path, 'test.txt', 'Modified Line 1\nLine 2');

            const stashBefore = await getStashList(testRepo.path);

            await tool.invoke(createMockOptions({
                commitMessage: 'Test commit',
                ranges: [{ file: 'test.txt', startLine: 1, endLine: 1 }],
                repoPath: testRepo.path
            }), mockToken);

            const stashAfter = await getStashList(testRepo.path);
            assert.strictEqual(stashAfter.length, stashBefore.length, 'Should not leave extra stash entries');
        });
    });

    suite('Commit Message Handling', () => {
        test('should handle commit messages with special characters', async () => {
            const content = 'Test content';
            await createAndCommitFile(testRepo.path, 'test.txt', content);
            modifyFile(testRepo.path, 'test.txt', 'Modified content');

            const specialMessage = 'Fix: Handle "quotes" and \'apostrophes\' & ampersands';

            await tool.invoke(createMockOptions({
                commitMessage: specialMessage,
                ranges: [{ file: 'test.txt', startLine: 1, endLine: 1 }],
                repoPath: testRepo.path
            }), mockToken);

            const lastMessage = await getLastCommitMessage(testRepo.path);
            assert.ok(lastMessage.includes('Fix:'), 'Should preserve commit message with special chars');
        });

        test('should handle multi-line style commit messages', async () => {
            const content = 'Test content';
            await createAndCommitFile(testRepo.path, 'test.txt', content);
            modifyFile(testRepo.path, 'test.txt', 'Modified content');

            const message = 'feat: Add new feature';

            await tool.invoke(createMockOptions({
                commitMessage: message,
                ranges: [{ file: 'test.txt', startLine: 1, endLine: 1 }],
                repoPath: testRepo.path
            }), mockToken);

            const lastMessage = await getLastCommitMessage(testRepo.path);
            assert.strictEqual(lastMessage, message);
        });
    });

    suite('Edge Cases', () => {
        test('should handle files in subdirectories', async () => {
            const fs = require('fs');
            const path = require('path');
            
            // Create subdirectory and file
            fs.mkdirSync(path.join(testRepo.path, 'src', 'utils'), { recursive: true });
            const content = 'Line 1\nLine 2\nLine 3';
            await createAndCommitFile(testRepo.path, 'src/utils/helper.ts', content);
            
            modifyFile(testRepo.path, 'src/utils/helper.ts', 'Modified Line 1\nLine 2\nLine 3');

            const result = await tool.invoke(createMockOptions({
                commitMessage: 'Update nested file',
                ranges: [{ file: 'src/utils/helper.ts', startLine: 1, endLine: 1 }],
                repoPath: testRepo.path
            }), mockToken);

            const resultText = (result.content[0] as vscode.LanguageModelTextPart).value;
            assert.ok(resultText.includes('✅'), 'Should succeed with subdirectory files');
        });

        test('should handle files with spaces in names', async () => {
            const content = 'Line 1\nLine 2';
            await createAndCommitFile(testRepo.path, 'my file.txt', content);
            modifyFile(testRepo.path, 'my file.txt', 'Modified Line 1\nLine 2');

            const result = await tool.invoke(createMockOptions({
                commitMessage: 'Update file with spaces',
                ranges: [{ file: 'my file.txt', startLine: 1, endLine: 1 }],
                repoPath: testRepo.path
            }), mockToken);

            const resultText = (result.content[0] as vscode.LanguageModelTextPart).value;
            assert.ok(resultText.includes('✅'), 'Should handle spaces in filenames');
        });

        test('should handle empty ranges array', async () => {
            const content = 'Test content';
            await createAndCommitFile(testRepo.path, 'test.txt', content);
            modifyFile(testRepo.path, 'test.txt', 'Modified content');

            const result = await tool.invoke(createMockOptions({
                commitMessage: 'Empty ranges',
                ranges: [],
                repoPath: testRepo.path
            }), mockToken);

            const resultText = (result.content[0] as vscode.LanguageModelTextPart).value;
            assert.ok(resultText.includes('No changes were staged'), 'Should handle empty ranges');
        });

        test('should handle invalid line numbers (start > end)', async () => {
            const content = 'Line 1\nLine 2\nLine 3';
            await createAndCommitFile(testRepo.path, 'test.txt', content);
            modifyFile(testRepo.path, 'test.txt', 'Modified Line 1\nLine 2\nLine 3');

            const result = await tool.invoke(createMockOptions({
                commitMessage: 'Invalid range',
                ranges: [{ file: 'test.txt', startLine: 5, endLine: 2 }],
                repoPath: testRepo.path
            }), mockToken);

            const resultText = (result.content[0] as vscode.LanguageModelTextPart).value;
            assert.ok(
                resultText.includes('No matching') || resultText.includes('No changes'),
                'Should handle invalid line range'
            );
        });

        test('should handle line numbers beyond file length', async () => {
            const content = 'Line 1\nLine 2\nLine 3';
            await createAndCommitFile(testRepo.path, 'test.txt', content);
            modifyFile(testRepo.path, 'test.txt', 'Modified Line 1\nLine 2\nLine 3');

            const result = await tool.invoke(createMockOptions({
                commitMessage: 'Lines beyond EOF',
                ranges: [{ file: 'test.txt', startLine: 100, endLine: 200 }],
                repoPath: testRepo.path
            }), mockToken);

            const resultText = (result.content[0] as vscode.LanguageModelTextPart).value;
            assert.ok(
                resultText.includes('No matching') || resultText.includes('No changes'),
                'Should handle lines beyond file length'
            );
        });

        test('should handle duplicate ranges for same file', async () => {
            const content = Array.from({ length: 10 }, (_, i) => `Line ${i + 1}`).join('\n');
            await createAndCommitFile(testRepo.path, 'test.txt', content);
            
            let modified = content.split('\n');
            modified[1] = 'Modified Line 2';
            modified[4] = 'Modified Line 5';
            modifyFile(testRepo.path, 'test.txt', modified.join('\n'));

            const result = await tool.invoke(createMockOptions({
                commitMessage: 'Duplicate file ranges',
                ranges: [
                    { file: 'test.txt', startLine: 2, endLine: 2 },
                    { file: 'test.txt', startLine: 5, endLine: 5 }
                ],
                repoPath: testRepo.path
            }), mockToken);

            const resultText = (result.content[0] as vscode.LanguageModelTextPart).value;
            // Should handle or report on duplicate file entries
            assert.ok(resultText.includes('✅') || resultText.includes('⚠️'), 'Should handle duplicate ranges');
        });

        test('should handle absolute file paths', async () => {
            const path = require('path');
            const content = 'Line 1\nLine 2';
            await createAndCommitFile(testRepo.path, 'test.txt', content);
            modifyFile(testRepo.path, 'test.txt', 'Modified Line 1\nLine 2');

            const absolutePath = path.join(testRepo.path, 'test.txt');

            const result = await tool.invoke(createMockOptions({
                commitMessage: 'Absolute path commit',
                ranges: [{ file: absolutePath, startLine: 1, endLine: 1 }],
                repoPath: testRepo.path
            }), mockToken);

            const resultText = (result.content[0] as vscode.LanguageModelTextPart).value;
            assert.ok(resultText.includes('✅'), 'Should handle absolute paths');
        });

        test('should handle file with only additions (new lines)', async () => {
            const content = 'Line 1\nLine 2\nLine 3';
            await createAndCommitFile(testRepo.path, 'test.txt', content);
            modifyFile(testRepo.path, 'test.txt', 'Line 1\nLine 2\nNew Line 3\nLine 3\nNew Line 5');

            const result = await tool.invoke(createMockOptions({
                commitMessage: 'Commit new lines',
                ranges: [{ file: 'test.txt', startLine: 3, endLine: 5 }],
                repoPath: testRepo.path
            }), mockToken);

            const resultText = (result.content[0] as vscode.LanguageModelTextPart).value;
            assert.ok(resultText.includes('✅'), 'Should handle pure additions');
        });

        test('should handle very long commit message', async () => {
            const content = 'Test content';
            await createAndCommitFile(testRepo.path, 'test.txt', content);
            modifyFile(testRepo.path, 'test.txt', 'Modified content');

            const longMessage = 'A'.repeat(500) + ': Very long commit message for testing purposes';

            const result = await tool.invoke(createMockOptions({
                commitMessage: longMessage,
                ranges: [{ file: 'test.txt', startLine: 1, endLine: 1 }],
                repoPath: testRepo.path
            }), mockToken);

            const resultText = (result.content[0] as vscode.LanguageModelTextPart).value;
            assert.ok(resultText.includes('Successfully committed'), 'Should handle long messages');
        });

        test('should handle single-line file', async () => {
            const content = 'Single line content';
            await createAndCommitFile(testRepo.path, 'single.txt', content);
            modifyFile(testRepo.path, 'single.txt', 'Modified single line');

            const result = await tool.invoke(createMockOptions({
                commitMessage: 'Update single line file',
                ranges: [{ file: 'single.txt', startLine: 1, endLine: 1 }],
                repoPath: testRepo.path
            }), mockToken);

            const resultText = (result.content[0] as vscode.LanguageModelTextPart).value;
            assert.ok(resultText.includes('✅'), 'Should handle single-line files');
        });

        test('should handle file ending without newline', async () => {
            const fs = require('fs');
            const path = require('path');
            
            // Create file without trailing newline
            const filePath = path.join(testRepo.path, 'no-newline.txt');
            fs.writeFileSync(filePath, 'Line 1\nLine 2\nLine 3');  // No trailing \n
            
            const { exec } = require('child_process');
            const { promisify } = require('util');
            const execAsync = promisify(exec);
            await execAsync('git add no-newline.txt && git commit -m "Add file"', { cwd: testRepo.path });
            
            fs.writeFileSync(filePath, 'Modified Line 1\nLine 2\nLine 3');

            const result = await tool.invoke(createMockOptions({
                commitMessage: 'Update file without newline',
                ranges: [{ file: 'no-newline.txt', startLine: 1, endLine: 1 }],
                repoPath: testRepo.path
            }), mockToken);

            const resultText = (result.content[0] as vscode.LanguageModelTextPart).value;
            assert.ok(resultText.includes('✅'), 'Should handle files without trailing newline');
        });

        test('should handle commit message with backticks and dollar signs', async () => {
            const content = 'Test content';
            await createAndCommitFile(testRepo.path, 'test.txt', content);
            modifyFile(testRepo.path, 'test.txt', 'Modified content');

            const trickyMessage = 'Fix `code` with $variable and $(command)';

            await tool.invoke(createMockOptions({
                commitMessage: trickyMessage,
                ranges: [{ file: 'test.txt', startLine: 1, endLine: 1 }],
                repoPath: testRepo.path
            }), mockToken);

            const lastMessage = await getLastCommitMessage(testRepo.path);
            assert.ok(lastMessage.includes('Fix'), 'Should handle backticks and dollar signs');
        });
    });

    suite('prepareInvocation', () => {
        test('should return proper confirmation message', async () => {
            const result = await tool.prepareInvocation({
                input: {
                    commitMessage: 'Test commit',
                    ranges: [
                        { file: 'src/index.ts', startLine: 10, endLine: 25 },
                        { file: 'src/utils.ts', startLine: 5, endLine: 15 }
                    ]
                }
            }, mockToken);

            assert.ok(result.invocationMessage, 'Should have invocation message');
            assert.ok(result.confirmationMessages, 'Should have confirmation messages');
            assert.ok(result.confirmationMessages!.title.includes('Git'), 'Title should mention Git');
        });
    });
});
