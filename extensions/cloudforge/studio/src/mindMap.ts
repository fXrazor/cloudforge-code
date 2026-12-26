/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Mind maps: how nodes hang together, how a map lays itself out, and the lines between nodes. A node
// is a text drawing with a `mind` record; the lines are worked out from the nodes and never stored.

import type { Architecture, BoardItem, Position } from './model.ts';
import { endpointElementId } from './connectionEndpoints.ts';
import { DRAWING_LINE_HEIGHT, drawingTargetFontSize, fontLimits, mindPadding, mindScale, mindTextLines, textWidth } from './drawingTextFit.ts';
import { resizeAnchorPoint, resizeBounds, type ResizeAnchor } from './resizeGeometry.ts';

export const mindLayouts = ['right', 'both', 'down'] as const;
export type MindLayout = typeof mindLayouts[number];
export const mindLines = ['curve', 'elbow'] as const;
export type MindLine = typeof mindLines[number];
export const mindShapes = ['none', 'pill', 'rounded', 'rectangle'] as const;
export type MindShape = typeof mindShapes[number];

export interface MindNode {
	/** The node this one hangs from; absent on the centre of a map. */
	readonly parent?: string;
	/** Absent = no box, the text sits on its line. */
	readonly shape?: Exclude<MindShape, 'none'>;
	/** The side of the centre a main branch grows on, when the map grows both ways. */
	readonly side?: 'left';
	/** Everything below this node is folded away. */
	readonly collapsed?: true;
	/** How much larger or smaller than drawn at first, after resizing: padding, corners and the room around it follow. */
	readonly scale?: number;
	// The rest is kept on the centre and applies to the whole map.
	readonly layout?: MindLayout;
	readonly line?: MindLine;
	/** How thick the lines of the main branches are; those further out are a little thinner. */
	readonly weight?: number;
	/** Automatic layout is off: nodes stay where they are put. */
	readonly free?: true;
	/** New main branches each get their own colour. */
	readonly colourful?: true;
}

export const mindPalette = ['#8b6cf0', '#2f9be8', '#17a589', '#e8940c', '#e5484d', '#d6409f', '#5b7c2e', '#4361ee'] as const;

export type MindPlace = 'child' | 'sibling' | 'before' | 'parent';

export type MindCommand =
	/** A new, empty node: below `of`, after it, before it, or between it and the node it hangs from. */
	| { op: 'add'; id: string; of: string; as: MindPlace; side?: 'left' | 'right' }
	/** Hang nodes, with everything below them, from another node; `before` is the node they go in front of. */
	| { op: 'reparent'; ids: string[]; to: string; before?: string; side?: 'left' | 'right' }
	/** Break a branch off as a map of its own. */
	| { op: 'detach'; id: string; position: Position }
	| { op: 'collapse'; id: string; on: boolean }
	/** Fold the whole map to its main branches, or open all of it. */
	| { op: 'foldAll'; id: string; on: boolean }
	/** Swap a node with the one before or after it. */
	| { op: 'step'; id: string; by: -1 | 1 }
	/** Settings of the whole map that `id` belongs to. */
	| { op: 'map'; id: string; layout?: MindLayout; line?: MindLine; free?: boolean; colours?: 'colourful' | 'plain' }
	/** How thick lines are: of the whole map for its centre, else of the line to each node. */
	| { op: 'weight'; ids: string[]; width: number }
	| { op: 'tidy'; id: string }
	| { op: 'shape'; ids: string[]; shape: MindShape }
	/** Lines of text, each with its indent, as new branches below a node. */
	| { op: 'outline'; to: string; lines: { id: string; text: string; depth: number }[] };

/** Looks nodes up once, for everything that walks a map. */
export class MindIndex {
	readonly byId = new Map<string, BoardItem>();
	private readonly below = new Map<string, BoardItem[]>();
	constructor(items: readonly BoardItem[]) {
		for (const item of items) { if (item.mind) { this.byId.set(item.id, item); } }
		for (const item of this.byId.values()) {
			const parent = item.mind!.parent;
			if (parent) { const list = this.below.get(parent); if (list) { list.push(item); } else { this.below.set(parent, [item]); } }
		}
	}
	children(id: string): readonly BoardItem[] { return this.below.get(id) ?? []; }
	/** Everything below a node, nearest first. */
	descendants(id: string): BoardItem[] {
		const out: BoardItem[] = []; const seen = new Set([id]); const queue = [id];
		for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
			for (const child of this.children(next)) { if (!seen.has(child.id)) { seen.add(child.id); out.push(child); queue.push(child.id); } }
		}
		return out;
	}
	/** The centre of the map a node belongs to. */
	root(id: string): BoardItem | undefined {
		const seen = new Set<string>(); let item = this.byId.get(id);
		while (item?.mind?.parent && !seen.has(item.id)) { seen.add(item.id); const parent = this.byId.get(item.mind.parent); if (!parent) { break; } item = parent; }
		return item;
	}
	/** Steps from the centre. */
	depth(id: string): number {
		let steps = 0; let item = this.byId.get(id); const seen = new Set<string>();
		while (item?.mind?.parent && this.byId.has(item.mind.parent) && !seen.has(item.id)) { seen.add(item.id); item = this.byId.get(item.mind.parent); steps++; }
		return steps;
	}
}

/** Ids of nodes folded away under a collapsed one. */
export function hiddenMindIds(items: readonly BoardItem[]): ReadonlySet<string> {
	const folded = items.filter(item => item.mind?.collapsed);
	if (!folded.length) { return none; }
	const index = new MindIndex(items);
	return new Set(folded.flatMap(item => index.descendants(item.id).map(child => child.id)));
}
const none: ReadonlySet<string> = new Set();

