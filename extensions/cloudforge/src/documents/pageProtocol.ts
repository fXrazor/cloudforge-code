/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The messages between the documents pages (a page in a tab, and the tab with the board and the graph) and the
// extension. The extension reads and writes the files; everything that comes from a page is checked here.

import { pageAskId, parsePageAsk, type PageAnswer, type PageAsk } from '../aiStudio/pageAi.ts';
import { canvasFile, type ArchitectureNames } from './canvasPages.ts';
import type { PageProperty, PropertyValue } from './pageModel.ts';
import type { PageSummary } from './pageLibrary.ts';
import { graphKinds, graphSettings, type GraphKind, type GraphSettings } from './graphSettings.ts';

export const libraryViews = ['board', 'table', 'timeline', 'calendar', 'todos', 'notes', 'graph'] as const;
export type LibraryViewId = typeof libraryViews[number];
export interface ResourceRef { readonly address: string; readonly label: string; readonly type: string }

/** The panes beside a page. They are views of the workbench, so they can be moved, resized and hidden like any other. */
export const paneIds = ['links', 'outline', 'graph'] as const;
export type PaneId = typeof paneIds[number];

/** How pages are shown, the same for every page. */
export interface PageLook { /** The table of contents is open. */ readonly contents: boolean; /** Properties without a value are shown too. */ readonly empty: boolean }
export const pageLook = (value: unknown): PageLook => { const held = (value ?? {}) as Partial<PageLook>; return { contents: held.contents !== false, empty: held.empty === true }; };

/** The page that is open in a tab. */
export interface OpenPage {
	/** Counts the changes that were made outside this tab. An edit made on an older count is not taken. */ readonly rev: number;
	readonly path: string; readonly title: string; readonly type: string; /** The Markdown below the properties. */ readonly body: string; readonly properties: readonly PageProperty[];
	readonly created: number; readonly updated: number; readonly readOnly: boolean;
}
export type ToPage =
	| { readonly type: 'library'; readonly pages: readonly PageSummary[]; readonly folder: string; readonly resources: readonly ResourceRef[]; /** The folder of the open page, which pictures are read from; ends with a slash. */ readonly root: string; readonly project: string; readonly architectures: ArchitectureNames }
	| { readonly type: 'page'; readonly page: OpenPage }
	| { readonly type: 'show'; readonly view: LibraryViewId; readonly pageType?: string }
	| { readonly type: 'picture'; readonly id: string; /** Relative to the page. */ readonly link?: string }
	/** Where the part of a page went, or nothing when it could not be written. */ | { readonly type: 'split'; readonly id: string; readonly path?: string }
	| { readonly type: 'pageAnswer'; readonly answer: PageAnswer }
	| { readonly type: 'do'; readonly action: 'send' }
	/** Scrolls to a heading, by its place among the headings. */ | { readonly type: 'do'; readonly action: 'heading'; readonly index: number }
	/** Scrolls to a line, by what it says and by the part of it that matters. */ | { readonly type: 'do'; readonly action: 'line'; readonly text: string; readonly words: string }
	/** Which panes can be seen. */ | { readonly type: 'panes'; readonly shown: readonly PaneId[] }
	| { readonly type: 'look'; readonly look: PageLook }
	/** The page the graph pane follows. */ | { readonly type: 'around'; readonly path?: string }
	/** The start of a page, to look at without opening it. */ | { readonly type: 'peek'; readonly path: string; readonly body: string }
	| { readonly type: 'graph'; readonly kind: GraphKind; readonly settings: GraphSettings };

