/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Saved views: the same design, showing only some of it. A view holds which elements it shows and nothing else, so
// there is one design with one position, one setting and one Terraform file per resource, however many views there are.
// Zero React/DOM imports; tested directly in Node.

import { canvasElements } from './canvasOperations.ts';
import { endpointElementId } from './connectionEndpoints.ts';
import { resourceCategories } from './fixture.ts';
import type { Architecture } from './model.ts';
import { visualAncestors, visualDescendants } from './resourceHierarchy.ts';

export interface SavedView { readonly id: string; readonly name: string; /** Element ids. */ readonly shown: readonly string[] }
export const savedViewLimit = 40;

const elementIds = (architecture: Architecture) => canvasElements(architecture).map(item => item.id);

/** Elements with everything inside them, so a view of a network shows what is in the network. */
export function withContents(architecture: Architecture, ids: Iterable<string>): string[] {
	const shown = new Set(ids);
	for (const resource of architecture.resources) { if (shown.has(resource.id)) { visualDescendants(architecture, resource.id).forEach(item => shown.add(item.id)); } }
	for (const frame of architecture.items) { if (frame.kind === 'frame' && shown.has(frame.id)) { frame.members.forEach(id => shown.add(id)); } }
	return elementIds(architecture).filter(id => shown.has(id));
}

/** The design as one view shows it. Containers of what it shows stay, so everything keeps its context. */
export function architectureInView(architecture: Architecture, view: SavedView | undefined): Architecture {
	if (!view) { return architecture; }
	const shown = new Set(view.shown); for (const resource of architecture.resources) { if (view.shown.includes(resource.id)) { visualAncestors(architecture, resource).forEach(item => shown.add(item.id)); } }
	// Folding a mind map needs all of it: a node whose parent is missing would become a map of its own.
	const byId = new Map(architecture.items.map(item => [item.id, item])); for (const item of architecture.items) { if (shown.has(item.id)) { for (let up = item.mind?.parent; up && !shown.has(up); up = byId.get(up)?.mind?.parent) { shown.add(up); } } }
	return {
		...architecture, resources: architecture.resources.filter(item => shown.has(item.id)), items: architecture.items.filter(item => shown.has(item.id)),
		connections: architecture.connections.filter(line => { const ends = [endpointElementId(line.source), endpointElementId(line.target)].filter(id => id !== undefined); return ends.length > 0 && ends.every(id => shown.has(id)); }),
		...(architecture.groups ? { groups: architecture.groups.map(group => ({ ...group, members: group.members.filter(id => shown.has(id)) })).filter(group => group.members.length > 1) } : {})
	};
}

/** Views offered for a new design: one per kind of service that has a few resources. */
export function suggestedViews(architecture: Architecture): { name: string; shown: string[] }[] {
	const kinds = new Map<string, string[]>();
	for (const resource of architecture.resources) { const kind = resourceCategories.find(group => group.kinds.includes(resource.kind))?.label || resource.catalogue?.category; if (kind) { kinds.set(kind, [...kinds.get(kind) ?? [], resource.id]); } }
	return kinds.size < 2 ? [] : [...kinds].map(([name, shown]) => ({ name, shown })).filter(view => view.shown.length > 1).sort((a, b) => b.shown.length - a.shown.length || a.name.localeCompare(b.name));
}

export function uniqueViewName(views: readonly SavedView[], wanted: string): string {
	const base = wanted.trim().slice(0, 60) || 'View'; let name = base; for (let count = 2; views.some(view => view.name.toLowerCase() === name.toLowerCase()); count++) { name = base + ' ' + count; } return name;
}

export function withView(views: readonly SavedView[], view: SavedView): SavedView[] { return views.some(item => item.id === view.id) ? views.map(item => item.id === view.id ? view : item) : [...views, view].slice(0, savedViewLimit); }

/** Saved views as read from disk: anything malformed is left out. `follow` maps a saved id to its current one. */
export function parseSavedViews(value: unknown, follow: (id: string) => string = id => id): SavedView[] | undefined {
	const views = (Array.isArray(value) ? value : []).flatMap((entry: unknown) => {
		const view = entry as Partial<SavedView> | null; if (typeof view?.id !== 'string' || !view.id || typeof view.name !== 'string' || !view.name.trim() || !Array.isArray(view.shown)) { return []; }
		return [{ id: view.id, name: view.name.slice(0, 60), shown: [...new Set(view.shown.filter((id): id is string => typeof id === 'string').map(follow))] }];
	}).slice(0, savedViewLimit);
	return views.length ? views : undefined;
}
