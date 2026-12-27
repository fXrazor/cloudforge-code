/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Every copy of a block is drawn, but a template's layout and an older canvas have room for one icon per block. This
// moves what the copies would lie on: whole rows down and whole columns to the right, so everything keeps its order and
// what stood in line still does. Where nothing lies on anything, nothing moves, so doing it twice changes nothing.

import type { ElementBox } from './connectionGeometry.ts';
import { copiesOf, copiesReach } from './copies.ts';
import { straighten } from './layOut.ts';
import type { Architecture, BoardItem, Position, Resource } from './model.ts';
import { resourceIconSize } from './resourceGeometry.ts';
import { drawnDimensions, fitResourceContainers, isIconContainer, isResourceContainer, visualAncestors, visualDescendants } from './resourceHierarchy.ts';

const GAP = 40;
/** Two things whose tops differ by less than this stand in one row. */
const ROW = 24;
/** What the outline around copies takes: its half width beside the icon's centre, and above and below the icons. */
const OUTLINE = { width: 140, above: 23, below: 44 } as const;
const NAME = { width: 112, height: 40 } as const;

const repeats = (resource: Resource, architecture: Architecture) => !isResourceContainer(resource) && (copiesOf(resource, architecture)?.keys.length ?? 1) > 1;

function covers(architecture: Architecture, resource: Resource): ElementBox {
	const { x, y } = resource.positions.visual;
	if (isResourceContainer(resource)) { return { x, y, ...drawnDimensions(architecture, resource, 'visual') }; }
	const icon = resourceIconSize(resource); const many = repeats(resource, architecture); const reach = copiesReach(resource, architecture, icon);
	const width = Math.max(icon, many ? OUTLINE.width : NAME.width); const above = many ? OUTLINE.above : 0;
	return { x: x - (width - icon) / 2, y: y - above, width: width + reach.x, height: above + icon + (many ? OUTLINE.below : NAME.height) + reach.y };
}

type Steps = readonly { readonly from: number; readonly by: number }[];
const stepAt = (steps: Steps, place: number) => { let by = 0; for (const step of steps) { if (step.from <= place) { by = step.by; } } return by; };

/** How far everything from a certain row (or column) on moves, so that no thing in it lies on one before it. */
function steps(boxes: readonly { readonly id: string; readonly at: Position; readonly box: ElementBox }[], down: boolean, matters: ReadonlySet<string>): Steps {
	const start = (entry: typeof boxes[number]) => down ? entry.at.y : entry.at.x; const from = (box: ElementBox) => down ? box.y : box.x; const size = (box: ElementBox) => down ? box.height : box.width;
	const beside = (a: ElementBox, b: ElementBox) => down ? a.x < b.x + b.width && b.x < a.x + a.width : a.y < b.y + b.height && b.y < a.y + a.height;
	const sorted = [...boxes].sort((a, b) => start(a) - start(b)); const out: { from: number; by: number }[] = []; const before: { id: string; start: number; box: ElementBox; by: number }[] = [];
	let by = 0;
	for (let index = 0; index < sorted.length;) {
		const line = start(sorted[index]); let end = index; while (end < sorted.length && start(sorted[end]) - line < ROW) { end++; }
		const row = sorted.slice(index, end); let more = 0;
		for (const entry of row) {
			for (const other of before) {
				if (!matters.has(other.id) && !matters.has(entry.id) || !beside(entry.box, other.box)) { continue; }
				const missing = from(other.box) + size(other.box) + other.by - (from(entry.box) + by); if (missing > 0) { more = Math.max(more, missing + GAP); }
			}
		}
		if (more) { by += more; out.push({ from: line, by }); }
		for (const entry of row) { before.push({ id: entry.id, start: start(entry), box: entry.box, by }); }
		index = end;
	}
	return out;
}

const shifted = <T extends { positions: Resource['positions'] }>(element: T, x: number, y: number): T => {
	const { visual } = element.positions; const place = { x: visual.x + x, y: visual.y + y }; return { ...element, positions: { visual: place, technical: { ...place } } };
};

/** The innermost box a drawing lies in. A drawing that crosses a border belongs outside. */
function boxOf(architecture: Architecture, item: BoardItem): string | undefined {
	const { x, y } = item.positions.visual; let found: string | undefined; let depth = -1;
	for (const resource of architecture.resources) {
		if (!isResourceContainer(resource) || isIconContainer(resource)) { continue; }
		const own = { ...resource.positions.visual, ...drawnDimensions(architecture, resource, 'visual') }; const deep = visualAncestors(architecture, resource).length;
		if (deep > depth && x >= own.x && y >= own.y && x + item.width <= own.x + own.width && y + item.height <= own.y + own.height) { found = resource.id; depth = deep; }
	}
	return found;
}

