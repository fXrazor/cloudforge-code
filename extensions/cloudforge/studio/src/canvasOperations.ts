/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { cardFromNote, editKanban, withKanban, type KanbanEdit } from './kanban.ts';
import { editTable, parseRelation, relate, relationHeads, tableColours, tableItem, tableWidth, type Relation, type RelationEnd, type TableEdit } from './schema.ts';
import { mergeSchema, tidyTables } from './schemaDrawing.ts';
import { layOut } from './layOut.ts';
import { makeRoomForDrawnCopies } from './roomForCopies.ts';
import type { Schema } from './schemaText.ts';
import type { ElementDoc } from './elementDocs.ts';
import { relinked } from './pageLinks.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { editLanes, type LaneEdit } from './swimlanes.ts';
import { connectionPath } from './connectionGeometry.ts';
import { applyMindCommand, MindIndex, scaleMindNodes, spreadMindStyle, type MindCommand, type MindNode } from './mindMap.ts';
import type { VariableDefinition } from './variables.ts';
import { slideBox } from './slideFrames.ts';
import type { Architecture, BoardItem, DesignMode, Position, Resource, ResourceBlock } from './model.ts';
import type { ShapeId } from './shapes.ts';
import { normaliseTagLabel, noteTagLimits, sameTag, type NoteTag } from './noteTags.ts';
import { bindingKey, bindingTarget } from './fieldBindings.ts';
import { fitResourceContainers, isResourceContainer, resourceDimensions, visualAncestors, visualDescendants, visualParentId, containedDescendants, isIconContainer, openedBox } from './resourceHierarchy.ts';
import { iconSizeLimits, resourceIconSize } from './resourceGeometry.ts';
import { connectionElementIds, elementEndpoint, endpointElementId, pointEndpoint, remapEndpoint, type DesignEndpoint, type EndpointPort } from './connectionEndpoints.ts';
import { connectionAnchor, connectionEnds } from './designConnections.ts';
import { projectResize, resizeAnchorPoint, resizeAnchors, resizeBounds, resizeLimits, type ResizeAnchor, type ResizeBox } from './resizeGeometry.ts';
export { resizeAnchorPoint, resizeAnchors, resizeLimits, type ResizeAnchor } from './resizeGeometry.ts';

import { drawingTargetFontSize, fontLimits } from './drawingTextFit.ts';
import { isFont } from './fonts.ts';
import { identifierFromName } from './resourceNaming.ts';

export type TextAppearance = Pick<BoardItem, 'fontSize' | 'bold' | 'italic' | 'underline' | 'textColor' | 'fontFamily' | 'textAlign' | 'verticalAlign' | 'fill' | 'opacity' | 'strokeColor' | 'strokeWidth' | 'strokeStyle'>;
export type ConnectedCopyDirection = 'right' | 'left' | 'up' | 'down';
export type CanvasCommand =
	| { kind: 'move'; mode: DesignMode; positions: Record<string, Position>; fit?: boolean; alone?: boolean }
	| { kind: 'style'; ids: string[]; patch: Partial<TextAppearance> }
	/** Put one tag on, or take it off, every selected sticky note (1 undo step). */
	| { kind: 'tag'; ids: string[]; tag: NoteTag; on: boolean }
	| { kind: 'lock'; ids: string[]; locked: boolean }
	| { kind: 'delete'; ids: string[] }
	| { kind: 'group'; ids: string[]; id: string }
	| { kind: 'ungroup'; ids: string[] }
	| { kind: 'arrange'; ids: string[]; direction: 'front' | 'forward' | 'backward' | 'back' }
	| { kind: 'duplicate'; fragment: Architecture; idMap: Record<string, string>; offset: number; offsetY?: number; /** Rename only what clashes (a component placed on another design). */ keepNames?: boolean; /** Variables the copy needs that the design does not have yet. */ variables?: VariableDefinition[] }
	/** Multi-object resize in one undo step, keeping the chosen corner fixed (top-left by default). */
	| { kind: 'resize'; ids: string[]; mode: DesignMode; scale?: number; match?: 'width' | 'height' | 'size'; anchor?: ResizeAnchor }
	/** Rotate drawings about their centres: `angle` sets an absolute angle, `by` turns each one. Resources stay upright. */
	| { kind: 'rotate'; ids: string[]; angle?: number; by?: number }
	/** Miro-style wrap selection in a new frame sized to fit its members (1 atomic undo step). */
	| { kind: 'frameSelection'; ids: string[]; id: string; mode: DesignMode; sizes?: Record<string, { width: number; height: number }>; label?: string }
	/** Resize an existing frame tightly around its members (or visually enclosed elements if empty). */
	| { kind: 'fitFrame'; id: string; mode: DesignMode; sizes?: Record<string, { width: number; height: number }> }
	/** Miro-style Switch Type: convert sticky notes, shapes, and text boxes in place while preserving text, geometry, and links. */
	| { kind: 'convertItem'; ids: string[]; targetKind: 'note' | 'shape' | 'text'; shape?: ShapeId }
	/** Miro-style flowchart speed shortcut (Ctrl+Arrow): spawn a matching element in a direction and connect with directional ports. */
	| { kind: 'spawnConnected'; sourceId: string; id: string; connectionId: string; direction: ConnectedCopyDirection; mode: DesignMode }
	/** Turn frames into 16:9 presentation slides, growing them about their centre, or back into plain frames. */
	| { kind: 'slide'; ids: string[]; on: boolean }
	/** Show containers and frames as just their icon and name, or with their box; without `ids`, all of them. */
	| { kind: 'containerStyle'; ids?: string[]; icon: boolean }
	/** Precision eraser: each rubbed stroke becomes the pieces that are left of it (1 undo step). */
	| { kind: 'cutInk'; pieces: Record<string, BoardItem[]> }
	/** Add, remove, move, resize or rename a lane; what lies in the lanes moves with them. */
	| { kind: 'lanes'; id: string; edit: LaneEdit }
	/** One change to a Kanban board. */
	| { kind: 'kanban'; id: string; edit: KanbanEdit }
	/** Sticky notes dropped on a board become cards of that column. */
	| { kind: 'kanbanTake'; id: string; notes: string[]; column: string }
	/** A card dragged out of its board becomes a sticky note. */
	| { kind: 'kanbanOut'; id: string; card: string; item: BoardItem }
	/** One change to a database table. */
	| { kind: 'table'; id: string; edit: TableEdit }
	/** Join two tables, or (with `at`) a table and a new one that is made there. */
	| { kind: 'relate'; id: string; from: RelationEnd; to: RelationEnd; at?: Position; /** A line that this one takes the place of. */ instead?: string }
	/** Change what a relation is, or which columns it joins. */
	| { kind: 'relation'; id: string; patch: { [Key in keyof Relation]?: Relation[Key] | undefined } }
	/** Make the tables on the canvas say what a schema says. Tables keep their place; `only` are the ones that may go. */
	| { kind: 'schema'; schema: Schema; only: readonly string[]; /** New ids start with this. */ seed: string; at: Position; /** The text cannot hold colours and notes, so the ones that are there stay. */ loose?: boolean }
	/** Lay tables out by their relations. */
	| { kind: 'tidyTables'; ids: readonly string[] }
	/** Lays resources out by what uses what: the contents of one container, or several elements among themselves. */
	| { kind: 'layOut'; ids: readonly string[] }
	/** Moves what the copies of repeating blocks lie on. */
	| { kind: 'makeRoom' }
	/** Put a new shape in the middle of a line, which becomes two lines. */
	| { kind: 'insertOnLine'; connectionId: string; newConnectionId: string; item: BoardItem }
	/** Write, replace or (without `doc`) remove the page of one element, or retitle a drawing. */
	| { kind: 'doc'; id: string; doc?: ElementDoc; title?: string; /** A project page becomes a note of this canvas again. */ unlink?: true }
	/** Mind-map edits; the map lays itself out again afterwards. */
	| { kind: 'mind'; edit: MindCommand }
	/** Atomic multi-item insertion (e.g. Miro paste-lines-as-sticky-notes cluster in 1 undo step). */
	| { kind: 'addItems'; items: BoardItem[] };

