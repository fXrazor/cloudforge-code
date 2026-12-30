/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// A Kanban board on the canvas: one drawing that holds its own columns and cards. A card can point at a
// resource or drawing of the design, so work and the thing it is about stay together.

import { normaliseTagLabel, parseNoteTags, type NoteTag } from './noteTags.ts';
import type { Architecture, BoardItem } from './model.ts';

export interface KanbanColumn { readonly id: string; readonly title: string; readonly colour: string; /** The most cards that should be here at once. */ readonly limit?: number }
export interface KanbanCard {
	readonly id: string; readonly column: string; readonly title: string;
	readonly note?: string; readonly owner?: string; /** yyyy-mm-dd */ readonly due?: string; readonly tags?: readonly NoteTag[];
	/** What it is about: a Terraform address, or the id of a drawing (see pageLinks.ts). */
	readonly about?: string;
}
/** Cards are in order; each column shows its own. Work is finished in the last column. */
export interface Kanban { readonly columns: readonly KanbanColumn[]; readonly cards: readonly KanbanCard[] }

export type KanbanEdit =
	| { op: 'add'; card: KanbanCard; /** Place in the column; the end when left out. */ at?: number }
	| { op: 'addMany'; cards: readonly KanbanCard[] }
	| { op: 'card'; id: string; patch: Partial<Omit<KanbanCard, 'id' | 'column'>> }
	| { op: 'move'; id: string; column: string; at?: number }
	| { op: 'remove'; id: string }
	| { op: 'addColumn'; column: KanbanColumn }
	| { op: 'column'; id: string; patch: Partial<Omit<KanbanColumn, 'id'>> }
	| { op: 'moveColumn'; id: string; by: -1 | 1 }
	/** The cards of a removed column go to its neighbour. */
	| { op: 'removeColumn'; id: string };

export const kanbanLimits = { columns: 12, cards: 500, title: 300, name: 80, note: 4000 } as const;
export const kanbanColours = ['#6b7285', '#1f6feb', '#e3a008', '#2e7d32', '#7565bd', '#0f9d8a', '#e8590c', '#d6336c'] as const;
export const kanbanSpace = { header: 48, column: 38, gap: 10, card: 10, line: 18, meta: 22, add: 36, width: 236 } as const;

const clean = (value: string, most: number) => value.replace(/\r\n?/g, '\n').trim().slice(0, most);
const columnOf = (title: string, at: number, id: string): KanbanColumn => ({ id, title, colour: kanbanColours[at % kanbanColours.length] });

export function newKanban(titles: readonly string[], makeId: () => string): Kanban {
	return { columns: titles.slice(0, kanbanLimits.columns).map((title, at) => columnOf(clean(title, kanbanLimits.name), at, makeId())), cards: [] };
}
export const nextColumn = (kanban: Kanban, title: string, id: string): KanbanColumn => columnOf(title, kanban.columns.length, id);
export const cardsIn = (kanban: Kanban, column: string) => kanban.cards.filter(card => card.column === column);
export const isFinished = (kanban: Kanban, card: KanbanCard) => kanban.columns.length > 1 && kanban.columns.at(-1)!.id === card.column;
/** `today` is the local date as yyyy-mm-dd. */
export const isLate = (kanban: Kanban, card: KanbanCard, today: string) => !!card.due && card.due < today && !isFinished(kanban, card);

function placed(cards: readonly KanbanCard[], card: KanbanCard, at?: number): KanbanCard[] {
	const others = cards.filter(other => other.id !== card.id); const before = at === undefined ? undefined : others.filter(other => other.column === card.column)[Math.max(0, at)];
	const index = before ? others.indexOf(before) : others.length;
	return [...others.slice(0, index), card, ...others.slice(index)];
}