export type FromPage =
	| { readonly type: 'ready' | 'save' | 'text' | 'reveal' | 'ask' }
	/** The writing help inside the page, and a part of the page for the chat. */ | { readonly type: 'pageAsk'; readonly ask: PageAsk } | { readonly type: 'pageStop'; readonly id: string } | { readonly type: 'chat'; readonly text: string; readonly task: string }
	| { readonly type: 'edit'; readonly rev: number; readonly body: string }
	| { readonly type: 'property'; /** Missing for the page that is open. */ readonly path?: string; readonly key: string; readonly value?: PropertyValue }
	/** A part of the open page becomes a page of its own. */ | { readonly type: 'split'; readonly id: string; readonly pageType: string; readonly title: string; readonly body: string }
	| { readonly type: 'rename'; readonly title: string }
	| { readonly type: 'open'; readonly path?: string; /** A name that a page links to, for a page that may not exist yet. */ readonly name?: string; readonly heading?: string; readonly beside?: boolean }
	| { readonly type: 'look'; readonly look: PageLook }
	/** Asks where to move the page that is open. */ | { readonly type: 'move' }
	/** Writes a permanent note that goes on from this one, or makes a fleeting note permanent. Without a path: the page that is open. */ | { readonly type: 'continue' | 'keep'; readonly path?: string }
	/** Asks for the start of a page. */ | { readonly type: 'peek'; readonly path: string }
	| { readonly type: 'file'; readonly link: string }
	| { readonly type: 'resource'; readonly address: string }
	| { readonly type: 'create'; readonly pageType: string; readonly title?: string; readonly properties?: Readonly<Record<string, PropertyValue>>; /** Made without opening it. */ readonly quiet?: boolean }
	/** Opens the search of VS Code over the pages. */ | { readonly type: 'search'; readonly query: string }
	| { readonly type: 'tick'; readonly path: string; readonly line: number; readonly text: string; readonly done: boolean }
	| { readonly type: 'picture'; readonly id: string; readonly name: string; /** base64 */ readonly data: string }
	| { readonly type: 'download'; readonly name: string; readonly html: string }
	/** Shows a pane, or hides it when it can be seen. */ | { readonly type: 'pane'; readonly pane: PaneId }
	/** The heading that is being read, or -1 above the first one. */ | { readonly type: 'at'; readonly heading: number }
	| { readonly type: 'graph'; readonly kind: GraphKind; readonly settings: GraphSettings };

export const MAX_BODY = 300_000; /** More than anybody reads in a preview. */ export const MAX_PEEK = 40_000; const MAX_PICTURE = 14_000_000; const MAX_FILE = 20_000_000;
const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max;
const propertyValue = (value: unknown): value is PropertyValue => text(value, 2000) || typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value) || Array.isArray(value) && value.length <= 200 && value.every(item => text(item, 500));
const propertyKey = (value: unknown): value is string => typeof value === 'string' && /^[\p{L}\p{N}_][\p{L}\p{N}_ .-]{0,59}$/u.test(value);
const inProject = (value: unknown): value is string => text(value, 1000) && !!value && !/[\u0000-\u001f]/.test(value) && !value.split(/[\\/]/).includes('..');

