/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Laying part of a design out again, only when a person or an agent asks for it. Nothing does this by itself: a saved
// canvas is never rearranged.

import { arrangeArchitecture, arrangeTogether, layoutPairs } from './autoLayout.ts';
import { connectionElementIds } from './connectionEndpoints.ts';
import type { ElementBox } from './connectionGeometry.ts';
import type { Architecture, Position, Resource } from './model.ts';
import { drawnDimensions, fitResourceContainers, isIconContainer, isResourceContainer, visualAncestors, visualDescendants } from './resourceHierarchy.ts';
import { resourceCanvasBounds } from './resourceBounds.ts';

const isBox = (resource: Resource) => isResourceContainer(resource) && !isIconContainer(resource);

/** What can be laid out of a selection: groups that stand in the same place, or one box with things in it. */
function parts(architecture: Architecture, ids: readonly string[]): { readonly groups: Resource[][]; readonly boxes: Resource[] } {
	const chosen = new Set(ids); const places = new Map<string, Resource[]>();
	const pinned = (resource: Resource) => !!resource.canvasLocked || isResourceContainer(resource) && visualDescendants(architecture, resource.id).some(inside => inside.canvasLocked);
	for (const resource of architecture.resources) {
		if (!chosen.has(resource.id) || pinned(resource)) { continue; }
		const parents = visualAncestors(architecture, resource); if (parents.some(parent => chosen.has(parent.id))) { continue; }
		const place = parents[0]?.id ?? ''; places.set(place, [...places.get(place) ?? [], resource]);
	}
	const all = [...places.values()];
	return { groups: all.filter(group => group.length > 1), boxes: all.filter(group => group.length === 1).map(([only]) => only).filter(only => isBox(only) && visualDescendants(architecture, only.id).length > 0) };
}

export function canLayOut(architecture: Architecture, ids: readonly string[]): boolean {
	const { groups, boxes } = parts(architecture, ids); return groups.length + boxes.length > 0;
}

function area(architecture: Architecture, resource: Resource): ElementBox {
	if (isBox(resource)) { return { ...resource.positions.visual, ...drawnDimensions(architecture, resource, 'visual') }; }
	const { left, top, right, bottom } = resourceCanvasBounds(resource, architecture); return { x: left, y: top, width: right - left, height: bottom - top };
}

const at = (place: Position) => ({ visual: { ...place }, technical: { ...place } });
const moved = <T extends { positions: Resource['positions'] }>(element: T, x: number, y: number): T => ({ ...element, positions: at({ x: element.positions.visual.x + x, y: element.positions.visual.y + y }) });
const lies = (inner: ElementBox, outer: ElementBox) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
const meet = (a: ElementBox, b: ElementBox) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * A box that grew pushes what stands right of it to the right and what stands below it down, by as much as it grew.
 * So everything keeps its order, and nothing ends up under the box. The boxes around it follow in the same way.
 */
function makeRoom(before: Architecture, after: Architecture, id: string): Architecture {
	let next = after;
	for (let on: string | undefined = id; on;) {
		next = fitResourceContainers(next); const grown = next.resources.find(resource => resource.id === on)!; const parent: Resource | undefined = visualAncestors(next, grown)[0];
		const old = area(before, before.resources.find(resource => resource.id === on)!); const now = area(next, grown); const right = old.x + old.width; const bottom = old.y + old.height;
		const across = Math.max(0, now.x + now.width - right); const down = Math.max(0, now.y + now.height - bottom);
		const beside = next.resources.filter(resource => resource.id !== on && visualAncestors(next, resource)[0]?.id === parent?.id);
		const hit = beside.some(resource => { const own = area(next, resource); return meet(own, now) && !meet(own, old); });
		if (hit) {
			const shift = new Map<string, Position>(); const by = (own: ElementBox) => ({ x: own.x >= right ? across : 0, y: own.y >= bottom ? down : 0 });
			for (const resource of beside) {
				const inside = visualDescendants(next, resource.id); if (resource.canvasLocked || inside.some(item => item.canvasLocked)) { continue; }
				const step = by(area(next, resource)); for (const item of [resource, ...inside]) { shift.set(item.id, step); }
			}
			const around = parent && area(next, parent);
			next = {
				...next, resources: next.resources.map(resource => { const step = shift.get(resource.id); return step && (step.x || step.y) ? moved(resource, step.x, step.y) : resource; }),
				items: next.items.map(item => {
					const own = { ...item.positions.visual, width: item.width, height: item.height }; if (item.canvasLocked || around && !lies(own, around)) { return item; }
					const step = by(own); return step.x || step.y ? moved(item, step.x, step.y) : item;
				})
			};
		}
		on = parent?.id;
	}
	return fitResourceContainers(next);
}

