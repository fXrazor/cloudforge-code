/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import {
	commands, Disposable, l10n, TabInputCustom, TabInputText, TabInputWebview, Uri, window, workspace,
	type CustomDocument, type ExtensionContext, type Tab,
} from 'vscode';
import { sanitizeRemoteUrl, type ProjectResult } from '../project/model';
import { relativeTo } from '../sharing/projectRepository';
import { SKETCH_FILE_EXTENSION } from '../sketches/sketchFile';
import {
	findProjectFile, isInGit, isProjectFile, newProjectFileId, projectFileName, projectTarget, PROJECT_FILE_EXTENSION, readProjectFile, writeProjectFile,
	type ProjectFile, type ProjectFileProblem,
} from './projectFile';
import { describeTab, describeWindow, LAYOUT_PAGES, parseWindowLayout, sameTab, type LayoutTab, type OpenTab, type WindowLayout } from './windowLayout';

/** The window as it was last seen on this computer, and the project file it belongs to. */
const WINDOW_KEY = 'cloudforge.projectWindow';
/** Project folders on this computer by the id in their project file. */
const KNOWN_KEY = 'cloudforge.projectFolders';
const MAX_KNOWN = 100;
const SAVE_DELAY_MS = 1500;

export interface ProjectFilesHost {
	project(): ProjectResult | undefined;
	projectFolder(): Uri | undefined;
	activeArchitectureId(): string | undefined;
	openArchitecture(architectureId: string): Promise<boolean>;
	openTarget(target: Uri, title: string): Promise<boolean>;
	/** Architectures with a canvas tab, by name. */
	canvasNames(): readonly string[];
	openCanvasIn(column: number, architectureId: string, open: () => Promise<boolean>): Promise<boolean>;
	/** Where this project is shared. */
	repository(): string | undefined;
	openRepository(address: string): Promise<void>;
	/** Writes how each canvas is arranged into the project folder, where it is not there yet. */
	keepCanvasLayouts(project: ProjectResult): void;
}

interface RememberedWindow {
	readonly fileHash?: string;
	readonly layout: WindowLayout;
}

function problemText(problem: ProjectFileProblem, name: string): string {
	switch (problem) {
		case 'missing': return l10n.t('{0} was moved or deleted.', name);
		case 'newer': return l10n.t('{0} was made by a newer version of CloudForge. Update CloudForge to open it.', name);
		case 'invalid': return l10n.t('{0} is not a CloudForge project file, or it is damaged. Open the project folder instead.', name);
		default: return l10n.t('CloudForge could not read or write {0}. Check that the folder is there and that you may change it.', name);
	}
}

const samePath = (a: string, b: string): boolean => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;

/**
 * The project file of the open project (`Shop.cfproject`), and the window layout it opens with.
 *
 * The layout is always kept on this computer. It goes into the file as you work, except when Git keeps
 * the project: then every moved tab would be a change to share, so the file is written on request only.
 */
export class ProjectFiles implements Disposable {
	private readonly disposables: Disposable[] = [];
	private timer: ReturnType<typeof setTimeout> | undefined;
	private following = false;
	private restoring = false;
	private restored = false;
	private savesItself = false;
	private saving: Promise<unknown> = Promise.resolve();

	constructor(private readonly context: ExtensionContext, private readonly host: ProjectFilesHost) {
		const changed = () => this.changed();
		this.disposables.push(
			window.tabGroups.onDidChangeTabs(changed),
			window.tabGroups.onDidChangeTabGroups(changed),
			window.onDidChangeWindowState(changed),
			// The desktop calls this when a side bar or the panel opens, closes or shows another view.
			commands.registerCommand('_cloudforge.windowLayoutChanged', changed),
			commands.registerCommand('cloudforge.saveProjectFile', () => this.saveNow()),
			commands.registerCommand('cloudforge.restoreProjectLayout', () => this.restoreSaved()),
			commands.registerCommand('cloudforge.openProjectFile', (uri?: unknown) => this.open(uri instanceof Uri ? uri : undefined)),
			// The file has no editor of its own: its tab hands over to the project and closes.
			window.registerCustomEditorProvider('cloudforge.projectFile', {
				openCustomDocument: (uri): CustomDocument => ({ uri, dispose() { } }),
				resolveCustomEditor: (document, panel) => {
					panel.dispose();
					void this.open(document.uri);
				},
			}),
		);
	}

	dispose(): void {
		clearTimeout(this.timer);
		Disposable.from(...this.disposables).dispose();
	}

