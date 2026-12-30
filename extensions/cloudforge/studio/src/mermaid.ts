/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Mermaid text to a diagram that can be edited: flowcharts become shapes and lines, mindmaps a mind map, kanban a board.

import { mindMapItems, mindTemplates, applyMindCommand, layoutMindMap } from './mindMap.ts';
import { elementEndpoint } from './connectionEndpoints.ts';
import { kanbanItem, kanbanLimits, newKanban } from './kanban.ts';
import type { Architecture, BoardItem, DesignConnection, Position } from './model.ts';
import { textWidth } from './drawingTextFit.ts';
import type { ShapeId } from './shapes.ts';

/** Without the fence of a code block and the settings between two lines of dashes. */
const withoutSettings = (text: string) => text.replace(/^\s*```mermaid\s*|\s*```\s*$/g, '').replace(/^\s*---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n/, '');
export const isMermaid = (text: string) => /^\s*(?:%%[^\n]*\n\s*)*(?:(?:flowchart|graph)(?:[ \t]+(?:TB|TD|BT|RL|LR))?[ \t]*(?:;|\r?\n|$)|(?:mindmap|kanban)\s*\n)/.test(withoutSettings(text));

interface Node { id: string; text: string; shape: ShapeId; group?: string }
interface Edge { from: string; to: string; text?: string; pattern?: 'dotted'; thick?: boolean; arrow: boolean; back?: boolean; head?: 'circle' | 'bar' }
export interface Flowchart { direction: 'TB' | 'BT' | 'LR' | 'RL'; nodes: Map<string, Node>; edges: Edge[]; groups: { id: string; title: string }[] }

/** Longest opening first, so `((` is not read as `(`. */
const brackets: readonly (readonly [string, string, ShapeId])[] = [
	['(((', ')))', 'ellipse'], ['((', '))', 'ellipse'], ['([', '])', 'terminator'], ['[(', ')]', 'database'], ['[[', ']]', 'subprocess'], ['{{', '}}', 'hexagon'],
	['[/', '/]', 'data'], ['[\\', '\\]', 'data'], ['[/', '\\]', 'trapezoid'], ['[\\', '/]', 'trapezoid'], ['[', ']', 'rectangle'], ['(', ')', 'rounded'], ['{', '}', 'diamond'], ['>', ']', 'rectangle'],
];
const plainText = (text: string) => text.trim().replace(/^"([\s\S]*)"$/, '$1').replace(/^`([\s\S]*)`$/, '$1').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/#quot;/g, '"').replace(/#amp;/g, '&').replace(/#(\d+);/g, (_, code) => String.fromCodePoint(Math.min(0x10ffff, Number(code)))).trim();

