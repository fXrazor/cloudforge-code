/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useSyncExternalStore } from 'react';
import { pageAsker } from '../pageAsker.ts';
import type { ArchitectureNames } from '../../../src/documents/canvasPages.ts';
import { graphDefaults, type GraphKind, type GraphSettings } from '../../../src/documents/graphSettings.ts';
import type { PageSummary } from '../../../src/documents/pageLibrary.ts';
import { PageNames } from '../../../src/documents/pageModel.ts';
import { pageLook, type FromPage, type LibraryViewId, type OpenPage, type PageLook, type PaneId, type ResourceRef, type ToPage } from '../../../src/documents/pageProtocol.ts';

declare const acquireVsCodeApi: undefined | (() => { postMessage(message: unknown): void; getState(): unknown; setState(state: unknown): void });
let held: ReturnType<NonNullable<typeof acquireVsCodeApi>> | undefined;
/** Asked for on first use: it can only be handed out once, and the browser preview puts its own in place first. */
const api = () => held ??= typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : undefined;

export interface Shown {
	readonly pages: readonly PageSummary[]; readonly byPath: ReadonlyMap<string, PageSummary>; readonly folder: string; readonly root: string; readonly project: string; readonly resources: readonly ResourceRef[]; readonly page?: OpenPage;
	readonly wanted?: { readonly view: LibraryViewId; readonly pageType?: string }; readonly sending: boolean; readonly find: (name: string, from: string) => PageSummary | undefined; readonly ready: boolean;
	/** Where the page has to scroll to. A new object each time, also for the same place. */ readonly place?: Exclude<Extract<ToPage, { type: 'do' }>, { action: 'send' }>; readonly panes: readonly PaneId[]; readonly look: PageLook;
	/** The page the graph pane follows. */ readonly around?: string; /** The architectures of the project, and the deleted ones. */ readonly architectures: ArchitectureNames; readonly graphs: Readonly<Record<GraphKind, GraphSettings>>;
}
let shown: Shown = { pages: [], byPath: new Map(), folder: 'docs', root: '', project: '', resources: [], architectures: { here: [], deleted: [] }, sending: false, find: () => undefined, ready: false, panes: [], look: pageLook(undefined), graphs: graphDefaults };
const listeners = new Set<() => void>(); const splits = new Map<string, (path: string | undefined) => void>(); const pictures = new Map<string, (link: string | undefined) => void>(); const peeks = new Map<string, ((body: string) => void)[]>();
const set = (next: Partial<Shown>) => { shown = { ...shown, ...next }; for (const listener of listeners) { listener(); } };

window.addEventListener('message', (event: MessageEvent<ToPage>) => {
	const message = event.data;
	switch (message?.type) {
		case 'pageAnswer': asker.hear(message.answer); return;
		case 'library': { const byPath = new Map(message.pages.map(page => [page.path, page])); const names = new PageNames(message.pages.map(page => ({ path: page.path, title: page.title, aliases: page.properties.filter(item => item.key.toLowerCase() === 'aliases').flatMap(item => Array.isArray(item.value) ? item.value.map(String) : item.value ? [String(item.value)] : []) })));
			set({ pages: message.pages, byPath, folder: message.folder, root: message.root, project: message.project, resources: message.resources, architectures: message.architectures, ready: true, find: (name, from) => { const path = names.find({ kind: 'page', target: name, wiki: true }, from); return path === undefined ? undefined : byPath.get(path); } }); return; }
		case 'page': set({ page: message.page }); return;
		case 'show': set({ wanted: { view: message.view, ...(message.pageType ? { pageType: message.pageType } : {}) } }); return;
		case 'do': set(message.action === 'send' ? { sending: true } : { place: message }); return;
		case 'panes': set({ panes: message.shown }); return;
		case 'look': set({ look: message.look }); return;
		case 'around': set({ around: message.path }); return;
		case 'graph': set({ graphs: { ...shown.graphs, [message.kind]: message.settings } }); return;
		case 'peek': { const waiting = peeks.get(message.path) ?? []; peeks.delete(message.path); for (const show of waiting) { show(message.body); } return; }
		case 'split': splits.get(message.id)?.(message.path); splits.delete(message.id); return;
		case 'picture': pictures.get(message.id)?.(message.link); pictures.delete(message.id); return;
	}
});
export const post = (message: FromPage) => { api()?.postMessage(message); };
/** The start of another page, as it is in its file now. */
export const peekAt = (path: string, show: (body: string) => void) => { const waiting = peeks.get(path); if (waiting) { waiting.push(show); return; } peeks.set(path, [show]); post({ type: 'peek', path }); };
export const stopSending = () => set({ sending: false });
export const startSending = () => set({ sending: true });
const asker = pageAsker(ask => post({ type: 'pageAsk', ask }), id => post({ type: 'pageStop', id }));
export const askAbout = asker.ask;
let keeping: ReturnType<typeof setTimeout> | undefined;
/** A change of the graph shows at once and is kept a moment later. */
export function changeGraph(kind: GraphKind, next: Partial<GraphSettings>): void { const settings = { ...shown.graphs[kind], ...next }; set({ graphs: { ...shown.graphs, [kind]: settings } }); clearTimeout(keeping); keeping = setTimeout(() => post({ type: 'graph', kind, settings: shown.graphs[kind] }), 300); }
export function changeLook(next: Partial<PageLook>): void { const look = { ...shown.look, ...next }; set({ look }); post({ type: 'look', look }); }
export const useShown = () => useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => shown);

/** What a tab remembers while the window is open, such as the view that was chosen. */
export const remembered = <T extends object>(first: T): T => ({ ...first, ...(api()?.getState() as Partial<T> | undefined) });
export const remember = (state: object) => { api()?.setState({ ...(api()?.getState() as object | undefined), ...state }); };

/** Writes a part of the open page as a page of its own and gives back where it is. */
export const splitPage = (pageType: string, title: string, body: string) => new Promise<string | undefined>(done => { const id = crypto.randomUUID(); splits.set(id, done); post({ type: 'split', id, pageType, title: title.slice(0, 200), body }); });
const maxPicture = 10_000_000;
/** Keeps a picture with the project's documents and gives back the link to it. */
export async function keepPicture(file: File): Promise<string | undefined> {
	if (file.size > maxPicture) { return undefined; }
	const data = await new Promise<string>((done, failed) => { const reader = new FileReader(); reader.onload = () => done(String(reader.result).replace(/^[^,]*,/, '')); reader.onerror = () => failed(reader.error); reader.readAsDataURL(file); }); const id = crypto.randomUUID();
	return new Promise(done => { pictures.set(id, done); post({ type: 'picture', id, name: file.name.slice(0, 200), data }); });
}
