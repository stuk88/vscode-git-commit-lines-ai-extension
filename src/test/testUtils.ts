import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export interface TestRepo {
    path: string;
    cleanup: () => Promise<void>;
}

/**
 * Creates a temporary git repository for testing
 */
export async function createTestRepo(): Promise<TestRepo> {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'git-commit-lines-test-'));
    
    // Initialize git repo
    await execAsync('git init', { cwd: tempDir });
    await execAsync('git config user.email "test@test.com"', { cwd: tempDir });
    await execAsync('git config user.name "Test User"', { cwd: tempDir });
    
    return {
        path: tempDir,
        cleanup: async () => {
            fs.rmSync(tempDir, { recursive: true, force: true });
        }
    };
}

/**
 * Creates a file in the test repo with initial content and commits it
 */
export async function createAndCommitFile(
    repoPath: string, 
    filename: string, 
    content: string,
    commitMessage: string = 'Initial commit'
): Promise<string> {
    const filePath = path.join(repoPath, filename);
    fs.writeFileSync(filePath, content);
    await execAsync(`git add "${filename}"`, { cwd: repoPath });
    await execAsync(`git commit -m "${commitMessage}"`, { cwd: repoPath });
    return filePath;
}

/**
 * Modifies an existing file in the repo (without staging/committing)
 */
export function modifyFile(repoPath: string, filename: string, newContent: string): void {
    const filePath = path.join(repoPath, filename);
    fs.writeFileSync(filePath, newContent);
}

/**
 * Gets the content of a file
 */
export function getFileContent(repoPath: string, filename: string): string {
    const filePath = path.join(repoPath, filename);
    return fs.readFileSync(filePath, 'utf-8');
}

/**
 * Gets the last commit message
 */
export async function getLastCommitMessage(repoPath: string): Promise<string> {
    const { stdout } = await execAsync('git log -1 --pretty=%B', { cwd: repoPath });
    return stdout.trim();
}

/**
 * Gets the diff of staged changes
 */
export async function getStagedDiff(repoPath: string): Promise<string> {
    const { stdout } = await execAsync('git diff --cached', { cwd: repoPath });
    return stdout;
}

/**
 * Gets the list of commits
 */
export async function getCommitCount(repoPath: string): Promise<number> {
    const { stdout } = await execAsync('git rev-list --count HEAD', { cwd: repoPath });
    return parseInt(stdout.trim(), 10);
}

/**
 * Gets the content of a file at the last commit
 */
export async function getFileAtLastCommit(repoPath: string, filename: string): Promise<string> {
    const { stdout } = await execAsync(`git show HEAD:"${filename}"`, { cwd: repoPath });
    return stdout;
}

/**
 * Checks if there are unstaged changes
 */
export async function hasUnstagedChanges(repoPath: string): Promise<boolean> {
    const { stdout } = await execAsync('git status --porcelain', { cwd: repoPath });
    return stdout.trim().length > 0;
}

/**
 * Gets the stash list
 */
export async function getStashList(repoPath: string): Promise<string[]> {
    try {
        const { stdout } = await execAsync('git stash list', { cwd: repoPath });
        return stdout.trim().split('\n').filter(line => line.length > 0);
    } catch {
        return [];
    }
}
