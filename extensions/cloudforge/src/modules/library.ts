/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { randomBytes } from 'node:crypto';
import { commands, EventEmitter, l10n, ThemeIcon, TreeItem, Uri, ViewColumn, window, workspace, type ExtensionContext, type TextDocument, type WebviewPanel } from 'vscode';
import { buildStudioWebviewHtml } from '../canvas/canvasEngine';
import { inputLiteral, moduleBlock, parseReference, type ModulePin, type ModuleReference } from './reference';

interface Target {
	id: string;
	name: string;
	taken: string[];
	busy: boolean;
	owns(document: TextDocument): boolean;
	add(ref: ModuleReference): void;
}

const personalKey = 'cloudforge.personalModuleSources';
const command = 'cloudforge.openModuleLibrary';

export function registerModuleLibrary(context: ExtensionContext, target: () => Target | undefined, search: (query: string) => Promise<string[]>) {
	let panel: WebviewPanel | undefined;
	const changes = new EventEmitter<void>();
	const saved = () => context.workspaceState.get<unknown[]>(personalKey, []).flatMap(raw => {
		const ref = parseReference(raw, []);
		return ref ? [ref] : [];
	});
	function entry(label: string, icon: string, source?: ModuleReference) {
		const item = new TreeItem(label);
		item.iconPath = new ThemeIcon(icon);
		item.command = { command, title: label, arguments: [source] };
		item.description = source?.sourceKind;
		item.tooltip = source?.source;
		if (source) { item.contextValue = 'cloudforge.personalModule'; }
		return item;
	}
	async function open(raw?: unknown) {
		const initial = parseReference(raw, []);
		if (panel) {
			panel.reveal();
			if (initial) { await panel.webview.postMessage({ type: 'pickPersonal', initial }); }
			return;
		}
		const root = Uri.joinPath(context.extensionUri, 'media', 'studio');
		const pins = JSON.parse(Buffer.from(await workspace.fs.readFile(Uri.joinPath(root, 'moduleCatalogue.json'))).toString('utf8')) as ModulePin[];
		if (panel) { return; }
		const view = window.createWebviewPanel('cloudforge.modules', l10n.t('Modules'), ViewColumn.Active,
			{ enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [root] });
		panel = view;
		view.iconPath = Uri.joinPath(context.extensionUri, 'resources', 'modules', 'modules-mark-purple.svg');
		view.onDidDispose(() => { panel = undefined; });
		let busy = false;
		view.webview.onDidReceiveMessage(async (message: unknown) => {
			if (!message || typeof message !== 'object') { return; }
			const { type, reference, query } = message as Record<string, unknown>;
			if (type === 'closeLibrary') { view.dispose(); return; }
			if (type === 'libraryReady') {
				if (initial) { await view.webview.postMessage({ type: 'pickPersonal', initial }); }
				return;
			}
			if (type === 'searchReadyModules' && typeof query === 'string' && query.length <= 300) {
				const matches = await search(query).catch(() => []);
				await view.webview.postMessage({ type: 'readyModuleMatches', query, matches });
				return;
			}
			const ref = parseReference(reference, pins);
			if (!ref && (type === 'canvas' || type === 'file' || type === 'remember')) {
				void window.showWarningMessage(l10n.t('Check the module name, source and version, then try again.')); return;
			}
			if (!ref || busy || (type !== 'remember' && type !== 'canvas' && type !== 'file')) { return; }
			busy = true;
			try {
				if (type === 'remember' && ref.sourceKind !== 'Registry') {
					const list = saved();
					if (list.some(item => item.name === ref.name && item.source !== ref.source)) {
						if (!await window.showWarningMessage(l10n.t('Replace the saved source for {0}?', ref.name), { modal: true }, l10n.t('Replace'))) { return; }
					}
					await context.workspaceState.update(personalKey, [...list.filter(item => item.name !== ref.name), ref]);
					changes.fire();
					void window.showInformationMessage(l10n.t('Saved {0} in Modules for this workspace.', ref.name));
					return;
				}
				const graph = target();
				if (!graph) { void window.showWarningMessage(l10n.t('Open an editable architecture first.')); return; }
				if (graph.taken.includes(ref.name)) { void window.showWarningMessage(l10n.t('Choose a different Terraform name. This module name is already used.')); return; }
				if (type === 'canvas') {
					if (await window.showInformationMessage(l10n.t('Add {0} to {1}?', ref.name, graph.name), { modal: true, detail: ref.source + ' ' + ref.version }, l10n.t('Add to canvas'))) {
						const current = target();
						if (!current || current.id !== graph.id) { throw new Error(); }
						if (workspace.textDocuments.some(d => d.isDirty && /\.tf$/i.test(d.uri.path) && current.owns(d))) {
							void window.showWarningMessage(l10n.t('Save your Terraform edits before adding a module to the canvas.')); return;
						}
						current.add(ref);
					}
				} else if (type === 'file') {
					await insert(ref, pins.find(p => p.typeName === ref.source + '@' + ref.version), graph, target);
				}
			} catch {
				void window.showWarningMessage(l10n.t('The target changed or the edit failed. Check the open architecture and try again.'));
			} finally { busy = false; }
		});
		const uri = (file: string) => view.webview.asWebviewUri(Uri.joinPath(root, file)).toString();
		view.webview.html = buildStudioWebviewHtml({
			nonce: randomBytes(16).toString('base64'), cspSource: view.webview.cspSource,
			studioBaseUri: view.webview.asWebviewUri(root).toString(), scriptUri: uri('modules.js'), styleUri: uri('modules.css')
		});
	}

	context.subscriptions.push(changes, { dispose: () => panel?.dispose() },
		window.registerTreeDataProvider<TreeItem>('cloudforge.modules', {
			onDidChangeTreeData: changes.event, getTreeItem: item => item,
			getChildren: () => [entry(l10n.t('Browse and import modules'), 'search'),
				...saved().sort((a, b) => a.name.localeCompare(b.name)).map(item => entry(item.name, 'package', item))]
		}),
		commands.registerCommand(command, open),
		commands.registerCommand('cloudforge.removeModuleSource', async (item?: TreeItem) => {
			const ref = parseReference(item?.command?.arguments?.[0], []);
			if (!ref || !await window.showWarningMessage(l10n.t('Remove {0} from your saved modules? Files will stay unchanged.', ref.name), { modal: true }, l10n.t('Remove'))) { return; }
			await context.workspaceState.update(personalKey, saved().filter(entry => entry.name !== ref.name));
			changes.fire();
		}));
}

