import * as assert from 'assert';
import { GitCommitLinesTool } from '../gitCommitLinesTool';

// Test the patch creation logic using the actual tool
suite('Patch Creation Unit Tests', () => {
    
    let tool: GitCommitLinesTool;

    setup(() => {
        tool = new GitCommitLinesTool();
    });

    suite('Single Hunk Diffs', () => {
        test('should extract hunk when line is within range', () => {
            const diff = `diff --git a/test.txt b/test.txt
index abc123..def456 100644
--- a/test.txt
+++ b/test.txt
@@ -1,3 +1,3 @@
 Line 1
-Line 2
+Modified Line 2
 Line 3`;

            const patch = tool.createPartialPatch(diff, 2, 2);
            assert.ok(patch, 'Should create a patch');
            assert.ok(patch!.includes('Modified Line 2'), 'Patch should include the modification');
            assert.ok(patch!.includes('@@ -1,3 +1,3 @@'), 'Patch should include hunk header');
        });

        test('should return null when line is outside range', () => {
            const diff = `diff --git a/test.txt b/test.txt
index abc123..def456 100644
--- a/test.txt
+++ b/test.txt
@@ -1,3 +1,3 @@
 Line 1
-Line 2
+Modified Line 2
 Line 3`;

            const patch = tool.createPartialPatch(diff, 10, 20);
            assert.strictEqual(patch, null, 'Should return null when no matching lines');
        });
    });

    suite('Multiple Hunk Diffs', () => {
        test('should only include hunks with matching lines', () => {
            const diff = `diff --git a/test.txt b/test.txt
index abc123..def456 100644
--- a/test.txt
+++ b/test.txt
@@ -1,3 +1,3 @@
 Line 1
-Line 2
+Modified Line 2
 Line 3
@@ -10,3 +10,3 @@
 Line 10
-Line 11
+Modified Line 11
 Line 12`;

            // Only match lines around line 11
            const patch = tool.createPartialPatch(diff, 11, 11);
            assert.ok(patch, 'Should create a patch');
            assert.ok(patch!.includes('Modified Line 11'), 'Should include line 11 change');
            // First hunk should not be included since we're targeting line 11
            assert.ok(!patch!.includes('Modified Line 2'), 'Should not include line 2 change');
        });

        test('should include multiple hunks if lines span them', () => {
            const diff = `diff --git a/test.txt b/test.txt
index abc123..def456 100644
--- a/test.txt
+++ b/test.txt
@@ -1,3 +1,3 @@
 Line 1
-Line 2
+Modified Line 2
 Line 3
@@ -10,3 +10,3 @@
 Line 10
-Line 11
+Modified Line 11
 Line 12`;

            // Match both hunks
            const patch = tool.createPartialPatch(diff, 1, 20);
            assert.ok(patch, 'Should create a patch');
            assert.ok(patch!.includes('Modified Line 2'), 'Should include first hunk');
            assert.ok(patch!.includes('Modified Line 11'), 'Should include second hunk');
        });
    });

    suite('Deletion Handling', () => {
        test('should handle diffs with deletions near target lines', () => {
            // When we have deletions, we need additions in range to select the hunk
            const diff = `diff --git a/test.txt b/test.txt
index abc123..def456 100644
--- a/test.txt
+++ b/test.txt
@@ -1,4 +1,4 @@
 Line 1
-Old Line 2
+New Line 2
 Line 3
 Line 4`;

            const patch = tool.createPartialPatch(diff, 2, 2);
            assert.ok(patch, 'Should handle modifications');
            assert.ok(patch!.includes('New Line 2'), 'Should include the new line');
        });
    });

    suite('Addition Handling', () => {
        test('should handle pure additions', () => {
            const diff = `diff --git a/test.txt b/test.txt
index abc123..def456 100644
--- a/test.txt
+++ b/test.txt
@@ -1,2 +1,4 @@
 Line 1
+New Line 2
+New Line 3
 Line 4`;

            const patch = tool.createPartialPatch(diff, 2, 3);
            assert.ok(patch, 'Should handle additions');
            assert.ok(patch!.includes('New Line 2'), 'Should include new line 2');
            assert.ok(patch!.includes('New Line 3'), 'Should include new line 3');
        });
    });

    suite('Edge Cases', () => {
        test('should preserve diff headers', () => {
            const diff = `diff --git a/test.txt b/test.txt
index abc123..def456 100644
--- a/test.txt
+++ b/test.txt
@@ -1,3 +1,3 @@
 Line 1
-Line 2
+Modified Line 2
 Line 3`;

            const patch = tool.createPartialPatch(diff, 2, 2);
            assert.ok(patch, 'Should create a patch');
            assert.ok(patch!.startsWith('diff --git'), 'Should start with diff header');
            assert.ok(patch!.includes('--- a/test.txt'), 'Should include old file header');
            assert.ok(patch!.includes('+++ b/test.txt'), 'Should include new file header');
        });

        test('should handle empty diff gracefully', () => {
            const patch = tool.createPartialPatch('', 1, 10);
            assert.strictEqual(patch, null, 'Empty diff should return null');
        });

        test('should handle single line range', () => {
            const diff = `diff --git a/test.txt b/test.txt
index abc123..def456 100644
--- a/test.txt
+++ b/test.txt
@@ -5,3 +5,3 @@
 Line 5
-Line 6
+Modified Line 6
 Line 7`;

            const patch = tool.createPartialPatch(diff, 6, 6);
            assert.ok(patch, 'Should handle single line');
        });
    });

    suite('True Line-by-Line Filtering', () => {
        test('should commit only line 2 when line 2 and 4 are in same hunk', () => {
            // This is the key test - both changes in same hunk, but we only want line 2
            const diff = `diff --git a/test.txt b/test.txt
index abc123..def456 100644
--- a/test.txt
+++ b/test.txt
@@ -1,5 +1,5 @@
 Line 1
-Line 2
+Modified Line 2
 Line 3
-Line 4
+Modified Line 4
 Line 5`;

            const patch = tool.createPartialPatch(diff, 2, 2);
            assert.ok(patch, 'Should create a patch');
            assert.ok(patch!.includes('Modified Line 2'), 'Should include line 2 change');
            assert.ok(!patch!.includes('Modified Line 4'), 'Should NOT include line 4 change');
        });

        test('should commit only line 4 when both lines 2 and 4 are modified', () => {
            const diff = `diff --git a/test.txt b/test.txt
index abc123..def456 100644
--- a/test.txt
+++ b/test.txt
@@ -1,5 +1,5 @@
 Line 1
-Line 2
+Modified Line 2
 Line 3
-Line 4
+Modified Line 4
 Line 5`;

            const patch = tool.createPartialPatch(diff, 4, 4);
            assert.ok(patch, 'Should create a patch');
            assert.ok(!patch!.includes('Modified Line 2'), 'Should NOT include line 2 change');
            assert.ok(patch!.includes('Modified Line 4'), 'Should include line 4 change');
        });

        test('should commit lines 2-3 but not line 5 in same hunk', () => {
            const diff = `diff --git a/test.txt b/test.txt
index abc123..def456 100644
--- a/test.txt
+++ b/test.txt
@@ -1,6 +1,6 @@
 Line 1
-Line 2
+Modified Line 2
-Line 3
+Modified Line 3
 Line 4
-Line 5
+Modified Line 5
 Line 6`;

            const patch = tool.createPartialPatch(diff, 2, 3);
            assert.ok(patch, 'Should create a patch');
            assert.ok(patch!.includes('Modified Line 2'), 'Should include line 2');
            assert.ok(patch!.includes('Modified Line 3'), 'Should include line 3');
            assert.ok(!patch!.includes('Modified Line 5'), 'Should NOT include line 5');
        });

        test('should handle pure addition within range only', () => {
            const diff = `diff --git a/test.txt b/test.txt
index abc123..def456 100644
--- a/test.txt
+++ b/test.txt
@@ -1,3 +1,5 @@
 Line 1
+New Line 2
+New Line 3
 Line 4
+New Line 5`;

            // Only commit line 2
            const patch = tool.createPartialPatch(diff, 2, 2);
            assert.ok(patch, 'Should create a patch');
            assert.ok(patch!.includes('New Line 2'), 'Should include new line 2');
            assert.ok(!patch!.includes('New Line 3'), 'Should NOT include new line 3');
            assert.ok(!patch!.includes('New Line 5'), 'Should NOT include new line 5');
        });
    });
});

