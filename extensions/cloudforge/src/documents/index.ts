/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { commands, env, l10n, Range, TabInputCustom, TabInputText, Uri, window, workspace, type ExtensionContext, type Tab } from 'vscode';
import type { FiledPaper, Paper } from '../aiStudio/designPapers.ts';
import { isDocumentTag, PAGE_TAG, type CanvasTag } from '../canvas/studioAi.ts';
import { CanvasLink } from './canvasLink.ts';
import { architecturesOf, architectureValue, docKindOf, documentMap, notePath, placeOf, readNotePath, requiredNotes, type CanvasNote } from './canvasPages.ts';
import { DocumentActions, PAGE_EDITOR, type PagePlace } from './documentActions.ts';
import { DocumentIndex } from './documentIndex.ts';
import { DocumentsView, nodeUri, type DocumentNode } from './documentsView.ts';
import { DocumentTabs, type DocumentsHost } from './documentTabs.ts';
import type { PageSummary } from './pageLibrary.ts';
import { nameOf, newPageText, pageBody, withBody } from './pageModel.ts';
import { typeOf } from './pageTypes.ts';
import { Meaning } from './meaning.ts';
import { PassageFinder, passagesText, type Passage } from './passages.ts';
import { explanationPage, explanationTitle, withNewBlocks, type DesignStory, type ExplainedFile } from '../learning/plainWords/explainDesign.ts';
import { PagePanes, type LinkNode } from './pagePanes.ts';
import { libraryViews, type FromCanvasPages, type LibraryViewId, type ToCanvasPages } from './pageProtocol.ts';

/** What the rest of CloudForge can do with the project documents. */
export interface ProjectDocuments {
	/** What a canvas asks about the pages it shows. `key` stands for its tab; without a message the tab is gone or starts again. */
	canvas(key: object, architecture: string, message?: FromCanvasPages, post?: (message: ToCanvasPages) => void): Promise<void>;
	/** Makes project pages of notes on a canvas that goes away. Gives the canvas back with its cards linked to them. */
	keepNotes(layout: Record<string, unknown>, notes: readonly CanvasNote[]): Promise<{ readonly layout: Record<string, unknown>; readonly kept: number }>;
	/** Pages name their architecture, so they follow when it gets another name. */
	architectureRenamed(before: string, after: string): Promise<void>;
	/** The architectures a page belongs to, in words for the AI. */
	place(path: string): string | undefined;
	/** Which pages and notes belong to which architecture, for the AI. */
	map(): Promise<string>;
	/** Writes the deployment guide of a template as a runbook. One with this title that is already there stays as it is. Gives the path back. */
	guide(title: string, service: string, body: string): Promise<{ readonly path: string; readonly written: boolean } | undefined>;
	/** Writes the page that explains an architecture. When it is there, only the part about the blocks is written again. `kept`: that part was taken out by hand. */
	explain(architecture: string, files: readonly ExplainedFile[], summary?: string, story?: DesignStory): Promise<{ readonly path: string; readonly state: 'new' | 'changed' | 'kept' } | undefined>;
	/** Makes the pages the AI wrote for an architecture. One with this title that is there already is only rewritten when `replace` is set. */
	addPapers(papers: readonly Paper[], architecture: string, replace: boolean): Promise<readonly FiledPaper[]>;
	/** Takes back pages that were made a moment ago. One that somebody wrote on since then stays. Gives back the paths that are gone. */
	withdrawPapers(papers: readonly FiledPaper[]): Promise<readonly string[]>;
	/** The pages of the project and the notes on its canvases, for "@" in the chat. */
	tags(): Promise<readonly CanvasTag[]>;
	open(path: string): Promise<void>;
	/** The parts of the pages that a question is about, best first. `about` are the refs of tags: a page or a note among them is sent whole. */
	passages(question: string, about: readonly string[], without?: string): Promise<readonly Passage[]>;
	/** Passages as the model reads them, each with its place and its architecture. */
	written(passages: readonly Passage[], max?: number): string | undefined;
}