/** One change to a board, or `undefined` when there is nothing to change. */
export function editKanban(kanban: Kanban, edit: KanbanEdit): Kanban | undefined {
	const { columns, cards } = kanban; const has = (id: string) => columns.some(column => column.id === id);
	switch (edit.op) {
		case 'add': return has(edit.card.column) && edit.card.title.trim() && cards.length < kanbanLimits.cards ? { columns, cards: placed(cards, { ...edit.card, title: clean(edit.card.title, kanbanLimits.title) }, edit.at) } : undefined;
		case 'addMany': { const fresh = edit.cards.filter(card => has(card.column) && card.title.trim()).slice(0, kanbanLimits.cards - cards.length); return fresh.length ? { columns, cards: [...cards, ...fresh] } : undefined; }
		case 'card': {
			const now = cards.find(card => card.id === edit.id); if (!now) { return undefined; }
			const next = { ...now, ...edit.patch, title: clean(edit.patch.title ?? now.title, kanbanLimits.title) || now.title };
			// An emptied field is left out, so a saved board holds only what is filled in.
			for (const key of ['note', 'owner', 'due', 'about'] as const) { const value = clean(next[key] ?? '', key === 'note' ? kanbanLimits.note : kanbanLimits.title); if (value) { next[key] = value; } else { delete next[key]; } }
			if (!next.tags?.length) { delete next.tags; }
			return JSON.stringify(next) === JSON.stringify(now) ? undefined : { columns, cards: cards.map(card => card === now ? next : card) };
		}
		case 'move': {
			const now = cards.find(card => card.id === edit.id); if (!now || !has(edit.column)) { return undefined; }
			const next = placed(cards, { ...now, column: edit.column }, edit.at);
			const order = (list: readonly KanbanCard[]) => columns.map(column => list.filter(card => card.column === column.id).map(card => card.id).join()).join('|');
			return order(next) === order(cards) ? undefined : { columns, cards: next };
		}
		case 'remove': return cards.some(card => card.id === edit.id) ? { columns, cards: cards.filter(card => card.id !== edit.id) } : undefined;
		case 'addColumn': return columns.length < kanbanLimits.columns && !has(edit.column.id) ? { columns: [...columns, edit.column], cards } : undefined;
		case 'column': {
			const now = columns.find(column => column.id === edit.id); if (!now) { return undefined; }
			const { limit, ...next } = { ...now, ...edit.patch, title: clean(edit.patch.title ?? now.title, kanbanLimits.name) || now.title }; const most = limit && limit >= 1 ? Math.min(99, Math.round(limit)) : undefined;
			return next.title === now.title && next.colour === now.colour && most === now.limit ? undefined : { columns: columns.map(column => column === now ? { ...next, ...(most ? { limit: most } : {}) } : column), cards };
		}
		case 'moveColumn': {
			const at = columns.findIndex(column => column.id === edit.id); const to = at + edit.by; if (at < 0 || !columns[to]) { return undefined; }
			const next = [...columns]; [next[at], next[to]] = [next[to], next[at]]; return { columns: next, cards };
		}
		case 'removeColumn': {
			const at = columns.findIndex(column => column.id === edit.id); const heir = columns[at - 1] ?? columns[at + 1]; if (at < 0 || !heir) { return undefined; }
			return { columns: columns.filter(column => column.id !== edit.id), cards: cards.map(card => card.column === edit.id ? { ...card, column: heir.id } : card) };
		}
	}
}

