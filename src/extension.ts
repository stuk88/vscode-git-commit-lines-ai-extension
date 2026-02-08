import * as vscode from 'vscode';
import { GitCommitLinesTool } from './gitCommitLinesTool';

export function activate(context: vscode.ExtensionContext) {
	console.log('Git Commit Lines AI extension is now active!');

	// Register the language model tool for Copilot Chat
	const tool = vscode.lm.registerTool('git_commit_lines', new GitCommitLinesTool());
	context.subscriptions.push(tool);
}

export function deactivate() {}