/** Project documents: the list in the side panel, pages as tabs, and the tab with the work of the project. */
export function activateDocuments(context: ExtensionContext, host: DocumentsHost): ProjectDocuments {
	const index = new DocumentIndex(); const actions = new DocumentActions(index); const view = new DocumentsView(actions, context.workspaceState, host); const tabs = new DocumentTabs(context, actions, host); const link = new CanvasLink(actions, context.workspaceState); const panes = new PagePanes(context, actions, tabs);
	const tree = window.createTreeView('cloudforge.documents', { treeDataProvider: view, dragAndDropController: view, showCollapseAll: true, canSelectMany: false });
	const pageOf = (target: unknown): PageSummary | undefined => { const node = target as DocumentNode | undefined; if (node?.kind === 'page') { return index.page(node.page.path) ?? node.page; } const uri = target instanceof Uri ? target : tree.selection[0]?.kind === 'page' ? undefined : activePage(); const path = uri && index.pathOf(uri); const [selected] = tree.selection; return path ? index.page(path) : selected?.kind === 'page' ? selected.page : undefined; };
	const activePage = () => { const input = window.tabGroups.activeTabGroup.activeTab?.input as { uri?: Uri } | undefined; return input?.uri; };
	const count = () => { tree.message = index.full ? l10n.t('This project has more than 3,000 Markdown files. The first 3,000 are listed.') : undefined; void commands.executeCommand('setContext', 'cloudforge.documents.any', index.pages.length > 0); }; void index.ready.then(count);
	const showNote = async (note: Pick<CanvasNote, 'architecture' | 'ref'>, keep: boolean) => { if (!await host.showNote(note, keep)) { void window.showInformationMessage(l10n.t('The architecture {0} is not in this project any more.', note.architecture)); } };
	const command = (name: string, run: (...args: never[]) => unknown) => commands.registerCommand('cloudforge.documents.' + name, run as (...args: unknown[]) => unknown);
	const isView = (value: unknown): value is LibraryViewId => libraryViews.includes(value as LibraryViewId);
	context.subscriptions.push(index, tree, view, link, index.onDidChange(count), window.registerCustomEditorProvider(PAGE_EDITOR, tabs, { webviewOptions: { retainContextWhenHidden: true, enableFindWidget: true }, supportsMultipleEditorsPerDocument: true }),
		command('new', (target?: DocumentNode) => actions.createAndOpen(target?.kind === 'type' ? target.type : undefined, undefined, undefined, false, target?.kind === 'folder' ? target.path : undefined, target?.kind === 'architecture' && target.name ? target.name : undefined)), command('newWork', () => actions.createAndOpen('work')), command('daily', () => actions.daily()), command('search', () => { actions.search(); }),
		command('board', (target?: DocumentNode) => tabs.showLibrary('board', target?.kind === 'type' ? target.type : 'work')), command('notes', () => tabs.showLibrary('notes')), command('fleeting', () => actions.createAndOpen('fleeting')),
		command('continueNote', async (target?: unknown) => { const page = pageOf(target); if (page) { await actions.continueNote(page.path); } }), command('keepNote', async (target?: unknown) => { const page = pageOf(target); if (page) { await actions.keepNote(page.path); } }),
		command('newFolder', async (target?: DocumentNode) => { const path = await actions.newFolder(target?.kind === 'folder' ? target.path : undefined); if (path) { view.group('folder'); await Promise.resolve(tree.reveal({ kind: 'folder', path }, { select: true, focus: true })).catch(() => undefined); } }),
		command('move', async (target?: unknown) => { const node = target as DocumentNode | undefined; const path = node?.kind === 'folder' ? node.path : pageOf(target)?.path; if (path) { await actions.move(path); } }),
		command('graph', () => tabs.showLibrary('graph')), command('show', (wanted?: unknown) => tabs.showLibrary(isView(wanted) ? wanted : 'table')),
		command('goTo', async (path: unknown, place?: PagePlace) => {
			const note = typeof path === 'string' ? readNotePath(path) : undefined; if (note) { await showNote(note, false); return; }
			const uri = typeof path === 'string' ? index.uriOf(path) : undefined; if (!uri || typeof path !== 'string') { return; } const { input } = window.tabGroups.activeTabGroup.activeTab ?? {};
			// A page that is open as text goes to the line of the heading there.
			if (place && 'index' in place && input instanceof TabInputText && input.uri.toString() === uri.toString()) { const line = index.headings(path)[place.index]?.line; if (line !== undefined) { await window.showTextDocument(uri, { selection: new Range(line, 0, line, 0) }); } return; }
			await actions.open(path, place ? { place } : {});
		}),
		command('make', (name: unknown) => typeof name === 'string' ? actions.createAndOpen(undefined, name) : undefined), command('showResource', (address: unknown) => typeof address === 'string' ? tabs.reveal(address) : undefined), command('link', (node?: LinkNode) => panes.link(node)),
		command('moveLinks', () => panes.move('links')), command('moveOutline', () => panes.move('outline')), command('moveGraph', () => panes.move('graph')), command('resetPanes', () => panes.reset()),
		command('groupByFolder', () => { view.group('folder'); }), command('groupByType', () => { view.group('type'); }), command('groupByTag', () => { view.group('tag'); }), command('groupByArchitecture', () => { view.group('architecture'); }),
		command('showNote', (node?: DocumentNode) => node?.kind === 'note' ? showNote(node.note, false) : undefined), command('keepCanvasNote', (node?: DocumentNode) => node?.kind === 'note' ? showNote(node.note, true) : undefined),
		command('open', async (target?: unknown) => { const page = pageOf(target); if (page) { await actions.open(page.path, { preview: true }); } else if (target instanceof Uri) { await commands.executeCommand('vscode.openWith', target, PAGE_EDITOR); } }), command('openBeside', async (target?: unknown) => { const page = pageOf(target); if (page) { await actions.open(page.path, { beside: true }); } }),
		command('openText', async (target?: unknown) => { const page = pageOf(target); if (page) { await actions.open(page.path, { asText: true }); } }),
		command('rename', async (target?: unknown) => { const node = target as DocumentNode | undefined; if (node?.kind === 'folder') { await actions.renameFolder(node.path); return; } const page = pageOf(target); if (!page) { return; } const title = await window.showInputBox({ title: l10n.t('Rename “{0}”', page.title), value: page.title, prompt: l10n.t('The file gets the same name, and links to the page follow.'), validateInput: value => !value.trim() ? l10n.t('Type a title.') : value.length > 200 ? l10n.t('Keep the title under 200 characters.') : undefined }); if (title) { await actions.rename(page, title); } }),
		command('delete', async (target?: unknown) => { const node = target as DocumentNode | undefined; if (node?.kind === 'folder') { await actions.removeFolder(node.path); return; } const page = pageOf(target); if (page) { await actions.remove(page); } }), command('send', async (target?: unknown) => { const page = pageOf(target); if (page) { await tabs.send(page.path); } }),
		command('ask', async (target?: unknown) => { const page = pageOf(target); if (page) { await actions.ask(page.path); } }), command('copyLink', async (target?: unknown) => { const page = pageOf(target); if (page) { await env.clipboard.writeText(`[[${nameOf(page.path)}]]`); } }),
		command('reveal', async (target?: unknown) => { const page = pageOf(target); const uri = page ? index.uriOf(page.path) : nodeUri(index, target as DocumentNode); if (uri) { await commands.executeCommand('revealInExplorer', uri); } }),
		command('templates', async () => { const { home } = index; if (!home) { return; } const type = await actions.pickType(l10n.t('Change what a new page starts with')); if (!type) { return; } const uri = index.uriOf(`${index.folder}/templates/${type.label}.md`); if (!uri) { return; } if (!await workspace.fs.stat(uri).then(() => true, () => false)) { await workspace.fs.writeFile(uri, new TextEncoder().encode(newPageText(type.label, { type: type.id }, type.body))); } await commands.executeCommand('vscode.openWith', uri, PAGE_EDITOR); }),
	);
	context.subscriptions.push(...pageTabsAfterRename());
	// The page of the tab in front is shown in the list too.
	const follow = () => {
		const uri = activePage(); const path = uri && index.pathOf(uri); const page = path === undefined ? undefined : index.page(path); const [selected] = tree.selection;
		if (page && tree.visible && !(selected?.kind === 'page' && selected.page.path === page.path)) { void Promise.resolve(tree.reveal(view.nodeOf(page), { select: true, focus: false })).catch(() => undefined); }
	};
	// A page that was only just made is in the list after the next scan.
	context.subscriptions.push(window.tabGroups.onDidChangeTabs(follow), index.onDidChange(follow), tree.onDidChangeVisibility(follow));
	const finder = new PassageFinder(); let model: Promise<Meaning | undefined> | undefined;
	// Read at the first question. Without it the search goes by words alone.
	const loadMeaning = () => model ??= Promise.resolve(workspace.fs.readFile(Uri.joinPath(context.extensionUri, 'search', 'potion-base-8M.bin'))).then(file => new Meaning(file)).catch(error => { console.warn('CloudForge searches documents by words only:', error); return undefined; });
	return {
		tags: async () => { await index.ready; return [...index.pages.map(page => ({ ref: PAGE_TAG + page.path, name: page.title.slice(0, 200), kind: `${typeOf(page.type).label} · ${page.path}`.slice(0, 700) })), ...host.notes().filter(note => !note.sticky).map(note => ({ ref: notePath(note), name: note.title.slice(0, 200), kind: l10n.t('Note on the canvas {0}', note.architecture) }))]; },
		passages: async (question, tagged, without) => {
			await index.ready; const about = tagged.filter(ref => !isDocumentTag({ ref })); const meaning = question.trim() ? await loadMeaning() : undefined; const names = host.architectures(); const written = without === undefined ? undefined : index.page(without);
			// A page that is written on may be about another architecture than the one on the canvas.
			const own = written ? architecturesOf(written) : []; const near = own.find(name => name.toLowerCase() === names.open?.toLowerCase()) ?? own[0] ?? names.open; const notes = host.notes(); const required = requiredNotes(notes, about, names.open); const sent = new Set(required.map(item => item.path));
			// Sticky notes of one canvas are short, and only say something together.
			const sticky = names.here.flatMap(architecture => { const own = notes.filter(note => note.sticky && note.architecture === architecture); return own.length ? [{ path: notePath({ architecture, ref: own[0].ref }), title: l10n.t('Sticky notes of {0}', architecture), text: own.map(note => '- ' + note.body.replace(/\s*\n\s*/g, ' ')).join('\n'), architectures: [architecture] }] : []; });
			const pages = [...index.pages.map(page => ({ path: page.path, title: page.title, text: index.text(page.path) ?? '', resources: page.resources, links: page.links, architectures: architecturesOf(page) })), ...notes.filter(note => !note.sticky).map(note => ({ path: notePath(note), title: note.title, text: note.body, resources: note.about ? [note.about] : [], architectures: [note.architecture] })), ...sticky];
			// A tagged card that shows a project page: the page itself is what the question is about.
			const shown = about.flatMap(ref => { const file = host.pageOn(ref); const page = file === undefined ? undefined : link.page(file); const text = page && index.text(page.path); return page && text !== undefined ? [{ path: page.path, title: page.title, heading: '', line: 1, text, score: Infinity, architectures: architecturesOf(page) }] : []; }); 
			// Pages and notes a person added with "@".
			for (const ref of tagged) {
				const path = ref.startsWith(PAGE_TAG) ? ref.slice(PAGE_TAG.length) : undefined; const page = path === undefined ? undefined : index.page(path); const text = page && index.text(page.path); const note = path === undefined ? notes.find(item => notePath(item) === ref) : undefined; const known = page?.path ?? ref; if (sent.has(known) || shown.some(item => item.path === known)) { continue; }
				if (page && text !== undefined) { shown.push({ path: page.path, title: page.title, heading: '', line: 1, text, score: Infinity, architectures: architecturesOf(page) }); } else if (note) { shown.push({ path: ref, title: note.title, heading: '', line: 1, text: note.body, score: Infinity, architectures: [note.architecture] }); }
			}
			for (const item of shown) { sent.add(item.path); }
			return [...shown, ...required, ...finder.find(pages.filter(page => !sent.has(page.path)), question, { ...(meaning ? { meaning } : {}), about, without, ...(near === undefined ? {} : { open: near }) })];
		},
		written: (passages, max) => { const names = host.architectures(); return passagesText(passages, max, ({ architectures }) => placeOf(architectures ?? [], names)); },
		place: path => { const page = index.page(path); return page && placeOf(architecturesOf(page), host.architectures()); },
		map: async () => { await index.ready; return documentMap(index.pages.map(page => ({ path: page.path, title: page.title, type: page.type, architectures: architecturesOf(page) })), host.notes(), host.architectures()); },
		canvas: async (key, architecture, message, post) => { if (message && post) { await link.hear(key, architecture, message, post); } else { link.close(key); } },
		keepNotes: (layout, notes) => link.keepNotes(layout, notes),
		architectureRenamed: (before, after) => link.renamed(before, after),
		open: path => actions.open(path),
		addPapers: async (papers, architecture, replace) => {
			await index.ready; const filed: FiledPaper[] = [];
			for (const { type: id, title, body } of papers) {
				const type = typeOf(id); const named = index.pages.filter(page => page.type === type.id && page.title.toLowerCase() === title.toLowerCase());
				// The same title in another architecture is another page.
				const known = named.find(page => { const names = architecturesOf(page); return !names.length || names.some(name => name.toLowerCase() === architecture.toLowerCase()); });
				if (known) { const done = replace && await actions.change(known.path, text => withBody(text, body)); filed.push({ title, path: known.path, file: link.fileOf(known.path), kind: docKindOf(type.id), body, state: done ? 'changed' : 'kept' }); continue; }
				const path = await actions.create(type, title, architecture ? { architecture: architectureValue(architecture) } : {}, body); if (!path) { break; }
				filed.push({ title, path, file: link.fileOf(path), kind: docKindOf(type.id), body, state: 'new' });
			}
			await index.knows(filed.map(paper => paper.path)); return filed;
		},
		withdrawPapers: async papers => {
			const gone: string[] = [];
			for (const { path, body, state } of papers) {
				const uri = index.uriOf(path); if (state !== 'new' || !uri) { continue; }
				try { const document = await workspace.openTextDocument(uri); if (document.isDirty || pageBody(document.getText()) !== pageBody(body)) { continue; } await workspace.fs.delete(uri, { useTrash: true }); gone.push(path); } catch { /* Somebody moved it or took it away already. */ }
			}
			return gone;
		},
		explain: async (architecture, files, summary, story) => {
			await index.ready; const type = typeOf('explanation'); const title = explanationTitle(architecture);
			const notes = Object.fromEntries(host.notes().flatMap(note => note.architecture === architecture && note.about ? [[note.about, note.body]] : []));
			const known = index.pages.find(page => page.type === type.id && page.title.toLowerCase() === title.toLowerCase());
			if (!known) { const path = await actions.create(type, title, { architecture: architectureValue(architecture) }, explanationPage(architecture, files, notes, summary, story)); return path ? { path, state: 'new' } : undefined; }
			let kept = false; await actions.change(known.path, text => { const body = withNewBlocks(pageBody(text), files, notes); kept = body === undefined; return body === undefined ? text : withBody(text, body); });
			return { path: known.path, state: kept ? 'kept' : 'changed' };
		},
		guide: async (title, service, body) => {
			await index.ready; const type = typeOf('runbook'); const known = index.pages.find(page => page.type === type.id && page.title.toLowerCase() === title.toLowerCase());
			if (known) { return { path: known.path, written: false }; }
			const path = await actions.create(type, title, { service }, body); return path ? { path, written: true } : undefined;
		},
	};
}