export function parseFlowchart(source: string): Flowchart {
	const text = source.replace(/^\s*```mermaid\s*|\s*```\s*$/g, ''); const nodes = new Map<string, Node>(); const edges: Edge[] = []; const groups: Flowchart['groups'] = []; const open: string[] = [];
	let direction: Flowchart['direction'] = 'TB';
	const statements = text.split(/\r?\n/).flatMap(line => splitOutside(line.replace(/^\s*%%.*$/, ''))).map(line => line.trim()).filter(Boolean);
	for (const line of statements) {
		const head = /^(?:flowchart|graph)(?:\s+(TB|TD|BT|RL|LR))?$/.exec(line);
		if (head) { direction = head[1] === 'TD' || !head[1] ? 'TB' : head[1] as Flowchart['direction']; continue; }
		if (/^(?:style|classDef|class|linkStyle|click|direction|accTitle|accDescr)\b/.test(line)) { continue; }
		const group = /^subgraph\s+(.+)$/.exec(line);
		if (group) { const named = /^([\w-]+)\s*\[([\s\S]+)\]$/.exec(group[1]); const id = named ? named[1] : plainText(group[1]); groups.push({ id, title: plainText(named ? named[2] : group[1]) }); open.push(id); continue; }
		if (line === 'end') { open.pop(); continue; }
		readChain(line);
	}
	// A line to a subgraph goes to its first node: frames cannot be connected.
	for (const group of groups) {
		const first = [...nodes.values()].find(node => node.group === group.id); const stand = nodes.get(group.id);
		if (stand && first) { nodes.delete(group.id); edges.forEach(edge => { if (edge.from === group.id) { edge.from = first.id; } if (edge.to === group.id) { edge.to = first.id; } }); }
	}
	return { direction, nodes, edges: edges.filter(edge => edge.from !== edge.to), groups: groups.filter(group => [...nodes.values()].some(node => node.group === group.id)) };

	function readChain(line: string) {
		let rest = line; let from = readNodes(); if (!from.length) { return; }
		while (rest) {
			const link = /^\s*([<xo]?)(?:(--|==|-\.)\s*([^\s\->=.|][^|]*?)\s*(-{2,}|={2,}|\.+-)([>xo]?)|(-{2,}|={2,}|-\.+-)([>xo]?))(?:\s*\|([^|]*)\|)?/.exec(rest);
			if (!link) { return; }
			rest = rest.slice(link[0].length); const to = readNodes(); if (!to.length) { return; }
			const body = link[4] ?? link[6]; const end = link[5] ?? link[7]; const label = plainText(link[3] ?? link[8] ?? '');
			for (const a of from) { for (const b of to) { edges.push({ from: a, to: b, ...(label ? { text: label } : {}), ...(body.includes('.') ? { pattern: 'dotted' as const } : {}), ...(body.includes('=') ? { thick: true } : {}), arrow: !!end, ...(link[1] ? { back: true } : {}), ...(end === 'o' ? { head: 'circle' as const } : end === 'x' ? { head: 'bar' as const } : {}) }); } }
			from = to;
		}
		function readNodes(): string[] {
			const ids: string[] = [];
			for (;;) {
				const name = /^\s*([\p{L}\p{N}_](?:[\p{L}\p{N}_.]|-(?![-.>=]))*)/u.exec(rest); if (!name) { return ids; }
				rest = rest.slice(name[0].length); const id = name[1]; let known = nodes.get(id);
				if (!known) { known = { id, text: id, shape: 'rectangle', ...(open.length ? { group: open.at(-1) } : {}) }; nodes.set(id, known); } else if (open.length && !known.group) { known.group = open.at(-1); }
				for (const [start, finish, shape] of brackets) {
					if (!rest.startsWith(start)) { continue; }
					const quoted = rest.startsWith('"', start.length) ? rest.indexOf('"', start.length + 1) : -1; const close = rest.indexOf(finish, quoted > 0 ? quoted : start.length); if (close < 0) { continue; }
					known.text = plainText(rest.slice(start.length, close)) || id; known.shape = shape; rest = rest.slice(close + finish.length); break;
				}
				rest = rest.replace(/^:::[\w-]+/, ''); ids.push(id);
				const more = /^\s*&/.exec(rest); if (!more) { return ids; } rest = rest.slice(more[0].length);
			}
		}
	}
}

/** Statements are split at `;`, but not inside quotes or brackets. */
function splitOutside(line: string): string[] {
	const out: string[] = []; let depth = 0; let quoted = false; let start = 0;
	for (let at = 0; at < line.length; at++) {
		const char = line[at];
		if (char === '"') { quoted = !quoted; } else if (!quoted && '[({'.includes(char)) { depth++; } else if (!quoted && '])}'.includes(char)) { depth = Math.max(0, depth - 1); } else if (char === ';' && !quoted && !depth) { out.push(line.slice(start, at)); start = at + 1; }
	}
	return [...out, line.slice(start)];
}

