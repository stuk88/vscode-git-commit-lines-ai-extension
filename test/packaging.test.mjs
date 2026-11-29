import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const packageJsonPath = path.join(rootDir, 'package.json');
const readmePath = path.join(rootDir, 'README.md');
const changelogPath = path.join(rootDir, 'CHANGELOG.md');

test('package.json metadata and scripts validation', () => {
  assert.ok(fs.existsSync(packageJsonPath), 'package.json must exist');
  const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));

  assert.equal(pkg.version, '0.0.2', 'version should be bumped to 0.0.2');
  assert.equal(
    pkg.repository?.url,
    'https://github.com/stasars/vscode-git-commit-lines-ai-extension',
    'repository.url must point to stasars'
  );
  assert.equal(
    pkg.homepage,
    'https://github.com/stasars/vscode-git-commit-lines-ai-extension#readme',
    'homepage must point to stasars repository readme'
  );
  assert.equal(
    pkg.bugs?.url,
    'https://github.com/stasars/vscode-git-commit-lines-ai-extension/issues',
    'bugs.url must point to stasars repository issues'
  );

  const keywords = pkg.keywords || [];
  assert.ok(keywords.includes('mcp'), 'keywords must include "mcp"');
  assert.ok(keywords.includes('memoreal'), 'keywords must include "memoreal"');
  assert.ok(keywords.includes('blast radius'), 'keywords must include "blast radius"');

  assert.equal(
    pkg.scripts?.['test:packaging'],
    'node --test test/packaging.test.mjs',
    'test:packaging script must be defined'
  );

  assert.ok(Array.isArray(pkg.contributes?.languageModelTools), 'languageModelTools must be an array');
  assert.equal(
    pkg.contributes.languageModelTools[0]?.toolReferenceName,
    'commitLines',
    'toolReferenceName should be commitLines'
  );
  assert.equal(
    pkg.contributes.languageModelTools[0]?.name,
    'git_commit_lines',
    'tool name should be git_commit_lines'
  );
});

test('README.md Memoreal companion workflow and clean branding validation', () => {
  assert.ok(fs.existsSync(readmePath), 'README.md must exist');
  const readme = fs.readFileSync(readmePath, 'utf8');

  assert.ok(
    readme.includes('npx -y @kolivri/memoreal-mcp setup'),
    'README.md must document "npx -y @kolivri/memoreal-mcp setup"'
  );
  assert.ok(readme.includes('diff_risk'), 'README.md must mention Memoreal "diff_risk"');
  assert.ok(readme.includes('explain_diff'), 'README.md must mention Memoreal "explain_diff"');
  assert.ok(
    readme.includes('https://memoreal.kolivri.com/?market=dev&utm_source=vscode-commit-lines'),
    'README.md must include exact UTM deep-link https://memoreal.kolivri.com/?market=dev&utm_source=vscode-commit-lines'
  );
  assert.ok(readme.includes('### 0.0.2'), 'README.md must contain 0.0.2 release notes');

  assert.ok(
    !readme.includes('memoria.kolivri.com'),
    'README.md must not contain legacy memoria.kolivri.com domain'
  );
});

test('CHANGELOG.md release notes validation', () => {
  assert.ok(fs.existsSync(changelogPath), 'CHANGELOG.md must exist');
  const changelog = fs.readFileSync(changelogPath, 'utf8');

  assert.ok(changelog.includes('0.0.2'), 'CHANGELOG.md must document version 0.0.2');
  assert.ok(changelog.includes('diff_risk'), 'CHANGELOG.md must mention diff_risk');
  assert.ok(changelog.includes('explain_diff'), 'CHANGELOG.md must mention explain_diff');
  assert.ok(
    !changelog.includes('memoria.kolivri.com'),
    'CHANGELOG.md must not contain legacy memoria.kolivri.com domain'
  );
});