async function insert(ref: ModuleReference, pin: ModulePin | undefined, graph: Target, target: () => Target | undefined) {
	if (graph.busy) { void window.showWarningMessage(l10n.t('Save your canvas changes before inserting into a file.')); return; }
	const files = workspace.textDocuments.filter(doc => doc.uri.scheme === 'file' && /\.tf$/i.test(doc.uri.path) && graph.owns(doc));
	if (!files.length) { void window.showWarningMessage(l10n.t('Open a Terraform file in {0}, then choose Insert into file again.', graph.name)); return; }
	const pick = await window.showQuickPick(files.map(doc => ({ label: workspace.asRelativePath(doc.uri), doc })), { title: l10n.t('Insert module into an open Terraform file') });
	if (!pick) { return; }
	const { doc } = pick;
	const version = doc.version;
	const inputs: Record<string, string> = Object.create(null);
	for (const [key, field] of Object.entries(pin?.inputs ?? {})) {
		if (!field.required) { continue; }
		if (field.sensitive) { void window.showWarningMessage(l10n.t('Use the canvas to supply a sensitive variable.')); return; }
		const text = await window.showInputBox({
			title: ref.name + ' · ' + key, prompt: field.description?.slice(0, 260),
			placeHolder: field.type === 'string' ? l10n.t('Text without quotes') : l10n.t('Enter JSON for {0}', field.type ?? 'this input'),
			validateInput: text => inputLiteral(field.type, text) ? undefined : l10n.t('Enter a value matching the input type.')
		});
		if (text === undefined) { return; }
		inputs[key] = inputLiteral(field.type, text)!;
	}
	const block = moduleBlock(ref, inputs);
	if (!await window.showInformationMessage(l10n.t('Insert into {0}?', pick.label), { modal: true, detail: block }, l10n.t('Insert'))) { return; }
	const editor = await window.showTextDocument(doc, { preview: false });
	const now = target();
	if (!now || now.id !== graph.id || now.busy || now.taken.includes(ref.name) || !now.owns(doc) || doc.isClosed || editor.document !== doc || doc.version !== version) { throw new Error(); }
	const duplicate = new RegExp('^\\s*module\\s+"' + ref.name + '"', 'm');
	if (workspace.textDocuments.some(d => now.owns(d) && /\.tf$/i.test(d.uri.path) && duplicate.test(d.getText()))) {
		void window.showWarningMessage(l10n.t('This module name already exists in an open file.')); return;
	}
	const end = doc.lineAt(doc.lineCount - 1).range.end;
	if (!await editor.edit(edit => edit.insert(end, (doc.getText().trim() ? '\n\n' : '') + block))) { throw new Error(); }
}