/** Layers from the longest way in, then a few sweeps that line each node up with its neighbours so fewer lines cross. */
export function layered(chart: Pick<Flowchart, 'nodes' | 'edges' | 'groups'>): string[][] {
	const ids = [...chart.nodes.keys()]; const next = new Map(ids.map(id => [id, [] as string[]])); chart.edges.forEach(edge => next.get(edge.from)!.push(edge.to));
	const state = new Map<string, 1 | 2>(); const forward: Edge[] = []; const order: string[] = [];
	for (const root of ids) {
		if (state.has(root)) { continue; }
		const stack: { id: string; at: number }[] = [{ id: root, at: 0 }]; state.set(root, 1);
		while (stack.length) {
			const top = stack[stack.length - 1]; const to = next.get(top.id)![top.at++];
			if (to === undefined) { state.set(top.id, 2); order.unshift(top.id); stack.pop(); continue; }
			if (state.get(to) !== 1) { forward.push({ from: top.id, to, arrow: true }); }
			if (!state.has(to)) { state.set(to, 1); stack.push({ id: to, at: 0 }); }
		}
	}
	const rank = new Map(ids.map(id => [id, 0])); const outOf = new Map(ids.map(id => [id, [] as string[]])); forward.forEach(edge => outOf.get(edge.from)!.push(edge.to));
	for (const id of order) { for (const to of outOf.get(id)!) { rank.set(to, Math.max(rank.get(to)!, rank.get(id)! + 1)); } }
	const layers: string[][] = []; for (const id of ids) { (layers[rank.get(id)!] ??= []).push(id); }
	const group = new Map(chart.groups.map((item, at) => [item.id, at]));
	for (let sweep = 0; sweep < 6; sweep++) {
		const down = sweep % 2 === 0;
		for (let at = 1; at < layers.length; at++) {
			const layer = layers[down ? at : layers.length - 1 - at]; const place = new Map(layers.flatMap(row => row.map((id, index) => [id, index / Math.max(1, row.length - 1)] as const)));
			const pull = new Map(layer.map(id => { const near = forward.filter(edge => down ? edge.to === id : edge.from === id).map(edge => place.get(down ? edge.from : edge.to)!); return [id, near.length ? near.reduce((a, b) => a + b, 0) / near.length : place.get(id)!]; }));
			layer.sort((a, b) => pull.get(a)! - pull.get(b)! || (group.get(chart.nodes.get(a)!.group ?? '') ?? -1) - (group.get(chart.nodes.get(b)!.group ?? '') ?? -1));
		}
	}
	return layers.filter(Boolean);
}

/** The drawing for some Mermaid text with its middle at `centre`; undefined when nothing in it could be read. */
export function diagramFromMermaid(text: string, centre: Position, makeId: () => string): Pick<Architecture, 'items' | 'connections'> | undefined {
	const source = withoutSettings(text); const kind = /^\s*(?:%%[^\n]*\n\s*)*(mindmap|kanban)\b/.exec(source)?.[1];
	return kind === 'mindmap' ? mindMapFrom(mindLines(source), centre, makeId) : kind ? boardFrom(source, centre, makeId) : drawFlowchart(parseFlowchart(source), centre, makeId);
}

function mindLines(source: string) {
	return source.split(/\r?\n/).filter(line => line.trim() && !/^\s*(?:%%|mindmap\b|:::|::icon)/.test(line)).slice(0, 300).map(line => {
		const label = line.trim().replace(/^[\w-]*(\(\(|\{\{|\)\)|\[|\(|\)|\{)([\s\S]*?)(\)\)|\}\}|\(\(|\]|\)|\(|\})$/, '$2');
		return { text: plainText(label), depth: indentOf(line) };
	});
}
const indentOf = (line: string) => /^[\t ]*/.exec(line)![0].replace(/\t/g, '    ').length;

/** A mind map from its lines; the first one is the centre. */
export function mindMapFrom(lines: readonly { text: string; depth: number }[], centre: Position, makeId: () => string): Pick<Architecture, 'items' | 'connections'> | undefined {
	const [first, ...rest] = lines.map(line => ({ ...line, id: makeId() })); if (!first) { return undefined; }
	const [root] = mindMapItems(mindTemplates.find(item => item.id === 'curve-both')!, centre, makeId);
	const items = applyMindCommand([{ ...root, text: first.text }], { op: 'outline', to: root.id, lines: rest });
	return { items: centred([...layoutMindMap(items, root.id)], centre), connections: [] };
}

