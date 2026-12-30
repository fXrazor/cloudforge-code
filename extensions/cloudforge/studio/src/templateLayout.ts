/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// A template's layout.json: the canvas overlay of a template package, keyed by Terraform address
// (see docs/protocol/schemas/templates/template-layout.schema.json in the service repository). It
// is built from the canvas when an architecture or a selection is saved as a template, and laid
// over the canvas when a template is added to an architecture or a new one is created from it.
// The Terraform stays authoritative: a layout only moves, sizes, labels and nests resources, and
// brings drawings, design connectors and groups along. Pure; no React.

import type { Architecture, BoardItem, DesignConnection, Position, Resource } from './model.ts';
import { ownText, parseDoc, type ElementDoc } from './elementDocs.ts';
import { elementEndpoint, endpointElementId } from './connectionEndpoints.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { resourceIconSize } from './resourceGeometry.ts';
import { LAYOUT } from './autoLayout.ts';
import { makeRoomForDrawnCopies } from './roomForCopies.ts';
import { restoreBoard, type Board } from './boardState.ts';
import { isResourceContainer, visualParentId, visualResourcePlacement } from './resourceHierarchy.ts';
import { layoutNewResources } from './serviceAdapter.ts';

export const TEMPLATE_LAYOUT_VERSION = '1.0.0';
const MAX_RESOURCES = 2000;
const MAX_ITEMS = 500;
const MAX_CONNECTIONS = 2000;
/** Space between the canvas's existing content and a template placed beside it. */
export const PLACEMENT_GAP = 160;

export interface TemplateLayoutResource {
	position?: Position;
	technicalPosition?: Position;
	containerSize?: { width: number; height: number };
	/** The address of the resource it sits in on the canvas; null means on the canvas itself. */
	visualParent?: string | null;
	label?: string;
	icon?: string;
	/** The documentation page of the resource. */
	doc?: ElementDoc;
	/** From a sketch: the rest of how it looks. */
	look?: Pick<Resource, 'iconSize' | 'containerStyle' | 'containerFill' | 'containerBorder'>;
}

export interface TemplateLayoutItem extends Omit<BoardItem, 'positions' | 'members' | 'canvasLocked'> {
	position: Position;
	technicalPosition?: Position;
	/** Addresses and `item:<id>` of what a frame holds. */
	members?: string[];
}

export interface TemplateLayoutConnection extends Omit<DesignConnection, 'id' | 'source' | 'target' | 'origin' | 'waypoint'> {
	/** A Terraform address, or `item:<id>` for a drawing. */
	source: string;
	target: string;
}