	/**
	 * The first time CloudForge runs, Windows can hand it a file before the window knows this extension's
	 * file types, and the file then shows as text. Opens those the way they are meant to be opened.
	 */
	async takeOverTextTabs(): Promise<void> {
		if (workspace.workspaceFolders?.length) {
			return; // inside a project, somebody chose to read the text
		}
		for (const tab of window.tabGroups.all.flatMap(group => group.tabs)) {
			const uri = tab.input instanceof TabInputText && !tab.isDirty ? tab.input.uri : undefined;
			const command = uri && isProjectFile(uri.path) ? 'cloudforge.openProjectFile' : uri?.path.toLowerCase().endsWith(SKETCH_FILE_EXTENSION) ? 'cloudforge.openSketch' : undefined;
			if (command) {
				await window.tabGroups.close(tab);
				await commands.executeCommand(command, uri);
			}
		}
	}

	// ----- Opening -----

	async open(uri?: Uri): Promise<void> {
		const target = uri ?? (await window.showOpenDialog({
			title: l10n.t('Open CloudForge Project'),
			openLabel: l10n.t('Open Project'),
			canSelectMany: false,
			filters: { [l10n.t('CloudForge Project')]: [PROJECT_FILE_EXTENSION.slice(1), 'code-workspace'] },
		}))?.[0];
		if (!target || target.scheme !== 'file') {
			return;
		}
		if (!isProjectFile(target.fsPath)) {
			await this.host.openTarget(target, l10n.t('Open CloudForge Project'));
			return;
		}
		const name = basename(target.fsPath);
		const read = await readProjectFile(target.fsPath);
		const project = typeof read === 'string' ? undefined : read.project;
		// A damaged file in its own project folder still opens that project.
		const beside = await projectTarget(dirname(target.fsPath), project?.workspace);
		if (beside) {
			await this.openProject(Uri.file(beside), dirname(target.fsPath));
			return;
		}
		if (!project) {
			void window.showErrorMessage(problemText(read as ProjectFileProblem, name));
			return;
		}
		// Copied out of its folder: to the desktop, or from someone's message.
		const folder = this.context.globalState.get<Record<string, string>>(KNOWN_KEY, {})[project.id];
		const known = folder ? await projectTarget(folder, project.workspace) : undefined;
		if (folder && known) {
			await this.openProject(Uri.file(known), folder);
			return;
		}
		await this.locate(project);
	}

	private async openProject(target: Uri, folder: string): Promise<void> {
		const current = this.host.project() && this.host.projectFolder();
		if (current && samePath(current.fsPath, folder)) {
			const restore = l10n.t('Restore Saved Layout');
			if (await window.showInformationMessage(l10n.t('{0} is already open in this window.', this.host.project()!.displayName), restore) === restore) {
				await this.restoreSaved();
			}
			return;
		}
		await this.host.openTarget(target, l10n.t('Open CloudForge Project'));
	}

	/** The file is here, its project is not: point to the folder, or download it from where it is shared. */
	private async locate(project: ProjectFile): Promise<void> {
		const choose = l10n.t('Choose Its Folder…');
		const download = l10n.t('Download It');
		const choice = await window.showInformationMessage(
			l10n.t('Where is {0}?', project.name),
			{
				modal: true,
				detail: project.repository
					? l10n.t('This file opens the project, but the project is not on this computer yet. It is shared at:\n\n{0}\n\nOnly download it if you know who sent you the file.', project.repository)
					: l10n.t('This file opens the project, but it is not in the project folder. Choose the folder, or ask for the whole folder if someone sent you only this file.'),
			},
			...(project.repository ? [download, choose] : [choose]),
		);
		if (choice === download && project.repository) {
			await this.host.openRepository(project.repository);
			return;
		}
		if (choice !== choose) {
			return;
		}
		const folder = (await window.showOpenDialog({ title: l10n.t('Where is {0}?', project.name), openLabel: l10n.t('Open Project'), canSelectFiles: false, canSelectFolders: true, canSelectMany: false }))?.[0];
		if (!folder) {
			return;
		}
		const target = await projectTarget(folder.fsPath, project.workspace);
		if (target) {
			await this.host.openTarget(Uri.file(target), l10n.t('Open CloudForge Project'));
		} else {
			void window.showErrorMessage(l10n.t('{0} is not a CloudForge project folder. Choose the folder that has cloudforge.project.json in it.', basename(folder.fsPath)));
		}
	}

	// ----- Putting the window back -----