/** The lines that stand furthest left are the columns, everything below one is a card in it. */
function boardFrom(source: string, centre: Position, makeId: () => string): Pick<Architecture, 'items' | 'connections'> | undefined {
	const lines = source.split(/\r?\n/).filter(line => line.trim() && !/^\s*(?:%%|kanban\b)/.test(line)).map(line => {
		const [, words, more = ''] = /^(.*?)(?:@\{(.*)\}?)?\s*$/.exec(line.trim())!;
		return { depth: indentOf(line), text: plainText(/^[^\s[\]]*\[([\s\S]*)\]$/.exec(words.trim())?.[1] ?? words), owner: /\bassigned:\s*(?:'([^']*)'|"([^"]*)"|([^,'"}]+))/.exec(more)?.slice(1).find(Boolean)?.trim() };
	});
	const left = Math.min(...lines.map(line => line.depth)); const titles = lines.filter(line => line.depth === left).map(line => line.text); if (!titles.length) { return undefined; }
	const board = newKanban(titles, makeId); let column = -1;
	const cards = lines.flatMap(({ depth, text, owner }) => { if (depth === left) { column++; return []; } return text && board.columns[column] ? [{ id: makeId(), column: board.columns[column].id, title: text.slice(0, kanbanLimits.title), ...(owner ? { owner } : {}) }] : []; }).slice(0, kanbanLimits.cards);
	return { items: centred([kanbanItem('Kanban board', { ...board, cards }, makeId(), centre)], centre), connections: [] };
}

