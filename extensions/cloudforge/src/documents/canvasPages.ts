/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// How the pages of a canvas and the documents of the project belong together. A project page is one file; a card on a
// canvas shows that file, and the page names its architectures in the property `architecture`. A quick note has no
// file: it is part of its canvas, and is listed and searched with the documents. No vscode imports.

import { listOf, propertyOf, withProperty, type PageText } from './pageModel.ts';
import type { Passage } from './passages.ts';

/** Something that was written on a canvas and is not a file. */
export interface CanvasNote {
	readonly architecture: string; /** The address of the resource it is written on, or the id of the drawing. */ readonly ref: string; readonly title: string;
	/** The type of page it would become. */ readonly pageType: string; readonly body: string; /** A sticky note: found by the AI, but not listed as a page. */ readonly sticky: boolean; readonly about?: string;
}
/** An architecture as a page names it. `gone`: it was deleted, or was never in this project. */
export type ArchitectureState = 'open' | 'here' | 'deleted' | 'gone';
export interface ArchitectureNames { readonly here: readonly string[]; readonly open?: string; readonly deleted: readonly string[] }

const MAX_NOTES = 500; const MAX_TEXT = 20_000;
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
interface Doc { readonly kind: string; readonly body: string; readonly file?: string }
const docOf = (value: unknown): Doc | undefined => isRecord(value) && typeof value.kind === 'string' && /^[a-z]{1,16}$/.test(value.kind) && typeof value.body === 'string' ? { kind: value.kind, body: value.body.slice(0, MAX_TEXT), ...(canvasFile(value.file) ? { file: value.file } : {}) } : undefined;
/** The path of a page, from the folder of the project, as a card holds it. */
export const canvasFile = (value: unknown): value is string => typeof value === 'string' && value.length <= 500 && /\.(?:md|markdown)$/i.test(value) && !/[\\:\u0000-\u001f]/.test(value) && value.split('/').every(part => part && part !== '.' && part !== '..');
export const pageTypeOf = (kind: string) => kind === 'adr' ? 'decision' : kind;
export const docKindOf = (pageType: string) => pageType === 'decision' ? 'adr' : ['runbook', 'api', 'slo', 'policy'].includes(pageType) ? pageType : 'note';
const same = (one: string, two: string) => one.toLowerCase() === two.toLowerCase();

const items = (layout: Record<string, unknown> | undefined) => isRecord(layout?.board) && Array.isArray(layout.board.items) ? layout.board.items.filter(isRecord) : [];
/** The pages on resources, with the address of each. A layout knows a resource by an id, and beside it its address. */
function written(layout: Record<string, unknown> | undefined): { readonly id: string; readonly address?: string; readonly label?: string; readonly doc: Doc }[] {
	const addresses = isRecord(layout?.addresses) ? layout.addresses : {};
	return Object.entries(isRecord(layout?.appearance) ? layout.appearance : {}).flatMap(([id, look]) => { const doc = isRecord(look) ? docOf(look.doc) : undefined; const address = typeof addresses[id] === 'string' ? addresses[id] : undefined; return doc ? [{ id, doc, ...(address ? { address } : {}), ...(isRecord(look) && typeof look.label === 'string' ? { label: look.label } : {}) }] : []; });
}

/** The quick notes in a saved canvas, in the order they were made. */
export function canvasNotes(layout: Record<string, unknown> | undefined, architecture: string): CanvasNote[] {
	const out: CanvasNote[] = [];
	for (const { id, address, label, doc } of written(layout)) { if (!doc.file && doc.body.trim()) { out.push({ architecture, ref: address ?? id, title: label?.trim() || address || 'Resource', pageType: pageTypeOf(doc.kind), body: doc.body, sticky: false, ...(address ? { about: address } : {}) }); } }
	for (const item of items(layout)) {
		if (typeof item.id !== 'string' || out.length >= MAX_NOTES) { continue; } const doc = docOf(item.doc); const text = typeof item.text === 'string' ? item.text.trim() : '';
		if (doc?.file) { continue; }
		if (doc?.body.trim()) { out.push({ architecture, ref: item.id, title: text.split('\n')[0].slice(0, 200) || 'Untitled', pageType: pageTypeOf(doc.kind), body: doc.body, sticky: false }); }
		else if (item.kind === 'note' && text) { out.push({ architecture, ref: item.id, title: text.split('\n')[0].slice(0, 80), pageType: 'note', body: text.slice(0, MAX_TEXT), sticky: true }); }
	}
	return out;
}
/** The project pages a saved canvas shows. */
export const canvasFiles = (layout: Record<string, unknown> | undefined): string[] => [...new Set([...written(layout).map(item => item.doc), ...items(layout).map(item => docOf(item.doc))].flatMap(doc => doc?.file ?? []))];

/** The project page a card or a resource of a saved canvas shows. */
export const fileOn = (layout: Record<string, unknown> | undefined, ref: string): string | undefined => written(layout).find(item => item.address === ref || item.id === ref)?.doc.file ?? docOf(items(layout).find(item => item.id === ref)?.doc)?.file;

/** The saved canvas after some of its quick notes became project pages, by the reference of each note. */
export function withKeptNotes(layout: Record<string, unknown>, files: ReadonlyMap<string, string>): Record<string, unknown> {
	const next = structuredClone(layout); const addresses = isRecord(next.addresses) ? next.addresses : {};
	const link = (holder: Record<string, unknown>, ref: string) => { const file = files.get(ref); if (file && isRecord(holder.doc)) { holder.doc.file = file; } };
	for (const item of items(next)) { if (typeof item.id === 'string') { link(item, item.id); } }
	for (const [id, look] of Object.entries(isRecord(next.appearance) ? next.appearance : {})) { if (isRecord(look)) { link(look, typeof addresses[id] === 'string' ? addresses[id] : id); } }
	return next;
}