	/** The project was opened: puts its tabs and side bars back. Returns true when it opened an architecture. */
	async restore(project: ProjectResult): Promise<boolean> {
		const folder = this.host.projectFolder();
		if (!folder || this.restored) {
			return false; // once per window: a reconnect must not move tabs back
		}
		this.restored = true;
		const remembered = this.remembered();
		const path = await findProjectFile(folder.fsPath, project.displayName);
		const read = path ? await readProjectFile(path) : undefined;
		const saved = read && typeof read !== 'string' ? read : undefined;
		// The file wins when it came from somewhere else since. In Git it can hold another person's layout,
		// so there it only decides the first time.
		const fromFile = saved?.project.layout && saved.hash !== remembered?.fileHash && (!remembered || !await isInGit(folder.fsPath));
		const layout = fromFile ? saved.project.layout : remembered?.layout;
		if (!layout) {
			return false;
		}
		return this.apply(project, folder, layout, !!fromFile);
	}

	private async restoreSaved(): Promise<void> {
		const project = this.host.project();
		const folder = this.host.projectFolder();
		const path = project && folder && await findProjectFile(folder.fsPath, project.displayName);
		const read = path ? await readProjectFile(path) : undefined;
		if (!project || !folder || !read || typeof read === 'string' || !read.project.layout) {
			void window.showInformationMessage(!project
				? l10n.t('Open a CloudForge project first.')
				: path && typeof read === 'string' ? problemText(read, basename(path)) : l10n.t('This project has no saved layout yet. Choose Save Project File to save one.'));
			return;
		}
		await this.apply(project, folder, read.project.layout, true);
		this.changed();
	}

	/**
	 * Opens what the layout names and is not open yet. Nothing is closed. `whole` also sets the side bars
	 * and the grid; without it, the window has already put those and its text tabs back by itself.
	 */
	private async apply(project: ProjectResult, folder: Uri, layout: WindowLayout, whole: boolean): Promise<boolean> {
		this.restoring = true;
		let openedCanvas = false;
		try {
			const idOf = (name: string) => project.architectures.find(item => item.displayName === name)?.architectureId;
			if (whole && layout.window) {
				await this.run('_cloudforge.applyWindowLayout', layout.window);
			}
			if (layout.grid && (whole || window.tabGroups.all.length < layout.groups.length)) {
				await this.run('_cloudforge.applyEditorGrid', layout.grid);
			}
			const active = layout.architecture !== undefined && idOf(layout.architecture) ? layout.architecture : undefined;
			for (const [index, group] of layout.groups.entries()) {
				const column = Math.min(index + 1, 9);
				for (const tab of group.tabs) {
					// The architecture in use opens last, so the rest of the window follows it.
					if (this.isOpen(tab, folder, whole ? column : undefined) || tab.architecture !== undefined && tab.architecture === active) {
						continue;
					}
					openedCanvas = await this.openTab(tab, folder, column, idOf) && tab.architecture !== undefined || openedCanvas;
				}
			}
			if (active) {
				const tab: LayoutTab = { architecture: active };
				const group = layout.groups.findIndex(item => item.tabs.some(other => sameTab(other, tab)));
				openedCanvas = group >= 0 && await this.openTab(tab, folder, Math.min(group + 1, 9), idOf) || openedCanvas;
			}
			if (whole || openedCanvas) {
				await this.showActive(layout, folder);
			}
		} finally {
			this.restoring = false;
		}
		return openedCanvas;
	}

	private async openTab(tab: LayoutTab, folder: Uri, column: number, idOf: (name: string) => string | undefined): Promise<boolean> {
		if (tab.file !== undefined) {
			const uri = Uri.joinPath(folder, ...tab.file.split('/'));
			if (!await stat(uri.fsPath).then(item => item.isFile(), () => false)) {
				return false;
			}
			const options = { viewColumn: column, preview: false, preserveFocus: true };
			return tab.editor ? this.run('vscode.openWith', uri, tab.editor, options) : this.run('vscode.open', uri, options);
		}
		if (tab.architecture !== undefined) {
			const id = idOf(tab.architecture);
			return id ? this.host.openCanvasIn(column, id, () => this.host.openArchitecture(id)) : false;
		}
		// AI Studio starts a program on this computer; not for a project this person has not trusted.
		if (tab.page === 'aiStudio' && !workspace.isTrusted) {
			return false;
		}
		// Pages open in the group in use.
		await this.focusGroup(column);
		return this.run(LAYOUT_PAGES[tab.page].command);
	}

