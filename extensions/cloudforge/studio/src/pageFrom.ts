/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// One documentation page out of what is selected: sticky notes give their words, a mind map its outline,
// and everything else a link, so the page and the drawing stay together.

import { schemaOf } from './schemaDrawing.ts';
import { schemaMarkdown } from './schemaText.ts';
import { componentBoxes } from './components.ts';
import { boardMarkdown, docLimit } from './elementDocs.ts';
import { MindIndex } from './mindMap.ts';
import type { Architecture, BoardItem } from './model.ts';
import { pageElements } from './pageLinks.ts';

const line = (text: string) => text.trim().replace(/\s*\n\s*/g, ' ');
const inLink = (text: string) => text.replace(/([\\[\]])/g, '\\$1');

export interface PageDraft { readonly title: string; readonly body: string }

/** Nothing when the selection has no words and nothing to link to. */
export function pageFrom(architecture: Architecture, ids: readonly string[]): PageDraft | undefined {
	const chosen = new Set(ids); const boxes = new Map(componentBoxes(architecture).map(box => [box.id, box])); const mind = new MindIndex(architecture.items);
	const near = (a: { id: string }, b: { id: string }) => { const p = boxes.get(a.id) ?? { x: 0, y: 0 }; const q = boxes.get(b.id) ?? { x: 0, y: 0 }; return Math.round(p.y / 60) - Math.round(q.y / 60) || p.x - q.x; };
	const items = architecture.items.filter(item => chosen.has(item.id) && item.kind !== 'ink').sort(near);
	const frame = items.find(item => item.kind === 'frame' && item.text.trim()); const notes = items.filter(item => item.kind === 'note' && !item.mind && item.text.trim());
	const parts: string[] = [];
	if (notes.length) {
		const long = notes.some(note => note.text.trim().includes('\n'));
		parts.push(notes.map(note => { const [first, ...rest] = note.text.trim().split('\n'); const tags = (note.tags ?? []).map(tag => ` \`${tag.label}\``).join(''); return long ? `## ${first.trim()}${tags}${rest.length ? '\n' + rest.join('\n').trim() : ''}` : `- ${first.trim()}${tags}`; }).join(long ? '\n\n' : '\n'));
	}
	const outline = (item: BoardItem, depth: number): string[] => [`${'    '.repeat(depth)}- ${line(item.text) || '…'}`, ...mind.children(item.id).flatMap(child => outline(child, depth + 1))];
	const topics = items.filter(item => item.mind && !(item.mind.parent && chosen.has(item.mind.parent)));
	if (topics.length) { parts.push(topics.flatMap(item => outline(item, 0)).join('\n')); }
	for (const board of items) { if (board.kanban) { parts.push(`## ${line(board.text) || 'Board'}\n${boardMarkdown(board.kanban)}`); } }
	const tables = items.filter(item => item.table); if (tables.length) { parts.push(schemaMarkdown(schemaOf(architecture, tables.map(item => item.id)))); }
	const told = new Set([...notes, ...topics, ...items.filter(item => item.kanban || item.mind || item.table), ...(frame ? [frame] : [])].map(item => item.id));
	const linked = pageElements(architecture).filter(element => chosen.has(element.id) && !told.has(element.id)).sort(near);
	if (linked.length) { parts.push((parts.length ? '## About\n' : '') + linked.map(element => `- [${inLink(element.title)}](#${element.ref}), ${element.type.toLowerCase()}`).join('\n')); }
	if (!parts.length) { return undefined; }
	const title = frame ? line(frame.text) : linked.length === 1 && !notes.length ? 'About ' + linked[0].title : notes.length ? 'Notes' : topics.length ? line(topics[0].text) || 'Mind map' : tables.length ? tables.length === 1 ? 'Table ' + line(tables[0].text) : 'Database' : 'About this part';
	const body = parts.join('\n\n'); return { title: title.slice(0, 200), body: body.length <= docLimit ? body : body.slice(0, docLimit - 2).replace(/\n[^\n]*$/, '\n…') };
}