/** The bends of a line were made for the old places of its ends. */
export function straighten(before: Architecture, after: Architecture, ids: ReadonlySet<string>): Architecture {
	const was = new Map(before.resources.map(resource => [resource.id, resource.positions.visual])); const is = new Map(after.resources.map(resource => [resource.id, resource.positions.visual]));
	const step = (id: string) => { const from = was.get(id)!; const to = is.get(id)!; return `${to.x - from.x},${to.y - from.y}`; };
	return {
		...after, connections: after.connections.map(line => {
			const ends = connectionElementIds(line); if (!line.waypoint && !line.points || !ends.length || !ends.every(id => ids.has(id)) || new Set(ends.map(step)).size === 1) { return line; }
			const { waypoint: _waypoint, points: _points, ...plain } = line; return plain;
		})
	};
}

const samePlaces = (a: Architecture, b: Architecture) => a.resources.every((resource, index) => { const other = b.resources[index]; const from = resource.positions.visual; const to = other.positions.visual; return from.x === to.x && from.y === to.y && resource.visualParentId === other.visualParentId && resource.containerSize?.width === other.containerSize?.width && resource.containerSize?.height === other.containerSize?.height; });

/** One box: everything in it by what uses what, and the box around it. Notes and shapes keep their place, so the box keeps its size when there are any. */
function inside(architecture: Architecture, box: Resource): Architecture {
	const within = visualDescendants(architecture, box.id); const ids = new Set([box.id, ...within.map(resource => resource.id)]); const own = area(architecture, box);
	const part = arrangeArchitecture({ ...architecture, resources: architecture.resources.filter(resource => ids.has(resource.id)) }, { origin: box.positions.visual, refineContainers: 'attachments', pairs: layoutPairs(architecture).filter(pair => pair.every(id => ids.has(id))) });
	const drawn = architecture.items.some(item => lies({ ...item.positions.visual, width: item.width, height: item.height }, own)); const placed = new Map(part.resources.map(resource => [resource.id, resource]));
	const next = {
		...architecture, resources: architecture.resources.map(resource => {
			const to = placed.get(resource.id); if (!to) { return resource; }
			return drawn && to.id === box.id && to.containerSize ? { ...to, containerSize: { width: Math.max(own.width, to.containerSize.width), height: Math.max(own.height, to.containerSize.height) } } : to;
		})
	};
	return straighten(architecture, makeRoom(architecture, next, box.id), ids);
}

function together(architecture: Architecture, group: readonly Resource[]): Architecture {
	const places = arrangeTogether(architecture, group.map(resource => resource.id)); const steps = new Map<string, Position>();
	for (const resource of group) {
		const to = places.get(resource.id)!; const from = resource.positions.visual;
		for (const item of [resource, ...visualDescendants(architecture, resource.id)]) { steps.set(item.id, { x: to.x - from.x, y: to.y - from.y }); }
	}
	const next = fitResourceContainers({ ...architecture, resources: architecture.resources.map(resource => { const step = steps.get(resource.id); return step && (step.x || step.y) ? moved(resource, step.x, step.y) : resource; }) });
	const parent = visualAncestors(architecture, group[0])[0]; return straighten(architecture, parent ? makeRoom(architecture, next, parent.id) : next, new Set(steps.keys()));
}

/** The same architecture when there is nothing to lay out, or when it already stands like that. */
export function layOut(architecture: Architecture, ids: readonly string[]): Architecture {
	const { groups, boxes } = parts(architecture, ids); let next = architecture;
	for (const group of groups) { const now = new Set(group.map(resource => resource.id)); next = together(next, next.resources.filter(resource => now.has(resource.id))); }
	for (const box of boxes) { next = inside(next, next.resources.find(resource => resource.id === box.id)!); }
	return next === architecture || samePlaces(architecture, next) ? architecture : next;
}