	/** Puts the tabs of each group in order with the right one in front, and ends in the group that was in use. */
	private async showActive(layout: WindowLayout, folder: Uri): Promise<void> {
		// Tab changes reach the extension a moment after they are made.
		const settle = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
		await settle(200);
		const last = layout.activeGroup ?? 0;
		const order = layout.groups.map((_group, index) => index).filter(index => index !== last);
		for (const index of [...order, last]) {
			const group = layout.groups[index];
			const find = (wanted: LayoutTab) => window.tabGroups.all[index]?.tabs.findIndex(tab => this.matches(tab, wanted, folder)) ?? -1;
			let place = 0;
			for (const tab of group?.tabs ?? []) {
				const now = find(tab);
				if (now < 0) {
					continue;
				}
				if (now > place) {
					await this.focusGroup(index + 1);
					await this.run('workbench.action.openEditorAtIndex', now);
					await this.run('moveActiveEditor', { to: 'position', by: 'tab', value: place + 1 });
					await settle(50);
				}
				place++;
			}
			const front = group?.active === undefined ? -1 : find(group.tabs[group.active]);
			if (front >= 0) {
				await this.focusGroup(index + 1);
				await this.run('workbench.action.openEditorAtIndex', front);
			}
		}
	}

	private focusGroup(column: number): Promise<boolean> {
		const names = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth'];
		return column <= Math.min(names.length, window.tabGroups.all.length) ? this.run(`workbench.action.focus${names[column - 1]}EditorGroup`) : Promise.resolve(false);
	}

	/** One tab or side bar that cannot be put back never stops the rest. */
	private async run(command: string, ...args: unknown[]): Promise<boolean> {
		try {
			await commands.executeCommand(command, ...args);
			return true;
		} catch {
			return false;
		}
	}

	// ----- Remembering the window -----

	/** The project is open and its window is as it should be: from now on, changes are remembered. */
	async follow(): Promise<void> {
		this.following = true;
		await this.save();
		const project = this.host.project();
		if (project && this.savesItself) {
			this.host.keepCanvasLayouts(project);
		}
	}

	/** Drawings and positions then go into the project folder too, so a copied folder has everything. */
	get keepsLayoutsInProject(): boolean {
		return this.savesItself;
	}

	private changed(): void {
		if (!this.following || this.restoring) {
			return;
		}
		clearTimeout(this.timer);
		this.timer = setTimeout(() => void this.save(), SAVE_DELAY_MS);
	}

	/** Saves one at a time, so two saves never write the file together. */
	private save(always = false): Promise<string | ProjectFileProblem | undefined> {
		const next = this.saving.then(() => this.doSave(always));
		this.saving = next.catch(() => undefined);
		return next;
	}

	private async saveNow(): Promise<void> {
		const saved = this.host.project() ? await this.save(true) : undefined;
		if (!saved) {
			void window.showInformationMessage(l10n.t('Open a CloudForge project first.'));
			return;
		}
		if (!isProjectFile(saved)) {
			void window.showErrorMessage(problemText(saved as ProjectFileProblem, projectFileName(this.host.project()?.displayName ?? '')));
			return;
		}
		const show = l10n.t('Show in Folder');
		if (await window.showInformationMessage(l10n.t('Saved {0}. Double-click it to open this project with this layout.', basename(saved)), show) === show) {
			await commands.executeCommand('revealFileInOS', Uri.file(saved));
		}
	}

	/** The project is about to be shared at this address: the file goes with it. */
	async beforeShare(address: string): Promise<void> {
		await this.save(true);
		const project = this.host.project();
		const folder = this.host.projectFolder();
		const path = project && folder && await findProjectFile(folder.fsPath, project.displayName);
		const read = path ? await readProjectFile(path) : undefined;
		if (path && read && typeof read !== 'string') {
			const repository = sanitizeRemoteUrl(address);
			await this.write(path, { ...read.project, ...(repository ? { repository } : {}) });
		}
	}

