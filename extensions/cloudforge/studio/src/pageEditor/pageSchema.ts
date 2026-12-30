/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Schema, type Attrs, type Mark, type Node as PageNode, type NodeSpec } from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';
import { calloutKinds, joined, markColours, readPage, safeLink, writePage, type Align, type Block, type CalloutKind, type Cell, type ListEntry, type MarkColour, type Marks, type Run } from '../markdownBlocks.ts';

const colourOf = (value: unknown) => markColours.includes(value as MarkColour) ? value as MarkColour : null;
const tables = tableNodes({
	tableGroup: 'block', cellContent: 'paragraph', cellAttributes: {
		align: { default: null, getFromDOM: dom => { const align = dom.style.textAlign; return align === 'center' || align === 'right' || align === 'left' ? align : null; }, setDOMAttr: (value, attrs) => { if (value) { attrs.style = (attrs.style ?? '') + `text-align:${value};`; } } },
		colour: { default: null, getFromDOM: dom => colourOf(dom.dataset.colour), setDOMAttr: (value, attrs) => { if (value) { attrs['data-colour'] = value; } } }
	}
});

/** What a page can hold. It is no more than Markdown can write down, so every page is saved whole. */
export const pageSchema = new Schema({
	nodes: {
		doc: { content: 'block+' },
		paragraph: { content: 'inline*', group: 'block', parseDOM: [{ tag: 'p' }], toDOM: () => ['p', 0] },
		heading: { attrs: { level: { default: 2 } }, content: 'inline*', group: 'block', defining: true, parseDOM: [1, 2, 3, 4, 5, 6].map(level => ({ tag: 'h' + level, attrs: { level } })), toDOM: node => ['h' + Math.min(6, node.attrs.level + 2), { 'data-level': String(node.attrs.level) }, 0] },
		code_block: { attrs: { language: { default: '' } }, content: 'text*', marks: '', group: 'block', code: true, defining: true, parseDOM: [{ tag: 'pre', preserveWhitespace: 'full', getAttrs: dom => ({ language: dom.dataset.language ?? '' }) }], toDOM: node => ['pre', { 'data-language': node.attrs.language }, ['code', 0]] },
		horizontal_rule: { group: 'block', parseDOM: [{ tag: 'hr' }], toDOM: () => ['hr'] },
		blockquote: { content: 'block+', group: 'block', defining: true, parseDOM: [{ tag: 'blockquote' }], toDOM: () => ['blockquote', 0] },
		callout: { attrs: { kind: { default: 'note' } }, content: 'block+', group: 'block', defining: true, parseDOM: [{ tag: 'div[data-callout]', getAttrs: dom => ({ kind: Object.hasOwn(calloutKinds, dom.dataset.callout ?? '') ? dom.dataset.callout : 'note' }) }], toDOM: node => ['div', { class: 'callout is-' + node.attrs.kind, 'data-callout': node.attrs.kind, 'data-title': calloutKinds[node.attrs.kind as CalloutKind] }, 0] },
		toggle: { attrs: { open: { default: true } }, content: 'toggle_title block+', group: 'block', defining: true, parseDOM: [{ tag: 'div[data-toggle]', getAttrs: dom => ({ open: dom.dataset.toggle !== 'shut' }) }], toDOM: node => ['div', { class: 'page-toggle', 'data-toggle': node.attrs.open ? 'open' : 'shut' }, 0] },
		toggle_title: { content: 'inline*', defining: true, parseDOM: [{ tag: 'p[data-toggle-title]', priority: 60 }], toDOM: () => ['p', { class: 'toggle-title', 'data-toggle-title': '' }, 0] },
		group: { content: 'block+', group: 'block', defining: true, parseDOM: [{ tag: 'div[data-group]' }], toDOM: () => ['div', { class: 'page-group', 'data-group': '' }, 0] },
		columns: { content: 'column{2,4}', group: 'block', defining: true, isolating: true, parseDOM: [{ tag: 'div[data-columns]' }], toDOM: () => ['div', { class: 'page-columns', 'data-columns': '' }, 0] },
		column: { attrs: { width: { default: 1 } }, content: 'block+', isolating: true, parseDOM: [{ tag: 'div[data-column]', getAttrs: dom => ({ width: Number(dom.dataset.column) || 1 }) }], toDOM: node => ['div', { class: 'page-column', 'data-column': String(node.attrs.width), style: `flex-grow:${node.attrs.width}` }, 0] },
		bullet_list: { content: 'list_item+', group: 'block list', parseDOM: [{ tag: 'ul' }], toDOM: () => ['ul', 0] },
		ordered_list: { attrs: { start: { default: 1 } }, content: 'list_item+', group: 'block list', parseDOM: [{ tag: 'ol', getAttrs: dom => ({ start: (dom as HTMLOListElement).start ?? 1 }) }], toDOM: node => ['ol', node.attrs.start === 1 ? {} : { start: String(node.attrs.start) }, 0] },
		list_item: { attrs: { done: { default: null } }, content: 'paragraph list*', defining: true, parseDOM: [{ tag: 'li', getAttrs: dom => ({ done: dom.dataset.done === 'true' ? true : dom.dataset.done === 'false' ? false : null }) }], toDOM: node => ['li', node.attrs.done === null ? {} : { class: 'is-task', 'data-done': String(node.attrs.done) }, 0] },
		...tables, table: { ...tables.table, attrs: { board: { default: null } } } as NodeSpec,
		math: { attrs: { tex: { default: '' } }, inline: true, group: 'inline', atom: true, draggable: false, parseDOM: [{ tag: 'span[data-math]', getAttrs: dom => ({ tex: dom.dataset.math ?? '' }) }], toDOM: node => ['span', { class: 'page-math', 'data-math': node.attrs.tex }, '$' + node.attrs.tex + '$'], leafText: node => '$' + node.attrs.tex + '$' },
		hard_break: { inline: true, group: 'inline', selectable: false, parseDOM: [{ tag: 'br' }], toDOM: () => ['br'], leafText: () => '\n' },
		text: { group: 'inline' }
	},
	marks: {
		link: { attrs: { href: {} }, inclusive: false, parseDOM: [{ tag: 'a[href]', getAttrs: dom => { const href = dom.getAttribute('href') ?? ''; return safeLink(href) ? { href } : false; } }], toDOM: mark => ['a', mark.attrs.href[0] === '#' ? { href: mark.attrs.href, class: 'page-ref' } : { href: mark.attrs.href, rel: 'noreferrer noopener', title: mark.attrs.href + '\nCtrl+click to open' }, 0] },
		bold: { parseDOM: [{ tag: 'strong' }, { tag: 'b', getAttrs: dom => dom.style.fontWeight === 'normal' ? false : null }, { style: 'font-weight', getAttrs: value => /^(?:bold(?:er)?|[6-9]\d\d)$/.test(value) && null }], toDOM: () => ['strong', 0] },
		italic: { parseDOM: [{ tag: 'i' }, { tag: 'em' }, { style: 'font-style=italic' }], toDOM: () => ['em', 0] },
		underline: { parseDOM: [{ tag: 'u' }], toDOM: () => ['u', 0] },
		strike: { parseDOM: [{ tag: 's' }, { tag: 'del' }], toDOM: () => ['del', 0] },
		colour: { attrs: { colour: {} }, parseDOM: [{ tag: 'span[class^="ink-"]', getAttrs: dom => { const colour = colourOf(dom.className.slice(4)); return colour ? { colour } : false; } }], toDOM: mark => ['span', { class: 'ink-' + mark.attrs.colour }, 0] },
		highlight: { attrs: { colour: { default: 'yellow' } }, parseDOM: [{ tag: 'mark', getAttrs: dom => ({ colour: colourOf(dom.className) ?? 'yellow' }) }], toDOM: mark => ['mark', { class: mark.attrs.colour }, 0] },
		code: { parseDOM: [{ tag: 'code' }], toDOM: () => ['code', 0] }
	}
});
const { nodes, marks } = pageSchema;