/** The design as it is seen: without the nodes that are folded away, or lines to them. */
export function withoutHiddenNodes(architecture: Architecture): Architecture {
	const hidden = hiddenMindIds(architecture.items);
	if (!hidden.size) { return architecture; }
	const touches = (end: Architecture['connections'][number]['source']) => hidden.has(endpointElementId(end) ?? '');
	return { ...architecture, items: architecture.items.filter(item => !hidden.has(item.id)), connections: architecture.connections.filter(link => !touches(link.source) && !touches(link.target)) };
}

// ---- Size ---------------------------------------------------------------------------------------

export function mindNodeSize(item: BoardItem): { width: number; height: number } {
	const size = drawingTargetFontSize(item); const pad = mindPadding(item); const lines = mindTextLines(item);
	const text = Math.max(...lines.map(line => textWidth(line, size, item.fontFamily, item.bold)));
	return { width: Math.ceil(Math.max(text * 1.03 + 2, size * (item.text ? 1.5 : 5))) + pad.x * 2, height: Math.ceil(lines.length * size * DRAWING_LINE_HEIGHT) + pad.y * 2 };
}

// ---- Layout -------------------------------------------------------------------------------------

const gaps = { right: { along: 72, across: 14, branches: 26 }, down: { along: 56, across: 26, branches: 40 } };

/** Where every node of an automatic map goes. The centre stays where it is. */
function arrange(index: MindIndex, root: BoardItem, sizes: ReadonlyMap<string, { width: number; height: number }>, origin: Position): Map<string, Position> {
	const layout = root.mind?.layout ?? 'right'; const down = layout === 'down'; const gap = gaps[down ? 'down' : 'right'];
	const across = (id: string) => down ? sizes.get(id)!.width : sizes.get(id)!.height;
	const along = (id: string) => down ? sizes.get(id)!.height : sizes.get(id)!.width;
	const childrenOf = (item: BoardItem) => item.mind?.collapsed ? [] : index.children(item.id);
	const spans = new Map<string, number>();
	const stack = (children: readonly BoardItem[], between: number) => children.reduce((total, child) => total + span(child), 0) + Math.max(0, children.length - 1) * between;
	const span = (item: BoardItem): number => {
		const known = spans.get(item.id); if (known !== undefined) { return known; }
		const value = Math.max(across(item.id), stack(childrenOf(item), gap.across * mindScale(item))); spans.set(item.id, value); return value;
	};
	const out = new Map<string, Position>([[root.id, origin]]);
	const place = (parent: BoardItem, children: readonly BoardItem[], start: number, middle: number, back: boolean, between: number) => {
		let at = middle - stack(children, between) / 2;
		for (const child of children) {
			const own = span(child); const centre = at + own / 2; const from = back ? start - along(child.id) : start;
			const position = down ? { x: centre - across(child.id) / 2, y: from } : { x: from, y: centre - across(child.id) / 2 };
			out.set(child.id, { x: Math.round(position.x * 10) / 10, y: Math.round(position.y * 10) / 10 });
			const room = gap.along * mindScale(child);
			place(child, childrenOf(child), back ? from - room : from + along(child.id) + room, centre, back, gap.across * mindScale(child));
			at += own + between;
		}
	};
	const size = sizes.get(root.id)!; const children = childrenOf(root); const scale = mindScale(root);
	const middle = down ? origin.x + size.width / 2 : origin.y + size.height / 2;
	const left = layout === 'both' ? children.filter(child => child.mind?.side === 'left') : [];
	const right = left.length ? children.filter(child => !left.includes(child)) : children;
	place(root, right, (down ? origin.y + size.height : origin.x + size.width) + gap.along * scale, middle, false, gap.branches * scale);
	place(root, left, origin.x - gap.along * scale, middle, true, gap.branches * scale);
	return out;
}

/** Keeps a node looking still while its text grows: from its middle, or from the side its line comes in. */
function grow(item: BoardItem, size: { width: number; height: number }, layout: MindLayout, isRoot: boolean): Position {
	const { x, y } = item.positions.visual;
	const dx = isRoot && layout === 'right' ? 0 : isRoot || layout === 'down' ? (item.width - size.width) / 2 : item.mind?.side === 'left' ? item.width - size.width : 0;
	return { x: x + dx, y: layout === 'down' ? y : y + (item.height - size.height) / 2 };
}

/** Nodes of a map without automatic layout: only a new one still needs a place, after the last of its neighbours. */
function stayPut(index: MindIndex, nodes: readonly BoardItem[], sizes: ReadonlyMap<string, { width: number; height: number }>, layout: MindLayout): Map<string, Position> {
	const out = new Map<string, Position>();
	for (const node of nodes) {
		const size = sizes.get(node.id)!; const parent = index.byId.get(node.mind?.parent ?? '');
		if (node.width || !parent) { out.set(node.id, grow(node, size, layout, node === nodes[0])); continue; }
		const scale = mindScale(parent);
		const last = index.children(parent.id).filter(item => item !== node && item.width && (item.mind?.side === node.mind?.side)).at(-1);
		const by = last ? { ...(out.get(last.id) ?? last.positions.visual), ...sizes.get(last.id)! } : undefined; const at = { ...(out.get(parent.id) ?? parent.positions.visual), ...sizes.get(parent.id)! };
		if (layout === 'down') { out.set(node.id, { x: by ? by.x + by.width + gaps.down.across * scale : at.x + (at.width - size.width) / 2, y: by?.y ?? at.y + at.height + gaps.down.along * scale }); continue; }
		const back = node.mind?.side === 'left' || at.x < (nodes[0].positions.visual.x);
		out.set(node.id, { x: by ? (back ? by.x + by.width - size.width : by.x) : back ? at.x - gaps.right.along * scale - size.width : at.x + at.width + gaps.right.along * scale, y: by ? by.y + by.height + gaps.right.across * scale : at.y + (at.height - size.height) / 2 });
	}
	return out;
}