export interface TemplateLayout {
	schemaVersion: string;
	resources: Record<string, TemplateLayoutResource>;
	items?: TemplateLayoutItem[];
	connections?: TemplateLayoutConnection[];
	groups?: { id: string; label: string; members: string[] }[];
	/** From a sketch: everything drawn, whole, in place of `items`, `connections` and `groups`. */
	board?: Board;
	/** The Terraform address of each resource the board mentions, by its id on the sketch. */
	boardIds?: Record<string, string>;
	/** From a sketch: resources without a position of their own. They move together, with their top left here. */
	loose?: { at: Position; addresses: string[] };
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const point = (value: unknown): Position | undefined => isRecord(value) && finite(value.x) && finite(value.y) ? { x: value.x, y: value.y } : undefined;
const round = (value: number) => Math.round(value * 10) / 10;
const shift = (position: Position, by: Position): Position => ({ x: round(position.x - by.x), y: round(position.y - by.y) });

function resourceRight(resource: Resource): number {
	return resource.positions.visual.x + (resource.containerSize?.width ?? resourceIconSize(resource));
}

/**
 * The layout of the whole canvas, or of the resources whose addresses are given (a selection).
 * Positions are moved so the top-left of what is kept sits at 0,0. A drawing comes along when
 * the whole canvas is saved, or when everything it frames is kept.
 */
export function buildTemplateLayout(architecture: Architecture, addresses?: ReadonlySet<string>): TemplateLayout {
	const kept = architecture.resources.filter(resource => !addresses || addresses.has(resourceIdentity(resource))).slice(0, MAX_RESOURCES);
	const addressOf = new Map<string, string>();
	for (const resource of kept) {
		const address = resourceIdentity(resource);
		if (![...addressOf.values()].includes(address)) {
			addressOf.set(resource.id, address);
		}
	}
	const keptItems = architecture.items.filter(item => item.kind !== 'ink' && (!addresses || (item.members.length > 0 && item.members.every(id => addressOf.has(id))))).slice(0, MAX_ITEMS);
	const itemIds = new Set(keptItems.map(item => item.id));
	const endpoint = (id: string | undefined) => id === undefined ? undefined : addressOf.get(id) ?? (itemIds.has(id) ? 'item:' + id : undefined);

	const visual = [...kept.map(resource => resource.positions.visual), ...keptItems.map(item => item.positions.visual)];
	const technical = [...kept.map(resource => resource.positions.technical), ...keptItems.map(item => item.positions.technical)];
	const origin = (points: readonly Position[]): Position => points.length ? { x: Math.min(...points.map(p => p.x)), y: Math.min(...points.map(p => p.y)) } : { x: 0, y: 0 };
	const visualOrigin = origin(visual);
	const technicalOrigin = origin(technical);

	const resources: Record<string, TemplateLayoutResource> = {};
	for (const resource of kept) {
		const address = addressOf.get(resource.id);
		if (!address) {
			continue;
		}
		const parentId = resource.visualParentId === undefined ? resource.parentId : resource.visualParentId;
		const entry: TemplateLayoutResource = {
			position: shift(resource.positions.visual, visualOrigin),
			technicalPosition: shift(resource.positions.technical, technicalOrigin),
		};
		if (resource.containerSize) {
			entry.containerSize = { width: round(resource.containerSize.width), height: round(resource.containerSize.height) };
		}
		if (parentId === null) {
			entry.visualParent = null;
		} else if (parentId !== undefined && addressOf.has(parentId)) {
			entry.visualParent = addressOf.get(parentId)!;
		}
		if (resource.label) {
			entry.label = resource.label;
		}
		if (resource.iconOverride) {
			entry.icon = resource.iconOverride.icon;
		}
		if (resource.doc) {
			entry.doc = ownText(resource).doc;
		}
		resources[address] = entry;
	}

	const items: TemplateLayoutItem[] = keptItems.map(item => {
		const { positions, members, canvasLocked: _locked, ...rest } = ownText(item);
		const memberEndpoints = members.map(endpoint).filter((value): value is string => value !== undefined);
		return {
			...rest,
			position: shift(positions.visual, visualOrigin),
			technicalPosition: shift(positions.technical, technicalOrigin),
			...(memberEndpoints.length ? { members: memberEndpoints } : {}),
		};
	});

	const connections: TemplateLayoutConnection[] = [];
	for (const connection of architecture.connections) {
		if (connection.origin?.kind === 'service' || connections.length >= MAX_CONNECTIONS) {
			continue;
		}
		const source = endpoint(endpointElementId(connection.source));
		const target = endpoint(endpointElementId(connection.target));
		if (!source || !target) {
			continue;
		}
		const { id: _id, source: _s, target: _t, origin: _o, waypoint: _w, ...style } = connection;
		connections.push({ ...style, source, target });
	}

	const groups = (architecture.groups ?? [])
		.map(group => ({ id: group.id, label: group.label, members: group.members.map(endpoint).filter((value): value is string => value !== undefined) }))
		.filter(group => group.members.length > 0);

	return {
		schemaVersion: TEMPLATE_LAYOUT_VERSION,
		resources,
		...(items.length ? { items } : {}),
		...(connections.length ? { connections } : {}),
		...(groups.length ? { groups } : {}),
	};
}

/** Reads a layout.json value defensively. Anything malformed is dropped, never guessed. */
export function parseTemplateLayout(value: unknown): TemplateLayout | undefined {
	if (!isRecord(value) || typeof value.schemaVersion !== 'string' || !value.schemaVersion.startsWith('1.')) {
		return undefined;
	}
	const resources: Record<string, TemplateLayoutResource> = {};
	if (isRecord(value.resources)) {
		for (const [address, raw] of Object.entries(value.resources).slice(0, MAX_RESOURCES)) {
			if (!isRecord(raw) || !/^(data\.|module\.)?[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)?$/.test(address)) {
				continue;
			}
			const entry: TemplateLayoutResource = {};
			const position = point(raw.position);
			const technicalPosition = point(raw.technicalPosition);
			if (position) { entry.position = position; }
			if (technicalPosition) { entry.technicalPosition = technicalPosition; }
			if (isRecord(raw.containerSize) && finite(raw.containerSize.width) && finite(raw.containerSize.height) && raw.containerSize.width > 0 && raw.containerSize.height > 0) {
				entry.containerSize = { width: raw.containerSize.width, height: raw.containerSize.height };
			}
			if (raw.visualParent === null || typeof raw.visualParent === 'string') { entry.visualParent = raw.visualParent; }
			if (typeof raw.label === 'string' && raw.label.length <= 200) { entry.label = raw.label; }
			if (typeof raw.icon === 'string' && raw.icon.length <= 300) { entry.icon = raw.icon; }
			const doc = parseDoc(raw.doc);
			if (doc) { entry.doc = doc; }
			if (isRecord(raw.look)) { entry.look = raw.look as NonNullable<TemplateLayoutResource['look']>; }
			resources[address] = entry;
		}
	}
	const items: TemplateLayoutItem[] = [];
	if (Array.isArray(value.items)) {
		for (const raw of value.items.slice(0, MAX_ITEMS)) {
			const position = isRecord(raw) ? point(raw.position) : undefined;
			if (!isRecord(raw) || !position || typeof raw.id !== 'string' || !['frame', 'note', 'text', 'shape', 'icon'].includes(raw.kind as string)) {
				continue;
			}
			const width = finite(raw.width) && raw.width > 0 ? raw.width : 200;
			const height = finite(raw.height) && raw.height > 0 ? raw.height : 120;
			const members = Array.isArray(raw.members) ? raw.members.filter((m): m is string => typeof m === 'string') : undefined;
			const technicalPosition = point(raw.technicalPosition);
			const { doc: rawDoc, ...item } = raw;
			const doc = parseDoc(rawDoc);
			items.push({ ...(item as unknown as TemplateLayoutItem), ...(doc ? { doc } : {}), text: typeof raw.text === 'string' ? raw.text : '', position, width, height, ...(technicalPosition ? { technicalPosition } : {}), ...(members ? { members } : {}) });
		}
	}
	const connections: TemplateLayoutConnection[] = [];
	if (Array.isArray(value.connections)) {
		for (const raw of value.connections.slice(0, MAX_CONNECTIONS)) {
			if (isRecord(raw) && typeof raw.source === 'string' && typeof raw.target === 'string') {
				connections.push(raw as unknown as TemplateLayoutConnection);
			}
		}
	}
	const groups: { id: string; label: string; members: string[] }[] = [];
	if (Array.isArray(value.groups)) {
		for (const raw of value.groups.slice(0, 200)) {
			if (isRecord(raw) && typeof raw.label === 'string' && Array.isArray(raw.members)) {
				groups.push({ id: typeof raw.id === 'string' ? raw.id : '', label: raw.label, members: raw.members.filter((m): m is string => typeof m === 'string') });
			}
		}
	}
	const looseAt = isRecord(value.loose) ? point(value.loose.at) : undefined;
	return {
		...(isRecord(value.board) && Array.isArray(value.board.items) && Array.isArray(value.board.connections) ? { board: value.board as unknown as Board } : {}),
		...(isRecord(value.boardIds) ? { boardIds: Object.fromEntries(Object.entries(value.boardIds).filter((entry): entry is [string, string] => typeof entry[1] === 'string')) } : {}),
		...(looseAt && isRecord(value.loose) && Array.isArray(value.loose.addresses) ? { loose: { at: looseAt, addresses: value.loose.addresses.filter((address): address is string => typeof address === 'string') } } : {}),
		schemaVersion: value.schemaVersion,
		resources,
		...(items.length ? { items } : {}),
		...(connections.length ? { connections } : {}),
		...(groups.length ? { groups } : {}),
	};
}

export interface ApplyTemplateLayoutOptions {
	/** Template address → the address it has in the architecture (when adding renamed it). */
	readonly remaps?: Readonly<Record<string, string>>;
	/** `beside`: to the right of what is already on the canvas. `asIs`: at the layout's own positions. */
	readonly placement: 'beside' | 'asIs';
	/** Makes fresh ids for drawings, connectors and groups. */
	readonly newId?: () => string;
}

export interface ApplyTemplateLayoutResult {
	readonly architecture: Architecture;
	/** Resources the layout placed. */
	readonly placed: number;
	/** Layout addresses with no resource on the canvas (yet). */
	readonly missing: readonly string[];
}

/** The architecture addresses a layout is waiting for, after remaps. */
export function templateLayoutAddresses(layout: TemplateLayout, remaps: Readonly<Record<string, string>> = {}): string[] {
	return Object.keys(layout.resources).map(address => remaps[address] ?? address);
}

/**
 * A layout leaves out what it does not know, such as the template's data sources. Where the graph put those, the layout
 * may now lie on top of them, so they go in a row below it. Only for a new architecture: nobody has placed them yet.
 */
function clearOfLayout(resources: readonly Resource[], placed: ReadonlySet<string>, layout: TemplateLayout): Resource[] {
	const box = (resource: Resource) => {
		const { x, y } = resource.positions.visual;
		const icon = resourceIconSize(resource);
		return resource.containerSize || isResourceContainer(resource) ? { left: x, top: y, right: x + (resource.containerSize?.width ?? LAYOUT.emptyWidth), bottom: y + (resource.containerSize?.height ?? LAYOUT.emptyHeight) }
			: { left: x + (icon - LAYOUT.cellWidth) / 2, top: y - LAYOUT.iconTop, right: x + (icon + LAYOUT.cellWidth) / 2, bottom: y + icon + LAYOUT.labelHeight };
	};
	const taken = [...resources.filter(resource => placed.has(resource.id)).map(box), ...(layout.items ?? []).map(item => ({ left: item.position.x, top: item.position.y, right: item.position.x + item.width, bottom: item.position.y + item.height }))];
	const inTheWay = resources.filter(resource => {
		if (placed.has(resource.id) || (resource.visualParentId ?? resource.parentId)) { return false; }
		const own = box(resource);
		return taken.some(area => area.left < own.right && own.left < area.right && area.top < own.bottom && own.top < area.bottom);
	});
	if (!inTheWay.length) { return [...resources]; }
	const others = resources.filter(resource => !placed.has(resource.id) && !inTheWay.includes(resource)).map(box);
	const top = Math.max(...[...taken, ...others].map(area => area.bottom)) + LAYOUT.columnGap;
	let left = Math.min(...taken.map(area => area.left));
	const next = new Map(inTheWay.map(resource => {
		const own = box(resource);
		const position = { x: round(resource.positions.visual.x + left - own.left), y: round(resource.positions.visual.y + top - own.top) };
		left += own.right - own.left + LAYOUT.rowGap;
		return [resource.id, { ...resource, positions: { visual: position, technical: { ...position } } }] as const;
	}));
	return resources.map(resource => next.get(resource.id) ?? resource);
}

/**
 * The same for what the graph put inside a box of the layout: its old place is often far outside that box, which would
 * then stretch over its neighbours. It takes a free place in the box instead.
 */
function besideInBox(current: Architecture, resources: readonly Resource[], placed: ReadonlySet<string>): Resource[] {
	const strays = new Set(resources.filter(resource => !placed.has(resource.id) && placed.has(visualParentId(resource) ?? '')).map(resource => resource.id));
	const next = resources.map(resource => strays.has(resource.id) ? { ...resource } : resource);
	if (strays.size) { layoutNewResources({ ...current, resources: next }, new Set(next.filter(resource => !strays.has(resource.id)).map(resource => resource.id))); }
	return next;
}

/**
 * Lays a template's layout over the resources it added. Only those resources, and the drawings,
 * connectors and groups the layout brings, change; everything already on the canvas stays put.
 */
export function applyTemplateLayout(current: Architecture, layout: TemplateLayout, options: ApplyTemplateLayoutOptions): ApplyTemplateLayoutResult {
	const remaps = options.remaps ?? {};
	const newId = options.newId ?? (() => crypto.randomUUID());
	const byAddress = new Map<string, Resource>();
	for (const resource of current.resources) {
		const address = resourceIdentity(resource);
		if (!byAddress.has(address)) {
			byAddress.set(address, resource);
		}
	}
	const target = new Map<string, Resource>();
	const missing: string[] = [];
	for (const address of Object.keys(layout.resources)) {
		const resource = byAddress.get(remaps[address] ?? address);
		if (resource) {
			target.set(address, resource);
		} else {
			missing.push(address);
		}
	}
	const addressById = new Map([...target].map(([address, resource]) => [resource.id, address]));
	const placedIds = new Set(addressById.keys());

	let visualOffset: Position = { x: 0, y: 0 };
	let technicalOffset: Position = { x: 0, y: 0 };
	if (options.placement === 'beside') {
		const others = current.resources.filter(resource => !placedIds.has(resource.id));
		const otherItems = current.items.filter(item => item.kind !== 'ink');
		if (others.length || otherItems.length) {
			const right = Math.max(...others.map(resourceRight), ...otherItems.map(item => item.positions.visual.x + item.width));
			const top = Math.min(...others.map(resource => resource.positions.visual.y), ...otherItems.map(item => item.positions.visual.y));
			visualOffset = { x: round(right + PLACEMENT_GAP), y: round(top) };
			const technicalRight = Math.max(...others.map(resource => resource.positions.technical.x + (resource.containerSize?.width ?? resourceIconSize(resource))), ...otherItems.map(item => item.positions.technical.x + item.width));
			const technicalTop = Math.min(...others.map(resource => resource.positions.technical.y), ...otherItems.map(item => item.positions.technical.y));
			technicalOffset = { x: round(technicalRight + PLACEMENT_GAP), y: round(technicalTop) };
		}
	}
	const moveVisual = (position: Position): Position => ({ x: round(position.x + visualOffset.x), y: round(position.y + visualOffset.y) });
	const moveTechnical = (position: Position): Position => ({ x: round(position.x + technicalOffset.x), y: round(position.y + technicalOffset.y) });

	const idOfAddress = (address: string) => target.get(address)?.id ?? byAddress.get(address)?.id;
	const parentIds = new Set<string>();
	for (const [address, resource] of target) {
		const parentAddress = layout.resources[address].visualParent;
		const parent = typeof parentAddress === 'string' ? target.get(parentAddress) : undefined;
		if (parent && parent.id !== resource.id && parent.provider === resource.provider) {
			parentIds.add(parent.id);
		}
	}
	let resources = current.resources.map(resource => {
		const address = addressById.get(resource.id);
		if (!address) {
			return resource;
		}
		const entry = layout.resources[address];
		const visual = entry.position ? moveVisual(entry.position) : resource.positions.visual;
		const technical = entry.technicalPosition ? moveTechnical(entry.technicalPosition) : entry.position ? moveTechnical(entry.position) : resource.positions.technical;
		const next: Resource = { ...resource, positions: { visual, technical } };
		if (entry.containerSize) {
			next.containerSize = { ...entry.containerSize };
		} else if (parentIds.has(resource.id) && !isResourceContainer(resource)) {
			next.containerSize = { width: LAYOUT.emptyWidth, height: LAYOUT.emptyHeight };
		}
		if (entry.label) {
			next.label = entry.label;
		}
		if (entry.icon) {
			next.iconOverride = { provider: resource.provider, icon: entry.icon, label: entry.label ?? resource.iconOverride?.label ?? resource.name };
		}
		// A page the user already wrote for this resource stays.
		if (entry.doc && !resource.doc) {
			next.doc = entry.doc;
		}
		if (entry.look) {
			Object.assign(next, entry.look);
		}
		if (entry.visualParent === null) {
			next.visualParentId = null;
		} else if (typeof entry.visualParent === 'string') {
			const parent = idOfAddress(entry.visualParent);
			if (parent && parent !== resource.id) {
				next.visualParentId = parent;
			}
		}
		return next;
	});

	const loose = new Set((layout.loose?.addresses ?? []).map(address => target.get(address)?.id));
	const together = resources.filter(resource => loose.has(resource.id));
	if (layout.loose && together.length) {
		const { at } = layout.loose;
		const move = (mode: 'visual' | 'technical') => {
			const by = { x: at.x - Math.min(...together.map(resource => resource.positions[mode].x)), y: at.y - Math.min(...together.map(resource => resource.positions[mode].y)) };
			return (position: Position): Position => ({ x: round(position.x + by.x), y: round(position.y + by.y) });
		};
		const visual = move('visual');
		const technical = move('technical');
		resources = resources.map(resource => loose.has(resource.id) ? { ...resource, positions: { visual: visual(resource.positions.visual), technical: technical(resource.positions.technical) } } : resource);
	}

	const projected = { ...current, resources };
	resources = resources.map((resource, index) => placedIds.has(resource.id) && resource.visualParentId && !visualResourcePlacement(projected, resource, resource.visualParentId).ok
		? { ...resource, visualParentId: current.resources[index].visualParentId }
		: resource);
	if (options.placement === 'asIs') { resources = clearOfLayout(besideInBox(current, resources, placedIds), placedIds, layout); }

	if (layout.board) {
		// A sketch fills an empty architecture, so its drawings keep their own ids.
		const board = restoreBoard(layout.board, id => { const address = layout.boardIds?.[id]; return address === undefined ? undefined : idOfAddress(address); }, new Set(current.resources.map(resource => resource.id)));
		const here = new Set([...resources, ...(board?.items ?? []), ...current.items].map(item => item.id));
		const attached = (end: DesignConnection['source']) => { const id = endpointElementId(end); return id === undefined || here.has(id); };
		return {
			architecture: {
				...current,
				resources,
				...(board ? {
					...board,
					items: [...current.items, ...board.items.filter(item => !current.items.some(other => other.id === item.id))],
					connections: [...current.connections, ...board.connections.filter(line => attached(line.source) && attached(line.target) && !current.connections.some(other => other.id === line.id))],
				} : {}),
				layoutOrigin: 'user',
			},
			placed: placedIds.size,
			missing,
		};
	}

	const itemIds = new Map<string, string>();
	const taken = new Set([...current.resources.map(resource => resource.id), ...current.items.map(item => item.id)]);
	for (const item of layout.items ?? []) {
		let id = newId();
		while (taken.has(id)) {
			id = newId();
		}
		taken.add(id);
		itemIds.set(item.id, id);
	}
	const resolve = (endpointText: string): string | undefined => endpointText.startsWith('item:') ? itemIds.get(endpointText.slice(5)) : idOfAddress(endpointText);
	const items: BoardItem[] = (layout.items ?? []).map(item => {
		const { position, technicalPosition, members, id, ...rest } = item;
		return {
			...rest,
			id: itemIds.get(id)!,
			positions: { visual: moveVisual(position), technical: moveTechnical(technicalPosition ?? position) },
			members: (members ?? []).map(resolve).filter((value): value is string => value !== undefined),
		};
	});

	const connections: DesignConnection[] = [...current.connections];
	for (const connection of layout.connections ?? []) {
		const source = resolve(connection.source);
		const targetId = resolve(connection.target);
		if (!source || !targetId || source === targetId) {
			continue;
		}
		const { source: _s, target: _t, ...style } = connection;
		connections.push({ ...style, id: newId(), source: elementEndpoint(source), target: elementEndpoint(targetId) });
	}

	const groups = [
		...(current.groups ?? []),
		...(layout.groups ?? [])
			.map(group => ({ id: newId(), label: group.label, members: group.members.map(resolve).filter((value): value is string => value !== undefined) }))
			.filter(group => group.members.length > 0),
	];

	const laid: Architecture = {
		...current,
		resources,
		items: [...current.items, ...items],
		connections,
		// Q21: a template laid these resources out, so a defective saved layout may be repaired on reopen. Beside
		// something that was there already, the canvas is still arranged by whoever arranged that.
		...(current.items.length || current.resources.some(resource => !placedIds.has(resource.id)) && options.placement === 'beside' ? {} : { layoutOrigin: 'template' as const }),
		...(groups.length ? { groups } : {}),
	};
	return {
		// A layout knows one place per block. The values may already say that a block is made several times.
		architecture: makeRoomForDrawnCopies(laid, options.placement === 'beside' ? placedIds : undefined),
		placed: placedIds.size,
		missing,
	};
}

