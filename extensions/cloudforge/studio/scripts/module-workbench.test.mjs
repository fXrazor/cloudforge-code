import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSync } from 'esbuild';

const { outputFiles } = buildSync({
	absWorkingDir: import.meta.dirname, entryPoints: ['../../src/modules/library.ts'],
	bundle: true, platform: 'node', format: 'cjs', write: false, external: ['vscode', 'node:crypto']
});

async function workbench() {
	const text = 'resource "aws_vpc" "main" {}\n';
	const doc = { version: 1, uri: { scheme: 'file', path: '/project/main.tf' }, getText: () => text, lineCount: 2, lineAt: () => ({ range: { end: 42 } }) };
	const state = { doc, edits: [], added: [], previews: [], memory: [] };
	const commands = {};
	const vscode = {
		EventEmitter: class { fire() {} }, ThemeIcon: class {}, TreeItem: class {},
		l10n: { t: s => s }, ViewColumn: { Active: 1 }, Uri: { joinPath: () => ({}) },
		commands: { registerCommand: (name, fn) => { commands[name] = fn; } },
		workspace: { textDocuments: [doc], asRelativePath: uri => uri.path, fs: { readFile: () => Buffer.from('[]') } },
		window: {
			registerTreeDataProvider() {},
			createWebviewPanel: () => ({ onDidDispose() {}, webview: {
				onDidReceiveMessage: fn => { state.send = fn; }, asWebviewUri: () => 'test', cspSource: 'test'
			} }),
			showQuickPick: items => items[0], showWarningMessage() {},
			showInformationMessage: (_title, options) => {
				state.previews.push(options?.detail);
				state.beforeConfirm?.();
				return !state.cancel;
			},
			showTextDocument: () => ({ document: doc, edit: fn => {
				fn({ insert: (position, value) => state.edits.push({ position, value }) });
				return true;
			} })
		}
	};
	const module = { exports: {} };
	new Function('require', 'module', 'exports', outputFiles[0].text)(
		id => id === 'vscode' ? vscode : { randomBytes: () => Buffer.alloc(16) }, module, module.exports);
	const context = { subscriptions: [], workspaceState: {
		get: () => state.memory, update: (_key, list) => { state.memory = list; }
	} };
	state.target = { name: 'sample', id: 'scope', taken: [], owns: () => true, add: ref => state.added.push(ref) };
	module.exports.registerModuleLibrary(context, () => state.target, async () => []);
	await commands['cloudforge.openModuleLibrary']();
	return state;
}

const reference = { name: 'app', source: './modules/app', version: '', sourceKind: 'Local', provider: 'aws' };

test('saving a personal source, canvas placement and a single editor insertion are separate operations', async () => {
	const m = await workbench();
	await m.send({ type: 'remember', reference });
	assert.deepEqual(m.memory, [reference]);
	assert.equal(m.added.length + m.edits.length, 0);
	await m.send({ type: 'canvas', reference });
	assert.deepEqual(m.added, [reference]);
	assert.equal(m.edits.length, 0);
	await m.send({ type: 'file', reference });
	assert.equal(m.edits.length, 1);
	assert.equal(m.edits[0].value.trim(), m.previews.at(-1).trim());
	assert.match(m.edits[0].value, /module "app"/);
	assert.equal(m.added.length, 1);
});

test('cancel, dirty canvas, stale target, foreign files and duplicate names leave text alone', async () => {
	for (const setup of [
		m => m.cancel = true, m => m.target.busy = true, m => m.target.taken.push('app'),
		m => m.beforeConfirm = () => m.doc.version++, m => m.target.owns = () => false,
		m => m.beforeConfirm = () => { m.target = { ...m.target, id: 'another' }; },
		m => m.doc.getText = () => 'module "app" {}'
	]) {
		const m = await workbench();
		setup(m);
		await m.send({ type: 'file', reference });
		assert.deepEqual(m.edits, []);
	}
});