/** Size every node to its text and, unless automatic layout is off, put every node in its place. */
export function layoutMindMap(items: readonly BoardItem[], rootId: string, force = false): readonly BoardItem[] {
	const index = new MindIndex(items); const root = index.byId.get(rootId);
	if (!root) { return items; }
	const nodes = [root, ...index.descendants(rootId)]; const layout = root.mind?.layout ?? 'right';
	const sizes = new Map(nodes.map(node => [node.id, mindNodeSize(node)]));
	const places = root.mind?.free && !force ? stayPut(index, nodes, sizes, layout)
		: arrange(index, root, sizes, grow(root, sizes.get(rootId)!, layout, true));
	const next = new Map<string, BoardItem>();
	for (const node of nodes) {
		const { width, height } = sizes.get(node.id)!; const at = places.get(node.id);
		// Folded nodes are not placed; they keep what they had until they unfold.
		const position = at ?? node.positions.visual;
		if (width !== node.width || height !== node.height || position.x !== node.positions.visual.x || position.y !== node.positions.visual.y) { next.set(node.id, { ...node, width, height, positions: { visual: position, technical: position } }); }
	}
	return next.size ? items.map(item => next.get(item.id) ?? item) : items;
}

/**
 * Runs after every edit: maps an edit touched are laid out again, so a node can be typed in, styled,
 * deleted, pasted or moved by any command. A node whose parent is gone becomes a map of its own.
 */
export function settleMindMaps(before: Architecture, after: Architecture): Architecture {
	if (before.items === after.items || !after.items.some(item => item.mind)) { return after; }
	const was = new Map(before.items.map(item => [item.id, item]));
	let index = new MindIndex(after.items); let items: readonly BoardItem[] = after.items;
	const lost = [...index.byId.values()].filter(item => item.mind!.parent && (!index.byId.has(item.mind!.parent) || inLoop(index, item)));
	if (lost.length) {
		const old = new MindIndex(before.items); const orphans = new Set(lost.map(item => item.id));
		items = items.map(item => orphans.has(item.id) ? { ...item, mind: asCentre(item, old.root(item.id) ?? old.root(item.mind!.parent!)) } : item);
		index = new MindIndex(items);
	}
	const dirty = new Set<string>();
	for (const item of index.byId.values()) { if (was.get(item.id) !== item) { dirty.add(index.root(item.id)!.id); } }
	const old = new MindIndex(before.items);
	for (const item of old.byId.values()) { if (!index.byId.has(item.id)) { const parent = item.mind!.parent; const root = parent && index.root(parent); if (root) { dirty.add(root.id); } } }
	for (const id of dirty) { items = layoutMindMap(items, id); }
	return items === after.items ? after : { ...after, items: [...items] };
}

function inLoop(index: MindIndex, item: BoardItem): boolean {
	const seen = new Set<string>(); let at: BoardItem | undefined = item;
	while (at?.mind?.parent) { if (seen.has(at.id)) { return true; } seen.add(at.id); at = index.byId.get(at.mind.parent); }
	return false;
}

function asCentre(item: BoardItem, from?: BoardItem): MindNode {
	const { shape, collapsed, scale } = item.mind ?? {}; const { layout, line, weight, free, colourful } = from?.mind ?? {};
	return { shape: shape ?? 'pill', ...(collapsed ? { collapsed } : {}), ...(scale ? { scale } : {}), layout: layout ?? 'right', line: line ?? 'curve', ...(weight ? { weight } : {}), ...(free ? { free } : {}), ...(colourful ? { colourful } : {}) };
}

// ---- Edits --------------------------------------------------------------------------------------

const looks = ['fontSize', 'fontFamily', 'bold', 'italic', 'underline', 'textColor', 'fill', 'strokeColor', 'strokeWidth', 'strokeStyle', 'textAlign', 'opacity'] as const;
const look = (item: BoardItem): Partial<BoardItem> => Object.fromEntries(looks.filter(key => item[key] !== undefined).map(key => [key, item[key]]));

/** The main-branch colour used least so far, so neighbours differ. */
function nextColour(index: MindIndex, root: BoardItem): string | undefined {
	if (!root.mind?.colourful) { return undefined; }
	const used = index.children(root.id).map(item => item.strokeColor);
	return [...mindPalette].sort((a, b) => used.filter(value => value === a).length - used.filter(value => value === b).length)[0];
}

function newNode(index: MindIndex, id: string, text: string, parent: BoardItem, side?: 'left' | 'right'): BoardItem {
	const root = index.root(parent.id)!; const main = parent.id === root.id; const siblings = index.children(parent.id);
	// Looks like its neighbours; the first of a branch looks like the node it hangs from.
	const model = siblings.at(-1) ?? (main ? undefined : parent);
	const { strokeColor: _colour, strokeWidth: _width, ...style } = model ? look(model) : { fontSize: Math.max(12 * mindScale(root), Math.round((root.fontSize ?? 20) * 0.8)) } as Partial<BoardItem>;
	const colour = main ? nextColour(index, root) : parent.strokeColor;
	const left = main && root.mind?.layout === 'both' && (side ? side === 'left' : siblings.filter(item => item.mind?.side === 'left').length < siblings.length / 2);
	const shape = model ? model.mind?.shape : undefined;
	return {
		textAlign: shape || root.mind?.layout === 'down' ? 'center' : 'left', ...style, ...(colour ? { strokeColor: colour } : {}),
		id, kind: 'text', text, verticalAlign: 'middle', members: [], width: 0, height: 0, positions: { visual: { ...parent.positions.visual }, technical: { ...parent.positions.visual } },
		mind: { parent: parent.id, ...(shape ? { shape } : {}), ...(left ? { side: 'left' } : {}), ...(parent.mind?.scale ? { scale: parent.mind.scale } : {}) },
	};
}

const withMind = (item: BoardItem, patch: { [K in keyof MindNode]?: MindNode[K] | undefined }): BoardItem => {
	const mind = Object.fromEntries(Object.entries({ ...item.mind, ...patch }).filter(([, value]) => value !== undefined)) as MindNode;
	return { ...item, mind };
};