const pasteNotePalette = ['#fff0b5', '#d3f9d8', '#d0ebff', '#e5dbff', '#ffe3c4', '#ffd6e7'] as const;

/** The first spot from `from`, moving along `axis`, where a drawing of this size covers no other drawing. Frames hold drawings, so they never block. */
export function freeDrawingSpot(items: readonly BoardItem[], from: Position, size: { width: number; height: number }, axis: 'x' | 'y', mode: DesignMode): Position {
	const gap = 24; const spot = { ...from };
	const covers = (item: BoardItem) => { const at = item.positions[mode]; return at.x < spot.x + size.width && spot.x < at.x + item.width && at.y < spot.y + size.height && spot.y < at.y + item.height; };
	const others = items.filter(item => item.kind !== 'frame');
	// Each pass moves past the drawing in the way, so it ends once every drawing has been passed.
	for (let blocked = others.find(covers); blocked; blocked = others.find(covers)) {
		if (axis === 'x') { spot.x = blocked.positions[mode].x + blocked.width + gap; } else { spot.y = blocked.positions[mode].y + blocked.height + gap; }
	}
	return spot;
}

/** Where a Ctrl+Arrow / + handle copy lands: one gap beyond the source in that direction, beside any copy already there. */
export function connectedCopyPosition(source: BoardItem, direction: ConnectedCopyDirection, mode: DesignMode, items: readonly BoardItem[] = []): Position {
	const { x, y } = source.positions[mode];
	const gap = 72;
	const spot = (position: Position, axis: 'x' | 'y') => freeDrawingSpot(items.filter(item => item.id !== source.id), position, source, axis, mode);
	switch (direction) {
		case 'right': return spot({ x: x + source.width + gap, y }, 'y');
		case 'left': return spot({ x: x - source.width - gap, y }, 'y');
		case 'down': return spot({ x, y: y + source.height + gap }, 'x');
		case 'up': return spot({ x, y: y - source.height - gap }, 'x');
	}
}

/** Parse pasted text lines (stripping bullets/numbering) into a tidy Miro sticky-note grid. */
export function stickyClusterFromText(text: string, origin: Position, makeId: () => string, maxItems = 24): BoardItem[] {
	const lines = text
		.split(/\r?\n/)
		.map(line => line.trim().replace(/^(?:[-*•▪◦]+|\d+[.)])\s+/, '').trim())
		.filter(Boolean)
		.slice(0, maxItems);
	if (!lines.length) { return []; }
	const width = 200; const height = 128; const gap = 24;
	const cols = lines.length <= 3 ? lines.length : Math.min(4, Math.ceil(Math.sqrt(lines.length)));
	const rows = Math.ceil(lines.length / cols);
	const totalW = cols * width + (cols - 1) * gap;
	const totalH = rows * height + (rows - 1) * gap;
	const startX = Math.round(origin.x - totalW / 2);
	const startY = Math.round(origin.y - totalH / 2);
	return lines.map((line, index) => {
		const col = index % cols; const row = Math.floor(index / cols);
		const pos = { x: startX + col * (width + gap), y: startY + row * (height + gap) };
		return {
			id: makeId(),
			kind: 'note',
			text: line.slice(0, 400),
			fill: lines.length === 1 ? '#fff0b5' : pasteNotePalette[row % pasteNotePalette.length],
			width,
			height,
			positions: { visual: pos, technical: pos },
			members: [],
		};
	});
}

/** BFS across design connections to find all elements connected to the current selection (Miro Select Connected). */
export function connectedElementIds(architecture: Architecture, seedIds: readonly string[]): string[] {
	const valid = new Set(canvasElements(architecture).map(item => item.id));
	const visited = new Set(expandGroups(architecture, [...seedIds]).filter(id => valid.has(id)));
	if (!visited.size) { return []; }
	const adjacency = new Map<string, Set<string>>();
	const link = (a: string, b: string) => {
		if (!adjacency.has(a)) { adjacency.set(a, new Set()); }
		adjacency.get(a)!.add(b);
	};
	for (const edge of architecture.connections) {
		const s = endpointElementId(edge.source); const t = endpointElementId(edge.target);
		if (s && t && valid.has(s) && valid.has(t)) { link(s, t); link(t, s); }
	}
	const queue = [...visited];
	while (queue.length) {
		const current = queue.shift()!;
		for (const next of adjacency.get(current) ?? []) {
			if (!visited.has(next)) { visited.add(next); queue.push(next); }
		}
	}
	return expandGroups(architecture, [...visited]);
}

/** Degrees in [0, 360), rounded to 0.1°; 0 is stored as undefined so unrotated drawings stay unchanged. */
export function normaliseRotation(degrees: number): number | undefined {
	const value = Math.round((((degrees % 360) + 360) % 360) * 10) / 10;
	return value === 0 || value === 360 ? undefined : value;
}

export function canvasElements(architecture: Architecture) { return [...architecture.resources, ...architecture.items]; }

export function expandGroups(architecture: Architecture, ids: string[]): string[] {
	const selected = new Set(ids.filter(id => canvasElements(architecture).some(element => element.id === id)));
	for (const group of architecture.groups ?? []) { if (group.members.some(id => selected.has(id))) { group.members.forEach(id => selected.add(id)); } }
	return [...selected];
}

/** One eligibility policy for the command, Size menu and selection resize frame. */
export function resizeTargets(architecture: Architecture, ids: string[], mode: DesignMode) {
	const selected = new Set(expandGroups(architecture, ids));
	return {
		items: architecture.items.filter(item => selected.has(item.id) && !item.canvasLocked),
		icons: mode === 'visual' ? architecture.resources.filter(resource => selected.has(resource.id) && !resource.canvasLocked && !isResourceContainer(resource)) : []
	};
}

export function resizeSelectionBoxes(architecture: Architecture, ids: string[], mode: DesignMode): ResizeBox[] {
	const { items, icons } = resizeTargets(architecture, ids, mode);
	return [
		...items.map(item => ({ id: item.id, ...item.positions[mode], width: item.width, height: item.height, min: item.mind ? 1 : resizeLimits.minItem, max: resizeLimits.maxItem })),
		...icons.map(icon => ({ id: icon.id, ...icon.positions.visual, width: resourceIconSize(icon), height: resourceIconSize(icon), min: iconSizeLimits.min, max: iconSizeLimits.max }))
	];
}

/** A frame with a colour you can see: it hides the canvas, so it is clicked and read like a solid shape. */
export const filledFrame = (item: BoardItem) => item.kind === 'frame' && item.containerStyle !== 'icon' && !!item.fill && item.fill !== 'transparent' && (item.opacity ?? 1) >= 0.5;

/** Frames and container boxes: drawn below the lines and everything else, so they never hide what is in them. */
function backdropIds(architecture: Architecture): Set<string> {
	return new Set([...architecture.items.filter(item => item.kind === 'frame').map(item => item.id), ...architecture.resources.filter(isResourceContainer).map(item => item.id)]);
}

/**
 * Backdrops as siblings per parent, bottom first. A nested backdrop is always above the one it is in and
 * moves with it. Ones that are not in `layerOrder` yet: frames go below, containers on top.
 */
function backdropTree(architecture: Architecture): Map<string | undefined, string[]> {
	const backdrops = backdropIds(architecture);
	const byId = new Map(architecture.resources.map(item => [item.id, item]));
	const frameOf = new Map<string, string>();
	for (const item of architecture.items) { if (item.kind === 'frame') { for (const member of item.members) { if (!frameOf.has(member)) { frameOf.set(member, item.id); } } } }
	const parentOf = (id: string) => {
		const resource = byId.get(id); const container = resource && visualParentId(resource);
		return container && backdrops.has(container) ? container : frameOf.get(id);
	};
	const placed = new Set((architecture.layerOrder ?? []).filter(id => backdrops.has(id)));
	const sequence = [...[...backdrops].filter(id => !placed.has(id) && !byId.has(id)), ...placed, ...[...backdrops].filter(id => !placed.has(id) && byId.has(id))];
	const children = new Map<string | undefined, string[]>();
	for (const id of sequence) {
		// A ring of parents (only from damaged data) is cut, so nothing drops out of the order.
		let parent = parentOf(id); const seen = new Set([id]); let at = parent;
		while (at) { if (seen.has(at)) { parent = undefined; break; } seen.add(at); at = parentOf(at); }
		const list = children.get(parent); if (list) { list.push(id); } else { children.set(parent, [id]); }
	}
	return children;
}
function flattenBackdrops(children: ReadonlyMap<string | undefined, readonly string[]>, parent?: string): string[] {
	return (children.get(parent) ?? []).flatMap(id => [id, ...flattenBackdrops(children, id)]);
}

