/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Documentation on the canvas: every element can carry a page of Markdown, and a documentation card
// is a drawing that shows its page. Frames and containers are the sections of the document view.

import { canvasFile } from '../../src/documents/canvasPages.ts';
import { pageTemplates } from '../../src/documents/pageTemplates.ts';
import { schemaOf } from './schemaDrawing.ts';
import { schemaMarkdown } from './schemaText.ts';
import { withPlainTables } from './schema.ts';
import { cardsIn, isFinished, withPlainBoards, type Kanban } from './kanban.ts';
import type { Architecture, BoardItem, Position, Resource } from './model.ts';
import { componentBoxes } from './components.ts';
import { resourceDefinition } from './fixture.ts';
import { MindIndex } from './mindMap.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { isResourceContainer, visualParentId } from './resourceHierarchy.ts';
import { resourceTitle } from './resourceNaming.ts';

export const docKinds = {
	note: { label: 'Note', card: 'Markdown note', colour: '#6d7c90', width: 300, height: 180, body: '' },
	adr: { label: 'Decision', card: 'Decision record (ADR)', colour: '#6741e8', width: 320, height: 260, body: pageTemplates.adr },
	runbook: { label: 'Runbook', card: 'Runbook', colour: '#0b7a75', width: 320, height: 260, body: pageTemplates.runbook },
	api: { label: 'API', card: 'API specification', colour: '#1769c2', width: 320, height: 240, body: pageTemplates.api },
	slo: { label: 'SLO', card: 'Service level objective (SLO)', colour: '#2b8a3e', width: 240, height: 130, body: pageTemplates.slo },
	policy: { label: 'Policy', card: 'Policy or access rule', colour: '#b3541e', width: 320, height: 220, body: pageTemplates.policy },
} as const satisfies Record<string, { label: string; card: string; colour: string; width: number; height: number; body: string }>;
export type DocKind = keyof typeof docKinds;
export const docKindIds = Object.keys(docKinds) as DocKind[];

export interface ElementDoc { readonly kind: DocKind; readonly body: string; /** The page of the project it shows, from the project's folder. Without it the text is part of the canvas. */ readonly file?: string }
/** The text alone, for a copy that goes to another project. */
export const ownText = <T extends { doc?: ElementDoc }>(element: T): T => element.doc?.file ? { ...element, doc: { kind: element.doc.kind, body: element.doc.body } } : element;
/** The longest page one element can carry; the host drops anything longer. */
export const docLimit = 20_000;

export function parseDoc(value: unknown): ElementDoc | undefined {
	const raw = value as { kind?: unknown; body?: unknown; file?: unknown } | null | undefined;
	return raw && typeof raw === 'object' && typeof raw.kind === 'string' && Object.hasOwn(docKinds, raw.kind) && typeof raw.body === 'string' && raw.body.length <= docLimit ? { kind: raw.kind as DocKind, body: raw.body, ...(canvasFile(raw.file) ? { file: raw.file } : {}) } : undefined;
}

export function docCard(kind: DocKind, id: string, at: Position, title: string = docKinds[kind].card, body: string = docKinds[kind].body, file?: string): BoardItem {
	const { width, height } = docKinds[kind];
	return { id, kind: 'shape', shape: 'rectangle', card: true, doc: { kind, body, ...(file ? { file } : {}) }, text: title, width, height, positions: { visual: { ...at }, technical: { ...at } }, members: [] };
}

