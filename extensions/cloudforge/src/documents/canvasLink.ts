/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Keeps the cards on a canvas and the page files the same. A canvas says which pages it shows; from then on it hears
// of every change to them, and what is written on a card goes into the file.

import { l10n, ThemeIcon, window, workspace, type Disposable, type Memento } from 'vscode';
import { architecturesOf, architectureValue, docKindOf, withArchitecture, withKeptNotes, withRenamedArchitecture, type CanvasNote } from './canvasPages.ts';
import type { DocumentActions } from './documentActions.ts';
import type { PageSummary } from './pageLibrary.ts';
import { nameOf, pageBody, withBody } from './pageModel.ts';
import type { CanvasPage, FromCanvasPages, KeptPage, ToCanvasPages } from './pageProtocol.ts';
import { typeOf } from './pageTypes.ts';

type Post = (message: ToCanvasPages) => void;
interface Canvas { architecture: string; readonly post: Post; paths: readonly string[]; /** What it was last told of each page. */ readonly told: Map<string, string>; /** The page it is writing now. */ writing?: string; first: boolean }
const MOVES_KEY = 'cloudforge.documents.moves'; const MAX_MOVES = 500;

export class CanvasLink implements Disposable {
	private readonly open = new Map<object, Canvas>(); private readonly parts: Disposable[]; private work: Promise<unknown> = Promise.resolve();
	constructor(private readonly actions: DocumentActions, private readonly state: Memento) {
		this.parts = [actions.index.onDidChange(() => this.update()), workspace.onDidRenameFiles(({ files }) => { void this.remember(files.flatMap(({ oldUri, newUri }) => { const before = this.index.pathOf(oldUri); const after = this.index.pathOf(newUri); return before && after ? [[this.short(before), this.short(after)] as const] : []; })); })];
	}
	dispose(): void { for (const part of this.parts) { part.dispose(); } }
	private get index() { return this.actions.index; }

	// A card holds the path from the folder of the project, which is the same on every computer.
	private get front() { const { homePath } = this.index; return homePath && homePath + '/'; }
	/** The path of a page as a card on a canvas holds it. */
	fileOf(path: string): string { return this.short(path); }
	private short(path: string) { return path.startsWith(this.front) ? path.slice(this.front.length) : path; }

	/** Pages and folders that moved, so that a canvas nobody had open finds its pages again. */
	private get moves(): readonly (readonly [string, string])[] { return this.state.get<readonly (readonly [string, string])[]>(MOVES_KEY, []); }
	private async remember(moved: readonly (readonly [string, string])[]): Promise<void> { if (moved.length) { await this.state.update(MOVES_KEY, [...this.moves, ...moved].slice(-MAX_MOVES)); this.update(); } }
	/** The page a card shows, also after it moved or was renamed. */
	page(file: string): PageSummary | undefined {
		const at = (path: string) => this.index.page(this.front + path); const known = at(file); if (known) { return known; }
		let path = file; for (const [before, after] of this.moves) { path = path === before ? after : path.startsWith(before + '/') ? after + path.slice(before.length) : path; } const moved = path === file ? undefined : at(path); if (moved) { return moved; }
		// Moved outside CloudForge, for example by somebody else in Git: the only page with that name is the one.
		const same = this.index.pages.filter(page => page.type && nameOf(page.path).toLowerCase() === nameOf(file).toLowerCase()); return same.length === 1 ? same[0] : undefined;
	}
	private tell(file: string): CanvasPage {
		const page = this.page(file); const text = page && this.index.text(page.path); if (!page || text === undefined) { return { path: file, state: 'gone' }; }
		return { path: file, state: 'here', ...(this.short(page.path) === file ? {} : { now: this.short(page.path) }), title: page.title, kind: docKindOf(page.type), body: pageBody(text), architectures: architecturesOf(page) };
	}
	private update(): void { for (const canvas of this.open.values()) { this.push(canvas); } }
	private push(canvas: Canvas): void {
		// While its own words are being saved it does not hear of that page: it would get older words back than it shows by then.
		const pages = canvas.paths.filter(path => path !== canvas.writing).map(path => this.tell(path)).filter(page => { const next = JSON.stringify(page); if (canvas.told.get(page.path) === next) { return false; } canvas.told.set(page.path, next); return true; }); if (pages.length) { canvas.post({ type: 'canvasPages', pages }); }
	}