/** Everything from the bottom to the top: first the backdrops, then the other elements. */
export function sceneOrder(architecture: Architecture): string[] {
	const backdrops = backdropIds(architecture);
	const defaultOrder = [...architecture.resources.map(item => item.id), ...architecture.items.map(item => item.id)].filter(id => !backdrops.has(id));
	const known = new Set(defaultOrder);
	return [...flattenBackdrops(backdropTree(architecture)), ...new Set([...(architecture.layerOrder ?? []).filter(id => known.has(id)), ...defaultOrder])];
}

/**
 * Moves the selected ones in a bottom-to-top list, keeping their order among themselves. A single step goes past
 * the nearest one that overlaps, so it can always be seen; where nothing overlaps it is one place in the list.
 */
function relayer(order: readonly string[], selected: ReadonlySet<string>, direction: 'front' | 'forward' | 'backward' | 'back', overlaps: (a: string, b: string) => boolean): string[] {
	const moving = order.filter(id => selected.has(id)); const others = order.filter(id => !selected.has(id));
	if (direction === 'front') { return [...others, ...moving]; }
	if (direction === 'back') { return [...moving, ...others]; }
	const up = direction === 'forward';
	// Upwards, the topmost one moves first, and downwards the lowest, so two selected ones never pass each other.
	const next = up ? [...order] : [...order].reverse();
	for (const id of up ? [...moving].reverse() : moving) {
		const from = next.indexOf(id); const wall = next.findIndex((other, index) => index > from && selected.has(other)); const end = wall < 0 ? next.length : wall;
		let to = next.findIndex((other, index) => index > from && index < end && overlaps(id, other)); if (to < 0) { to = Math.min(from + 1, end - 1); }
		if (to > from) { next.splice(from, 1); next.splice(to, 0, id); }
	}
	return up ? next : next.reverse();
}
/** Whether two elements cover each other on the visual canvas. */
function overlapTest(architecture: Architecture): (a: string, b: string) => boolean {
	const boxes = new Map<string, { x: number; y: number; width: number; height: number }>();
	for (const item of architecture.items) { boxes.set(item.id, { ...item.positions.visual, width: item.width, height: item.height }); }
	for (const item of architecture.resources) { const size = resourceIconSize(item); boxes.set(item.id, { ...item.positions.visual, ...(isResourceContainer(item) ? resourceDimensions(architecture, item, 'visual') : { width: size, height: size }) }); }
	return (a, b) => { const one = boxes.get(a); const two = boxes.get(b); return !!one && !!two && one.x < two.x + two.width && two.x < one.x + one.width && one.y < two.y + two.height && two.y < one.y + one.height; };
}

/** What sits on a slide: elements with their middle on it, leaving out resources that travel with a container. */
function onSlide(architecture: Architecture, frame: BoardItem, mode: DesignMode): string[] {
	const at = frame.positions[mode];
	const inside = (position: Position, width: number, height: number) => {
		const x = position.x + width / 2 - at.x; const y = position.y + height / 2 - at.y;
		return x >= 0 && x <= frame.width && y >= 0 && y <= frame.height;
	};
	return [
		...architecture.items.filter(item => item.id !== frame.id && !item.slide && inside(item.positions[mode], item.width, item.height)),
		...architecture.resources.filter(resource => {
			if (visualAncestors(architecture, resource).length) { return false; }
			const size = isResourceContainer(resource) ? resourceDimensions(architecture, resource, mode) : { width: resourceIconSize(resource), height: resourceIconSize(resource) };
			return inside(resource.positions[mode], size.width, size.height);
		}),
	].map(element => element.id);
}

export function selectionFragment(architecture: Architecture, ids: string[], connectionIds: string[] = [], mode: DesignMode = 'visual'): Architecture {
	const selected = new Set(expandGroups(architecture, ids));
	for (const frame of architecture.items.filter(item => item.kind === 'frame' && selected.has(item.id))) { frame.members.forEach(id => selected.add(id)); if (frame.lanes) { onSlide(architecture, frame, mode).forEach(id => selected.add(id)); } }
	for (const resource of architecture.resources.filter(item=>selected.has(item.id))) { visualDescendants(architecture,resource.id).forEach(item=>selected.add(item.id)); }
	const mind = new MindIndex(architecture.items); for (const id of [...selected]) { mind.descendants(id).forEach(item => selected.add(item.id)); }
	const connections = architecture.connections.flatMap(link => {
		// Copy source-derived relationships only through copied field bindings, never as invented service evidence.
		if (link.origin?.kind === 'service' || link.id.includes('->')) { return []; }
		const endpoints = connectionElementIds(link);
		if (endpoints.length && endpoints.every(id => selected.has(id))) { return [link]; }
		if (!connectionIds.includes(link.id)) { return []; }
		// Copying a line alone copies its geometry, without duplicating infrastructure resources.
		const source = connectionAnchor(architecture, link.source, 'source', mode); const target = connectionAnchor(architecture, link.target, 'target', mode);
		return source && target ? [{ ...link, source: pointEndpoint(source), target: pointEndpoint(target) }] : [];
	});
	return structuredClone({ name: architecture.name, resources: architecture.resources.filter(item => selected.has(item.id)), items: architecture.items.filter(item => selected.has(item.id)), connections, groups: (architecture.groups ?? []).filter(group => group.members.every(id => selected.has(id))), layerOrder: sceneOrder(architecture).filter(id => selected.has(id)) });
}