// --- Which architectures a page belongs to -------------------------------------------------------------------

export const architecturesOf = (page: Pick<PageText, 'properties'>): string[] => { const names = listOf(propertyOf(page, 'architecture') ?? propertyOf(page, 'architectures')).map(name => name.replace(/^\[\[|\]\]$/g, '').trim()).filter(Boolean); return names.filter((name, at) => names.findIndex(other => same(name, other)) === at); };
/** One architecture as the value of the property. A comma in a name would make two of it. */
export const architectureValue = (name: string): string | string[] => name.includes(',') ? [name] : name;
const keyOf = (page: Pick<PageText, 'properties'>) => page.properties.find(item => /^architectures?$/i.test(item.key))?.key ?? 'architecture';
const withNames = (text: string, page: Pick<PageText, 'properties'>, names: readonly string[]) => withProperty(text, keyOf(page), names.length ? names.length === 1 && !names[0].includes(',') ? names[0] : names : undefined);
export const withArchitecture = (text: string, page: Pick<PageText, 'properties'>, name: string): string => { const names = architecturesOf(page); return names.some(item => same(item, name)) ? text : withNames(text, page, [...names, name]); };
export const withRenamedArchitecture = (text: string, page: Pick<PageText, 'properties'>, before: string, after: string): string => { const names = architecturesOf(page); return names.some(item => same(item, before)) ? withNames(text, page, [...new Set(names.map(item => same(item, before) ? after : item))]) : text; };
export const architectureState = (name: string, { here, open, deleted }: ArchitectureNames): ArchitectureState => open !== undefined && same(open, name) ? 'open' : here.some(item => same(item, name)) ? 'here' : deleted.some(item => same(item, name)) ? 'deleted' : 'gone';

// --- What the AI is told -------------------------------------------------------------------------------------

export const NOTE_PATH = 'canvas:';
/** Where a quick note stands among the passages. No file of a project has a colon in its path. */
export const notePath = (note: Pick<CanvasNote, 'architecture' | 'ref'>) => `${NOTE_PATH}${encodeURIComponent(note.architecture)}/${note.ref}`;
export function readNotePath(path: string): { readonly architecture: string; readonly ref: string } | undefined { const match = /^canvas:([^/]+)\/(.+)$/.exec(path); try { return match ? { architecture: decodeURIComponent(match[1]), ref: match[2] } : undefined; } catch { return undefined; } }

const said = (name: string, names: ArchitectureNames) => { const state = architectureState(name, names); return JSON.stringify(name) + (state === 'open' ? ' (open now)' : state === 'deleted' ? ' (deleted)' : state === 'gone' ? ' (not in this project)' : ''); };
/** Where a passage belongs, for the model. */
export const placeOf = (architectures: readonly string[], names: ArchitectureNames) => architectures.length ? 'architecture ' + architectures.map(name => said(name, names)).join(', ') : 'whole project';

export interface MapPage { readonly path: string; readonly title: string; readonly type: string; readonly architectures: readonly string[] }
/** Which pages and notes belong to which architecture, in a few lines. Empty when nothing is written yet. */
export function documentMap(pages: readonly MapPage[], notes: readonly CanvasNote[], names: ArchitectureNames, max = 2500): string {
	const own = pages.filter(page => page.type); const listed = [...names.here].sort((a, b) => Number(architectureState(b, names) === 'open') - Number(architectureState(a, names) === 'open')); const lines: string[] = [];
	for (const page of own) { for (const name of page.architectures) { if (!listed.some(item => same(item, name))) { listed.push(name); } } }
	for (const name of listed) {
		const open = architectureState(name, names) === 'open'; const mine = own.filter(page => page.architectures.some(item => same(item, name))); const drawn = notes.filter(note => same(note.architecture, name)); const cards = drawn.filter(note => !note.sticky); const most = open ? 20 : 5; if (!mine.length && !drawn.length) { continue; }
		const show = <T>(list: readonly T[], text: (item: T) => string) => list.slice(0, most).map(text).join('; ') + (list.length > most ? `; and ${list.length - most} more` : '');
		lines.push(`- ${said(name, names)}: ` + [mine.length && `pages ${show(mine, page => `${JSON.stringify(page.title)} ${page.path}`)}`, cards.length && `notes on its canvas ${show(cards, note => `${JSON.stringify(note.title)} [${note.ref}]`)}`, drawn.length > cards.length && `${drawn.length - cards.length} sticky notes`].filter(Boolean).join('. '));
	}
	const loose = own.filter(page => !page.architectures.length).length; if (loose) { lines.push(`- Whole project: ${loose} ${loose === 1 ? 'page' : 'pages'} without an architecture`); }
	let out = ''; for (const line of lines) { if (out.length + line.length > max && out) { out += '\n- …'; break; } out += (out ? '\n' : '') + line; } return out;
}
/** Written on a tagged element, so it is what the question is about and is always sent. */
export const requiredNotes = (notes: readonly CanvasNote[], about: readonly string[], open: string | undefined): Passage[] => open === undefined ? [] : notes.filter(note => same(note.architecture, open) && about.includes(note.ref)).slice(0, 4).map(note => ({ path: notePath(note), title: note.title, heading: '', line: 1, text: note.body, score: Infinity, architectures: [note.architecture] }));
