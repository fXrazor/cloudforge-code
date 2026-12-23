/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useSyncExternalStore } from 'react';
import type { PageSummary } from '../../../src/documents/pageLibrary.ts';
import { PageNames } from '../../../src/documents/pageModel.ts';
import type { FromPage, LibraryViewId, OpenPage, ResourceRef, ToPage } from '../../../src/documents/pageProtocol.ts';

declare const acquireVsCodeApi: undefined | (() => { postMessage(message: unknown): void; getState(): unknown; setState(state: unknown): void });
let held: ReturnType<NonNullable<typeof acquireVsCodeApi>> | undefined;
/** Asked for on first use: it can only be handed out once, and the browser preview puts its own in place first. */
const api = () => held ??= typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : undefined;

export interface Shown {
	readonly pages: readonly PageSummary[]; readonly byPath: ReadonlyMap<string, PageSummary>; readonly folder: string; readonly root: string; readonly project: string; readonly resources: readonly ResourceRef[]; readonly page?: OpenPage;
	readonly wanted?: { readonly view: LibraryViewId; readonly pageType?: string }; readonly sending: boolean; readonly find: (name: string, from: string) => PageSummary | undefined; readonly ready: boolean;
}
let shown: Shown = { pages: [], byPath: new Map(), folder: 'docs', root: '', project: '', resources: [], sending: false, find: () => undefined, ready: false };
const listeners = new Set<() => void>(); const pictures = new Map<string, (link: string | undefined) => void>();
const set = (next: Partial<Shown>) => { shown = { ...shown, ...next }; for (const listener of listeners) { listener(); } };

window.addEventListener('message', (event: MessageEvent<ToPage>) => {
	const message = event.data;
	switch (message?.type) {
		case 'library': { const byPath = new Map(message.pages.map(page => [page.path, page])); const names = new PageNames(message.pages.map(page => ({ path: page.path, title: page.title, aliases: page.properties.filter(item => item.key.toLowerCase() === 'aliases').flatMap(item => Array.isArray(item.value) ? item.value.map(String) : item.value ? [String(item.value)] : []) })));
			set({ pages: message.pages, byPath, folder: message.folder, root: message.root, project: message.project, resources: message.resources, ready: true, find: (name, from) => { const path = names.find({ kind: 'page', target: name, wiki: true }, from); return path === undefined ? undefined : byPath.get(path); } }); return; }
		case 'page': set({ page: message.page }); return;
		case 'show': set({ wanted: { view: message.view, ...(message.pageType ? { pageType: message.pageType } : {}) } }); return;
		case 'do': set({ sending: true }); return;
		case 'picture': pictures.get(message.id)?.(message.link); pictures.delete(message.id); return;
	}
});
export const post = (message: FromPage) => { api()?.postMessage(message); };
export const stopSending = () => set({ sending: false });
export const startSending = () => set({ sending: true });
export const useShown = () => useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => shown);

/** What a tab remembers while the window is open, such as the view that was chosen. */
export const remembered = <T extends object>(first: T): T => ({ ...first, ...(api()?.getState() as Partial<T> | undefined) });
export const remember = (state: object) => { api()?.setState({ ...(api()?.getState() as object | undefined), ...state }); };

const maxPicture = 10_000_000;
/** Keeps a picture with the project's documents and gives back the link to it. */
export async function keepPicture(file: File): Promise<string | undefined> {
	if (file.size > maxPicture) { return undefined; }
	const data = await new Promise<string>((done, failed) => { const reader = new FileReader(); reader.onload = () => done(String(reader.result).replace(/^[^,]*,/, '')); reader.onerror = () => failed(reader.error); reader.readAsDataURL(file); }); const id = crypto.randomUUID();
	return new Promise(done => { pictures.set(id, done); post({ type: 'picture', id, name: file.name.slice(0, 200), data }); });
}