export function applyCanvasCommand(architecture: Architecture, command: CanvasCommand): Architecture {
	const elements = canvasElements(architecture); const byId = new Map(elements.map(element => [element.id, element]));
	const expanded = Object.hasOwn(command, 'ids') ? expandGroups(architecture, (command as { ids: string[] }).ids) : [];
	const editable = new Set(expanded.filter(id => !byId.get(id)?.canvasLocked));
	switch (command.kind) {
		case 'move': {
			if (Object.values(command.positions).some(position => !Number.isFinite(position.x) || !Number.isFinite(position.y))) { return architecture; }
			const pinnedContainers=new Set(architecture.resources.filter(resource=>isResourceContainer(resource)&&visualDescendants(architecture,resource.id).some(child=>child.canvasLocked)).map(resource=>resource.id));
			const destinations = new Map(Object.entries(command.positions).filter(([id]) => byId.has(id) && !byId.get(id)?.canvasLocked && !pinnedContainers.has(id)));
			// A moved frame owns the delta for its children, even if a child was also selected.
			for (const frame of architecture.items.filter(item => item.kind === 'frame' && destinations.has(item.id))) {
				const next = destinations.get(frame.id)!; const before = frame.positions[command.mode];
				if (command.alone) { continue; }
				for (const id of frame.slide || frame.lanes ? new Set([...frame.members, ...onSlide(architecture, frame, command.mode)]) : frame.members) { const child = byId.get(id); if (child && !child.canvasLocked && !pinnedContainers.has(id)) { destinations.set(id, { x: child.positions[command.mode].x + next.x - before.x, y: child.positions[command.mode].y + next.y - before.y }); } }
			}
			for (const container of architecture.resources.filter(item=>destinations.has(item.id)&&isResourceContainer(item)).sort((a,b)=>visualAncestors(architecture,a).length-visualAncestors(architecture,b).length)) {
				const next = destinations.get(container.id)!; const before = container.positions[command.mode];
				for (const child of visualDescendants(architecture,container.id)) { if (!child.canvasLocked) { destinations.set(child.id,{x:child.positions[command.mode].x+next.x-before.x,y:child.positions[command.mode].y+next.y-before.y}); } }
			}
			// A mind-map node takes everything below it along.
			const mind = new MindIndex(architecture.items);
			for (const [id, next] of [...destinations]) {
				const before = byId.get(id)!.positions[command.mode];
				for (const node of mind.descendants(id)) { if (!destinations.has(node.id)) { destinations.set(node.id, { x: node.positions[command.mode].x + next.x - before.x, y: node.positions[command.mode].y + next.y - before.y }); } }
			}
			const changed = [...destinations].some(([id, position]) => { const before = byId.get(id)!.positions[command.mode]; return before.x !== position.x || before.y !== position.y; });
			if (!changed) { return architecture; }
			const move = <T extends typeof elements[number]>(element: T): T => destinations.has(element.id) ? { ...element, positions: { visual:destinations.get(element.id)!,technical:destinations.get(element.id)! } } : element;
			const next = { ...architecture, resources: architecture.resources.map(move), items: architecture.items.map(move) };
			// Moving things inside a closed container resizes it, so it opens at the size its outline shows.
			const resized = next.resources.filter(item => isIconContainer(item) && !destinations.has(item.id) && visualDescendants(architecture, item.id).some(child => destinations.has(child.id)))
				.sort((a, b) => visualAncestors(architecture, b).length - visualAncestors(architecture, a).length);
			for (const { id } of resized) {
				const index = next.resources.findIndex(item => item.id === id); const container = next.resources[index];
				const box = openedBox({ ...next, resources: [...next.resources] }, container, false);
				if (box) { next.resources[index] = { ...container, containerSize: { width: Math.max(280, box.x + box.width - container.positions.visual.x), height: Math.max(180, box.y + box.height - container.positions.visual.y) } }; }
			}
			// Q21: a person moved the canvas, so a template-origin layout is downgraded to user-arranged
			// and a later reopen must never auto-reorder it. An unmarked canvas stays unmarked here.
			const arranged = (command.fit===false?next:fitResourceContainers(next)) as Architecture;
			return arranged.layoutOrigin === 'template' ? { ...arranged, layoutOrigin: 'user' } : arranged;
		}
		case 'style': {
			const patch = command.patch;
			if (patch.fontSize !== undefined && (!Number.isFinite(patch.fontSize) || patch.fontSize < 10 || patch.fontSize > 128)
				|| patch.opacity !== undefined && (!Number.isFinite(patch.opacity) || patch.opacity < 0.1 || patch.opacity > 1)
				|| patch.strokeWidth !== undefined && (!Number.isFinite(patch.strokeWidth) || patch.strokeWidth < 1 || patch.strokeWidth > 24)
				|| patch.fontFamily !== undefined && !isFont(patch.fontFamily)
				|| patch.textAlign !== undefined && !['left', 'center', 'right'].includes(patch.textAlign)
				|| patch.verticalAlign !== undefined && !['top', 'middle', 'bottom'].includes(patch.verticalAlign)
				|| patch.strokeStyle !== undefined && !['solid', 'dashed', 'dotted'].includes(patch.strokeStyle)
				|| [patch.textColor, patch.strokeColor].some(value => value !== undefined && !/^#[0-9a-f]{6}$/i.test(value))
				|| patch.fill !== undefined && patch.fill !== 'transparent' && !/^#[0-9a-f]{6}$/i.test(patch.fill)) { return architecture; }
			let changed = false;
			const items = architecture.items.map(item => {
				if (!editable.has(item.id)) { return item; }
				if (item.table) {
					// Of a table only the header takes a colour, and it always has one.
					const colour = patch.fill; if (!colour || colour === 'transparent' || colour === (item.table.colour ?? tableColours[0])) { return item; }
					changed = true; return { ...item, table: { ...item.table, colour } };
				}
				if (Object.entries(patch).every(([key, value]) => item[key as keyof BoardItem] === value)) { return item; }
				changed = true;
				const next = { ...item, ...patch };
				if (Object.hasOwn(patch, 'fontSize') && patch.fontSize === undefined) { delete next.fontSize; }
				return next;
			});
			// Of a real container only the box takes colours; its icon and name keep their official look.
			const colours = ([['fill', 'containerFill'], ['strokeColor', 'containerBorder']] as const).filter(([key]) => Object.hasOwn(patch, key));
			const resources = !colours.length ? architecture.resources : architecture.resources.map(resource => {
				if (!editable.has(resource.id) || !isResourceContainer(resource)) { return resource; }
				const next = { ...resource };
				for (const [key, field] of colours) { const value = patch[key]; if (value && value !== 'transparent') { next[field] = value; } else { delete next[field]; } }
				if (next.containerFill === resource.containerFill && next.containerBorder === resource.containerBorder) { return resource; }
				changed = true; return next;
			});
			return changed ? { ...architecture, resources, items: [...spreadMindStyle(architecture.items, items, editable, patch)] } : architecture;
		}
		case 'tag': {
			const label = normaliseTagLabel(command.tag.label);
			if (!label || !/^#[0-9a-f]{6}$/i.test(command.tag.color)) { return architecture; }
			let changed = false;
			const items = architecture.items.map(item => {
				if (!editable.has(item.id) || item.kind !== 'note') { return item; }
				const tags = item.tags ?? [];
				if (tags.some(tag => sameTag(tag.label, label)) === command.on || (command.on && tags.length >= noteTagLimits.perNote)) { return item; }
				changed = true;
				const next: BoardItem = { ...item, tags: command.on ? [...tags, { label, color: command.tag.color }] : tags.filter(tag => !sameTag(tag.label, label)) };
				if (!next.tags!.length) { delete next.tags; }
				return next;
			});
			return changed ? { ...architecture, items } : architecture;
		}
		case 'rotate': {
			if ([command.angle, command.by].every(value => value === undefined) || [command.angle, command.by].some(value => value !== undefined && !Number.isFinite(value))) { return architecture; }
			const targets = new Set(expandGroups(architecture, command.ids));
			let changed = false;
			const items = architecture.items.map(item => {
				if (!targets.has(item.id) || item.canvasLocked || item.kind === 'frame') { return item; }
				const rotation = normaliseRotation(command.angle ?? (item.rotation ?? 0) + command.by!);
				if (rotation === item.rotation) { return item; }
				changed = true; const next = { ...item, rotation }; if (rotation === undefined) { delete next.rotation; } return next;
			});
			return changed ? { ...architecture, items } : architecture;
		}
		case 'lock': {
			const selected = new Set(expanded);
			if (!elements.some(item => selected.has(item.id) && !!item.canvasLocked !== command.locked)) { return architecture; }
			return { ...architecture, resources: architecture.resources.map(item => selected.has(item.id) ? { ...item, canvasLocked: command.locked } : item), items: architecture.items.map(item => selected.has(item.id) ? { ...item, canvasLocked: command.locked } : item) };
		}
		case 'delete': {
			for (const resource of architecture.resources.filter(item=>editable.has(item.id))) {
				const descendants = containedDescendants(architecture,resource.id);
				if (descendants.some(item=>item.canvasLocked)) { editable.delete(resource.id); }
				else { descendants.forEach(item=>editable.add(item.id)); }
			}
			const mind = new MindIndex(architecture.items); for (const id of [...editable]) { mind.descendants(id).forEach(item => editable.add(item.id)); }
			if (!editable.size) { return architecture; }
			return { ...architecture, resources: architecture.resources.filter(item => !editable.has(item.id)).map(item => item.meta?.dependsOn?.some(id => editable.has(id)) ? { ...item, meta: withoutDependencies(item.meta, editable) } : item), items: architecture.items.filter(item => !editable.has(item.id)).map(item => ({ ...item, members: item.members.filter(id => !editable.has(id)) })), connections: architecture.connections.filter(link => !connectionElementIds(link).some(id => editable.has(id))), groups: (architecture.groups ?? []).map(group => ({ ...group, members: group.members.filter(id => !editable.has(id)) })).filter(group => group.members.length > 1), layerOrder: sceneOrder(architecture).filter(id => !editable.has(id)) };
		}
		case 'group': {
			if (expanded.length < 2 || expanded.some(id => byId.get(id)?.canvasLocked) || !command.id || (architecture.groups ?? []).some(group => group.id === command.id)) { return architecture; }
			const members = [...new Set(expanded)];
			return { ...architecture, groups: [...(architecture.groups ?? []).filter(group => !group.members.some(id => members.includes(id))), { id: command.id, label: 'Visual group', members }] };
		}
		case 'ungroup': {
			const groups = (architecture.groups ?? []).filter(group => !group.members.some(id => editable.has(id)));
			return groups.length !== (architecture.groups ?? []).length ? { ...architecture, groups } : architecture;
		}
		case 'arrange': {
			const order = sceneOrder(architecture); const backdrops = backdropIds(architecture); const overlaps = overlapTest(architecture);
			// A frame or container changes places with its neighbours in the same parent, and takes its contents along.
			const tree = new Map([...backdropTree(architecture)].map(([parent, siblings]) => [parent, relayer(siblings, editable, command.direction, overlaps)]));
			const next = [...flattenBackdrops(tree), ...relayer(order.filter(id => !backdrops.has(id)), editable, command.direction, overlaps)];
			return next.every((id, index) => id === order[index]) ? architecture : { ...architecture, layerOrder: next };
		}
		case 'resize': {
			const scale = command.scale;
			if (command.anchor !== undefined && !resizeAnchors.includes(command.anchor)) { return architecture; }
			if (!command.match && (scale === undefined || !Number.isFinite(scale) || scale < resizeLimits.minScale || scale > resizeLimits.maxScale || scale === 1)) { return architecture; }
			// Containers fit their children and technical-view cards have fixed widths, so only drawings and visual icons resize.
			const { items, icons } = resizeTargets(architecture, command.ids, command.mode);
			// A mind-map node is as big as its text, so it cannot be given the size of another element.
			const matched = items.filter(item => !item.mind);
			if (command.match ? matched.length + icons.length < 2 : !items.length && !icons.length) { return architecture; }
			const clampItem = (value: number) => Math.round(Math.max(resizeLimits.minItem, Math.min(resizeLimits.maxItem, value)));
			const clampIcon = (value: number) => Math.round(Math.max(iconSizeLimits.min, Math.min(iconSizeLimits.max, value)));
			const itemPatch = new Map<string, Partial<BoardItem>>(); const iconPatch = new Map<string, { iconSize: number; position?: Position }>();
			if (command.match) {
				const width = Math.max(...matched.map(item => item.width), ...icons.map(resourceIconSize));
				const height = Math.max(...matched.map(item => item.height), ...icons.map(resourceIconSize));
				for (const item of matched) { itemPatch.set(item.id, { ...(command.match !== 'height' ? { width: clampItem(width) } : {}), ...(command.match !== 'width' ? { height: clampItem(height) } : {}) }); }
				const side = command.match === 'height' ? height : command.match === 'width' ? width : Math.max(width, height);
				for (const icon of icons) { iconPatch.set(icon.id, { iconSize: clampIcon(side) }); }
			} else {
				const projection = projectResize(resizeSelectionBoxes(architecture, command.ids, command.mode), scale!, command.anchor);
				if (!projection) { return architecture; }
				const boxes = new Map(projection.boxes.map(box => [box.id, box]));
				for (const item of items) {
					if (item.mind) { continue; }
					const box = boxes.get(item.id)!; const position = { x: box.x, y: box.y };
					itemPatch.set(item.id, { width: box.width, height: box.height, positions: { visual: position, technical: position }, ...scaledText(item, scale!) });
				}
				for (const icon of icons) { const box = boxes.get(icon.id)!; iconPatch.set(icon.id, { iconSize: box.width, position: { x: box.x, y: box.y } }); }
			}
			let changed = false;
			const nextItems = architecture.items.map(item => {
				const patch = itemPatch.get(item.id); if (!patch) { return item; }
				const next = { ...item, ...patch };
				if (next.width === item.width && next.height === item.height && next.positions[command.mode].x === item.positions[command.mode].x && next.positions[command.mode].y === item.positions[command.mode].y) { return item; }
				changed = true; return next;
			});
			const nextResources = architecture.resources.map(resource => {
				const patch = iconPatch.get(resource.id); if (!patch) { return resource; }
				const position = patch.position ?? resource.positions.visual;
				if (patch.iconSize === resourceIconSize(resource) && position.x === resource.positions.visual.x && position.y === resource.positions.visual.y) { return resource; }
				changed = true; return { ...resource, iconSize: patch.iconSize, positions: { visual: position, technical: position } };
			});
			if (command.match) { return changed ? fitResourceContainers({ ...architecture, items: nextItems, resources: nextResources }) : architecture; }
			const fixed = resizeAnchorPoint(resizeBounds(resizeSelectionBoxes(architecture, command.ids, command.mode))!, command.anchor ?? 'top-left');
			const scaled = scaleMindNodes(nextItems, new Set(items.filter(item => item.mind).map(item => item.id)), scale!, fixed, command.anchor ?? 'top-left');
			if (!changed && scaled === nextItems) { return architecture; }
			const connections = scaledConnections(architecture.connections, new Set([...items, ...icons].map(item => item.id)), scale!, fixed);
			return fitResourceContainers({ ...architecture, items: [...scaled], resources: nextResources, connections });
		}
		case 'duplicate': {
			const fragment = command.fragment; const idMap = command.idMap;
			const dx = command.offset; const dy = command.offsetY ?? command.offset;
			const source = canvasElements(fragment); const newIds = source.map(item => idMap[item.id]);
			if (newIds.some(id => !id || byId.has(id)) || new Set(newIds).size !== newIds.length || !Number.isFinite(dx) || !Number.isFinite(dy)) { return architecture; }
			const names = new Set(architecture.resources.map(resource => resource.name)); const terraformNames = new Set(architecture.resources.map(resource => resource.terraformName ?? resource.name));
			const offset = (positions: Record<DesignMode, Position>) => Object.fromEntries(Object.entries(positions).map(([mode, position]) => [mode, { x: position.x + dx, y: position.y + dy }])) as Record<DesignMode, Position>;
			const resources = structuredClone(fragment.resources).map(resource => {
				let index = 1; let name = command.keepNames ? resource.name : resource.name + '-copy'; while (names.has(name)) { name = resource.name + (command.keepNames ? '-' : '-copy-') + ++index; } names.add(name);
				// A copy is a new resource: its identifier is made from its new name, as for any other new resource.
				const base = command.keepNames ? (resource.terraformName ?? resource.name).replace(/[^A-Za-z0-9_-]/g, '_').replace(/^(?=[0-9-])/, '_') : identifierFromName(name);
				let terraformName = base; index = 1; while (terraformNames.has(terraformName)) { terraformName = base + '_' + ++index; } terraformNames.add(terraformName);
				const cloneBlocks = (blocks: ResourceBlock[]): ResourceBlock[] => blocks.map(block => ({ ...block, id: idMap[resource.id] + ':' + block.id, blocks: cloneBlocks(block.blocks) }));
				if (resource.terraformExtras) {
					// Extra Terraform is already deep-cloned with the resource. Retarget its
					// block links just as we retarget block-scoped form bindings below.
					const bodies = [resource.terraformExtras];
					for (const body of bodies) {
						for (const block of body.blocks) {
							if (block.resourceBlockId) { block.resourceBlockId = idMap[resource.id] + ':' + block.resourceBlockId; }
							bodies.push(block.body);
						}
					}
				}
				const fieldBindings = resource.fieldBindings && Object.fromEntries(Object.entries(resource.fieldBindings).map(([key, binding]) => { const target = bindingTarget(key); return [target?.kind === 'block' ? bindingKey({...target,blockId:idMap[resource.id] + ':' + target.blockId}) : key,binding]; }));
				const resourceRefs = resource.resourceRefs && Object.fromEntries(Object.entries(resource.resourceRefs).map(([key, binding]) => { const target = bindingTarget(key); return [target?.kind === 'block' ? bindingKey({...target,blockId:idMap[resource.id] + ':' + target.blockId}) : key,{ refs: binding.refs.map(entry => ({ resourceId: idMap[entry.resourceId] ?? entry.resourceId, attribute: entry.attribute })), ...(binding.items ? { items: binding.items.map(entry => entry.kind === 'ref' ? { ...entry, resourceId: idMap[entry.resourceId] ?? entry.resourceId } : { ...entry }) } : {}) }]; }));
				if (resource.meta?.dependsOn) {
					resource.meta.dependsOn = resource.meta.dependsOn.map(id => idMap[id] ?? id);
				}
				return { ...resource, id: idMap[resource.id], parentId:resource.parentId?(idMap[resource.parentId]??(architecture.resources.some(item=>item.id===resource.parentId)?resource.parentId:undefined)):undefined, visualParentId:resource.visualParentId?(idMap[resource.visualParentId]??(architecture.resources.some(item=>item.id===resource.visualParentId)?resource.visualParentId:undefined)):resource.visualParentId, name, terraformName, hasSource: undefined, fieldBindings, resourceRefs, blocks: cloneBlocks(resource.blocks), canvasLocked: false, positions: offset(resource.positions) };
			});
			// Copied pages and board cards link to the copies of what was copied with them.
			const copies = new Map([...fragment.items.map(item => [item.id, idMap[item.id]] as const), ...fragment.resources.map((resource, index) => [resourceIdentity(resource), resourceIdentity(resources[index])] as const)]);
			const docs = <T extends { doc?: ElementDoc }>(element: T): T => element.doc && !element.doc.file ? { ...element, doc: { ...element.doc, body: relinked(element.doc.body, copies) } } : element;
			const items = structuredClone(fragment.items).map(docs).map(item => ({ ...item, id: idMap[item.id], canvasLocked: false, positions: offset(item.positions), members: item.members.map(id => idMap[id]).filter(Boolean), ...(item.mind ? { mind: copiedMind(item.mind, idMap, !!command.keepNames) } : {}), ...(item.kanban ? { kanban: { ...item.kanban, cards: item.kanban.cards.map(card => card.about && copies.has(card.about) ? { ...card, about: copies.get(card.about)! } : card) } } : {}) }));
			const groups = (fragment.groups ?? []).map(group => ({ ...group, id: idMap[group.id], members: group.members.map(id => idMap[id]).filter(Boolean) })).filter(group => group.id && group.members.length > 1);
			const connections = fragment.connections.flatMap(link => {
				const source = remapEndpoint(link.source, idMap, dx, dy); const target = remapEndpoint(link.target, idMap, dx, dy);
				if (!source || !target) { return []; }
				const sourceId = endpointElementId(source); const targetId = endpointElementId(target);
				const waypoint = link.waypoint ? { x: link.waypoint.x + dx, y: link.waypoint.y + dy } : undefined;
				return [{ ...link, id: idMap[link.id] ?? (sourceId && targetId ? sourceId + '-' + targetId : link.id + '-copy'), source, target, ...(waypoint ? { waypoint } : {}), ...(link.points ? { points: link.points.map(point => ({ x: point.x + dx, y: point.y + dy })) } : {}) }];
			});
			if ((!source.length && !connections.length) || new Set(connections.map(link => link.id)).size !== connections.length || connections.some(link => architecture.connections.some(existing => existing.id === link.id))) { return architecture; }
			return { ...architecture, ...(command.variables?.length ? { variables: [...(architecture.variables ?? []), ...command.variables] } : {}), ...(fragment.terraform?.length ? { terraform: [...(architecture.terraform ?? []), ...fragment.terraform] } : {}), resources: [...architecture.resources, ...resources.map(docs)], items: [...architecture.items, ...items], groups: [...(architecture.groups ?? []), ...groups], connections: [...architecture.connections, ...connections], layerOrder: [...sceneOrder(architecture), ...sceneOrder(fragment).map(id => idMap[id])] };
		}
		case 'frameSelection': {
			if (!command.id || byId.has(command.id)) { return architecture; }
			const members = [...editable].filter(id => !architecture.items.some(item => item.id === id && item.kind === 'frame'));
			if (!members.length) { return architecture; }
			const boxOf = (id: string) => {
				const element = byId.get(id)!;
				const pos = element.positions[command.mode];
				if (command.sizes?.[id]) { return { x: pos.x, y: pos.y, width: command.sizes[id].width, height: command.sizes[id].height }; }
				if (Object.hasOwn(element, 'width')) { const item = element as BoardItem; return { x: pos.x, y: pos.y, width: item.width, height: item.height }; }
				const resource = architecture.resources.find(item => item.id === id)!;
				if (isResourceContainer(resource)) { const dim = resourceDimensions(architecture, resource, command.mode); return { x: pos.x, y: pos.y, width: dim.width, height: dim.height }; }
				const side = command.mode === 'visual' ? resourceIconSize(resource) : 220;
				return { x: pos.x, y: pos.y, width: side, height: command.mode === 'visual' ? side : 120 };
			};
			const boxes = members.map(boxOf);
			const minX = Math.min(...boxes.map(box => box.x)); const minY = Math.min(...boxes.map(box => box.y));
			const maxX = Math.max(...boxes.map(box => box.x + box.width)); const maxY = Math.max(...boxes.map(box => box.y + box.height));
			const pos = { x: Math.round(minX - 36), y: Math.round(minY - 40) };
			const width = Math.max(240, Math.round(maxX - minX + 72));
			const height = Math.max(160, Math.round(maxY - minY + 76));
			const frameIndex = architecture.items.filter(item => item.kind === 'frame').length + 1;
			const frame: BoardItem = { id: command.id, kind: 'frame', text: command.label?.trim() || 'Frame ' + frameIndex, width, height, positions: { visual: pos, technical: pos }, members };
			const memberSet = new Set(members);
			const items = [...architecture.items.map(item => item.kind === 'frame' ? { ...item, members: item.members.filter(id => !memberSet.has(id)) } : item), frame];
			return { ...architecture, items, layerOrder: [command.id, ...sceneOrder(architecture)] };
		}
		case 'fitFrame': {
			const frame = architecture.items.find(item => item.id === command.id && item.kind === 'frame');
			if (!frame || frame.canvasLocked) { return architecture; }
			const boxOf = (id: string) => {
				const element = byId.get(id)!;
				const pos = element.positions[command.mode];
				if (command.sizes?.[id]) { return { x: pos.x, y: pos.y, width: command.sizes[id].width, height: command.sizes[id].height }; }
				if (Object.hasOwn(element, 'width')) { const item = element as BoardItem; return { x: pos.x, y: pos.y, width: item.width, height: item.height }; }
				const resource = architecture.resources.find(item => item.id === id)!;
				if (isResourceContainer(resource)) { const dim = resourceDimensions(architecture, resource, command.mode); return { x: pos.x, y: pos.y, width: dim.width, height: dim.height }; }
				const side = command.mode === 'visual' ? resourceIconSize(resource) : 220;
				return { x: pos.x, y: pos.y, width: side, height: command.mode === 'visual' ? side : 120 };
			};
			let members = frame.members.filter(id => byId.has(id) && id !== frame.id);
			if (!members.length) {
				const fp = frame.positions[command.mode];
				members = elements.filter(element => {
					if (element.id === frame.id || element.canvasLocked) { return false; }
					if (architecture.items.some(item => item.id === element.id && item.kind === 'frame')) { return false; }
					const box = boxOf(element.id);
					const cx = box.x + box.width / 2; const cy = box.y + box.height / 2;
					return cx >= fp.x && cx <= fp.x + frame.width && cy >= fp.y && cy <= fp.y + frame.height;
				}).map(element => element.id);
			}
			if (!members.length) { return architecture; }
			const boxes = members.map(boxOf);
			const minX = Math.min(...boxes.map(box => box.x)); const minY = Math.min(...boxes.map(box => box.y));
			const maxX = Math.max(...boxes.map(box => box.x + box.width)); const maxY = Math.max(...boxes.map(box => box.y + box.height));
			const tight = { x: Math.round(minX - 36), y: Math.round(minY - 40), width: Math.max(200, Math.round(maxX - minX + 72)), height: Math.max(140, Math.round(maxY - minY + 76)) };
			const { x, y, width, height } = frame.lanes ? { ...frame.positions[command.mode], width: frame.width, height: frame.height } : frame.slide ? slideBox(tight) : tight; const pos = { x, y };
			const unchanged = frame.positions[command.mode].x === pos.x && frame.positions[command.mode].y === pos.y && frame.width === width && frame.height === height && frame.members.length === members.length && frame.members.every((id, index) => id === members[index]);
			if (unchanged) { return architecture; }
			const memberSet = new Set(members);
			const items = architecture.items.map(item => item.id === frame.id ? { ...item, width, height, positions: { visual: pos, technical: pos }, members } : item.kind === 'frame' ? { ...item, members: item.members.filter(id => !memberSet.has(id)) } : item);
			return { ...architecture, items };
		}
		case 'convertItem': {
			const convertible = new Set(['note', 'shape', 'text']);
			let changed = false;
			const items = architecture.items.map(item => {
				// Tables and boards are more than a shape: another shape would lose their columns, cards and relations.
				if (!editable.has(item.id) || !convertible.has(item.kind) || item.table || item.kanban) { return item; }
				const nextShape = command.targetKind === 'shape' ? (command.shape ?? item.shape ?? 'rectangle') : undefined;
				if (item.kind === command.targetKind && item.shape === nextShape) { return item; }
				changed = true;
				const next: BoardItem = { ...item, kind: command.targetKind }; delete next.card; delete next.block;
				if (nextShape) { next.shape = nextShape; } else { delete next.shape; }
				if (command.targetKind === 'note' && (!next.fill || next.fill === 'transparent')) { next.fill = '#fff0b5'; }
				if (command.targetKind === 'text' && next.fill === '#fff0b5') { next.fill = 'transparent'; }
				return next;
			});
			return changed ? { ...architecture, items } : architecture;
		}
		case 'spawnConnected': {
			if (!command.id || !command.connectionId || byId.has(command.id) || architecture.connections.some(link => link.id === command.connectionId)) { return architecture; }
			const source = architecture.items.find(item => item.id === command.sourceId && !item.canvasLocked && (item.kind === 'note' || item.kind === 'shape' || item.kind === 'text'));
			if (!source) { return architecture; }
			const pos = connectedCopyPosition(source, command.direction, command.mode, architecture.items);
			const ports: Record<ConnectedCopyDirection, [EndpointPort, EndpointPort]> = {
				right: ['output', 'input'],
				left: ['input', 'output'],
				down: ['bottom', 'top'],
				up: ['top', 'bottom'],
			};
			const [fromPort, toPort] = ports[command.direction];
			const spawned: BoardItem = { ...source, id: command.id, text: '', positions: { visual: pos, technical: pos }, members: [], canvasLocked: false };
			delete spawned.tags;
			const link = { id: command.connectionId, source: elementEndpoint(source.id, fromPort), target: elementEndpoint(command.id, toPort), routing: 'elbow' as const };
			return { ...architecture, items: [...architecture.items, spawned], connections: [...architecture.connections, link], layerOrder: [...sceneOrder(architecture), command.id] };
		}
		case 'slide': {
			let changed = false;
			const items = architecture.items.map(item => {
				if (item.kind !== 'frame' || !editable.has(item.id) || !!item.slide === command.on) { return item; }
				changed = true;
				if (!command.on) { const plain = { ...item }; delete plain.slide; return plain; }
				const { x, y, width, height } = slideBox({ ...item.positions.visual, width: item.width, height: item.height });
				return { ...item, slide: true as const, width, height, positions: { visual: { x, y }, technical: { x, y } } };
			});
			return changed ? { ...architecture, items } : architecture;
		}
		case 'containerStyle': {
			const chosen = command.ids && new Set(command.ids); let changed = false;
			const restyle = <T extends { id: string; containerStyle?: 'icon' }>(item: T, container: boolean): T => {
				if (!container || (chosen && !chosen.has(item.id)) || (item.containerStyle === 'icon') === command.icon) { return item; }
				changed = true; const next: T = { ...item, containerStyle: 'icon' }; if (!command.icon) { delete next.containerStyle; } return next;
			};
			const resources = architecture.resources.map(item => restyle(item, isResourceContainer(item))); const items = architecture.items.map(item => restyle(item, item.kind === 'frame'));
			// An opened box is drawn round everything that was moved while it was closed.
			return changed ? fitResourceContainers({ ...architecture, resources, items }) : architecture;
		}
		case 'cutInk': {
			const strokes = architecture.items.filter(item => item.kind === 'ink' && !item.canvasLocked && command.pieces[item.id]);
			const added = strokes.flatMap(item => command.pieces[item.id].filter(piece => piece.id !== item.id));
			if (!strokes.length || added.some(piece => byId.has(piece.id))) { return architecture; }
			const gone = strokes.filter(item => !command.pieces[item.id].length).map(item => item.id);
			const base = gone.length ? applyCanvasCommand(architecture, { kind: 'delete', ids: gone }) : architecture;
			// The first piece keeps the stroke's id, so links, groups and frames still find it; the others join it.
			const joined = (ids: string[]) => ids.flatMap(id => [id, ...(command.pieces[id] ?? []).filter(piece => piece.id !== id).map(piece => piece.id)]);
			return { ...base,
				items: base.items.flatMap(item => strokes.includes(item) ? command.pieces[item.id] : item.members.length ? [{ ...item, members: joined(item.members) }] : [item]),
				groups: base.groups?.map(group => ({ ...group, members: joined(group.members) })),
				layerOrder: base.layerOrder && joined(base.layerOrder) };
		}
		case 'lanes': {
			const frame = architecture.items.find(item => item.id === command.id && item.lanes && !item.canvasLocked); const edit = frame && editLanes(frame, command.edit);
			if (!frame || !edit) { return architecture; }
			const at = frame.positions.visual; const moves = new Map(onSlide(architecture, frame, 'visual').flatMap(id => {
				const element = byId.get(id)!; const size = 'width' in element ? { width: element.width, height: element.height } : isResourceContainer(element) ? resourceDimensions(architecture, element, 'visual') : { width: resourceIconSize(element), height: resourceIconSize(element) };
				const { x, y } = element.positions.visual; const by = edit.shift({ x: x + size.width / 2 - at.x, y: y + size.height / 2 - at.y });
				return (by.x || by.y) && !element.canvasLocked ? [[id, { x: x + by.x, y: y + by.y }] as const] : [];
			}));
			const next = { ...architecture, items: architecture.items.map(item => item === frame ? edit.item : item) };
			return moves.size ? applyCanvasCommand(next, { kind: 'move', mode: 'visual', positions: Object.fromEntries(moves), fit: false }) : next;
		}
		case 'kanban': case 'kanbanTake': case 'kanbanOut': {
			const board = architecture.items.find(item => item.id === command.id && item.kanban && !item.canvasLocked); if (!board?.kanban) { return architecture; }
			const notes = command.kind === 'kanbanTake' ? architecture.items.filter(item => item.kind === 'note' && !item.canvasLocked && command.notes.includes(item.id)) : [];
			const kanban = editKanban(board.kanban, command.kind === 'kanban' ? command.edit : command.kind === 'kanbanOut' ? { op: 'remove', id: command.card } : { op: 'addMany', cards: notes.map(note => cardFromNote(note, command.column, note.id)) }); if (!kanban) { return architecture; }
			const next = { ...architecture, items: architecture.items.map(item => item === board ? withKanban(board, kanban) : item) };
			return notes.length ? applyCanvasCommand(next, { kind: 'delete', ids: notes.map(note => note.id) }) : command.kind === 'kanbanOut' ? applyCanvasCommand(next, { kind: 'addItems', items: [command.item] }) : next;
		}
		case 'table': {
			const item = architecture.items.find(entry => entry.id === command.id && entry.table && !entry.canvasLocked); const table = item?.table && editTable(item.table, command.edit); if (!item?.table || !table) { return architecture; }
			// A table grows with its longest row, and keeps a width someone gave it.
			const width = item.width <= tableWidth(item.text, item.table) + 1 ? tableWidth(item.text, table) : Math.max(item.width, tableWidth(item.text, table));
			return { ...architecture, items: architecture.items.map(entry => entry === item ? { ...item, table, width } : entry) };
		}
		case 'relate': {
			if (!command.at) { return relate(command.instead ? { ...architecture, connections: architecture.connections.filter(line => line.id !== command.instead) } : architecture, command.id, command.from, command.to) ?? architecture; }
			if (byId.has(command.to.table)) { return architecture; } const taken = new Set(architecture.items.flatMap(item => item.table ? [item.text.toLowerCase()] : [])); let name = 'new_table'; for (let count = 2; taken.has(name); count++) { name = 'new_table_' + count; }
			const made = applyCanvasCommand(architecture, { kind: 'addItems', items: [tableItem(name, { columns: [{ id: command.to.table + '-id', name: 'id', type: 'integer', pk: true, auto: true }] }, command.to.table, command.at)] }); return relate(made, command.id, command.from, command.to) ?? architecture;
		}
		case 'relation': {
			const line = architecture.connections.find(entry => entry.id === command.id); const relation = line?.relation && parseRelation({ ...line.relation, ...command.patch }); if (!line?.relation || !relation || JSON.stringify(relation) === JSON.stringify(line.relation)) { return architecture; }
			const from = architecture.items.find(item => item.id === endpointElementId(line.source))?.table; const same = relation.many === line.relation.many && relation.from.join() === line.relation.from.join();
			return { ...architecture, connections: architecture.connections.map(entry => entry === line ? { ...line, relation, ...(same ? {} : relationHeads(from, relation)) } : entry) };
		}
		case 'schema': return mergeSchema(architecture, command.schema, command);
		case 'layOut': return layOut(architecture, command.ids);
		case 'makeRoom': return makeRoomForDrawnCopies(architecture);
		case 'tidyTables': {
			const positions = tidyTables(architecture, command.ids); if (!Object.keys(positions).length) { return architecture; } const moved = applyCanvasCommand(architecture, { kind: 'move', mode: 'visual', positions, fit: false });
			// Bends were made for the old places.
			return { ...moved, connections: moved.connections.map(line => { if (!line.relation || !line.waypoint && !line.points || !connectionElementIds(line).every(id => positions[id])) { return line; } const { waypoint: _waypoint, points: _points, ...plain } = line; return plain; }) };
		}
		case 'doc': {
			const write = <T extends { id: string; doc?: ElementDoc }>(element: T): T => {
				if (element.id !== command.id) { return element; }
				if (command.title !== undefined) { return 'text' in element ? { ...element, text: command.title } : element; }
				const next = { ...element }; if (command.doc) { next.doc = { ...command.doc, ...(element.doc?.file && !command.doc.file && !command.unlink ? { file: element.doc.file } : {}) }; } else { delete next.doc; } return next;
			};
			return byId.has(command.id) ? { ...architecture, resources: architecture.resources.map(write), items: architecture.items.map(write) } : architecture;
		}
		case 'insertOnLine': {
			const line = architecture.connections.find(item => item.id === command.connectionId); const ends = line && !line.origin && connectionEnds(architecture, line, 'visual');
			if (!line || !ends || byId.has(command.item.id) || architecture.connections.some(item => item.id === command.newConnectionId)) { return architecture; }
			const [, x, y] = connectionPath(line, ends.source.x, ends.source.y, ends.target.x, ends.target.y, ends.sides); const dx = ends.target.x - ends.source.x; const dy = ends.target.y - ends.source.y; const across = Math.abs(dx) >= Math.abs(dy);
			// Leave room for both lines when the ends are close together.
			const room = Math.max(48, Math.max(Math.abs(dx), Math.abs(dy)) - 64); const scale = Math.min(1, room / (across ? command.item.width : command.item.height));
			const width = Math.round(command.item.width * scale); const height = Math.round(command.item.height * scale); const position = { x: x - width / 2, y: y - height / 2 };
			const [into, out] = across ? dx >= 0 ? ['input', 'output'] as const : ['output', 'input'] as const : dy >= 0 ? ['top', 'bottom'] as const : ['bottom', 'top'] as const;
			const { waypoint: _waypoint, points: _points, ...plain } = line; const { label: _label, startArrow: _start, startHead: _head, ...rest } = plain;
			return {
				...architecture, items: [...architecture.items, { ...command.item, width, height, positions: { visual: position, technical: position } }],
				connections: architecture.connections.flatMap(item => item === line ? [{ ...plain, target: elementEndpoint(command.item.id, into) }, { ...rest, id: command.newConnectionId, source: elementEndpoint(command.item.id, out) }] : [item]),
			};
		}
		case 'mind': {
			const items = applyMindCommand(architecture.items, command.edit);
			return items === architecture.items ? architecture : { ...architecture, items: [...items] };
		}
		case 'addItems': {
			if (!command.items.length || command.items.some(item => !item.id || byId.has(item.id)) || new Set(command.items.map(item => item.id)).size !== command.items.length) { return architecture; }
			return { ...architecture, items: [...architecture.items, ...command.items], layerOrder: [...sceneOrder(architecture), ...command.items.map(item => item.id)] };
		}
	}
}

/** The text of a drawing that is resized with others grows with it. A note that sizes its own text and a frame's title do not need it. */
function scaledText(item: BoardItem, scale: number): Partial<BoardItem> {
	if (item.kind === 'ink' || item.fontSize === undefined && (item.kind === 'note' || item.kind === 'frame')) { return {}; }
	return { fontSize: Math.min(fontLimits.max, Math.max(fontLimits.min, Math.round(drawingTargetFontSize(item) * scale * 100) / 100)) };
}

/** Lines between resized elements: their labels grow, and their bends and loose ends keep their place among the elements. */
function scaledConnections(connections: Architecture['connections'], ids: ReadonlySet<string>, scale: number, fixed: Position): Architecture['connections'] {
	const about = (at: Position) => ({ x: Math.round(fixed.x + (at.x - fixed.x) * scale), y: Math.round(fixed.y + (at.y - fixed.y) * scale) });
	const end = (at: DesignEndpoint): DesignEndpoint => at.kind === 'point' ? { ...at, position: about(at.position) } : at;
	return connections.map(link => {
		const ends = connectionElementIds(link); if (!ends.length || !ends.every(id => ids.has(id))) { return link; }
		return {
			...link, source: end(link.source), target: end(link.target), ...(link.waypoint ? { waypoint: about(link.waypoint) } : {}), ...(link.points ? { points: link.points.map(about) } : {}),
			...(link.label ? { labelFontSize: Math.min(fontLimits.max, Math.max(fontLimits.min, Math.round((link.labelFontSize ?? 11) * scale * 100) / 100)) } : {}),
		};
	});
}

/** depends_on without the deleted resources; an emptied meta disappears. */
/** A copied node hangs from the copy of its parent, or beside the original; in a placed component it starts a map of its own. */
function copiedMind(mind: MindNode, idMap: Record<string, string>, placed: boolean): MindNode {
	const parent = mind.parent && (idMap[mind.parent] ?? (placed ? undefined : mind.parent)); const { parent: _parent, ...rest } = mind;
	return parent ? { ...rest, parent } : rest;
}

function withoutDependencies(meta: NonNullable<Resource['meta']>, deleted: ReadonlySet<string>): Resource['meta'] {
	const dependsOn = meta.dependsOn?.filter(id => !deleted.has(id));
	const next = { ...meta, ...(dependsOn?.length ? { dependsOn } : {}) };
	if (!dependsOn?.length) { delete next.dependsOn; }
	return Object.keys(next).length ? next : undefined;
}
