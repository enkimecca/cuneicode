'use strict';

const vscode = require('vscode');
const { LanguageClient, TransportKind } = require('vscode-languageclient/node');
const path = require('path');
const { execSync, exec } = require('child_process');

let client;
let outputChannel;

function activate(context) {
  outputChannel = vscode.window.createOutputChannel('Cuneicode');

  // Find the cuneicode LSP server
  const serverModule = findLSPServer();
  if (!serverModule) {
    vscode.window.showWarningMessage(
      'Cuneicode LSP server not found. Install globally: npm install -g cuneicode'
    );
  }

  // Start LSP client
  if (serverModule) {
    const serverOptions = {
      run: { module: serverModule, transport: TransportKind.stdio },
      debug: { module: serverModule, transport: TransportKind.stdio },
    };

    const clientOptions = {
      documentSelector: [{ scheme: 'file', language: 'cuneicode' }],
      outputChannel,
    };

    client = new LanguageClient('cuneicode', 'Cuneicode Language Server', serverOptions, clientOptions);
    client.start();
    outputChannel.appendLine('Cuneicode LSP started');
  }

  // Register commands
  context.subscriptions.push(
    vscode.commands.registerCommand('cuneicode.runFile', runCurrentFile),
    vscode.commands.registerCommand('cuneicode.formatFile', formatCurrentFile),
    vscode.commands.registerCommand('cuneicode.typecheck', typecheckCurrentFile),
  );

  // Status bar
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.text = '𒀭 Cuneicode';
  statusBar.tooltip = 'Cuneicode v1.2.0 — Exact Rational Arithmetic';
  statusBar.show();
  context.subscriptions.push(statusBar);
}

function deactivate() {
  if (client) return client.stop();
}

function findLSPServer() {
  // Check local node_modules first
  const localPath = path.join(__dirname, '..', '..', 'bin', 'cune-lsp.js');
  const fs = require('fs');
  if (fs.existsSync(localPath)) return localPath;

  // Check global installation
  try {
    const globalDir = execSync('npm root -g', { encoding: 'utf8' }).trim();
    const globalPath = path.join(globalDir, 'cuneicode', 'bin', 'cune-lsp.js');
    if (fs.existsSync(globalPath)) return globalPath;
  } catch (_) {}

  return null;
}

function runCurrentFile() {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== 'cuneicode') return;

  const filePath = editor.document.fileName;
  const terminal = vscode.window.createTerminal('Cuneicode');
  terminal.sendText(`cune "${filePath}"`);
  terminal.show();
}

function formatCurrentFile() {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== 'cuneicode') return;

  try {
    const formatted = execSync(`cune --fmt "${editor.document.fileName}"`, { encoding: 'utf8' });
    const edit = new vscode.WorkspaceEdit();
    const fullRange = new vscode.Range(
      editor.document.positionAt(0),
      editor.document.positionAt(editor.document.getText().length)
    );
    edit.replace(editor.document.uri, fullRange, formatted);
    vscode.workspace.applyEdit(edit);
  } catch (e) {
    vscode.window.showErrorMessage(`Format failed: ${e.message}`);
  }
}

function typecheckCurrentFile() {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== 'cuneicode') return;

  try {
    const output = execSync(`cune --typecheck "${editor.document.fileName}"`, { encoding: 'utf8' });
    outputChannel.appendLine(output);
    vscode.window.showInformationMessage('Type check passed');
  } catch (e) {
    outputChannel.appendLine(e.stdout || e.message);
    vscode.window.showWarningMessage('Type check found issues — see output');
  }
}

module.exports = { activate, deactivate };
