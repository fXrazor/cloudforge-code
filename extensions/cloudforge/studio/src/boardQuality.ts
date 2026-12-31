/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// What makes a drawing hard to read, found by measuring it: things on top of each other, things that stick out of
// their box or cover its title, and drawn lines that run through something they have nothing to do with. It only
// reports. A person's own arrangement is never changed because of it; layouts CloudForge makes itself are held to it
// by tests (and by scripts/template-layout.ts for templates).

import { connectionEnds } from './designConnections.ts';
import { connectionPath, type ElementBox } from './connectionGeometry.ts';
import { endpointElementId } from './connectionEndpoints.ts';
import type { Architecture, BoardItem, Position, Resource } from './model.ts';
import { copiesReach } from './copies.ts';
import { resourceIconSize } from './resourceGeometry.ts';
import { drawnDimensions, isIconContainer, isResourceContainer, visualAncestors, visualParentId } from './resourceHierarchy.ts';

export interface BoardProblem {
	/** `overlap`: two things on top of each other; `outside`: sticks out of its box; `title`: covers its box's title; `crossed`: a drawn line runs through it. */
	readonly kind: 'overlap' | 'outside' | 'title' | 'crossed';
	/** The element that has the problem, and the element or line it has it with. */
	readonly id: string;
	readonly with: string;
}

/** Height of a container's title row. */
const TITLE = 44;
/** The name under an icon: two lines, as wide as this. */
const LABEL = { width: 112, height: 40 };
/** A long name may reach this far over the edge of its box before it counts. */
const SLACK = 10;

const meet = (a: ElementBox, b: ElementBox) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const holds = (outer: ElementBox, inner: ElementBox) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

/** Points along a path of M, L, Q and C commands. */
export function pathPoints(path: string, step = 12): Position[] {
	const out: Position[] = [];
	let at: Position = { x: 0, y: 0 };
	for (const [, command, rest] of path.matchAll(/([MLQC])([^MLQC]*)/g)) {
		const n = (rest.match(/-?\d+\.?\d*(?:e-?\d+)?/g) ?? []).map(Number);
		const points = [at, ...Array.from({ length: n.length / 2 }, (_, i) => ({ x: n[i * 2], y: n[i * 2 + 1] }))];
		const end = points.at(-1)!;
		if (command === 'M') { out.push(end); at = end; continue; }
		const count = Math.max(1, Math.ceil(points.slice(1).reduce((sum, point, i) => sum + Math.hypot(point.x - points[i].x, point.y - points[i].y), 0) / step));
		for (let i = 1; i <= count; i++) {
			// De Casteljau: one rule for straight lines and both kinds of curve.
			let level = points;
			while (level.length > 1) { level = level.slice(1).map((point, k) => ({ x: level[k].x + (point.x - level[k].x) * i / count, y: level[k].y + (point.y - level[k].y) * i / count })); }
			out.push(level[0]);
		}
		at = end;
	}
	return out;
}

const isDrawing = (item: BoardItem) => item.kind !== 'frame';

