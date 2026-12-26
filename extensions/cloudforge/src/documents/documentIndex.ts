/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The project's documents: every Markdown file of the open folders, read once and kept up to date. A file that is
// open and not saved yet counts with the text in the editor.

import { EventEmitter, FileType, RelativePattern, Uri, workspace, type Disposable, type TextDocument } from 'vscode';
import { folderOf, listOf, propertyOf } from './pageModel.ts';
import { pageAround, type PageAround } from './pageAround.ts';
import { pageLibrary, readFile, type PageSummary, type ReadFile } from './pageLibrary.ts';
import type { PageHeading, PageNames } from './pageModel.ts';

const PAGES = '**/*.{md,markdown}'; const LEFT_OUT = '**/{node_modules,.git,.cloudforge-deleted,.terraform,.terragrunt-cache,.venv,venv,vendor,dist,out,build,target}/**';
const skipped = /(?:^|\/)(?:node_modules|\.git|\.cloudforge-deleted|\.terraform|\.terragrunt-cache|\.venv|venv|vendor|dist|out|build|target)\//; const MAX_FILES = 3000; const MAX_BYTES = 1_000_000; const MAX_FOLDERS = 500; const MAX_DEPTH = 8;

/** The folder for documents, inside the project. */
export function documentsFolder(): string {
	const set = workspace.getConfiguration('cloudforge').get<string>('documents.folder', 'docs').trim().replace(/\\/g, '/').replace(/^(?:\.?\/)+|\/+$/g, '');
	return set && !set.split('/').some(part => part === '..' || !part) && !/[<>:"|?*]/.test(set) ? set : 'docs';
}

export class DocumentIndex implements Disposable {
	private readonly files = new Map<string, ReadFile>(); private readonly uris = new Map<string, Uri>(); private built: { pages: PageSummary[]; names: PageNames } | undefined; private byPath = new Map<string, PageSummary>();
	private readonly changed = new EventEmitter<void>(); readonly onDidChange = this.changed.event; private readonly parts: Disposable[] = [this.changed]; private timer: ReturnType<typeof setTimeout> | undefined; private scanning = 0; private homeFolder: Uri | undefined;
	/** Done once every file has been read for the first time. */ ready: Promise<void>;
	/** There are more pages than CloudForge lists. */ full = false;
	private made: readonly string[] = []; private folderWatch: Disposable | undefined; private folderTimer: ReturnType<typeof setTimeout> | undefined; private watched = '';

	constructor() {
		const watcher = workspace.createFileSystemWatcher(PAGES); const project = workspace.createFileSystemWatcher('**/cloudforge.project.json');
		const later = (document: TextDocument) => { if (this.isPage(document.uri)) { this.put(document.uri, document.getText()); } };
		this.parts.push(watcher, project, watcher.onDidCreate(uri => { void this.read(uri); }), watcher.onDidChange(uri => { void this.read(uri); }), watcher.onDidDelete(uri => { this.drop(uri); }), project.onDidCreate(() => { void this.findHome(); }), project.onDidDelete(() => { void this.findHome(); }),
			workspace.onDidChangeTextDocument(event => { if (event.contentChanges.length) { later(event.document); } }), workspace.onDidChangeWorkspaceFolders(() => { this.ready = this.scan(); }),
			workspace.onDidChangeConfiguration(event => { if (event.affectsConfiguration('cloudforge.documents')) { void this.readFolders(); this.tell(); } }));
		this.ready = this.scan();
	}
	dispose(): void { clearTimeout(this.timer); clearTimeout(this.folderTimer); this.folderWatch?.dispose(); this.scanning++; for (const part of this.parts) { part.dispose(); } }

	private isPage(uri: Uri) { const path = this.pathOf(uri); return !!path && /\.(?:md|markdown)$/i.test(path) && !skipped.test(path); }
	pathOf(uri: Uri): string | undefined { return workspace.getWorkspaceFolder(uri) ? workspace.asRelativePath(uri, (workspace.workspaceFolders?.length ?? 0) > 1) : undefined; }
	/** The place of a path that a page, a link or the side panel names. It never leaves the open folders. */
	uriOf(path: string): Uri | undefined {
		const known = this.uris.get(path); if (known) { return known; } const folders = workspace.workspaceFolders ?? []; const parts = path.split('/').filter(Boolean); if (!parts.length || parts.some(part => part === '..' || part === '.')) { return undefined; }
		if (folders.length < 2) { return folders[0] && Uri.joinPath(folders[0].uri, ...parts); } const folder = folders.find(item => item.name === parts[0]); return folder && Uri.joinPath(folder.uri, ...parts.slice(1));
	}
	/** Where new documents go: the folder of the CloudForge project, or else the first one that is open. */
	get home(): Uri | undefined { return this.homeFolder ?? workspace.workspaceFolders?.[0]?.uri; }
	/** That folder as it appears in front of the paths of its pages. */
	get homePath(): string { const folder = this.home && workspace.getWorkspaceFolder(this.home); if (!folder || !this.home) { return ''; } const inside = this.home.path.slice(folder.uri.path.length).replace(/^\//, ''); return [(workspace.workspaceFolders?.length ?? 0) > 1 ? folder.name : '', inside].filter(Boolean).join('/'); }
	get folder(): string { return [this.homePath, documentsFolder()].filter(Boolean).join('/'); }

	private async findHome(): Promise<void> {
		const found = await workspace.findFiles('**/cloudforge.project.json', LEFT_OUT, 20); const nearest = found.sort((a, b) => a.path.length - b.path.length)[0]; const next = nearest && Uri.joinPath(nearest, '..'); if (next?.toString() !== this.homeFolder?.toString()) { this.homeFolder = next; this.tell(); }
		await this.readFolders();
	}

	/** Every folder that holds a page, and the ones below the documents folder that are still empty. */
	get folders(): readonly string[] {
		const all = new Set(this.made); for (const { path } of this.pages) { for (let folder = folderOf(path); folder && !all.has(folder); folder = folderOf(folder)) { all.add(folder); } } return [...all].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
	}
	/** Reads which folders there are. Pictures and page templates have folders of their own, which are not for pages. */
	async readFolders(): Promise<void> {
		const top = this.folder; const root = this.uriOf(top); if (!root) { this.made = []; return; } this.watchFolders(root); const found: string[] = [];
		const read = async (path: string, depth: number): Promise<void> => {
			const uri = this.uriOf(path); if (!uri || depth > MAX_DEPTH || found.length >= MAX_FOLDERS) { return; } let inside: [string, FileType][]; try { inside = await workspace.fs.readDirectory(uri); } catch { return; } found.push(path);
			for (const [name, type] of inside) { const next = path + '/' + name; if (type === FileType.Directory && name[0] !== '.' && !skipped.test(next + '/') && next !== top + '/assets' && next !== top + '/templates') { await read(next, depth + 1); } }
		};
		await read(top, 0); if (this.folder !== top || found.join('\n') === this.made.join('\n')) { return; }
		// A folder that moved or went away brings no news of the files in it, so they are read again.
		const first = !this.made.length; this.made = found; this.tell(); if (!first) { void this.scan(); }
	}
	private watchFolders(root: Uri): void {
		if (this.watched === root.toString()) { return; } this.watched = root.toString(); this.folderWatch?.dispose(); const watcher = workspace.createFileSystemWatcher(new RelativePattern(root, '**'), false, true, false); this.folderWatch = watcher;
		const later = () => { clearTimeout(this.folderTimer); this.folderTimer = setTimeout(() => { void this.readFolders(); }, 300); }; watcher.onDidCreate(later); watcher.onDidDelete(later);
	}
	private async scan(): Promise<void> {
		const run = ++this.scanning; await this.findHome(); const found: Uri[] = []; for (const folder of workspace.workspaceFolders ?? []) { if (found.length <= MAX_FILES) { found.push(...await workspace.findFiles(new RelativePattern(folder, PAGES), LEFT_OUT, MAX_FILES + 1 - found.length)); } } if (run !== this.scanning) { return; }
		this.full = found.length > MAX_FILES; const seen = new Set(found.slice(0, MAX_FILES).map(uri => this.pathOf(uri))); for (const path of [...this.files.keys()]) { if (!seen.has(path)) { this.files.delete(path); this.uris.delete(path); } }
		for (let at = 0; at < Math.min(found.length, MAX_FILES) && run === this.scanning; at += 40) { await Promise.all(found.slice(at, Math.min(at + 40, MAX_FILES)).map(uri => this.read(uri))); } this.tell();
	}
	private async read(uri: Uri): Promise<void> {
		if (!this.isPage(uri)) { return; } const open = workspace.textDocuments.find(document => document.uri.toString() === uri.toString());
		try {
			const stat = await workspace.fs.stat(uri); if (stat.type & FileType.Directory || stat.size > MAX_BYTES) { this.drop(uri); return; }
			this.put(uri, open?.isDirty ? open.getText() : new TextDecoder().decode(await workspace.fs.readFile(uri)), { created: stat.ctime, updated: stat.mtime });
		} catch { this.drop(uri); }
	}
	private put(uri: Uri, text: string, times?: { created: number; updated: number }): void {
		const path = this.pathOf(uri); if (!path) { return; } const before = this.files.get(path); if (!before && this.files.size >= MAX_FILES || text.length > MAX_BYTES) { return; }
		if (before?.text === text && (!times || before.updated === times.updated)) { return; } this.files.set(path, readFile({ path, text, created: times?.created ?? before?.created ?? Date.now(), updated: times?.updated ?? Date.now() })); this.uris.set(path, uri); this.tell();
	}
	/** Reads pages that were only just made, so that they are there before the news of them arrives. */
	async knows(paths: readonly string[]): Promise<void> { await Promise.all(paths.map(path => { const uri = this.files.has(path) ? undefined : this.uriOf(path); return uri && this.read(uri); })); }
	private drop(uri: Uri): void { const path = this.pathOf(uri); if (path && this.files.delete(path)) { this.uris.delete(path); this.tell(); } }
	private tell(): void { this.built = undefined; clearTimeout(this.timer); this.timer = setTimeout(() => this.changed.fire(), 150); }

	private get library() {
		if (!this.built) {
			this.built = pageLibrary([...this.files.values()].filter(file => !file.path.startsWith(this.folder + '/templates/')), this.folder);
			// A date in the page counts over the date of the file, which changes when a project is cloned.
			this.built.pages = this.built.pages.map(page => { const made = Date.parse(String(listOf(propertyOf(page, 'created'))[0] ?? '')); return Number.isNaN(made) ? page : { ...page, created: made }; }); this.byPath = new Map(this.built.pages.map(page => [page.path, page]));
		}
		return this.built;
	}
	get pages(): readonly PageSummary[] { return this.library.pages; }
	get names(): PageNames { return this.library.names; }
	page(path: string): PageSummary | undefined { return this.library && this.byPath.get(path); }
	find(name: string, from = ''): PageSummary | undefined { const path = this.names.find({ kind: 'page', target: name, wiki: true }, from); return path === undefined ? undefined : this.page(path); }
	text(path: string): string | undefined { return this.files.get(path)?.text; }
	around(page: PageSummary): PageAround { return pageAround(page, this.files, this.pages, this.names); }
	headings(path: string): readonly PageHeading[] { return this.files.get(path)?.read.headings ?? []; }
	/** The project's own start for a type of page, from `docs/templates`. */
	template(label: string): string | undefined { const wanted = `${this.folder}/templates/${label}.md`.toLowerCase(); return [...this.files.values()].find(file => file.path.toLowerCase() === wanted)?.text; }
}
