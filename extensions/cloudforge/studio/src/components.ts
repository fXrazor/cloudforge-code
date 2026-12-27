/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Reusable components: a selection (a VM with its network card, disks and settings, or a set of
// drawings) kept under a name, to be placed again on this or any other architecture.
// Zero React/DOM imports; tested directly in Node.

import { canvasElements, selectionFragment } from './canvasOperations.ts';
import { parseBundledArchitecture } from './projectBundle.ts';
import { copiesReach } from './copies.ts';
import { resourceIconSize } from './resourceGeometry.ts';
import { isResourceContainer, resourceDimensions } from './resourceHierarchy.ts';
import type { Architecture, DesignMode, Position, Resource, ResourceBlock } from './model.ts';
import { exportableArchitecture, type VariableDefinition } from './variables.ts';
import { resourceTitle } from './resourceNaming.ts';

export interface Component {
	readonly id: string;
	readonly name: string;
	readonly createdAt: number;
	/** The selection; its `name` is the architecture it came from. */
	readonly architecture: Architecture;
}

export const MAX_COMPONENT_NAME = 80;
const OMITTED = '<sensitive value omitted>';

/** Names a component after the resource or drawing that leads it. */
export function componentName(part: Architecture): string {
	const inner = part.resources.filter(resource => !isResourceContainer(resource));
	const lead = inner[0] ?? part.resources[0];
	const text = lead ? resourceTitle(lead, part) : part.items.find(item => item.text.trim())?.text.trim().split('\n')[0] ?? 'Drawing';
	const more = part.resources.length + part.items.length - 1;
	return (text + (more > 0 ? ` + ${more} more` : '')).slice(0, MAX_COMPONENT_NAME);
}

/**
 * The selection as a component. Everything set on it comes along, with the variables it uses.
 * Left out: secret values, links to resources outside the selection, and where its files are.
 */
export function makeComponent(architecture: Architecture, ids: string[], mode: DesignMode = 'visual'): Architecture | undefined {
	const picked = selectionFragment(architecture, ids, [], mode);
	if (!canvasElements(picked).length) { return undefined; }
	const inside = new Set(picked.resources.map(resource => resource.id));
	const text = JSON.stringify([picked.resources]);
	const variables = (architecture.variables ?? []).filter(variable => text.includes(JSON.stringify(variable.id)) || new RegExp(`\\bvar\\.${variable.name.replace(/[^\w-]/g, '')}(?![\\w-])`).test(text));
	const part = exportableArchitecture({ ...picked, ...(variables.length ? { variables: structuredClone(variables) } : {}) });
	const filled = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).filter(([, value]) => value !== OMITTED));
	const blocks = (list: ResourceBlock[]): ResourceBlock[] => list.map(block => ({ ...block, values: filled(block.values), blocks: blocks(block.blocks) }));
	return {
		...part,
		resources: part.resources.map(resource => {
			const next = { ...resource, settings: filled(resource.settings), blocks: blocks(resource.blocks) };
			delete next.hasSource; delete next.sourceFile; delete next.sourceLine; delete next.canvasLocked;
			if (next.parentId && !inside.has(next.parentId)) { delete next.parentId; }
			if (next.visualParentId && !inside.has(next.visualParentId)) { delete next.visualParentId; }
			if (next.resourceRefs) {
				next.resourceRefs = Object.fromEntries(Object.entries(next.resourceRefs).flatMap(([key, binding]) => {
					const refs = binding.refs.filter(entry => inside.has(entry.resourceId));
					const items = binding.items?.filter(entry => entry.kind !== 'ref' || inside.has(entry.resourceId));
					return refs.length || items?.length ? [[key, { refs, ...(items ? { items } : {}) }]] : [];
				}));
			}
			if (next.meta?.dependsOn) { next.meta = { ...next.meta, dependsOn: next.meta.dependsOn.filter(id => inside.has(id)) }; }
			return next;
		}),
	};
}

/** A stored component, or undefined when it cannot be read. */
export function parseComponent(value: unknown): Component | undefined {
	if (!value || typeof value !== 'object') { return undefined; }
	const { id, name, createdAt, architecture } = value as Record<string, unknown>;
	if (typeof id !== 'string' || !id || typeof name !== 'string' || !name.trim()) { return undefined; }
	try {
		const part = parseBundledArchitecture(architecture).architecture;
		return canvasElements(part).length ? { id, name: name.trim().slice(0, MAX_COMPONENT_NAME), createdAt: typeof createdAt === 'number' ? createdAt : 0, architecture: part } : undefined;
	} catch { return undefined; }
}