/** Lays a chart out in layers. A node with an icon is drawn as that icon with its name below. */
export function drawFlowchart(chart: Flowchart, centre: Position, makeId: () => string, icons: Readonly<Record<string, string>> = {}): Pick<Architecture, 'items' | 'connections'> | undefined {
	if (!chart.nodes.size || chart.nodes.size > 500) { return undefined; }
	const across = chart.direction === 'LR' || chart.direction === 'RL'; const back = chart.direction === 'BT' || chart.direction === 'RL';
	const ids = new Map([...chart.nodes.keys()].map(id => [id, makeId()])); const size = new Map([...chart.nodes.values()].map(node => [node.id, icons[node.id] ? { width: 64, height: 64 } : nodeSize(node)]));
	const layers = layered(chart); if (back) { layers.reverse(); }
	// Room for the name under an icon: it is wider than the picture and hangs below it.
	const wide = (id: string) => icons[id] ? across ? 112 : Math.max(chart.groups.length ? 170 : 120, textWidth(chart.nodes.get(id)!.text, 13)) : across ? size.get(id)!.height : size.get(id)!.width; const deep = (id: string) => icons[id] ? across ? 64 : 92 : across ? size.get(id)!.width : size.get(id)!.height;
	const gap = 48; const between = chart.edges.some(edge => edge.text) ? 110 : 80; const at = new Map<string, Position>(); let start = 0;
	for (const layer of layers) {
		const total = layer.reduce((sum, id) => sum + wide(id), 0) + gap * (layer.length - 1); const thick = Math.max(...layer.map(deep)); let along = -total / 2;
		for (const id of layer) { const inset = start + (thick - deep(id)) / 2; const { width } = size.get(id)!; at.set(id, across ? { x: inset, y: along + (icons[id] ? 24 : 0) } : { x: along + (wide(id) - (icons[id] ? width : wide(id))) / 2, y: inset }); along += wide(id) + gap; }
		start += thick + between;
	}
	const shapes: BoardItem[] = [...chart.nodes.values()].map(node => {
		const box = { ...size.get(node.id)!, positions: { visual: at.get(node.id)!, technical: at.get(node.id)! }, members: [] };
		return icons[node.id] ? { id: ids.get(node.id)!, kind: 'icon', icon: icons[node.id], text: node.text, ...box } : { id: ids.get(node.id)!, kind: 'shape', shape: node.shape, text: node.text, fontSize: 14, fill: '#ffffff', strokeColor: '#1d2233', textColor: '#1d2233', ...box };
	});
	const frames: BoardItem[] = chart.groups.map(group => {
		const inside = [...chart.nodes.values()].filter(node => node.group === group.id).map(node => ({ ...at.get(node.id)!, ...size.get(node.id)! }));
		const left = Math.min(...inside.map(box => box.x)) - 28; const y = Math.min(...inside.map(box => box.y)) - 44; 
		// Icons are narrower than most titles; the frame grows both ways to fit its own.
		const grow = Object.keys(icons).length ? Math.max(0, textWidth(group.title, 13) + 56 - (Math.max(...inside.map(box => box.x + box.width)) + 28 - left)) / 2 : 0; const x = left - grow;
		return { id: makeId(), kind: 'frame', text: group.title, width: Math.max(...inside.map(box => box.x + box.width)) + 28 - x + grow * 2, height: Math.max(...inside.map(box => box.y + box.height)) + (inside.length && chart.groups.length && Object.keys(icons).length ? 52 : 28) - y, positions: { visual: { x, y }, technical: { x, y } }, members: [...chart.nodes.values()].filter(node => node.group === group.id).map(node => ids.get(node.id)!) };
	});
	const connections: DesignConnection[] = chart.edges.map(edge => {
		const a = at.get(edge.from)!; const b = at.get(edge.to)!; const forward = across ? b.x > a.x : b.y > a.y; const [out, into] = across ? forward ? ['output', 'input'] as const : ['input', 'output'] as const : forward ? ['bottom', 'top'] as const : ['top', 'bottom'] as const;
		return { id: makeId(), source: elementEndpoint(ids.get(edge.from)!, out), target: elementEndpoint(ids.get(edge.to)!, into), routing: 'elbow', ...(edge.text ? { label: edge.text } : {}), ...(edge.pattern ? { pattern: edge.pattern } : {}), ...(edge.thick ? { width: 3 } : {}), ...(edge.arrow ? {} : { endArrow: false }), ...(edge.head ? { endHead: edge.head } : {}), ...(edge.back ? { startArrow: true } : {}) };
	});
	return { items: centred([...frames, ...shapes], centre), connections };
}

function nodeSize(node: Node): { width: number; height: number } {
	const lines = node.text.split('\n'); const text = Math.max(...lines.map(line => textWidth(line, 14))); const width = Math.min(200, text) + 8; const rows = lines.reduce((sum, line) => sum + Math.max(1, Math.ceil(textWidth(line, 14) / 190)), 0) * 19;
	switch (node.shape) {
		case 'diamond': return { width: Math.max(130, width * 2), height: Math.max(90, rows * 2 + 40) };
		case 'ellipse': { const side = Math.max(90, width * 1.6, rows * 1.6 + 30); return { width: side, height: side }; }
		case 'database': return { width: Math.max(120, width * 1.6), height: Math.max(90, rows * 1.9 + 30) };
		default: return { width: Math.max(130, width * 1.6), height: Math.max(56, rows * 1.6 + 26) };
	}
}

function centred(items: BoardItem[], centre: Position): BoardItem[] {
	const xs = items.flatMap(item => [item.positions.visual.x, item.positions.visual.x + item.width]); const ys = items.flatMap(item => [item.positions.visual.y, item.positions.visual.y + item.height]);
	const dx = Math.round(centre.x - (Math.min(...xs) + Math.max(...xs)) / 2); const dy = Math.round(centre.y - (Math.min(...ys) + Math.max(...ys)) / 2);
	return items.map(item => { const at = { x: item.positions.visual.x + dx, y: item.positions.visual.y + dy }; return { ...item, positions: { visual: at, technical: at } }; });
}