/** About how tall a card is: the canvas measures for itself, exports and the height of the board use this. */
export function cardHeight(card: KanbanCard, width: number): number {
	const across = Math.max(6, Math.floor((width - kanbanSpace.card * 2) / 6.8));
	const lines = card.title.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / across)), 0);
	const meta = [card.tags?.length, card.about, card.owner || card.due || card.note].filter(Boolean).length;
	return kanbanSpace.card * 2 + lines * kanbanSpace.line + meta * kanbanSpace.meta;
}
export const kanbanWidth = (columns: number) => kanbanSpace.gap + columns * (kanbanSpace.width + kanbanSpace.gap);
const columnWidth = (kanban: Kanban, width: number) => (width - kanbanSpace.gap * (kanban.columns.length + 1)) / kanban.columns.length;
/** How tall the board must be to show every card. */
export function kanbanHeight(kanban: Kanban, width: number): number {
	const { header, column, gap, add } = kanbanSpace; const across = columnWidth(kanban, width);
	return header + column + add + gap * 2 + Math.max(90, ...kanban.columns.map(entry => cardsIn(kanban, entry.id).reduce((sum, card) => sum + cardHeight(card, across - gap * 2) + 8, 0)));
}
/** A board stops growing here and its columns scroll, so a board with many cards still fits on a screen. Someone can drag it taller. */
const tallest = 1000;
/** The drawing after its board changed: it grows with its cards and columns, and never shrinks on its own. */
export function withKanban(item: BoardItem, kanban: Kanban): BoardItem {
	const more = kanban.columns.length - (item.kanban?.columns.length ?? kanban.columns.length);
	const width = more ? Math.max(kanbanWidth(1), item.width + more * (item.width - kanbanSpace.gap) / (kanban.columns.length - more)) : item.width;
	return { ...item, kanban, width, height: Math.max(item.height, Math.min(tallest, kanbanHeight(kanban, width))) };
}
export function kanbanItem(title: string, kanban: Kanban, id: string, at: { x: number; y: number }): BoardItem {
	const width = kanbanWidth(kanban.columns.length);
	return { id, kind: 'shape', shape: 'rectangle', text: title, kanban, width, height: Math.max(360, Math.min(tallest, kanbanHeight(kanban, width))), positions: { visual: { ...at }, technical: { ...at } }, members: [] };
}

/** What is on a board, written out for the AI. */
export const boardText = (kanban: Kanban) => kanban.columns.map(column => [`${column.title}${column.limit ? ` (at most ${column.limit})` : ''}:`, ...cardsIn(kanban, column.id).map(card => `- ${JSON.stringify(card.title)}${[card.about && ` | about ${card.about}`, card.owner && ` | owner ${card.owner}`, card.due && ` | due ${card.due}`].filter(Boolean).join('')}`)].join('\n')).join('\n');

/** A sticky note as a card: its first line is the title, the rest is the note. */
export function cardFromNote(note: Pick<BoardItem, 'text' | 'tags'>, column: string, id: string): KanbanCard {
	const [title, ...rest] = note.text.trim().split('\n'); const more = rest.join('\n').trim();
	return { id, column, title: clean(title, kanbanLimits.title) || 'Untitled', ...(more ? { note: more.slice(0, kanbanLimits.note) } : {}), ...(note.tags?.length ? { tags: note.tags } : {}) };
}
/** A card as a sticky note, for one dragged out onto the canvas. */
export const noteFromCard = (card: KanbanCard, id: string, at: { x: number; y: number }): BoardItem => ({ id, kind: 'note', text: [card.title, card.note].filter(Boolean).join('\n'), width: 220, height: 140, positions: { visual: { ...at }, technical: { ...at } }, members: [], ...(card.tags?.length ? { tags: [...card.tags] } : {}) });