/** Moves items to just before another one, or to the end: the order of siblings is their order in the list. */
function reorder(items: readonly BoardItem[], moved: ReadonlySet<string>, before?: string): BoardItem[] {
	const rest = items.filter(item => !moved.has(item.id)); const picked = items.filter(item => moved.has(item.id));
	const at = before ? rest.findIndex(item => item.id === before) : -1;
	return at < 0 ? [...rest, ...picked] : [...rest.slice(0, at), ...picked, ...rest.slice(at)];
}

/** One mind-map edit, before the map is laid out again (see `settleMindMaps`). */
export function applyMindCommand(items: readonly BoardItem[], command: MindCommand): readonly BoardItem[] {
	const index = new MindIndex(items); const get = (id: string) => index.byId.get(id);
	switch (command.op) {
		case 'add': {
			const of = get(command.of); if (!of || !command.id || items.some(item => item.id === command.id)) { return items; }
			if (command.as === 'parent') {
				const above = get(of.mind?.parent ?? ''); if (!above) { return items; }
				const node = { ...newNode(index, command.id, '', above, of.mind?.side), ...(of.strokeColor ? { strokeColor: of.strokeColor } : {}) };
				const between = withMind(node, { side: of.mind?.side }); const below = withMind(of, { parent: node.id, side: undefined });
				return items.flatMap(item => item === of ? [between, below] : [item]);
			}
			const parent = command.as === 'child' ? of : get(of.mind?.parent ?? '') ?? of;
			const beside = parent !== of; const siblings = index.children(parent.id);
			const node = newNode(index, command.id, '', parent, beside ? of.mind?.side ?? 'right' : command.side);
			const following = beside ? command.as === 'before' ? of.id : siblings[siblings.indexOf(of) + 1]?.id : undefined;
			const open = items.map(item => item.id === parent.id && item.mind?.collapsed ? withMind(item, { collapsed: undefined }) : item);
			return reorder([...open, node], new Set([node.id]), following);
		}
		case 'reparent': {
			const to = get(command.to); if (!to) { return items; }
			const blocked = new Set([to.id]); for (let at = to; at.mind?.parent && get(at.mind.parent) && !blocked.has(at.mind.parent);) { at = get(at.mind.parent)!; blocked.add(at.id); }
			// A node that hangs from another moved one goes along with it.
			const picked = new Set(command.ids.filter(id => get(id) && !blocked.has(id)));
			for (const id of [...picked]) { if (index.descendants(id).some(item => picked.has(item.id))) { index.descendants(id).forEach(item => picked.delete(item.id)); } }
			if (!picked.size) { return items; }
			const root = index.root(to.id)!; const main = root.id === to.id; const patch = new Map<string, BoardItem>();
			for (const id of picked) {
				const item = get(id)!; const stays = item.mind?.parent === to.id;
				const left = main && root.mind?.layout === 'both' && (command.side ? command.side === 'left' : item.mind?.side === 'left');
				const colour = stays ? item.strokeColor : main ? nextColour(index, root) : to.strokeColor;
				patch.set(id, { ...withMind(item, { parent: to.id, side: left ? 'left' : undefined, layout: undefined, line: undefined, weight: undefined, free: undefined, colourful: undefined }) });
				if (!stays) {
					// In a map of another size it takes the size of that map.
					const factor = mindScale(to) / mindScale(item);
					for (const node of [patch.get(id)!, ...index.descendants(id)]) { const next = factor === 1 ? { ...node } : scaledNode(node, factor); if (colour) { next.strokeColor = colour; } else { delete next.strokeColor; } patch.set(node.id, next); }
				}
			}
			const next = items.map(item => patch.get(item.id) ?? (item.id === to.id && item.mind?.collapsed ? withMind(item, { collapsed: undefined }) : item));
			return reorder(next, picked, command.before && !picked.has(command.before) ? command.before : undefined);
		}
		case 'detach': {
			const item = get(command.id); if (!item?.mind?.parent || !Number.isFinite(command.position.x) || !Number.isFinite(command.position.y)) { return items; }
			const dx = command.position.x - item.positions.visual.x; const dy = command.position.y - item.positions.visual.y;
			const moved = new Set([item.id, ...index.descendants(item.id).map(node => node.id)]); const mind = asCentre(item, index.root(item.id));
			return items.map(node => { if (!moved.has(node.id)) { return node; } const at = { x: node.positions.visual.x + dx, y: node.positions.visual.y + dy }; return { ...node, positions: { visual: at, technical: at }, ...(node.id === item.id ? { mind } : {}) }; });
		}
		case 'collapse': {
			const item = get(command.id); if (!item || !!item.mind?.collapsed === command.on || (command.on && !index.children(item.id).length)) { return items; }
			return items.map(node => node === item ? withMind(node, { collapsed: command.on || undefined }) : node);
		}
		case 'foldAll': {
			const root = index.root(command.id); if (!root) { return items; } const nodes = new Set(index.descendants(root.id).map(item => item.id));
			const next = items.map(item => {
				const fold = command.on && item.mind?.parent === root.id && index.children(item.id).length > 0;
				return !nodes.has(item.id) || !!item.mind?.collapsed === fold || (command.on && item.mind?.parent !== root.id) ? item : withMind(item, { collapsed: fold || undefined });
			});
			return next.some((item, at) => item !== items[at]) ? next : items;
		}
		case 'step': {
			const item = get(command.id); if (!item?.mind?.parent || index.root(item.id)?.mind?.free) { return items; }
			const row = index.children(item.mind.parent).filter(other => (other.mind?.side ?? '') === (item.mind?.side ?? '')); const at = row.indexOf(item); const other = row[at + command.by];
			if (!other) { return items; }
			// A fresh copy marks the map as changed, so it is laid out again.
			const touched = items.map(node => node === item ? withMind(node, {}) : node);
			return command.by < 0 ? reorder(touched, new Set([item.id]), other.id) : reorder(touched, new Set([other.id]), item.id);
		}
		case 'map': {
			const root = index.root(command.id); if (!root) { return items; }
			const mains = index.children(root.id); const patch = new Map<string, BoardItem>();
			const edit = (item: BoardItem, change: (now: BoardItem) => BoardItem) => { patch.set(item.id, change(patch.get(item.id) ?? item)); };
			edit(root, now => withMind(now, { ...(command.layout ? { layout: command.layout } : {}), ...(command.line ? { line: command.line } : {}), ...(command.free !== undefined ? { free: command.free || undefined } : {}), ...(command.colours ? { colourful: command.colours === 'colourful' || undefined } : {}) }));
			if (command.layout === 'both' && !mains.some(item => item.mind?.side)) { mains.slice(Math.ceil(mains.length / 2)).forEach(item => edit(item, now => withMind(now, { side: 'left' }))); }
			if (command.layout && command.layout !== 'both') { mains.forEach(item => edit(item, now => withMind(now, { side: undefined }))); }
			if (command.layout) { for (const item of index.descendants(root.id)) { if (!item.mind?.shape) { edit(item, now => ({ ...now, textAlign: command.layout === 'down' ? 'center' : 'left' })); } } }
			if (command.colours) {
				// Asking again deals the colours out differently.
				const first = Math.max(0, mindPalette.indexOf(mains[0]?.strokeColor as typeof mindPalette[number]) + 1);
				mains.forEach((item, at) => [item, ...index.descendants(item.id)].forEach(node => edit(node, now => { const next = { ...now }; if (command.colours === 'colourful') { next.strokeColor = mindPalette[(first + at) % mindPalette.length]; } else { delete next.strokeColor; } return next; })));
			}
			const next = items.map(item => patch.get(item.id) ?? item);
			// Turning automatic layout back on, or another direction, puts every node in its place.
			return command.layout ? layoutMindMap(next, root.id, true) : next;
		}
		case 'weight': {
			const width = Math.min(maxMindWeight, Math.max(1, command.width)); if (!Number.isFinite(width)) { return items; }
			const centres = new Set(command.ids.filter(id => get(id) && !get(id)!.mind!.parent)); const whole = new Set([...centres].flatMap(id => index.descendants(id).map(item => item.id)));
			return items.map(item => {
				if (centres.has(item.id)) { return withMind(item, { weight: width }); }
				if (whole.has(item.id)) { const { strokeWidth: _own, ...rest } = item; return rest; }
				return item.mind && command.ids.includes(item.id) ? { ...item, strokeWidth: width } : item;
			});
		}
		case 'tidy': { const root = index.root(command.id); return root ? layoutMindMap(items, root.id, true) : items; }
		case 'shape': {
			const picked = new Set(command.ids);
			return items.map(item => item.mind && picked.has(item.id) && (item.mind.shape ?? 'none') !== command.shape
				? { ...withMind(item, { shape: command.shape === 'none' ? undefined : command.shape }), textAlign: command.shape !== 'none' || index.root(item.id)?.mind?.layout === 'down' ? 'center' : 'left' } : item);
		}
		case 'outline': {
			const to = get(command.to); if (!to || !command.lines.length) { return items; }
			let next: readonly BoardItem[] = items.map(item => item.id === to.id && item.mind?.collapsed ? withMind(item, { collapsed: undefined }) : item);
			const trail: { depth: number; id: string }[] = [];
			for (const line of command.lines) {
				while (trail.length && trail.at(-1)!.depth >= line.depth) { trail.pop(); }
				const now = new MindIndex(next); const parent = now.byId.get(trail.at(-1)?.id ?? to.id)!;
				next = [...next, newNode(now, line.id, line.text, parent)]; trail.push({ depth: line.depth, id: line.id });
			}
			return next;
		}
	}
}