// --- Blocks to nodes ------------------------------------------------------------------------------------------

const marksFor = (look: Marks): Mark[] => [
	...(look.link ? [marks.link.create({ href: look.link })] : []), ...(look.bold ? [marks.bold.create()] : []), ...(look.italic ? [marks.italic.create()] : []), ...(look.underline ? [marks.underline.create()] : []),
	...(look.strike ? [marks.strike.create()] : []), ...(look.colour ? [marks.colour.create({ colour: look.colour })] : []), ...(look.highlight ? [marks.highlight.create({ colour: look.highlight })] : []), ...(look.code ? [marks.code.create()] : [])
];
const inline = (runs: readonly Run[]): PageNode[] => runs.flatMap(run => run.marks.math ? [nodes.math.create({ tex: run.text }, null, marksFor(run.marks))] : run.text.split('\n').flatMap((part, index) => [...(index ? [nodes.hard_break.create()] : []), ...(part ? [pageSchema.text(part, marksFor(run.marks))] : [])]));
const inside = (blocks: readonly Block[]) => blocks.length ? blocks.map(toNode) : [nodes.paragraph.create()];

function toNode(block: Block): PageNode {
	switch (block.type) {
		case 'paragraph': return nodes.paragraph.create(null, inline(block.runs));
		case 'heading': return nodes.heading.create({ level: block.level }, inline(block.runs));
		case 'code': return nodes.code_block.create({ language: block.language }, block.text ? pageSchema.text(block.text) : null);
		case 'rule': return nodes.horizontal_rule.create();
		case 'quote': return nodes.blockquote.create(null, inside(block.blocks));
		case 'callout': return nodes.callout.create({ kind: block.kind }, inside(block.blocks));
		case 'toggle': return nodes.toggle.create({ open: block.open }, [nodes.toggle_title.create(null, inline(block.runs)), ...inside(block.blocks)]);
		case 'list': return (block.ordered ? nodes.ordered_list : nodes.bullet_list).create(block.ordered ? { start: block.start } : null, block.items.map(item => nodes.list_item.create({ done: item.done ?? null }, [nodes.paragraph.create(null, inline(item.runs)), ...item.below.filter(below => below.type === 'list').map(toNode)])));
		case 'group': return nodes.group.create(null, inside(block.blocks));
		case 'columns': return nodes.columns.create(null, block.columns.map((column, index) => nodes.column.create({ width: block.widths?.[index] ?? 1 }, inside(column))));
		case 'table': return nodes.table.create({ board: block.board ?? null }, block.rows.map((row, y) => nodes.table_row.create(null, row.map((cell, x) => cellNode(!y, { align: block.align[x], colour: cell.colour ?? null }, inline(cell.runs))))));
	}
}
export const cellNode = (header: boolean, attrs: Attrs, content?: readonly PageNode[]) => (header ? nodes.table_header : nodes.table_cell).create({ align: attrs.align ?? null, colour: attrs.colour ?? null }, nodes.paragraph.create(null, content));
export const pageNodes = (markdown: string) => inside(readPage(markdown));
export const pageDocument = (markdown: string) => nodes.doc.create(null, pageNodes(markdown));