/** The message when it is one the extension knows, with nothing else in it. */
export function fromPage(raw: unknown): FromPage | undefined {
	if (typeof raw !== 'object' || raw === null) { return undefined; } const message = raw as Record<string, unknown>; const { type, path, key, value, title, name } = message;
	switch (type) {
		case 'ready': case 'save': case 'text': case 'reveal': case 'ask': case 'move': return { type };
		case 'look': return { type, look: pageLook(message.look) };
		case 'pageAsk': { const ask = parsePageAsk(message.ask); return ask && { type, ask }; }
		case 'pageStop': return pageAskId(message.id) ? { type, id: message.id } : undefined;
		case 'chat': return text(message.text, 24_000) && text(message.task, 2000) ? { type, text: message.text, task: message.task } : undefined;
		case 'continue': case 'keep': return path === undefined || inProject(path) ? { type, ...(path === undefined ? {} : { path }) } : undefined;
		case 'edit': return text(message.body, MAX_BODY) && Number.isInteger(message.rev) ? { type, rev: message.rev as number, body: message.body } : undefined;
		case 'property': return propertyKey(key) && (value === undefined || propertyValue(value)) && (path === undefined || inProject(path)) ? { type, key, ...(value === undefined ? {} : { value }), ...(path === undefined ? {} : { path }) } : undefined;
		case 'rename': return text(title, 200) && title.trim() ? { type, title } : undefined;
		case 'split': return text(message.id, 60) && text(message.pageType, 40) && /^[a-z]+$/.test(message.pageType) && text(title, 200) && title.trim() && text(message.body, MAX_BODY) ? { type, id: message.id, pageType: message.pageType, title: title.trim(), body: message.body } : undefined;
		case 'open': return (path === undefined || inProject(path)) && (name === undefined || text(name, 300) && !!name.trim()) && (path !== undefined || name !== undefined) ? { type, ...(path === undefined ? {} : { path }), ...(name === undefined ? {} : { name }), ...(text(message.heading, 300) && message.heading ? { heading: message.heading } : {}), beside: message.beside === true } : undefined;
		case 'peek': return inProject(path) ? { type, path } : undefined;
		case 'file': return text(message.link, 2000) && message.link ? { type, link: message.link } : undefined;
		case 'resource': return text(message.address, 300) && /^[a-z][\w-]*(?:\.[\w-]+)+(?:\[[^\]\n]*\])?$/i.test(message.address) ? { type, address: message.address } : undefined;
		case 'create': {
			const properties = message.properties ?? {}; if (!text(message.pageType, 40) || !/^[\p{L}][\p{L}\p{N} _-]*$/u.test(message.pageType) || title !== undefined && !text(title, 200) || typeof properties !== 'object' || Object.keys(properties).length > 40 || !Object.entries(properties).every(([item, held]) => propertyKey(item) && propertyValue(held))) { return undefined; }
			return { type, pageType: message.pageType, ...(typeof title === 'string' ? { title } : {}), properties: { ...properties } as Record<string, PropertyValue>, ...(message.quiet === true ? { quiet: true } : {}) };
		}
		case 'search': return text(message.query, 300) ? { type, query: message.query } : undefined;
		case 'tick': return inProject(path) && Number.isInteger(message.line) && (message.line as number) >= 0 && text(message.text, 5000) && typeof message.done === 'boolean' ? { type, path, line: message.line as number, text: message.text, done: message.done } : undefined;
		case 'picture': return text(message.id, 60) && text(name, 200) && text(message.data, MAX_PICTURE) && /^[A-Za-z0-9+/]+=*$/.test(message.data) ? { type, id: message.id, name, data: message.data } : undefined;
		case 'download': return text(name, 200) && text(message.html, MAX_FILE) && message.html.startsWith('<!') ? { type, name, html: message.html } : undefined;
		case 'pane': return paneIds.includes(message.pane as PaneId) ? { type, pane: message.pane as PaneId } : undefined;
		case 'at': return Number.isInteger(message.heading) && (message.heading as number) >= -1 ? { type, heading: message.heading as number } : undefined;
		case 'graph': return graphKinds.includes(message.kind as GraphKind) ? { type, kind: message.kind as GraphKind, settings: graphSettings(message.settings, message.kind as GraphKind) } : undefined;
		default: return undefined;
	}
}

/** A picture by its first bytes. A name can say anything, and SVG can carry scripts, so only these are taken. */
export function pictureKind(bytes: Uint8Array): 'png' | 'jpg' | 'gif' | 'webp' | undefined {
	const starts = (...sign: number[]) => sign.every((byte, at) => bytes[at] === byte);
	return starts(0x89, 0x50, 0x4e, 0x47) ? 'png' : starts(0xff, 0xd8, 0xff) ? 'jpg' : starts(0x47, 0x49, 0x46, 0x38) ? 'gif' : starts(0x52, 0x49, 0x46, 0x46) && [0x57, 0x45, 0x42, 0x50].every((byte, at) => bytes[8 + at] === byte) ? 'webp' : undefined;
}

