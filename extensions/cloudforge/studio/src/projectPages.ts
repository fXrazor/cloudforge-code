/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pages of the project that are shown on this canvas. The file is what counts: a card holds a copy of its text, so that
// everything on the canvas (search, exports, the AI) can read it, and this keeps the copy and the file the same.

import { createContext, useContext } from 'react';
import { toEditorLinks } from '../../src/documents/pageModel.ts';
import type { CanvasPage, FromCanvasPages } from '../../src/documents/pageProtocol.ts';
import { docLimit, type DocKind, type ElementDoc } from './elementDocs.ts';
import type { Architecture, BoardItem, Resource } from './model.ts';

/** `long`: more than a card can hold, so it is only edited as a document. */
export type PageState = 'here' | 'gone' | 'long';
export interface PageText { readonly file: string; /** Its new place. */ readonly to?: string; readonly body: string; /** Missing when it is not known here, and then left as it is. */ readonly title?: string; readonly kind: DocKind }
interface Held { source: string; body: string; title: string; readonly state: PageState; readonly architectures: readonly string[] }

export const LinkedPages = createContext<ReadonlyMap<string, PageState>>(new Map());
/** Asks which project page to put on the canvas. Missing where there is no project. */
export const PickProjectPage = createContext<(() => void) | undefined>(undefined);
/** How the page of an element is doing, or undefined when it is not a page of the project. */
export const usePageState = (doc: ElementDoc | undefined): PageState | undefined => { const states = useContext(LinkedPages); return doc?.file ? states.get(doc.file) ?? 'here' : undefined; };

const elementsOf = (architecture: Architecture): readonly (Resource | BoardItem)[] => [...architecture.resources, ...architecture.items];
export const linkedFiles = (architecture: Architecture): string[] => [...new Set(elementsOf(architecture).flatMap(element => element.doc?.file ?? []))].sort();
/** The start of a page that is too long for a card, cut between two blocks. */
const start = (body: string) => { if (body.length <= docLimit) { return body; } const cut = body.slice(0, docLimit - 500); const at = cut.lastIndexOf('\n\n'); return (at > 0 ? cut.slice(0, at) : cut) + '\n\n…'; };

/** The design with the text of project pages as it is now. The same object when nothing changed. */
export function withPageTexts(architecture: Architecture, pages: readonly PageText[]): Architecture {
	const byFile = new Map(pages.map(page => [page.file, page])); let changed = false;
	const write = <T extends Resource | BoardItem>(element: T): T => {
		const page = element.doc?.file ? byFile.get(element.doc.file) : undefined; if (!page || !element.doc) { return element; } const file = page.to ?? page.file; const titled = 'card' in element && !!element.card && page.title !== undefined && element.text !== page.title;
		if (element.doc.body === page.body && element.doc.kind === page.kind && element.doc.file === file && !titled) { return element; } changed = true; return { ...element, doc: { kind: page.kind, body: page.body, file }, ...(titled ? { text: page.title } : {}) };
	};
	const resources = architecture.resources.map(write); const items = architecture.items.map(write); return changed ? { ...architecture, resources, items } : architecture;
}

export class ProjectPages {
	private readonly held = new Map<string, Held>();
	/** Elements that showed the file as it was, with its path. Only what changes on one of these was written here; any other text is an old copy, for example on a card that was pasted. */
	private readonly settled = new Map<string, string>();
	/** The pages as the host has them now. Gives back what the canvas has to show. */
	hear(pages: readonly CanvasPage[]): PageText[] {
		return pages.flatMap(page => {
			if (page.state === 'gone') { const before = this.held.get(page.path); this.held.set(page.path, { source: '', body: '', title: '', architectures: [], ...before, state: 'gone' }); return []; }
			const whole = toEditorLinks(page.body); const body = start(whole); const file = page.now ?? page.path; if (page.now) { this.held.delete(page.path); for (const [id, path] of this.settled) { if (path === page.path) { this.settled.set(id, file); } } }
			this.held.set(file, { source: page.body, body, title: page.title, state: whole.length > docLimit ? 'long' : 'here', architectures: page.architectures }); return [{ file: page.path, ...(page.now ? { to: page.now } : {}), body, title: page.title, kind: page.kind as DocKind }];
		});
	}
	states(): ReadonlyMap<string, PageState> { return new Map([...this.held].map(([file, { state }]) => [file, state])); }
	/** Whether something on the canvas says something else than its file. Call it for every state of the canvas. */
	differs(architecture: Architecture): boolean {
		const files = new Set<string>(); const here = new Set<string>(); let differs = false;
		for (const element of elementsOf(architecture)) { const file = element.doc?.file; if (!file) { continue; } files.add(file); here.add(element.id); if (this.changed(element)) { differs = true; } else if (this.held.get(file)?.state === 'here') { this.settled.set(element.id, file); } }
		for (const file of this.held.keys()) { if (!files.has(file)) { this.held.delete(file); } } for (const id of this.settled.keys()) { if (!here.has(id)) { this.settled.delete(id); } } return differs;
	}
	private changed(element: Resource | BoardItem): { held: Held; file: string; body: boolean; title: string | undefined } | undefined {
		const file = element.doc?.file; const held = file ? this.held.get(file) : undefined; if (!file || !held || held.state !== 'here' || !element.doc) { return undefined; }
		const body = element.doc.body !== held.body; const text = 'card' in element && element.card ? element.text.trim() : held.title; const title = text !== held.title ? text : undefined; return body || title !== undefined ? { held, file, body, title } : undefined;
	}
	/** What was written on the canvas, for the files. `keep` puts an edited text back into the source it came from. */
	written(architecture: Architecture, keep: (source: string, edited: string) => string): { readonly send: FromCanvasPages[]; readonly show: PageText[] } {
		const send: FromCanvasPages[] = []; const show: PageText[] = [];
		for (const element of elementsOf(architecture)) {
			const change = this.changed(element); if (!change || !element.doc) { continue; } const { held, file } = change;
			if (this.settled.get(element.id) !== file) { show.push({ file, body: held.body, title: held.title, kind: element.doc.kind }); continue; }
			if (change.body) { const body = keep(held.source, element.doc.body); send.push({ type: 'canvasPageWrite', path: file, base: held.source, body }); held.source = body.trimEnd(); held.body = element.doc.body; }
			if (change.title) { send.push({ type: 'canvasPageRename', path: file, title: change.title }); held.title = change.title; }
			// The same page on another card, and a card whose title was cleared.
			show.push({ file, body: held.body, title: held.title, kind: element.doc.kind });
		}
		return { send, show };
	}
}