// --- Nodes to blocks ------------------------------------------------------------------------------------------

export function runsOf(node: PageNode): Run[] {
	const out: Run[] = [];
	node.forEach(child => {
		const look: { -readonly [Key in keyof Marks]: Marks[Key] } = {};
		for (const mark of child.marks) { if (mark.type === marks.link) { look.link = mark.attrs.href; } else if (mark.type === marks.colour) { look.colour = mark.attrs.colour; } else if (mark.type === marks.highlight) { look.highlight = mark.attrs.colour; } else { look[mark.type.name as 'bold'] = true; } }
		if (child.type === nodes.math) { if (child.attrs.tex.trim()) { out.push({ text: child.attrs.tex.trim(), marks: { ...look, math: true } }); } return; }
		out.push({ text: child.isText ? child.text! : '\n', marks: look });
	});
	return joined(out);
}

/** The cells of a table as rows of equal length. Merged cells, which only a paste can bring, are split again. */
export function tableGrid(table: PageNode): PageNode[][] {
	const rows: PageNode[][] = Array.from({ length: table.childCount }, () => []);
	table.forEach((row, _offset, y) => { let x = 0; row.forEach(cell => {
		while (rows[y][x]) { x++; }
		for (let down = 0; down < cell.attrs.rowspan && y + down < rows.length; down++) { for (let across = 0; across < cell.attrs.colspan; across++) { rows[y + down][x + across] = down || across ? cellNode(false, {}) : cell; } }
		x += cell.attrs.colspan;
	}); });
	const wide = Math.max(1, ...rows.map(row => row.length));
	return rows.map(row => Array.from({ length: wide }, (_, x) => row[x] ?? cellNode(false, {})));
}

const blocksOf = (node: PageNode): Block[] => { const out: Block[] = []; node.forEach(child => { const block = toBlock(child); if (block) { out.push(block); } }); return out; };
function toBlock(node: PageNode): Block | undefined {
	switch (node.type) {
		case nodes.paragraph: return node.childCount ? { type: 'paragraph', runs: runsOf(node) } : undefined;
		case nodes.heading: return { type: 'heading', level: node.attrs.level, runs: runsOf(node) };
		case nodes.code_block: return { type: 'code', language: node.attrs.language, text: node.textContent };
		case nodes.horizontal_rule: return { type: 'rule' };
		case nodes.blockquote: return { type: 'quote', blocks: blocksOf(node) };
		case nodes.callout: return { type: 'callout', kind: node.attrs.kind, blocks: blocksOf(node) };
		case nodes.toggle: return { type: 'toggle', open: node.attrs.open, runs: runsOf(node.firstChild!), blocks: blocksOf(node) };
		case nodes.group: return { type: 'group', blocks: blocksOf(node) };
		case nodes.columns: { const widths = node.content.content.map(column => column.attrs.width as number); return { type: 'columns', ...(widths.every(width => width === widths[0]) ? {} : { widths }), columns: node.content.content.map(blocksOf) }; }
		case nodes.bullet_list: case nodes.ordered_list: {
			const items: ListEntry[] = []; node.forEach(item => { const below: Block[] = []; item.forEach((child, _offset, index) => { const list = index ? toBlock(child) : undefined; if (list) { below.push(list); } }); items.push({ runs: item.firstChild ? runsOf(item.firstChild) : [], ...(item.attrs.done === null ? {} : { done: item.attrs.done }), below }); });
			return { type: 'list', ordered: node.type === nodes.ordered_list, start: node.attrs.start ?? 1, items };
		}
		case nodes.table: {
			const grid = tableGrid(node);
			return { type: 'table', align: grid[0].map((cell): Align => cell.attrs.align), rows: grid.map(row => row.map((cell): Cell => ({ runs: cell.firstChild ? runsOf(cell.firstChild) : [], ...(cell.attrs.colour ? { colour: cell.attrs.colour } : {}) }))), ...(node.attrs.board ? { board: node.attrs.board } : {}) };
		}
		default: return undefined;
	}
}
export const pageBlocks = blocksOf;
export const pageMarkdown = (doc: PageNode) => writePage(blocksOf(doc));