/**
 * The same architecture when every copy has its room. Locked elements stay, and so does everything outside `movable`
 * when that is given: a template that is added to a design moves only its own blocks.
 */
export function makeRoomForDrawnCopies(architecture: Architecture, movable?: ReadonlySet<string>): Architecture {
	const many = architecture.resources.filter(resource => repeats(resource, architecture)); if (!many.length) { return architecture; }
	// Only copies, and the boxes that grew because of them, push something aside. Any other overlap is not ours to change.
	const matters = new Set(many.flatMap(resource => [resource.id, ...visualAncestors(architecture, resource).map(parent => parent.id)]));
	const homes = new Map(architecture.items.map(item => [item.id, boxOf(architecture, item)]));
	const levels = new Map<string | undefined, string[]>();
	for (const resource of architecture.resources) {
		const parents = visualAncestors(architecture, resource); if (parents.some(parent => isIconContainer(parent))) { continue; }
		const parent = parents[0]?.id; levels.set(parent, [...levels.get(parent) ?? [], resource.id]);
	}
	const depth = (id: string | undefined) => { const box = id && architecture.resources.find(resource => resource.id === id); return box ? visualAncestors(architecture, box).length + 1 : 0; };
	const ordered = [...levels].map(([parent, ids]) => ({ parent, ids, deep: depth(parent) })).filter(level => level.ids.some(id => matters.has(id))).sort((a, b) => b.deep - a.deep);
	let next = fitResourceContainers(architecture); const moved = new Set<string>();
	for (const { parent, ids } of ordered) {
		for (const down of [true, false]) {
			const byId = new Map(next.resources.map(resource => [resource.id, resource]));
			const boxes = ids.map(id => byId.get(id)!).map(resource => ({ id: resource.id, at: resource.positions.visual, box: covers(next, resource) }));
			const move = steps(boxes, down, matters); if (!move.length) { continue; }
			const by = new Map<string, number>();
			for (const { id, at } of boxes) {
				const resource = byId.get(id)!; const all = [resource, ...visualDescendants(next, id)]; if (all.some(item => item.canvasLocked || movable && !movable.has(item.id))) { continue; }
				const step = stepAt(move, down ? at.y : at.x); if (step) { for (const item of all) { by.set(item.id, step); moved.add(item.id); } }
			}
			// A drawing goes with the box it lies in, or with the row it stands in. A frame gets larger when a row in it moves.
			const items = movable ? next.items : next.items.map(item => {
				if (item.canvasLocked) { return item; }
				const home = homes.get(item.id); const { visual } = item.positions; const start = down ? visual.y : visual.x;
				if (home !== parent) { const step = home ? by.get(home) ?? 0 : 0; return step ? shifted(item, down ? 0 : step, down ? step : 0) : item; }
				const step = stepAt(move, start); const grow = item.kind === 'frame' ? stepAt(move, start + (down ? item.height : item.width)) - step : 0; if (!step && !grow) { return item; }
				const place = step ? shifted(item, down ? 0 : step, down ? step : 0) : item; return grow ? { ...place, ...(down ? { height: item.height + grow } : { width: item.width + grow }) } : place;
			});
			next = fitResourceContainers({ ...next, items, resources: next.resources.map(resource => { const step = by.get(resource.id); return step ? shifted(resource, down ? 0 : step, down ? step : 0) : resource; }) });
		}
	}
	return moved.size ? straighten(architecture, next, new Set(next.resources.map(resource => resource.id))) : architecture;
}

const known = new WeakMap<Architecture, boolean>();
/** Whether the command has something to do for one of these: a block that repeats, or a box with one in it. */
export function copiesNeedRoom(architecture: Architecture, ids: readonly string[]): boolean {
	const chosen = new Set(ids);
	if (!architecture.resources.some(resource => repeats(resource, architecture) && (chosen.has(resource.id) || visualAncestors(architecture, resource).some(parent => chosen.has(parent.id))))) { return false; }
	let needed = known.get(architecture); if (needed === undefined) { needed = makeRoomForDrawnCopies(architecture) !== architecture; known.set(architecture, needed); }
	return needed;
}