const text = (value: unknown, most: number) => typeof value === 'string' ? value.slice(0, most) : '';
/** A saved board, with anything malformed dropped. */
export function parseKanban(value: unknown): Kanban | undefined {
	const raw = value as { columns?: unknown; cards?: unknown } | null | undefined; if (!raw || !Array.isArray(raw.columns)) { return undefined; }
	const seen = new Set<string>(); const fresh = (id: unknown): id is string => typeof id === 'string' && !!id && !seen.has(id) && !!seen.add(id);
	const columns = raw.columns.slice(0, kanbanLimits.columns).flatMap((entry: Partial<KanbanColumn> | null, at): KanbanColumn[] => entry && fresh(entry.id) ? [{ id: entry.id, title: text(entry.title, kanbanLimits.name), colour: typeof entry.colour === 'string' && /^#[0-9a-f]{6}$/i.test(entry.colour) ? entry.colour : kanbanColours[at % kanbanColours.length], ...(Number.isInteger(entry.limit) && entry.limit! > 0 && entry.limit! < 100 ? { limit: entry.limit } : {}) }] : []);
	if (!columns.length) { return undefined; }
	const cards = (Array.isArray(raw.cards) ? raw.cards : []).slice(0, kanbanLimits.cards).flatMap((entry: Partial<KanbanCard> | null): KanbanCard[] => {
		if (!entry || !columns.some(column => column.id === entry.column) || !text(entry.title, 1).trim() || !fresh(entry.id)) { return []; }
		const tags = parseNoteTags(entry.tags); const note = text(entry.note, kanbanLimits.note); const owner = text(entry.owner, kanbanLimits.title); const about = text(entry.about, kanbanLimits.title); const due = text(entry.due, 10);
		return [{ id: entry.id, column: entry.column!, title: text(entry.title, kanbanLimits.title), ...(note ? { note } : {}), ...(owner ? { owner } : {}), ...(/^\d{4}-\d\d-\d\d$/.test(due) ? { due } : {}), ...(tags.length ? { tags } : {}), ...(about ? { about } : {}) }];
	});
	return { columns, cards };
}
export const tagLabels = (value: string) => [...new Set(value.split(',').map(normaliseTagLabel).filter(Boolean))].slice(0, 6);

/** Boards as plain shapes, for exports and previews that know nothing of boards. */
export function withPlainBoards(architecture: Architecture): Architecture {
	if (!architecture.items.some(item => item.kanban)) { return architecture; }
	return { ...architecture, items: architecture.items.flatMap(item => {
		if (!item.kanban) { return [item]; }
		// A picture cannot scroll, so there the board is as tall as its cards.
		const { kanban, ...rest } = item; const plain = { ...rest, height: Math.max(item.height, kanbanHeight(kanban, item.width)) }; const { header, column: head, gap } = kanbanSpace; const across = columnWidth(kanban, item.width); const origin = item.positions.visual;
		const part = (id: string, x: number, y: number, width: number, height: number, words: string, look: Partial<BoardItem>): BoardItem => { const at = { x: origin.x + x, y: origin.y + y }; return { id: item.id + '-' + id, kind: 'shape', shape: 'rounded', text: words, width, height, positions: { visual: at, technical: at }, members: [], textAlign: 'left', verticalAlign: 'middle', fontSize: 13, textColor: '#1d2233', strokeColor: '#d9dce6', strokeWidth: 1, ...look }; };
		return [
			{ ...plain, shape: 'rounded' as const, fill: item.fill ?? '#ffffff', strokeColor: item.strokeColor ?? '#b8c6dc', fontSize: 16, bold: true, textAlign: 'left' as const, verticalAlign: 'top' as const, textColor: '#1d2233' },
			...kanban.columns.flatMap((column, at) => {
				const x = gap + at * (across + gap); const cards = cardsIn(kanban, column.id); let y = header + head;
				return [part(column.id, x, header, across, plain.height - header - gap, `${column.title} (${cards.length}${column.limit ? ' of ' + column.limit : ''})`, { fill: '#f3f4f8', strokeColor: '#f3f4f8', bold: true, verticalAlign: 'top' }), part(column.id + '-colour', x, header, across, 4, '', { shape: 'rectangle', fill: column.colour, strokeColor: column.colour }),
					...cards.map(card => {
						const words = [card.title, card.about?.split('.').pop(), [card.owner, card.due].filter(Boolean).join(' · '), card.tags?.map(tag => tag.label).join(', ')].filter(Boolean).join('\n'); const height = cardHeight(card, across - gap * 2); const top = y; y += height + 8;
						return part(card.id, x + gap, top, across - gap * 2, height, words, { fill: '#ffffff', fontSize: 12 });
					})];
			}),
		];
	}) };
}