/** Where everything in a component sits, in its own coordinates. A block that repeats is as big as all its copies. */
export function componentBoxes(part: Architecture): { id: string; x: number; y: number; width: number; height: number }[] {
	return [
		...part.resources.map(resource => ({ id: resource.id, ...resource.positions.visual, ...(isResourceContainer(resource) ? resourceDimensions(part, resource, 'visual') : iconArea(part, resource)) })),
		...part.items.map(item => ({ id: item.id, ...item.positions.visual, width: item.width, height: item.height })),
	];
}

function iconArea(part: Architecture, resource: Resource): { width: number; height: number } {
	const icon = resourceIconSize(resource); const reach = copiesReach(resource, part, icon);
	return { width: icon + reach.x, height: icon + reach.y };
}

export function componentBounds(part: Architecture): { x: number; y: number; width: number; height: number } {
	const boxes = componentBoxes(part);
	const x = Math.min(...boxes.map(box => box.x)); const y = Math.min(...boxes.map(box => box.y));
	return { x, y, width: Math.max(...boxes.map(box => box.x + box.width)) - x, height: Math.max(...boxes.map(box => box.y + box.height)) - y };
}

/** The variables a component needs on a design: one of the same name there is used, the rest are added. */
export function placeVariables(part: Architecture, onto: Architecture, makeId: () => string): { part: Architecture; variables: VariableDefinition[] } {
	const existing = onto.variables ?? []; const taken = new Set(existing.map(variable => variable.id));
	const ids = new Map<string, string>(); const variables: VariableDefinition[] = [];
	for (const variable of part.variables ?? []) {
		const same = existing.find(entry => entry.name === variable.name);
		const id = same?.id ?? (taken.has(variable.id) ? makeId() : variable.id);
		if (id !== variable.id) { ids.set(variable.id, id); }
		if (!same) { variables.push({ ...variable, id }); }
	}
	if (!ids.size) { return { part, variables }; }
	const follow = (value: unknown): unknown => Array.isArray(value) ? value.map(follow) : value && typeof value === 'object'
		? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, key === 'variableId' && typeof entry === 'string' ? ids.get(entry) ?? entry : follow(entry)])) : value;
	return { part: { ...part, resources: follow(part.resources) as Architecture['resources'] }, variables };
}

/** A clear spot for a component: the wanted middle, or to the right of the design when something is already there. */
export function clearSpot(part: Architecture, onto: Architecture, at: Position): Position {
	const { width, height } = componentBounds(part); const taken = componentBoxes(onto); const gap = 40;
	if (!taken.some(box => box.x < at.x + width / 2 + gap && box.x + box.width > at.x - width / 2 - gap && box.y < at.y + height / 2 + gap && box.y + box.height > at.y - height / 2 - gap)) { return at; }
	const all = componentBounds(onto);
	return { x: all.x + all.width + 80 + width / 2, y: all.y + height / 2 };
}

/** The canvas edit that places a component with its middle at a point. */
export function placeComponent(part: Architecture, onto: Architecture, at: Position, makeId: () => string) {
	const placed = placeVariables(part, onto, makeId); const bounds = componentBounds(part);
	const idMap = Object.fromEntries([...canvasElements(part), ...(part.groups ?? []), ...part.connections].map(item => [item.id, makeId()]));
	return {
		ids: canvasElements(part).map(item => idMap[item.id]),
		command: {
			kind: 'duplicate' as const, fragment: placed.part, idMap, keepNames: true, variables: placed.variables,
			offset: Math.round(at.x - bounds.x - bounds.width / 2), offsetY: Math.round(at.y - bounds.y - bounds.height / 2),
		},
	};
}

// Outside CloudForge (the browser preview) components are kept in the browser.
const KEY = 'cloudforge.components';
export function readLocalComponents(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): Component[] {
	try { const saved: unknown = JSON.parse(storage?.getItem(KEY) ?? '[]'); return Array.isArray(saved) ? saved.map(parseComponent).filter((item): item is Component => !!item) : []; } catch { return []; }
}
export function writeLocalComponents(components: readonly Component[], storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): boolean {
	try { storage?.setItem(KEY, JSON.stringify(components)); return !!storage; } catch { return false; }
}