	close(key: object): void { this.open.delete(key); }
	/** What a canvas asks for. `key` stands for its tab. */
	async hear(key: object, architecture: string, message: FromCanvasPages, post: Post): Promise<void> {
		await this.index.ready; let canvas = this.open.get(key); if (!canvas) { canvas = { architecture, post, paths: [], told: new Map(), first: true }; this.open.set(key, canvas); } canvas.architecture = architecture;
		switch (message.type) {
			case 'canvasPages': {
				const fresh = canvas.first ? [] : message.paths.filter(path => !canvas.paths.includes(path)); canvas.first = false; canvas.paths = message.paths; for (const path of canvas.told.keys()) { if (!message.paths.includes(path)) { canvas.told.delete(path); } } this.push(canvas);
				// A card that was put here belongs to this architecture too.
				for (const path of fresh) { const page = this.page(path); if (page) { await this.belongs(page, architecture); } } return;
			}
			case 'canvasPageWrite': { const { path, base, body } = message; this.work = this.work.then(() => this.write(canvas, path, base, body)); await this.work; return; }
			case 'canvasPageRename': { const page = this.page(message.path); if (!page) { return; } await this.actions.rename(page, message.title); canvas.told.delete(message.path); this.update(); return; }
			case 'canvasPageOpen': {
				const page = message.path === undefined ? undefined : this.page(message.path); const from = page?.path ?? ''; const [name, heading] = message.name?.split('#') ?? [];
				if (name?.trim()) { await this.actions.openName(name, from, false, heading); } else if (message.link) { await this.actions.openFile(message.link, from); } else if (page) { await this.actions.open(page.path, heading ? { place: { heading } } : {}); } return;
			}
			case 'canvasPagePick': { const page = await this.pick(architecture, canvas.paths); if (page) { post({ type: 'canvasPagePicked', page: this.tell(this.short(page.path)) }); } return; }
			case 'keepPage': { const path = await this.keep(message.page, architecture); if (path && message.element) { const file = this.short(path); post({ type: 'canvasPageKept', element: message.element, path: file, body: message.page.body }); } return; }
		}
	}
	private async write(canvas: Canvas, path: string, base: string, body: string): Promise<void> {
		const page = this.page(path); let done = false;
		if (page) { canvas.writing = path; try { await this.actions.change(page.path, text => { if (pageBody(text) !== base.trimEnd()) { return text; } done = true; return withBody(text, body); }); } finally { canvas.writing = undefined; } }
		// The page changed somewhere else in the meantime, or is gone: the canvas shows it as it is.
		if (!done) { canvas.told.delete(path); } else if (page) { canvas.told.set(path, JSON.stringify({ ...this.tell(path), body: body.trimEnd() })); }
		this.push(canvas);
	}
	private async belongs(page: PageSummary, architecture: string): Promise<void> { if (architecture) { await this.actions.change(page.path, text => withArchitecture(text, page, architecture)); } }

	private async pick(architecture: string, shown: readonly string[]): Promise<PageSummary | undefined> {
		const pages = this.index.pages.filter(page => page.type && !shown.includes(this.short(page.path))); if (!pages.length) { void window.showInformationMessage(l10n.t('Every project page is on this canvas already, or there are none yet.')); return undefined; }
		const own = (page: PageSummary) => architecturesOf(page).some(name => name.toLowerCase() === architecture.toLowerCase());
		const picked = await window.showQuickPick(pages.sort((a, b) => Number(own(b)) - Number(own(a)) || a.title.localeCompare(b.title)).map(page => ({ label: page.title, description: [typeOf(page.type).label, ...architecturesOf(page)].join(' · '), detail: page.path, iconPath: new ThemeIcon(typeOf(page.type).icon), page })), { title: l10n.t('Show a project page on the canvas'), placeHolder: l10n.t('The card shows the page itself. Changes show in both places.'), matchOnDescription: true, matchOnDetail: true });
		return picked?.page;
	}

	/** Makes a project page of something written on a canvas. A page of the same name is used only when the person says so. */
	private async keep({ pageType, title, body, about }: KeptPage, architecture: string): Promise<string | undefined> {
		const type = typeOf(pageType); const known = this.index.pages.find(page => page.type === type.id && page.title.toLowerCase() === title.toLowerCase());
		if (known) {
			const use = l10n.t('Show That Page'); const both = l10n.t('Keep Both'); const picked = await window.showInformationMessage(l10n.t('The project documents already have a page named “{0}”.', known.title), { modal: true, detail: l10n.t('You can show that page on the canvas instead, which takes this note off the canvas, or keep both as pages of their own.') }, use, both); if (!picked) { return undefined; }
			if (picked === use) { await this.belongs(known, architecture); return known.path; }
		}
		return this.actions.create(type, title, { ...(architecture ? { architecture: architectureValue(architecture) } : {}), ...(about ? { about } : {}) }, body);
	}

	/** Makes project pages of the quick notes of an architecture that goes away. Gives its canvas back with the cards linked to them. */
	async keepNotes(layout: Record<string, unknown>, notes: readonly CanvasNote[]): Promise<{ readonly layout: Record<string, unknown>; readonly kept: number }> {
		const files = new Map<string, string>(); for (const { architecture, ref, title, pageType, body, about } of notes) { const path = await this.actions.create(typeOf(pageType), title, { architecture: architectureValue(architecture), ...(about ? { about } : {}) }, body); if (!path) { break; } files.set(ref, this.short(path)); } return { layout: withKeptNotes(layout, files), kept: files.size };
	}
	/** The pages of an architecture keep up with its name. */
	async renamed(before: string, after: string): Promise<void> {
		await this.index.ready; for (const page of this.index.pages.filter(item => architecturesOf(item).some(name => name.toLowerCase() === before.toLowerCase()))) { await this.actions.change(page.path, text => withRenamedArchitecture(text, page, before, after)); }
	}
}