/** Markdown as plain lines, for places that only show text. */
export function plainDoc(body: string): string {
	return body.replace(/^<!--.*-->$\n?/gm, '').replace(/^>\s?\[!([A-Za-z]+)\]\s*$/gm, (_, kind: string) => kind[0].toUpperCase() + kind.slice(1).toLowerCase() + ':').replace(/^>\s?/gm, '').replace(/<br\s*\/?>/gi, ' ').replace(/<\/?(?:b|strong|i|em|u|s|del|mark)(?: class="[a-z]+")?>/gi, '').replace(/==(?=\S)(.+?)==/g, '$1').replace(/~~(?=\S)(.+?)~~/g, '$1').replace(/^```.*$/gm, '').replace(/^[ \t]*\|?[ \t:|-]*-[ \t:|-]*\|[ \t:|-]*(?:\n|$)/gm, '').replace(/^#{1,6}\s+/gm, '').replace(/^(\s*)[-*]\s+\[x\]\s+/gim, '$1☑ ').replace(/^(\s*)[-*]\s+\[ \]\s+/gm, '$1☐ ').replace(/^(\s*)[-*]\s+/gm, '$1• ')
		.replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (_, row: string) => row.split('|').map(cell => cell.trim()).join('   ')).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/(\*\*|__|`)/g, '').replace(/(^|[^\\*\w])\*(?=\S)([^*\n]+)\*/g, '$1$2').replace(/\\([!-/:-@[-`{-~])/g, '$1').replace(/\n{3,}/g, '\n\n').trim();
}

/** A Kanban board as Markdown: a heading and a task list for each column. */
export const boardMarkdown = (board: Kanban) => board.columns.map(column => { const cards = cardsIn(board, column.id); return `**${column.title}**${column.limit ? ` (${cards.length} of at most ${column.limit})` : ` (${cards.length})`}\n\n` + (cards.map(card => {
	const facts = [card.owner, card.due && 'due ' + card.due, ...(card.tags ?? []).map(tag => tag.label)].filter(Boolean).join(', '); const title = card.title.replace(/\s*\n\s*/g, ' ').replace(/([\\[\]])/g, '\\$1');
	return `- [${isFinished(board, card) ? 'x' : ' '}] ${card.about && !/[\s()<>"]/.test(card.about) ? `[${title}](#${card.about})` : title}${facts ? ` (${facts})` : ''}`;
}).join('\n') || '*Nothing here*'); }).join('\n\n');

/** Cards and boards as plain shapes with their text written out, for exports that know nothing of them. */
export function withCardText(whole: Architecture): Architecture {
	const architecture = withPlainTables(withPlainBoards(whole));
	if (!architecture.items.some(item => item.card)) { return architecture; }
	return { ...architecture, items: architecture.items.map(item => {
		if (!item.card || !item.doc) { return item; }
		const { card: _card, ...plain } = item; const lines = plainDoc(item.doc.body).split('\n'); const room = Math.max(1, Math.floor((item.height - 24) / 16) - 1); let used = 0; const shown: string[] = [];
		for (const line of lines) { used += Math.max(1, Math.ceil(line.length * 5.8 / (item.width - 28))); if (used > room) { shown.push('…'); break; } shown.push(line); }
		return { ...plain, text: [item.text, ...shown].join('\n'), fontSize: 11, textAlign: 'left' as const, verticalAlign: 'top' as const, fill: item.fill ?? '#ffffff', textColor: item.textColor ?? '#1d2233', strokeColor: item.strokeColor ?? docKinds[item.doc.kind].colour };
	}) };
}

export interface DocSection {
	readonly id: string; readonly title: string;
	/** What the element is: "Virtual network", "Frame", "Runbook". */
	readonly type: string;
	readonly doc?: ElementDoc;
	/** Its text comes from the drawing itself (a note, a map, a board), so it is not a page to write on here. */
	readonly drawn?: boolean; readonly container: boolean; readonly children: readonly DocSection[];
}

/** The design as a document: containers and frames are sections, and what is in them follows in reading order. */
export function documentSections(architecture: Architecture): DocSection[] {
	const boxes = new Map(componentBoxes(architecture).map(box => [box.id, box])); const area = (id: string) => { const box = boxes.get(id); return box ? box.width * box.height : 0; };
	const holders = [...architecture.items.filter(item => item.kind === 'frame'), ...architecture.resources.filter(isResourceContainer)].map(item => item.id).sort((a, b) => area(a) - area(b));
	const around = (id: string) => {
		const box = boxes.get(id); if (!box) { return undefined; }
		const x = box.x + box.width / 2; const y = box.y + box.height / 2;
		return holders.find(holder => { const outer = boxes.get(holder)!; return holder !== id && area(holder) > area(id) && x >= outer.x && x <= outer.x + outer.width && y >= outer.y && y <= outer.y + outer.height; });
	};
	const mind = new MindIndex(architecture.items); const known = new Set(architecture.resources.map(resource => resource.id)); const below = new Map<string | undefined, (Resource | BoardItem)[]>();
	const place = (parent: string | undefined, element: Resource | BoardItem) => { below.set(parent, [...below.get(parent) ?? [], element]); };
	for (const resource of architecture.resources) { const parent = visualParentId(resource); const near = around(resource.id);
		// A frame drawn between a resource and the container it is in is a section of its own.
		place(parent && known.has(parent) ? near && !known.has(near) && area(near) < area(parent) ? near : parent : near, resource); }
	// One database is one section, wherever its tables stand.
	const tables = architecture.items.filter(item => item.table);
	for (const item of architecture.items) {
		if (item.kind === 'ink' || item.mind?.parent) { continue; }
		// Loose shapes and labels are part of the picture; they join the document once they have something to say.
		if (item.kind === 'frame' || item.doc || item.mind || item.kanban || item === tables[0] || (item.kind === 'note' && item.text.trim())) { place(around(item.id), item); }
	}
	const seen = new Set<string>();
	const section = (element: Resource | BoardItem): DocSection[] => {
		if (seen.has(element.id)) { return []; }
		seen.add(element.id); const inside = list(element.id);
		if ('provider' in element) { return [{ id: element.id, title: resourceTitle(element, architecture), type: resourceDefinition(element).label, ...(element.doc ? { doc: element.doc } : {}), container: isResourceContainer(element), children: inside }]; }
		const first = element.text.trim().split('\n')[0];
		if (element.table && element === tables[0]) { return [{ id: element.id, title: 'Database', type: 'Database diagram', doc: { kind: 'note', body: [...tables.map(table => table.doc?.body && `### ${table.text}\n${table.doc.body}`), schemaMarkdown(schemaOf(architecture))].filter(Boolean).join('\n\n') }, drawn: true, container: false, children: [] }]; }
		if (element.table) { return []; }
		if (element.kanban) { return [{ id: element.id, title: first || 'Kanban board', type: 'Kanban board', doc: { kind: 'note', body: [element.doc?.body, boardMarkdown(element.kanban)].filter(Boolean).join('\n\n') }, drawn: true, container: false, children: [] }]; }
		if (element.mind) { return [{ id: element.id, title: first || 'Mind map', type: 'Mind map', doc: { kind: 'note', body: [element.doc?.body, outline(mind, element.id, 0)].filter(Boolean).join('\n\n') }, drawn: true, container: false, children: [] }]; }
		if (element.kind === 'note' && !element.doc) { return [{ id: element.id, title: first, type: 'Sticky note', doc: { kind: 'note', body: element.text.trim().slice(first.length).trim() }, drawn: true, container: false, children: [] }]; }
		return [{ id: element.id, title: first || (element.kind === 'frame' ? 'Untitled frame' : 'Untitled'), type: element.kind === 'frame' ? element.slide ? 'Slide' : 'Frame' : element.doc ? docKinds[element.doc.kind].label : 'Drawing', ...(element.doc ? { doc: element.doc } : {}), container: element.kind === 'frame', children: inside }];
	};
	const list = (parent: string | undefined): DocSection[] => [...below.get(parent) ?? []].sort((a, b) => {
		const p = boxes.get(a.id) ?? { x: 0, y: 0 }; const q = boxes.get(b.id) ?? { x: 0, y: 0 };
		return Math.round(p.y / 60) - Math.round(q.y / 60) || p.x - q.x;
	}).flatMap(section);
	const out = list(undefined);
	// Resources that contain each other in a loop have no top; they still belong in the document.
	return [...out, ...architecture.resources.filter(resource => !seen.has(resource.id)).flatMap(section)];
}

const outline = (index: MindIndex, id: string, depth: number): string => index.children(id).map(child => '    '.repeat(depth) + '- ' + (child.text.trim().replace(/\s*\n\s*/g, ' ') || '…') + (index.children(child.id).length ? '\n' + outline(index, child.id, depth + 1) : '')).join('\n');

/** Headings inside a page move below the heading of its section. */
const nested = (body: string, level: number) => { let code = false; return body.split('\n').map(line => { if (/^```/.test(line)) { code = !code; } return code ? line : line.replace(/^(#{1,6})(?=\s)/, marks => '#'.repeat(Math.min(6, marks.length + level))); }).join('\n'); };

/** The whole document as one Markdown file, with a table of contents. */
export function documentMarkdown(architecture: Architecture): string {
	const refs = new Map(architecture.resources.map(resource => [resource.id, resourceIdentity(resource)])); const sections = documentSections(architecture); const used = new Map<string, number>(); const anchors = new Map<string, string>(); const contents: string[] = []; const pages: string[] = [];
	const write = (list: readonly DocSection[], level: number) => {
		for (const item of list) {
			const title = item.title.replace(/([\\*_`[\]<>#])/g, '\\$1'); const base = item.title.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-'); const count = used.get(base) ?? 0; used.set(base, count + 1); anchors.set(refs.get(item.id) ?? item.id, base + (count ? '-' + count : ''));
			contents.push('    '.repeat(level) + `- [${title}](#${base}${count ? '-' + count : ''})`);
			pages.push('#'.repeat(Math.min(6, level + 2)) + ' ' + title, '*' + item.type + '*'); if (item.doc?.body.trim()) { pages.push(nested(item.doc.body.trim(), level + 2)); }
			write(item.children, level + 1);
		}
	};
	write(sections, 0);
	// A link to an element goes to its section; one to something without a section keeps its words.
	const linked = (page: string) => page.replace(/\[((?:\\.|[^\]\\])+)\]\(#([^\s()]+)\)/g, (_, words: string, ref: string) => anchors.has(ref) ? `[${words}](#${anchors.get(ref)})` : words);
	return ['# ' + architecture.name, ...(contents.length ? ['## Contents', contents.join('\n')] : []), ...pages.map(linked)].join('\n\n') + '\n';
}
