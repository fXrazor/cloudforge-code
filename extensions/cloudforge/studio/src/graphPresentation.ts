/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * Graph presentation state. It lives beside — never inside — the architecture history:
 * no Resource.positions, parentId, containers, Terraform, Modified state or Undo.
 */
import type { Action, Position } from './model.ts';
import type { GraphLens } from './technicalGraph.ts';
import type { GraphLayoutKind } from './technicalGraphLayout.ts';
import { defaultNetworkOptions, parseNetworkOptions, type NetworkOptions } from './technicalGraphForce.ts';

export type RouteStyle = 'curved' | 'orthogonal' | 'straight';
export interface GraphPresentation {
	lens: GraphLens;
	layout: GraphLayoutKind;
	route: RouteStyle;
	/** Graph-local pins. Keyed by resource id, valid only for the graph. */
	pins: Record<string, Position>;
	expanded: string[];
	/** Ownership-tree subtrees folded under these resource ids. */
	collapsed: string[];
	showMembership: boolean;
	/** Ghost cards for var., local. and data. inputs. */
	showInputs: boolean;
	density: 'auto' | 'detailed' | 'compact';
	/** Card badge overlay: plan actions, Terraform apply waves or configured dependents. */
	overlay: 'none' | 'plan' | 'order' | 'impact';
	/** Spotlight one scope (resource group, VNet, VPC, project …): everything outside it greys out. */
	spotlight?: string;
	/** Show only the neighbourhood of one resource. */
	focus?: { id: string; depth: number };
	/** 'auto' opens gaps crossed by many lines; a percentage scales all spacing. */
	spacing: 'auto' | number;
	/** Vertical stretch percentage (100–300), independent of spacing. */
	height: number;
	/** Network (force) view: size by connections, link length, spacing, clusters, labels, links. */
	network: NetworkOptions;
}
export const defaultGraphPresentation: GraphPresentation = { lens: 'all', layout: 'layers', route: 'curved', pins: {}, expanded: [], collapsed: [], showMembership: false, showInputs: true, density: 'auto', overlay: 'none', spacing: 'auto', height: 100, network: defaultNetworkOptions };

export type GraphPresentationAction =
	| { type: 'set'; patch: Partial<Omit<GraphPresentation, 'pins' | 'expanded' | 'collapsed'>> }
	| { type: 'pin'; id: string; position: Position }
	| { type: 'unpin'; id: string }
	| { type: 'clearPins' }
	| { type: 'toggleExpanded'; id: string }
	| { type: 'toggleCollapsed'; id: string }
	| { type: 'restore'; state: Partial<GraphPresentation> }
	| { type: 'rekey'; map: ReadonlyMap<string, string> };

export function graphPresentationReducer(state: GraphPresentation, action: GraphPresentationAction): GraphPresentation {
	switch (action.type) {
		case 'set': return { ...state, ...action.patch };
		case 'pin': return { ...state, pins: { ...state.pins, [action.id]: { x: action.position.x, y: action.position.y } } };
		case 'unpin': { const pins = { ...state.pins }; delete pins[action.id]; return { ...state, pins }; }
		case 'clearPins': return { ...state, pins: {} };
		case 'restore': return { ...defaultGraphPresentation, ...action.state, focus: undefined, spotlight: undefined };
		case 'toggleCollapsed': return { ...state, collapsed: state.collapsed.includes(action.id) ? state.collapsed.filter(id => id !== action.id) : [...state.collapsed, action.id] };
		case 'rekey': {
			// Resource ids the service renumbered: graph pins and folds follow their resources.
			const id = (value: string) => action.map.get(value) ?? value;
			if (!Object.keys(state.pins).some(key => action.map.has(key)) && !state.expanded.some(key => action.map.has(key)) && !state.collapsed.some(key => action.map.has(key)) && !(state.focus && action.map.has(state.focus.id)) && !(state.spotlight && action.map.has(state.spotlight))) { return state; }
			return { ...state, pins: Object.fromEntries(Object.entries(state.pins).map(([key, position]) => [id(key), position])), expanded: state.expanded.map(id), collapsed: state.collapsed.map(id), ...(state.focus ? { focus: { ...state.focus, id: id(state.focus.id) } } : {}), ...(state.spotlight ? { spotlight: id(state.spotlight) } : {}) };
		}
		case 'toggleExpanded': return { ...state, expanded: state.expanded.includes(action.id) ? state.expanded.filter(id => id !== action.id) : [...state.expanded, action.id] };
	}
}

