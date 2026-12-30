/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The open design as a mind map or a Kanban board, made without a model.

import type { DesignDrawing } from '../../src/canvas/drawingRequest.ts';
import { resourceDefinition } from './fixture.ts';
import { kanbanItem, kanbanLimits, newKanban } from './kanban.ts';
import { mindMapFrom } from './mermaid.ts';
import type { Architecture, Resource } from './model.ts';
import { visualAncestors } from './resourceHierarchy.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { resourceTitle } from './resourceNaming.ts';

/** shortcut: a mind map holds this many nodes; draw one container at a time when designs outgrow it. */
const mindLimit = 300;

/** Containers are branches with what is in them. Many loose resources side by side are sorted by category first. */
function outline(architecture: Architecture): { text: string; depth: number }[] {
	const inside = new Map<string | undefined, Resource[]>();
	for (const resource of architecture.resources) { const parent = visualAncestors(architecture, resource)[0]?.id; inside.set(parent, [...inside.get(parent) ?? [], resource]); }
	const lines = [{ text: architecture.name, depth: 0 }]; const node = (resource: Resource, depth: number) => { const title = resourceTitle(resource, architecture); const { label } = resourceDefinition(resource); lines.push({ text: title === label ? title : `${title} (${label})`, depth }); };
	const branch = (parent: string | undefined, depth: number) => {
		const children = inside.get(parent) ?? []; const loose = children.filter(child => !inside.has(child.id)); const sorted = new Map<string, Resource[]>();
		for (const child of children) { if (inside.has(child.id)) { node(child, depth); branch(child.id, depth + 1); } }
		for (const child of loose) { const category = child.catalogue?.category ?? 'Other'; sorted.set(category, [...sorted.get(category) ?? [], child]); }
		if (loose.length < 6 || sorted.size < 2) { loose.forEach(child => node(child, depth)); return; }
		for (const [category, those] of [...sorted].sort(([one], [other]) => Number(one === 'Other') - Number(other === 'Other'))) { lines.push({ text: category, depth }); those.forEach(child => node(child, depth + 1)); }
	};
	branch(undefined, 1); return lines;
}

/** `left` is how many resources did not fit. Undefined for a design without resources. */
export function designDrawing(kind: DesignDrawing, architecture: Architecture, makeId: () => string): (Pick<Architecture, 'items' | 'connections'> & { left: number }) | undefined {
	const { resources } = architecture; if (!resources.length) { return undefined; } const centre = { x: 0, y: 0 };
	if (kind === 'mind map') { const lines = outline(architecture); return { ...mindMapFrom(lines.slice(0, mindLimit), centre, makeId)!, left: Math.max(0, lines.length - mindLimit) }; }
	const board = newKanban(['To do', 'Doing', 'Done'], makeId); const depth = new Map(resources.map(resource => [resource.id, visualAncestors(architecture, resource).length]));
	// What others sit in is built first. The card names the kind of resource, and its link shows the name, also after a rename.
	const cards = [...resources].sort((a, b) => depth.get(a.id)! - depth.get(b.id)!).slice(0, kanbanLimits.cards).map(resource => ({ id: makeId(), column: board.columns[0].id, title: resourceDefinition(resource).label, about: resourceIdentity(resource) }));
	return { items: [kanbanItem(architecture.name, { ...board, cards }, makeId(), centre)], connections: [], left: resources.length - cards.length };
}