/** VS Code opens a renamed Markdown file as text. A file that was open as a page stays open as a page. */
function pageTabsAfterRename() {
	const tabsOf = (test: (tab: Tab) => boolean) => window.tabGroups.all.flatMap(group => group.tabs.filter(test).map(tab => ({ tab, column: group.viewColumn, active: tab.isActive, front: group.isActive && tab.isActive })));
	const pages = new Map<string, readonly number[]>();
	return [
		workspace.onWillRenameFiles(({ files }) => {
			for (const { oldUri, newUri } of files) {
				// The file itself, or a page inside a folder that moves.
				for (const { tab, column } of tabsOf(tab => tab.input instanceof TabInputCustom && tab.input.viewType === PAGE_EDITOR)) { const uri = (tab.input as TabInputCustom).uri; const inside = uri.path === oldUri.path ? '' : uri.path.startsWith(oldUri.path + '/') ? uri.path.slice(oldUri.path.length) : undefined; if (inside !== undefined) { const to = newUri.with({ path: newUri.path + inside }).toString(); pages.set(to, [...pages.get(to) ?? [], column]); } }
			}
		}),
		workspace.onDidRenameFiles(async ({ files }) => {
			for (const [key, columns] of [...pages]) {
				const newUri = Uri.parse(key, true); if (!files.some(file => newUri.path === file.newUri.path || newUri.path.startsWith(file.newUri.path + '/'))) { continue; } pages.delete(key);
				const isText = (tab: Tab) => tab.input instanceof TabInputText && tab.input.uri.toString() === newUri.toString();
				for (const { tab, column, active, front } of tabsOf(isText).filter(item => columns.includes(item.column))) {
					if (active) { await commands.executeCommand('vscode.openWith', newUri, PAGE_EDITOR, { viewColumn: column, preserveFocus: !front, preview: tab.isPreview }); }
					const left = tabsOf(isText).find(item => item.column === column)?.tab; if (left) { await window.tabGroups.close(left, true); }
				}
			}
		}),
	];
}
export type { DocumentsHost };