/** A page of the canvas on its way to a file. `about` is the address of the resource it was written on. */
export interface KeptPage { readonly pageType: string; readonly title: string; readonly body: string; readonly about?: string }
export function keptPage(value: unknown): KeptPage | undefined {
	const page = value as Partial<Record<keyof KeptPage, unknown>> | null | undefined; if (!page || typeof page !== 'object') { return undefined; } const { pageType, title, body, about } = page;
	if (typeof pageType !== 'string' || !/^[a-z]{1,30}$/.test(pageType) || typeof title !== 'string' || !title.trim() || title.length > 200 || typeof body !== 'string' || body.length > MAX_BODY) { return undefined; }
	return { pageType, title: title.trim(), body, ...(typeof about === 'string' && /^[a-z][a-z0-9_]*\.[\w-]+$/i.test(about) && about.length <= 300 ? { about } : {}) };
}

/** A page file as a card on the canvas shows it. */
export type CanvasPage = { readonly path: string; readonly state: 'gone' } | { readonly path: string; readonly state: 'here'; /** Where it is now, when it moved. */ readonly now?: string; readonly title: string; readonly kind: string; readonly body: string; readonly architectures: readonly string[] };
export type ToCanvasPages =
	| { readonly type: 'canvasPages'; readonly pages: readonly CanvasPage[] }
	/** A quick note became this page. */ | { readonly type: 'canvasPageKept'; readonly element: string; readonly path: string; readonly body: string }
	/** A page to put on the canvas. */ | { readonly type: 'canvasPagePicked'; readonly page: CanvasPage }
	/** Shows something that is written on the canvas, or makes a project page of it. */ | { readonly type: 'canvasNote'; readonly ref: string; readonly keep: boolean };
export type FromCanvasPages =
	/** Every page this canvas shows. */ | { readonly type: 'canvasPages'; readonly paths: readonly string[] }
	/** `base` is the text it was written over. */ | { readonly type: 'canvasPageWrite'; readonly path: string; readonly base: string; readonly body: string }
	| { readonly type: 'canvasPageRename'; readonly path: string; readonly title: string }
	/** Opens the page, or the one that it links to by name. */ | { readonly type: 'canvasPageOpen'; /** Missing for a link in the document view. */ readonly path?: string; readonly name?: string; /** A file it links to. */ readonly link?: string }
	| { readonly type: 'canvasPagePick' }
	| { readonly type: 'keepPage'; readonly page: KeptPage; /** What it is written on, which shows the page from then on. */ readonly element?: string };
export function fromCanvasPages(value: unknown): FromCanvasPages | undefined {
	const message = value as Record<string, unknown> | null | undefined; if (!message || typeof message !== 'object') { return undefined; } const { type, path } = message;
	switch (type) {
		case 'canvasPages': return Array.isArray(message.paths) && message.paths.length <= 1000 && message.paths.every(canvasFile) ? { type, paths: message.paths } : undefined;
		case 'canvasPageWrite': return canvasFile(path) && text(message.base, MAX_BODY) && text(message.body, MAX_BODY) ? { type, path, base: message.base, body: message.body } : undefined;
		case 'canvasPageRename': return canvasFile(path) && text(message.title, 200) && message.title.trim() ? { type, path, title: message.title.trim() } : undefined;
		case 'canvasPageOpen': return path === undefined || canvasFile(path) ? { type, ...(path === undefined ? {} : { path }), ...(text(message.name, 300) && message.name.trim() ? { name: message.name } : {}), ...(text(message.link, 2000) && message.link.trim() ? { link: message.link } : {}) } : undefined;
		case 'canvasPagePick': return { type };
		case 'keepPage': { const page = keptPage(message.page); return page && { type, page, ...(text(message.element, 300) && message.element ? { element: message.element } : {}) }; }
		default: return undefined;
	}
}