/** Pasted text as an outline: one node a line, indents (tabs, spaces or # headings) say what belongs to what. */
export function outlineFromText(text: string, makeId: () => string, limit = 300): { id: string; text: string; depth: number }[] {
	return text.split(/\r?\n/).filter(line => line.trim()).slice(0, limit).map(line => {
		const heading = /^#{1,6}\s/.exec(line); const indent = /^[\t ]*/.exec(line)![0].replace(/\t/g, '    ').length;
		return { id: makeId(), text: line.trim().replace(/^(?:#{1,6}|[-*+•▪◦]|\d+[.)])\s+/, '').slice(0, 400), depth: heading ? heading[0].length - 100 : indent };
	});
}

// ---- Resizing -----------------------------------------------------------------------------------

const minMindScale = 0.01; const maxMindScale = 100;
const clampFont = (size: number) => Math.min(fontLimits.max, Math.max(fontLimits.min, size));

/** A node with its text, padding and own line thickness `by` times as large. */
function scaledNode(item: BoardItem, by: number): BoardItem {
	const before = drawingTargetFontSize(item); const fontSize = clampFont(Math.round(before * by * 100) / 100);
	// Text that reached its limit holds the rest back too, so the node keeps its proportions.
	const real = fontSize / before; const scale = Math.min(maxMindScale, Math.max(minMindScale, Math.round(mindScale(item) * real * 1000) / 1000));
	const thick = (width: number) => Math.min(maxMindWeight, Math.max(1, Math.round(width * real * 10) / 10));
	const next = withMind(item, { scale: scale === 1 ? undefined : scale, ...(item.mind?.parent ? {} : { weight: thick(item.mind?.weight ?? 3) }) });
	return { ...next, fontSize, ...(item.strokeWidth === undefined ? {} : { strokeWidth: thick(item.strokeWidth) }) };
}

/**
 * Makes mind-map nodes `by` times as large. A node is always as big as its text, so its text, padding and
 * the room around it grow, not just its box. A map picked as a whole keeps its `anchor` corner where it is
 * among everything else that is resized, whose `fixed` point stays still.
 */
export function scaleMindNodes(items: readonly BoardItem[], ids: ReadonlySet<string>, by: number, fixed: Position, anchor: ResizeAnchor): readonly BoardItem[] {
	const index = new MindIndex(items); const picked = new Set([...ids].filter(id => index.byId.has(id)));
	if (!picked.size) { return items; }
	// What is folded away grows with the node it is folded into.
	for (const id of [...picked]) { if (index.byId.get(id)!.mind?.collapsed) { index.descendants(id).forEach(item => picked.add(item.id)); } }
	const about = (at: Position) => ({ x: fixed.x + (at.x - fixed.x) * by, y: fixed.y + (at.y - fixed.y) * by });
	let next: readonly BoardItem[] = items.map(item => {
		if (!picked.has(item.id)) { return item; }
		const at = about(item.positions.visual); const node = scaledNode(item, by);
		// The new size is set here as well, or the layout would take it for text that grew and move the node.
		return { ...node, ...mindNodeSize(node), positions: { visual: at, technical: at } };
	});
	const hidden = hiddenMindIds(items);
	const boxes = (of: readonly BoardItem[], map: ReadonlySet<string>) => resizeBounds(of.filter(item => map.has(item.id) && !hidden.has(item.id)).map(item => ({ ...item.positions.visual, width: item.width, height: item.height })))!;
	for (const root of new Set([...picked].map(id => index.root(id)!))) {
		// Resizing only a branch leaves the centre in place, and the layout makes room for the branch.
		if (!picked.has(root.id)) { continue; }
		const map = new Set([root.id, ...index.descendants(root.id).map(item => item.id)]);
		next = layoutMindMap(next, root.id);
		if ([...map].some(id => !picked.has(id))) { continue; }
		const goal = about(resizeAnchorPoint(boxes(items, map), anchor)); const now = resizeAnchorPoint(boxes(next, map), anchor); const dx = goal.x - now.x; const dy = goal.y - now.y;
		if (dx || dy) { next = next.map(item => { if (!map.has(item.id)) { return item; } const at = { x: item.positions.visual.x + dx, y: item.positions.visual.y + dy }; return { ...item, positions: { visual: at, technical: at } }; }); }
	}
	return next;
}

/** Style changes that reach further than the picked nodes: a line colour runs down its branch, and the text size of the centre scales the map. */
export function spreadMindStyle(before: readonly BoardItem[], after: readonly BoardItem[], ids: ReadonlySet<string>, patch: { readonly strokeColor?: string; readonly fontSize?: number }): readonly BoardItem[] {
	if (!patch.strokeColor && !patch.fontSize || !before.some(item => item.mind && ids.has(item.id))) { return after; }
	const index = new MindIndex(before); const change = new Map<string, Partial<BoardItem>>();
	for (const id of ids) {
		const item = index.byId.get(id); if (!item) { continue; }
		const centre = !item.mind?.parent; const scale = centre && patch.fontSize ? patch.fontSize / drawingTargetFontSize(item) : 1;
		for (const node of index.descendants(id)) {
			if (ids.has(node.id)) { continue; }
			change.set(node.id, { ...change.get(node.id), ...(patch.strokeColor && !centre ? { strokeColor: patch.strokeColor } : {}), ...(scale !== 1 ? { fontSize: clampFont(Math.round(drawingTargetFontSize(node) * scale)) } : {}) });
		}
	}
	return after.map(item => { const extra = change.get(item.id); return extra && Object.keys(extra).length ? { ...item, ...extra } : item; });
}

// ---- Lines --------------------------------------------------------------------------------------

export interface MindBox { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export interface MindBranch { readonly id: string; readonly path: string; readonly colour?: string; readonly width: number; readonly dash?: BoardItem['strokeStyle'] }

export const maxMindWeight = 16;
/** How thick the line to a node is: its own choice, else the map's, else thinner further out. */
export const branchWidth = (item: BoardItem, depth: number, weight = 3) => item.strokeWidth ?? (depth === 1 ? weight : Math.max(1, Math.round(weight * 1.34) / 2));

/** The border of a boxed node, when nobody chose another. */
export const mindBorder = (item: Pick<BoardItem, 'mind'>) => 2 * mindScale(item);
/** How round a node's box is. */
export const mindCorner = (item: Pick<BoardItem, 'mind' | 'height'>) => item.mind?.shape === 'pill' ? item.height / 2 : item.mind?.shape === 'rounded' ? 8 * mindScale(item) : 0;

/** The line from a parent to one node. Text without a box sits on its line, which runs on under it. */
export function branchPath(parent: BoardItem, from: MindBox, child: BoardItem, to: MindBox, layout: MindLayout, line: MindLine): string {
	const n = (value: number) => Math.round(value * 10) / 10; const bend = 8 * mindScale(parent);
	if (layout === 'down') {
		const x1 = n(from.x + from.width / 2); const y1 = n(from.y + from.height); const x2 = n(to.x + to.width / 2); const y2 = n(to.y); const mid = n((y1 + y2) / 2);
		if (line === 'curve') { return `M${x1} ${y1}C${x1} ${mid} ${x2} ${mid} ${x2} ${y2}`; }
		const r = Math.min(bend, Math.abs(x2 - x1) / 2, Math.abs(y2 - mid)); const h = Math.sign(x2 - x1) * r; const v = Math.sign(y2 - y1) * r;
		return r < 0.5 ? `M${x1} ${y1}L${x2} ${y2}` : `M${x1} ${y1}L${x1} ${n(mid - v)}Q${x1} ${mid} ${n(x1 + h)} ${mid}L${n(x2 - h)} ${mid}Q${x2} ${mid} ${x2} ${n(mid + v)}L${x2} ${y2}`;
	}
	const back = to.x + to.width / 2 < from.x + from.width / 2;
	const low = (item: BoardItem, box: MindBox) => n(item.mind?.shape ? box.y + box.height / 2 : box.y + box.height);
	const x1 = n(back ? from.x : from.x + from.width); const y1 = low(parent, from); const x2 = n(back ? to.x + to.width : to.x); const y2 = low(child, to); const mid = n((x1 + x2) / 2);
	const under = child.mind?.shape ? '' : `L${n(back ? to.x : to.x + to.width)} ${y2}`;
	if (line === 'curve') { return `M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}${under}`; }
	const r = Math.min(bend, Math.abs(y2 - y1) / 2, Math.abs(x2 - mid)); const h = Math.sign(x2 - x1) * r; const v = Math.sign(y2 - y1) * r;
	return (r < 0.5 ? `M${x1} ${y1}L${x2} ${y2}` : `M${x1} ${y1}L${n(mid - h)} ${y1}Q${mid} ${y1} ${mid} ${n(y1 + v)}L${mid} ${n(y2 - v)}Q${mid} ${y2} ${n(mid + h)} ${y2}L${x2} ${y2}`) + under;
}

/** Every line of every map, in the order to draw them. `boxOf` can say where nodes are right now, while one is dragged. */
export function mindBranches(items: readonly BoardItem[], boxOf: (item: BoardItem) => MindBox | undefined = item => ({ ...item.positions.visual, width: item.width, height: item.height })): MindBranch[] {
	if (!items.some(item => item.mind)) { return []; }
	const index = new MindIndex(items); const hidden = hiddenMindIds(items);
	return [...index.byId.values()].flatMap(item => {
		const parent = index.byId.get(item.mind!.parent ?? ''); if (!parent || hidden.has(item.id)) { return []; }
		const from = boxOf(parent); const to = boxOf(item); const root = index.root(item.id)!; if (!from || !to) { return []; }
		return [{ id: item.id, path: branchPath(parent, from, item, to, root.mind?.layout ?? 'right', root.mind?.line ?? 'curve'), colour: item.strokeColor, width: branchWidth(item, index.depth(item.id), root.mind?.weight), dash: item.strokeStyle }];
	});
}

// ---- Dragging and moving about ------------------------------------------------------------------

export interface MindDrop { readonly to: string; readonly before?: string; readonly side?: 'left' | 'right' }

/** Where a dragged node would go if it were let go: the nearest node it could hang from, and its place among the others there. */
export function mindDrop(items: readonly BoardItem[], id: string, box: MindBox): MindDrop | undefined {
	const index = new MindIndex(items); const dragged = index.byId.get(id); if (!dragged) { return undefined; }
	const moving = new Set([id, ...index.descendants(id).map(item => item.id)]); const hidden = hiddenMindIds(items);
	const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	let best: { cost: number; item: BoardItem; side: 'left' | 'right' } | undefined;
	for (const item of index.byId.values()) {
		if (moving.has(item.id) || hidden.has(item.id)) { continue; }
		const root = index.root(item.id)!; const down = root.mind?.layout === 'down'; const { x, y } = item.positions.visual; const scale = Math.max(1, mindScale(item));
		const over = middle.x > x - 6 && middle.x < x + item.width + 6 && middle.y > y - 6 && middle.y < y + item.height + 6;
		const main = item.id === root.id; const both = root.mind?.layout === 'both';
		let top = main ? item : index.byId.get(item.id)!; while (top.mind?.parent && top.mind.parent !== root.id) { top = index.byId.get(top.mind.parent)!; }
		const side = both && (main ? middle.x < x + item.width / 2 : top.mind?.side === 'left') ? 'left' as const : 'right' as const;
		if (over) { return place(item, side); }
		// A whole map joins another only when it is dropped right on a node.
		if (!dragged.mind?.parent || root.mind?.free) { continue; }
		const ahead = down ? box.y - (y + item.height) : side === 'left' ? x - (box.x + box.width) : box.x - (x + item.width);
		if (ahead < -12 * scale || ahead > 260 * scale) { continue; }
		const shown = item.mind?.collapsed ? [] : index.children(item.id).filter(child => !both || !main || (child.mind?.side === 'left') === (side === 'left'));
		const spans = [item, ...shown].map(node => { const at = node.positions.visual; return down ? [at.x, at.x + node.width] : [at.y, at.y + node.height]; });
		const centre = down ? middle.x : middle.y; const aside = Math.max(0, Math.min(...spans.map(([low]) => low)) - centre, centre - Math.max(...spans.map(([, high]) => high)));
		if (aside > 90 * scale) { continue; }
		const cost = Math.max(0, ahead) + aside * 2;
		if (!best || cost < best.cost) { best = { cost, item, side }; }
	}
	return best && place(best.item, best.side);

	function place(item: BoardItem, side: 'left' | 'right'): MindDrop {
		const root = index.root(item.id)!; const down = root.mind?.layout === 'down'; const both = root.mind?.layout === 'both' && item.id === root.id;
		const before = index.children(item.id).find(child => !moving.has(child.id) && (!both || (child.mind?.side === 'left') === (side === 'left'))
			&& (down ? middle.x < child.positions.visual.x + child.width / 2 : middle.y < child.positions.visual.y + child.height / 2));
		return { to: item.id, ...(before ? { before: before.id } : {}), ...(both ? { side } : {}) };
	}
}

/** Whether a drop changes anything. */
export function dropChanges(items: readonly BoardItem[], id: string, drop: MindDrop): boolean {
	const index = new MindIndex(items); const item = index.byId.get(id); if (!item || item.mind?.parent !== drop.to) { return true; }
	if (drop.side && (item.mind.side === 'left') !== (drop.side === 'left')) { return true; }
	const siblings = index.children(drop.to).filter(child => !drop.side || (child.mind?.side === 'left') === (drop.side === 'left'));
	return siblings[siblings.indexOf(item) + 1]?.id !== drop.before;
}

/** The node an arrow key goes to: across to the parent or a child, or along to the nearest node on the same level. */
export function mindNeighbour(items: readonly BoardItem[], id: string, key: 'left' | 'right' | 'up' | 'down'): string | undefined {
	const hidden = hiddenMindIds(items); const index = new MindIndex(items); const from = index.byId.get(id); const root = index.root(id); if (!from || !root) { return undefined; }
	const centre = (item: BoardItem) => ({ x: item.positions.visual.x + item.width / 2, y: item.positions.visual.y + item.height / 2 }); const at = centre(from);
	const nodes = [root, ...index.descendants(root.id)].filter(item => item !== from && !hidden.has(item.id));
	const flat = key === 'left' || key === 'right'; const sign = key === 'left' || key === 'up' ? -1 : 1;
	const related = new Set([from.mind?.parent, ...index.children(id).map(item => item.id)]);
	const level = index.depth(id); const across = flat === (root.mind?.layout !== 'down');
	return nodes.map(item => { const to = centre(item); return { id: item.id, ahead: (flat ? to.x - at.x : to.y - at.y) * sign, aside: Math.abs(flat ? to.y - at.y : to.x - at.x) }; })
		.filter(item => item.ahead > 1 && (across ? related.has(item.id) : index.depth(item.id) === level))
		.sort((a, b) => across ? a.aside - b.aside : a.ahead - b.ahead || a.aside - b.aside)[0]?.id;
}

// ---- Starting maps ------------------------------------------------------------------------------

export interface MindTemplate { readonly id: string; readonly label: string; readonly layout: MindLayout; readonly line: MindLine; readonly colourful: boolean; readonly shape: MindShape }

export const mindTemplates: readonly MindTemplate[] = [
	{ id: 'curve-right', label: 'Curved, to the right', layout: 'right', line: 'curve', colourful: true, shape: 'none' },
	{ id: 'curve-down', label: 'Curved, top down', layout: 'down', line: 'curve', colourful: true, shape: 'pill' },
	{ id: 'elbow-right', label: 'Straight, to the right', layout: 'right', line: 'elbow', colourful: false, shape: 'rounded' },
	{ id: 'elbow-down', label: 'Straight, top down', layout: 'down', line: 'elbow', colourful: false, shape: 'rounded' },
	{ id: 'curve-both', label: 'Curved, both sides', layout: 'both', line: 'curve', colourful: true, shape: 'none' },
	{ id: 'elbow-both', label: 'Straight, both sides', layout: 'both', line: 'elbow', colourful: true, shape: 'rounded' },
];

/** A starting map with its middle at `centre`. The centre comes first. */
export function mindMapItems(template: MindTemplate, centre: Position, makeId: () => string): BoardItem[] {
	const rootId = makeId();
	const root: BoardItem = {
		id: rootId, kind: 'text', text: 'Main idea', fontSize: 20, bold: true, textAlign: 'center', verticalAlign: 'middle', strokeColor: '#a594f9', strokeWidth: 4, members: [], width: 0, height: 0,
		positions: { visual: centre, technical: centre }, mind: { shape: 'pill', layout: template.layout, line: template.line, ...(template.colourful ? { colourful: true } : {}) },
	};
	let items: readonly BoardItem[] = [root];
	const add = (parent: string, text: string, side?: 'left' | 'right') => { const index = new MindIndex(items); const node = newNode(index, makeId(), text, index.byId.get(parent)!, side); items = [...items, index.children(parent).length || parent !== rootId || template.shape === 'none' ? node : { ...withMind(node, { shape: template.shape }), textAlign: 'center' }]; return node.id; };
	const mains = template.layout === 'both' ? 4 : 3;
	for (let at = 0; at < mains; at++) {
		const main = add(rootId, 'Topic ' + (at + 1), template.layout === 'both' && at >= 2 ? 'left' : 'right');
		if (at === 0 || (template.layout === 'both' && at === 2)) { add(main, 'Detail'); add(main, 'Detail'); }
	}
	items = layoutMindMap(items, rootId);
	const xs = items.flatMap(item => [item.positions.visual.x, item.positions.visual.x + item.width]); const ys = items.flatMap(item => [item.positions.visual.y, item.positions.visual.y + item.height]);
	const dx = Math.round(centre.x - (Math.min(...xs) + Math.max(...xs)) / 2); const dy = Math.round(centre.y - (Math.min(...ys) + Math.max(...ys)) / 2);
	return items.map(item => { const at = { x: item.positions.visual.x + dx, y: item.positions.visual.y + dy }; return { ...item, positions: { visual: at, technical: at } }; });
}

/** A saved `mind` record, with anything unknown left out. */
export function parseMindNode(value: unknown): MindNode | undefined {
	if (typeof value !== 'object' || value === null) { return undefined; }
	const raw = value as Record<string, unknown>; const one = <T extends string>(from: readonly T[], entry: unknown) => from.find(option => option === entry);
	const shape = one(mindShapes, raw.shape); const layout = one(mindLayouts, raw.layout); const line = one(mindLines, raw.line);
	return {
		...(typeof raw.parent === 'string' && raw.parent ? { parent: raw.parent } : {}), ...(shape && shape !== 'none' ? { shape } : {}), ...(raw.side === 'left' ? { side: 'left' } : {}), ...(raw.collapsed === true ? { collapsed: true } : {}),
		...(typeof raw.scale === 'number' && raw.scale >= minMindScale && raw.scale <= maxMindScale && raw.scale !== 1 ? { scale: raw.scale } : {}),
		...(layout ? { layout } : {}), ...(line ? { line } : {}), ...(typeof raw.weight === 'number' && raw.weight >= 1 && raw.weight <= maxMindWeight ? { weight: raw.weight } : {}), ...(raw.free === true ? { free: true } : {}), ...(raw.colourful === true ? { colourful: true } : {}),
	};
}