const editablePatchKeys = new Set(['label', 'name', 'terraformName', 'region', 'settings', 'blocks']);
/**
 * Graph View may edit a resource's configuration (names, fields, bindings) but never its placement.
 * Moves, reparenting, resizing, creation, deletion, connections and history jumps are refused.
 */
export function graphEditAllowed(action: Action): boolean {
	switch (action.type) {
		case 'update': return Object.keys(action.patch).every(key => editablePatchKeys.has(key));
		// A provider's default region is a project setting, not placement (the Globe view sets it).
		case 'bindVariable': case 'bindResourceRef': case 'useInheritance': case 'setDefaultRegion': return true;
		default: return false;
	}
}

const allowed = {
	lens: ['all', 'dependencies', 'topology', 'runtime', 'observability', 'security'],
	layout: ['layers', 'scopes', 'tree', 'bundled', 'force', 'globe'],
	route: ['curved', 'orthogonal', 'straight'],
	density: ['auto', 'detailed', 'compact'],
	overlay: ['none', 'plan', 'order', 'impact'],
} as const;
/** The persisted shape: everything except a transient focus. Pins stay graph-local. */
export function serialiseGraphPresentation(state: GraphPresentation): Omit<GraphPresentation, 'focus' | 'spotlight'> {
	const { focus: _focus, spotlight: _spotlight, ...rest } = state;
	const pins: Record<string, Position> = {};
	for (const [id, point] of Object.entries(state.pins).slice(0, 2048)) { if (Number.isFinite(point.x) && Number.isFinite(point.y)) { pins[id] = { x: Math.round(point.x), y: Math.round(point.y) }; } }
	return { ...rest, pins, expanded: state.expanded.slice(0, 2048), collapsed: state.collapsed.slice(0, 2048) };
}
/** Reads a stored presentation, ignoring unknown values (for example from an older Studio). */
export function parseGraphPresentation(value: unknown): Partial<GraphPresentation> | undefined {
	if (!value || typeof value !== 'object') { return undefined; }
	const raw = value as Record<string, unknown>; const out: Record<string, unknown> = {};
	for (const [key, values] of Object.entries(allowed)) { if (typeof raw[key] === 'string' && (values as readonly string[]).includes(raw[key] as string)) { out[key] = raw[key]; } }
	if (raw.spacing === 'auto' || (typeof raw.spacing === 'number' && raw.spacing >= 100 && raw.spacing <= 300)) { out.spacing = raw.spacing; }
	if (typeof raw.height === 'number' && raw.height >= 100 && raw.height <= 300) { out.height = raw.height; }
	const network = parseNetworkOptions(raw.network); if (network) { out.network = network; }
	if (typeof raw.showMembership === 'boolean') { out.showMembership = raw.showMembership; }
	if (typeof raw.showInputs === 'boolean') { out.showInputs = raw.showInputs; }
	if (Array.isArray(raw.expanded)) { out.expanded = raw.expanded.filter(id => typeof id === 'string'); }
	if (Array.isArray(raw.collapsed)) { out.collapsed = raw.collapsed.filter(id => typeof id === 'string'); }
	if (raw.pins && typeof raw.pins === 'object') { out.pins = Object.fromEntries(Object.entries(raw.pins as Record<string, Position>).filter(([, point]) => point && Number.isFinite(point.x) && Number.isFinite(point.y)).map(([id, point]) => [id, { x: point.x, y: point.y }])); }
	return out as Partial<GraphPresentation>;
}