	/** Returns the file's path when it was written or already right, or why it was not. */
	private async doSave(always: boolean): Promise<string | ProjectFileProblem | undefined> {
		const project = this.host.project();
		const folder = this.host.projectFolder();
		if (!project || !folder || this.restoring) {
			return undefined;
		}
		const layout = await this.describe(project, folder);
		await this.remember({ ...this.remembered(), layout });
		const path = await findProjectFile(folder.fsPath, project.displayName);
		const read = path ? await readProjectFile(path) : undefined;
		if (typeof read === 'string') {
			return read;
		}
		if (read) {
			await this.rememberFolder(read.project.id, folder.fsPath);
		}
		this.savesItself = workspace.getConfiguration('cloudforge').get<boolean>('projectFile.autoSave', true) && !await isInGit(folder.fsPath);
		if (!always && !this.savesItself) {
			// What the file says now has been seen, so it does not replace this window's layout next time.
			await this.remember({ layout, ...(read ? { fileHash: read.hash } : {}) });
			return path;
		}
		const workspaceFile = workspace.workspaceFile;
		const repository = this.host.repository() ?? read?.project.repository;
		return this.write(path ?? join(folder.fsPath, projectFileName(project.displayName)), {
			id: read?.project.id ?? newProjectFileId(),
			name: project.displayName,
			...(workspaceFile?.scheme === 'file' ? { workspace: basename(workspaceFile.fsPath) } : {}),
			...(repository ? { repository } : {}),
			layout,
		});
	}

	private async write(path: string, project: ProjectFile): Promise<string | ProjectFileProblem> {
		const written = await writeProjectFile(path, project);
		if (written === 'io') {
			return written;
		}
		await this.rememberFolder(project.id, dirname(path));
		if (project.layout) {
			await this.remember({ layout: project.layout, fileHash: written.hash });
		}
		return path;
	}

	private async describe(project: ProjectResult, folder: Uri): Promise<WindowLayout> {
		const ask = (command: string) => commands.executeCommand<unknown>(command).then(value => value, () => undefined);
		const active = this.host.activeArchitectureId();
		return describeWindow({
			// Focus mode hides everything for a moment. The side bars stay as they were before it.
			parts: await ask('_cloudforge.readWindowLayout') ?? this.remembered()?.layout.window,
			grid: await ask('_cloudforge.readEditorGrid'),
			groups: window.tabGroups.all.map(group => ({ active: group.isActive, tabs: group.tabs.map(tab => this.openTabOf(tab, folder)) })),
			canvasNames: new Set(this.host.canvasNames()),
			architecture: project.architectures.find(item => item.architectureId === active)?.displayName,
		});
	}

	private openTabOf(tab: Tab, folder: Uri): OpenTab {
		const { input, label, isActive: active } = tab;
		if (input instanceof TabInputText || input instanceof TabInputCustom) {
			const path = input.uri.scheme === 'file' ? relativeTo(folder.fsPath, input.uri.fsPath) : undefined;
			// The project file's own tab only hands over to the project.
			return { kind: path && !isProjectFile(path) ? 'file' : 'other', label, active, ...(path ? { path } : {}), ...(input instanceof TabInputCustom ? { viewType: input.viewType } : {}) };
		}
		return input instanceof TabInputWebview ? { kind: 'webview', label, active, viewType: input.viewType } : { kind: 'other', label, active };
	}

	private matches(tab: Tab, wanted: LayoutTab, folder: Uri): boolean {
		const described = describeTab(this.openTabOf(tab, folder), new Set(this.host.canvasNames()));
		return described !== undefined && sameTab(described, wanted);
	}

	private isOpen(tab: LayoutTab, folder: Uri, column: number | undefined): boolean {
		return window.tabGroups.all.some(group => (column === undefined || tab.file === undefined || group.viewColumn === column) && group.tabs.some(other => this.matches(other, tab, folder)));
	}

	private remembered(): RememberedWindow | undefined {
		const value = this.context.workspaceState.get<{ fileHash?: unknown; layout?: unknown }>(WINDOW_KEY);
		const layout = parseWindowLayout(value?.layout);
		return layout ? { layout, ...(typeof value?.fileHash === 'string' ? { fileHash: value.fileHash } : {}) } : undefined;
	}

	private async remember(state: RememberedWindow): Promise<void> {
		if (JSON.stringify(state) !== JSON.stringify(this.context.workspaceState.get(WINDOW_KEY))) {
			await this.context.workspaceState.update(WINDOW_KEY, state);
		}
	}

	private async rememberFolder(id: string, folder: string): Promise<void> {
		const known = this.context.globalState.get<Record<string, string>>(KNOWN_KEY, {});
		if (known[id] === folder) {
			return;
		}
		const { [id]: _old, ...rest } = known;
		await this.context.globalState.update(KNOWN_KEY, Object.fromEntries([...Object.entries(rest).slice(1 - MAX_KNOWN), [id, folder]]));
	}
}