export function boardProblems(architecture: Architecture): BoardProblem[] {
	const problems: BoardProblem[] = [];
	const box = (resource: Resource): ElementBox => {
		const { x, y } = resource.positions.visual;
		if (isResourceContainer(resource) && !isIconContainer(resource, 'visual')) { return { x, y, ...drawnDimensions(architecture, resource, 'visual') }; }
		const icon = resourceIconSize(resource);
		const width = Math.max(icon, LABEL.width); const reach = copiesReach(resource, architecture, icon);
		return { x: x - (width - icon) / 2, y, width: width + reach.x, height: icon + LABEL.height + reach.y };
	};
	const closed = (resource: Resource) => visualAncestors(architecture, resource).some(parent => isIconContainer(parent, 'visual'));
	const shown = architecture.resources.filter(resource => !closed(resource));
	const boxes = new Map(shown.map(resource => [resource.id, box(resource)]));
	const isBox = (resource: Resource) => isResourceContainer(resource) && !isIconContainer(resource, 'visual');

	const ancestors = new Map(shown.map(resource => [resource.id, new Set(visualAncestors(architecture, resource).map(parent => parent.id))]));
	for (const resource of shown) {
		const parent = visualParentId(resource) ?? '';
		const outer = boxes.get(parent);
		const own = boxes.get(resource.id)!;
		if (!outer) { continue; }
		if (!holds({ x: outer.x - SLACK, y: outer.y, width: outer.width + SLACK * 2, height: outer.height }, own)) { problems.push({ kind: 'outside', id: resource.id, with: parent }); }
		else if (own.y < outer.y + TITLE) { problems.push({ kind: 'title', id: resource.id, with: parent }); }
	}
	// Sweep-line overlap detection across all non-ancestor resource pairs (catches overlapping sibling containers,
	// VMs, and loose resources colliding with sibling subnets/containers without O(N^2) blowup at 2,000 blocks).
	// Skip secondary noise when a container-to-container overlap between unshared ancestors already explains it.
	const isBoxId = new Set(shown.filter(isBox).map(resource => resource.id));
	const coveredByAncestor = (aId: string, aArea: ElementBox, bId: string, bArea: ElementBox): boolean => {
		const aAnc = ancestors.get(aId)!;
		const bAnc = ancestors.get(bId)!;
		const aIsBox = isBoxId.has(aId);
		const bIsBox = isBoxId.has(bId);
		for (const p of aAnc) {
			if (bAnc.has(p)) { continue; }
			const pb = boxes.get(p);
			if (!pb) { continue; }
			if (bIsBox && meet(pb, bArea)) { return true; }
			for (const q of bAnc) {
				if (aAnc.has(q)) { continue; }
				const qb = boxes.get(q);
				if (qb && meet(pb, qb)) { return true; }
			}
		}
		if (aIsBox) {
			for (const q of bAnc) {
				if (aAnc.has(q)) { continue; }
				const qb = boxes.get(q);
				if (qb && meet(aArea, qb)) { return true; }
			}
		}
		return false;
	};
	const byX = shown.map(resource => ({ id: resource.id, area: boxes.get(resource.id)! })).sort((a, b) => a.area.x - b.area.x);
	for (let i = 0; i < byX.length; i++) {
		const a = byX[i];
		const aRight = a.area.x + a.area.width;
		const aAnc = ancestors.get(a.id)!;
		for (let j = i + 1; j < byX.length; j++) {
			const b = byX[j];
			if (b.area.x >= aRight) { break; }
			if (aAnc.has(b.id) || ancestors.get(b.id)!.has(a.id)) { continue; }
			if (meet(a.area, b.area) && !coveredByAncestor(a.id, a.area, b.id, b.area)) {
				problems.push({ kind: 'overlap', id: a.id, with: b.id });
			}
		}
	}

	// Drawings: a note may lie in a network, but not on an icon or on another note. A frame goes around its members.
	const items = architecture.items.map(item => ({ item, area: { ...item.positions.visual, width: item.width, height: item.height } }));
	items.forEach(({ item, area }, i) => {
		if (!isDrawing(item)) {
			if (item.containerStyle === 'icon') { return; }
			for (const member of item.members) {
				const inner = boxes.get(member) ?? items.find(other => other.item.id === member)?.area;
				if (inner && !holds(area, inner)) { problems.push({ kind: 'outside', id: member, with: item.id }); }
			}
			for (const other of items.slice(i + 1)) {
				if (!isDrawing(other.item) && other.item.containerStyle !== 'icon' && meet(area, other.area) && !holds(area, other.area) && !holds(other.area, area)) {
					problems.push({ kind: 'overlap', id: item.id, with: other.item.id });
				}
			}
			return;
		}
		for (const resource of shown) {
			const own = boxes.get(resource.id)!;
			// On a box, only lying across its border or on its title is in the way.
			if (meet(area, own) && !(isBox(resource) && holds({ ...own, y: own.y + TITLE, height: own.height - TITLE }, area))) { problems.push({ kind: 'overlap', id: item.id, with: resource.id }); }
		}
		for (const other of items.slice(i + 1)) { if (isDrawing(other.item) && meet(area, other.area)) { problems.push({ kind: 'overlap', id: item.id, with: other.item.id }); } }
	});

	// Lines a person or a template drew. The lines that come from the code are light, and hidden for boxes until one is selected.
	for (const line of architecture.connections) {
		if (line.origin?.kind === 'service') { continue; }
		const ends = connectionEnds(architecture, line, 'visual');
		if (!ends) { continue; }
		const mine = new Set([endpointElementId(line.source), endpointElementId(line.target)]);
		const around = new Set(architecture.resources.filter(resource => mine.has(resource.id)).flatMap(resource => visualAncestors(architecture, resource).map(parent => parent.id)));
		const points = pathPoints(connectionPath(line, ends.source.x, ends.source.y, ends.target.x, ends.target.y, ends.sides)[0]);
		const through = (area: ElementBox) => points.some(point => point.x > area.x && point.x < area.x + area.width && point.y > area.y && point.y < area.y + area.height);
		for (const resource of shown) {
			if (mine.has(resource.id)) { continue; }
			const own = boxes.get(resource.id)!;
			// A line has to leave the boxes around its ends, but not through their titles.
			if (through(around.has(resource.id) ? { ...own, height: TITLE } : own)) { problems.push({ kind: 'crossed', id: resource.id, with: line.id }); }
		}
		for (const { item, area } of items) { if (isDrawing(item) && !mine.has(item.id) && through(area)) { problems.push({ kind: 'crossed', id: item.id, with: line.id }); } }
	}
	return problems;
}
