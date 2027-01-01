/*---------------------------------------------------------------------------------------------
 *  Rebase semantic undo history onto a refreshed architecture.
 *--------------------------------------------------------------------------------------------*/

import type { Architecture, BoardItem, DesignConnection, OutputDefinition, Resource } from './model.ts';
import type { VariableDefinition } from './variables.ts';
import { endpointElementId, endpointExists } from './connectionEndpoints.ts';
import { resourceDefinition } from './fixture.ts';
import { terraformIdentifier } from './resourceHierarchy.ts';

/**
 * Snapshot-based history cannot simply survive a live refresh: undoing would restore a stale
 * architecture and silently discard what the service just reported. Instead, every past and
 * future snapshot is rebased with a three-way merge against the state the refresh replaced
 * (`base`): anything the refresh changed, added or removed is taken from `incoming`, and
 * everything the refresh left alone keeps the snapshot's own state. Undo/redo therefore keep
 * stepping through the user's edits while external changes stay applied in every state.
 */
export interface SnapshotHistory {
	past: Architecture[];
	present: Architecture;
	future: Architecture[];
}

export interface RebaseOptions {
	/**
	 * When true, same-field conflicts (where both Studio and incoming source diverged from `base`
	 * to different values) retain Studio's draft value on canvas so the user can resolve them
	 * explicitly without silently losing unsaved edits (Gate A #4). Something edited in Studio
	 * that the files no longer have stays too, until the user decides.
	 */
	readonly preserveConflicts?: boolean;
}

const MAX_PAST = 100;

export function same(a: unknown, b: unknown): boolean {
	if (a === b) {
		return true;
	}
	if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
		return false;
	}
	if (Array.isArray(a) !== Array.isArray(b)) {
		return false;
	}
	if (Array.isArray(a)) {
		const other = b as unknown[];
		return a.length === other.length && a.every((value, index) => same(value, other[index]));
	}
	const left = a as Record<string, unknown>;
	const right = b as Record<string, unknown>;
	const keys = Object.keys(left).filter(key => left[key] !== undefined);
	const otherKeys = Object.keys(right).filter(key => right[key] !== undefined);
	return keys.length === otherKeys.length && keys.every(key => same(left[key], right[key]));
}

/** Remembers what `compute` made of each object, so undo steps that share an entry share its result too. */
export function remember<K extends object, V>(compute: (key: K) => V): (key: K) => V {
	const known = new Map<K, V>();
	return key => {
		if (known.has(key)) { return known.get(key)!; }
		const value = compute(key);
		known.set(key, value);
		return value;
	};
}

/**
 * Merges the entries of any number of snapshots with the same refresh. What the refresh changed is
 * worked out once, and an entry that many undo steps share is merged once.
 * `keepDeleted` decides about an entry that the refresh removed: what it returns stays.
 * `fields` are what the files say about an entry. One that was deleted on the canvas, and is still in the files until
 * that deletion is saved, only comes back when one of these changed: a save above it moves its line number too.
 */
function keyedMerger<T extends { id: string }>(base: readonly T[] | undefined, incoming: readonly T[] | undefined, mergeEntry?: (snapshot: T, base: T, incoming: T) => T, keepDeleted?: (snapshot: T, base: T) => T | undefined, fields?: readonly (keyof T)[]): (snapshot: readonly T[] | undefined) => T[] {
	const baseById = new Map((base ?? []).map(entry => [entry.id, entry]));
	const incomingById = new Map((incoming ?? []).map(entry => [entry.id, entry]));
	const changed = new Set([...baseById.keys(), ...incomingById.keys()].filter(id => !same(baseById.get(id), incomingById.get(id))));
	const arrivals = (incoming ?? []).filter(entry => {
		const before = baseById.get(entry.id);
		return changed.has(entry.id) && !(before && fields && !changedIn(fields, entry, before));
	});
	const arrived = remember((entry: T) => structuredClone(entry));
	const mergeOne = remember((entry: T): T | undefined => {
		const replacement = incomingById.get(entry.id);
		const before = baseById.get(entry.id);
		if (replacement) {
			return before && mergeEntry ? mergeEntry(entry, before, replacement) : arrived(replacement);
		}
		return before && keepDeleted?.(entry, before);
	});
	return snapshot => {
		const result: T[] = [];
		const seen = new Set<string>();
		for (const entry of snapshot ?? []) {
			if (!changed.has(entry.id)) {
				result.push(entry);
				continue;
			}
			seen.add(entry.id);
			const merged = mergeOne(entry);
			if (merged) { result.push(merged); }
		}
		for (const entry of arrivals) {
			if (!seen.has(entry.id)) { result.push(arrived(entry)); }
		}
		return result;
	};
}

function mergeValue<T>(snapshot: T, base: T, incoming: T): T {
	return same(base, incoming) ? snapshot : structuredClone(incoming);
}

/**
 * Field-level merge of one resource changed by both the refresh and the user: each property the
 * refresh left alone keeps the user's value, and `settings` merge key by key. So a value edited
 * in the `.tf` file reaches the canvas without discarding an unsaved canvas edit to another field
 * of the same resource. When `preserveConflicts` is true, same-field conflicts keep the Studio
 * value so the user can resolve them explicitly; otherwise the file wins.
 */
function mergeRecord<T extends object>(snapshot: T, base: T, incoming: T, nested: ReadonlySet<string> = new Set(), preserveConflicts = false): T {
	const left = snapshot as Record<string, unknown>;
	const before = base as Record<string, unknown>;
	const after = incoming as Record<string, unknown>;
	const merged: Record<string, unknown> = {};
	for (const key of new Set([...Object.keys(left), ...Object.keys(before), ...Object.keys(after)])) {
		let value: unknown;
		if (same(before[key], after[key])) {
			value = left[key];
		} else if (nested === RESOURCE_NESTED && key === 'localModuleEdits') {
			const mine = left[key] as Resource['localModuleEdits'];
			const old = before[key] as Resource['localModuleEdits'];
			const file = after[key] as Resource['localModuleEdits'];
			const source = (after.settings as Resource['settings']).Source;
			const values = mergeRecord(mine?.source === source ? mine.values : {}, old?.values ?? {}, file?.values ?? {}, new Set(), preserveConflicts);
			value = Object.keys(values).length ? { source, values } : undefined;
		} else if (nested === RESOURCE_NESTED && key === 'terraformExtras') {
			const empty = { attrs: {}, blocks: [] };
			const extras = mergeRecord((left[key] ?? empty) as typeof empty, (before[key] ?? empty) as typeof empty,
				(after[key] ?? empty) as typeof empty, new Set(['attrs']), preserveConflicts);
			value = Object.keys(extras.attrs).length || extras.blocks.length ? extras : undefined;
		} else if (nested === RESOURCE_NESTED && (key === 'fieldBindings' || key === 'resourceRefs')) {
			// Empty binding maps are omitted. Merge individual fields even on the first add or last removal.
			const bindings = mergeRecord((left[key] ?? {}) as object, (before[key] ?? {}) as object,
				(after[key] ?? {}) as object, new Set(), preserveConflicts);
			value = Object.keys(bindings).length ? bindings : undefined;
		} else if (nested.has(key) && isPlainRecord(left[key]) && isPlainRecord(before[key]) && isPlainRecord(after[key])) {
			value = mergeRecord(left[key] as object, before[key] as object, after[key] as object, new Set(), preserveConflicts);
		} else if (preserveConflicts && !same(before[key], left[key]) && !same(left[key], after[key])) {
			value = structuredClone(left[key]);
		} else {
			value = structuredClone(after[key]);
		}
		if (value !== undefined) {
			merged[key] = value;
		}
	}
	return merged as T;
}

function isPlainRecord(value: unknown): boolean {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const RESOURCE_NESTED = new Set(['settings']);

/** What a save writes. Places, sizes and colours are no reason to keep something that was deleted. */
const SAVED_RESOURCE_FIELDS = ['name', 'terraformName', 'region', 'parentId', 'settings', 'fieldBindings', 'resourceRefs', 'blocks', 'meta', 'terraformExtras', 'localModuleEdits'] as const satisfies readonly (keyof Resource)[];
/** The name is left out: a refresh first brings the Terraform name, and the `name` argument follows with the values. */
const RETURNING_RESOURCE_FIELDS = SAVED_RESOURCE_FIELDS.filter(field => field !== 'name');
export const SAVED_VARIABLE_FIELDS = ['name', 'type', 'typeConstraint', 'description', 'sensitive', 'defaultValue', 'nullable', 'ephemeral', 'validations'] as const satisfies readonly (keyof VariableDefinition)[];
export const SAVED_OUTPUT_FIELDS = ['name', 'value', 'description', 'sensitive'] as const satisfies readonly (keyof OutputDefinition)[];

export function changedIn<T extends object>(fields: readonly (keyof T)[], mine: T, base: T): boolean {
	return fields.some(field => !same(mine[field], base[field]));
}

/** A resource whose block is not in the files, as one that was just drawn. */
export function withoutSource(resource: Resource): Resource {
	const { hasSource: _hasSource, sourceLine: _sourceLine, ...rest } = resource;
	return rest;
}

/** The unsaved edit to a resource that the files no longer have; undefined when there is no edit to lose. */
export function keptResource(mine: Resource, base: Resource): Resource | undefined {
	return changedIn<Resource>(SAVED_RESOURCE_FIELDS, mine, base) ? withoutSource(mine) : undefined;
}

/** The same for a variable or output, which may also have come back from the files under another id. */
export function keptNamed<T extends { id: string; name: string }>(fields: readonly (keyof T)[], incoming: readonly T[] | undefined): (mine: T, base: T) => T | undefined {
	const names = new Set((incoming ?? []).map(entry => entry.name));
	return (mine, base) => !names.has(mine.name) && changedIn(fields, mine, base) ? mine : undefined;
}

function resourceTypeKey(resource: Resource): string {
	return `${resource.provider}:${resource.kind}:${resourceDefinition(resource).type}`;
}

function resourceIdentityKey(resource: Resource): string {
	const name = terraformIdentifier(resource);
	return resource.kind === 'module'
		? `module:${name}`
		: `resource:${resourceDefinition(resource).type}.${name}`;
}

export function sameResourceType(a: Resource, b: Resource): boolean {
	return resourceTypeKey(a) === resourceTypeKey(b);
}

/**
 * Detect opaque Rust node ID shifts between `from` and `to` (for example when saving a new
 * resource shifts `node-5` -> `node-6` in BTreeMap order). Matches resources that keep the same
 * canonical Terraform address (`type.name` / `module.name`) under a new opaque ID.
 */
export function buildIdentityIdRemap(from: readonly Resource[], to: readonly Resource[]): Map<string, string> {
	return identityMatcher(to)(from);
}

/** `buildIdentityIdRemap` for many `from` lists: `to` is read once, and so is the address of a resource they share. */
function identityMatcher(to: readonly Resource[]): (from: readonly Resource[]) => Map<string, string> {
	const identityOf = remember(resourceIdentityKey);
	const toByIdentity = new Map<string, Resource[]>();
	for (const resource of to) {
		const key = identityOf(resource);
		const list = toByIdentity.get(key);
		if (list) { list.push(resource); } else { toByIdentity.set(key, [resource]); }
	}
	return from => {
		const remap = new Map<string, string>();
		const claimedToIds = new Set<string>();
		for (const resource of from) {
			const candidates = toByIdentity.get(identityOf(resource)) ?? [];
			const match = candidates.find(candidate => !claimedToIds.has(candidate.id) && candidate.id === resource.id)
				?? candidates.find(candidate => !claimedToIds.has(candidate.id));
			if (match) {
				claimedToIds.add(match.id);
				if (match.id !== resource.id) {
					remap.set(resource.id, match.id);
				}
			}
		}
		return remap;
	};
}

function remapEndpointForRebase(endpoint: DesignConnection['source'], idRemap: ReadonlyMap<string, string>): DesignConnection['source'] {
	if (endpoint.kind === 'element') {
		const nextId = idRemap.get(endpoint.elementId);
		return nextId ? { ...endpoint, elementId: nextId } : endpoint;
	}
	return endpoint;
}

export function remapArchitectureIds(architecture: Architecture, idRemap: ReadonlyMap<string, string>): Architecture {
	return idRemapper(idRemap)(architecture);
}

/** `remapArchitectureIds` for many architectures: entries they share stay shared. */
function idRemapper(idRemap: ReadonlyMap<string, string>): (architecture: Architecture) => Architecture {
	if (idRemap.size === 0) {
		return architecture => architecture;
	}
	const mapId = (id: string) => idRemap.get(id) ?? id;
	const remapResource = remember((resource: Resource): Resource => {
		const nextId = mapId(resource.id);
		const nextParentId = resource.parentId ? mapId(resource.parentId) : undefined;
		const nextVisualParentId = typeof resource.visualParentId === 'string' ? mapId(resource.visualParentId) : resource.visualParentId;
		const nextResourceRefs = resource.resourceRefs
			? Object.fromEntries(Object.entries(resource.resourceRefs).map(([key, binding]) => [
				key,
				{
					refs: binding.refs.map(entry => ({ ...entry, resourceId: mapId(entry.resourceId) })),
					...(binding.items ? { items: binding.items.map(item => item.kind === 'ref' ? { ...item, resourceId: mapId(item.resourceId) } : item) } : {}),
				},
			]))
			: undefined;
		return {
			...resource,
			id: nextId,
			...(nextParentId !== undefined ? { parentId: nextParentId } : {}),
			...(resource.visualParentId !== undefined ? { visualParentId: nextVisualParentId } : {}),
			...(nextResourceRefs ? { resourceRefs: nextResourceRefs } : {}),
			...(resource.meta?.dependsOn ? { meta: { ...resource.meta, dependsOn: resource.meta.dependsOn.map(mapId) } } : {}),
		};
	});
	const remapItem = remember((item: BoardItem): BoardItem => item.members.length > 0
		? { ...item, members: [...new Set(item.members.map(mapId))] }
		: item
	);
	const remapConnection = remember((connection: DesignConnection): DesignConnection => {
		const source = remapEndpointForRebase(connection.source, idRemap);
		const target = remapEndpointForRebase(connection.target, idRemap);
		let id = connection.id;
		if (id.includes('->')) {
			const [fromOld, toOld] = id.split('->');
			if (fromOld && toOld) {
				id = `${mapId(fromOld)}->${mapId(toOld)}`;
			}
		}
		return { ...connection, id, source, target };
	});
	return architecture => {
		const groups = architecture.groups?.map(group => ({ ...group, members: [...new Set(group.members.map(mapId))] }));
		const layerOrder = architecture.layerOrder ? [...new Set(architecture.layerOrder.map(mapId))] : undefined;
		return {
			...architecture,
			resources: architecture.resources.map(remapResource),
			items: architecture.items.map(remapItem),
			connections: architecture.connections.map(remapConnection),
			...(groups ? { groups } : {}),
			...(layerOrder ? { layerOrder } : {}),
			...(architecture.views ? { views: architecture.views.map(view => ({ ...view, shown: [...new Set(view.shown.map(mapId))] })) } : {}),
		};
	};
}

function hasParentCycle(byId: ReadonlyMap<string, Resource>, startId: string, readParent: (r: Resource) => string | undefined): boolean {
	const seen = new Set<string>([startId]);
	let current = readParent(byId.get(startId)!);
	while (current) {
		if (seen.has(current)) {
			return true;
		}
		seen.add(current);
		const parent = byId.get(current);
		if (!parent) {
			return false;
		}
		current = readParent(parent);
	}
	return false;
}

const visualParentOf = (resource: Resource) => resource.visualParentId === undefined ? resource.parentId : resource.visualParentId ?? undefined;

/** Whether any chain of parents runs in a circle. Every resource is walked once. */
function anyParentCycle(byId: ReadonlyMap<string, Resource>, readParent: (r: Resource) => string | undefined): boolean {
	const walkedBy = new Map<string, string>();
	for (const [start, first] of byId) {
		for (let id: string | undefined = readParent(first) && start; id;) {
			const walker = walkedBy.get(id);
			if (walker !== undefined) {
				if (walker === start) { return true; }
				break;
			}
			walkedBy.set(id, start);
			const resource = byId.get(id);
			id = resource && readParent(resource);
		}
	}
	return false;
}

/** Three-way merge of one history snapshot. */
export function rebaseSnapshot(snapshot: Architecture, base: Architecture, incoming: Architecture, options?: RebaseOptions): Architecture {
	return snapshotRebaser(base, incoming, options)(snapshot);
}

/**
 * `rebaseSnapshot` for a whole undo history. Undo steps share almost all of their entries, so the
 * work that depends only on the refresh is done once, and each entry is merged once and stays shared.
 */
function snapshotRebaser(base: Architecture, incoming: Architecture, options?: RebaseOptions): (snapshot: Architecture) => Architecture {
	const preserveConflicts = options?.preserveConflicts === true;
	// If Rust shifted opaque node IDs between `base` and `incoming`, align `snapshot` and `base`
	// to the new IDs before merging so edits follow each resource instead of colliding across types.
	const matchIncoming = identityMatcher(incoming.resources);
	const idRemap = matchIncoming(base.resources);
	const alignedBase = remapArchitectureIds(base, idRemap);
	const remappers = new Map<string, (architecture: Architecture) => Architecture>();
	const align = (snapshot: Architecture): Architecture => {
		// Also align any canvas-only resources in `snapshot` that just became saved nodes in `incoming`.
		const extra = [...matchIncoming(snapshot.resources)].filter(([oldId]) => !idRemap.has(oldId));
		const key = JSON.stringify(extra);
		let remap = remappers.get(key);
		if (!remap) {
			remap = idRemapper(new Map([...idRemap, ...extra]));
			remappers.set(key, remap);
		}
		return remap(snapshot);
	};
	// Drawings are not in the files, and `SourceFieldConflict` covers the others, so with
	// `preserveConflicts` a field that both sides changed keeps the canvas value.
	const mergeFields = <T extends object>(mine: T, before: T, after: T) => mergeRecord(mine, before, after, new Set(), preserveConflicts);
	const mergeResources = keyedMerger(
		alignedBase.resources,
		incoming.resources,
		(mine, before, after) => sameResourceType(mine, after) && sameResourceType(before, after)
			? mergeRecord(mine, before, after, RESOURCE_NESTED, preserveConflicts)
			: structuredClone(after),
		preserveConflicts ? keptResource : undefined,
		preserveConflicts ? RETURNING_RESOURCE_FIELDS : undefined
	);
	const mergeItems = keyedMerger(alignedBase.items, incoming.items, mergeFields);
	const mergeConnections = keyedMerger(alignedBase.connections, incoming.connections, mergeFields);
	// A new graph edge confirming a parent picked in Studio belongs to
	// that selection. Do not inject it into the snapshot before the pick.
	const knownEdges = new Set(alignedBase.connections.map(edge => edge.id));
	const savedParents = new Map(alignedBase.resources.map(resource => [resource.id, resource.parentId]));
	const parentEchoes = new Set(incoming.connections.filter(edge => {
		if (knownEdges.has(edge.id) || edge.origin?.kind !== 'service' || edge.origin.edgeKind !== 'reference') { return false; }
		const from = endpointElementId(edge.source);
		const to = endpointElementId(edge.target);
		return from && to && savedParents.get(to) === from;
	}).map(edge => edge.id));
	const mergeVariables = keyedMerger(alignedBase.variables, incoming.variables, mergeFields, preserveConflicts ? keptNamed<VariableDefinition>(SAVED_VARIABLE_FIELDS, incoming.variables) : undefined, preserveConflicts ? SAVED_VARIABLE_FIELDS : undefined);
	const mergeOutputs = keyedMerger(alignedBase.outputs, incoming.outputs, mergeFields, preserveConflicts ? keptNamed<OutputDefinition>(SAVED_OUTPUT_FIELDS, incoming.outputs) : undefined, preserveConflicts ? SAVED_OUTPUT_FIELDS : undefined);
	const mergeGroups = keyedMerger(alignedBase.groups, incoming.groups);
	return snapshot => {
		const alignedSnapshot = align(snapshot);
		const resources = mergeResources(alignedSnapshot.resources);
		const resourceIds = new Set(resources.map(resource => resource.id));
		const sanitizedResources = resources.map(resource =>
			(resource.parentId && !resourceIds.has(resource.parentId) || typeof resource.visualParentId === 'string' && !resourceIds.has(resource.visualParentId))
				? {
					...resource,
					parentId: resource.parentId && resourceIds.has(resource.parentId) ? resource.parentId : undefined,
					visualParentId: typeof resource.visualParentId === 'string' && !resourceIds.has(resource.visualParentId) ? undefined : resource.visualParentId,
				}
				: resource
		);
		// Break any parent or visual-parent cycle so layout and Terraform generation always terminate.
		const byId = new Map(sanitizedResources.map(resource => [resource.id, resource]));
		const circular = anyParentCycle(byId, resource => resource.parentId) || anyParentCycle(byId, visualParentOf);
		for (let index = 0; circular && index < sanitizedResources.length; index++) {
			let resource = sanitizedResources[index];
			if (resource.parentId && hasParentCycle(byId, resource.id, r => r.parentId)) {
				resource = { ...resource, parentId: undefined };
				sanitizedResources[index] = resource;
				byId.set(resource.id, resource);
			}
			if (typeof resource.visualParentId === 'string' && hasParentCycle(byId, resource.id, visualParentOf)) {
				resource = { ...resource, visualParentId: undefined };
				sanitizedResources[index] = resource;
				byId.set(resource.id, resource);
			}
		}
		const items = mergeItems(alignedSnapshot.items);
		const endpointIds = new Set([...resourceIds, ...items.map(item => item.id)]);
		const merged: Architecture = {
			...alignedSnapshot,
			name: mergeValue(alignedSnapshot.name, alignedBase.name, incoming.name),
			resources: sanitizedResources,
			items,
			connections: mergeConnections(alignedSnapshot.connections)
				.filter(connection => {
					if (!endpointExists(connection.source, endpointIds) || !endpointExists(connection.target, endpointIds)) { return false; }
					if (!parentEchoes.has(connection.id)) { return true; }
					const child = endpointElementId(connection.target);
					return !!child && byId.get(child)?.parentId === endpointElementId(connection.source);
				}),
		};
		if (alignedSnapshot.variables || incoming.variables) {
			merged.variables = mergeVariables(alignedSnapshot.variables);
		}
		if (alignedSnapshot.outputs || incoming.outputs) {
			// An output saved from the canvas comes back from the files under its own id; the canvas copy
			// of the same name then gives way to it instead of doubling up.
			const outputs = mergeOutputs(alignedSnapshot.outputs);
			const arrived = new Set((incoming.outputs ?? []).filter(output => !alignedBase.outputs?.some(item => item.id === output.id)).map(output => output.name));
			const fromFiles = new Set((incoming.outputs ?? []).map(output => output.id));
			const known = new Set((alignedBase.outputs ?? []).map(output => output.id));
			merged.outputs = outputs.filter(output => fromFiles.has(output.id) || known.has(output.id) || !arrived.has(output.name));
		}
		const groups = mergeGroups(alignedSnapshot.groups)
			.map(group => ({ ...group, members: group.members.filter(id => endpointIds.has(id)) }))
			.filter(group => group.members.length > 1);
		if (groups.length || alignedSnapshot.groups) {
			merged.groups = groups;
		}
		const layerOrder = mergeValue(alignedSnapshot.layerOrder, alignedBase.layerOrder, incoming.layerOrder);
		if (layerOrder) {
			merged.layerOrder = layerOrder.filter(id => endpointIds.has(id));
		} else {
			delete merged.layerOrder;
		}
		const views = mergeValue(alignedSnapshot.views, alignedBase.views, incoming.views);
		if (views) { merged.views = views; } else { delete merged.views; }
		return merged;
	};
}

/**
 * Rebase the history onto `incoming`, a refresh of the same architecture.
 *
 * Without `base`, `incoming` was projected from the present (the old behaviour): it becomes the
 * present and only past and future steps are rebased. With `base` (the state the files said
 * before this refresh), the present is rebased too, so unsaved canvas edits survive a refresh
 * and file changes are applied on top of them. Steps that become no-ops are dropped.
 */
export function rebaseHistory<H extends SnapshotHistory>(history: H, incoming: Architecture, base?: Architecture, options?: RebaseOptions): H {
	const from = base ?? history.present;
	// `base` can be a copy, so this compares what is in it.
	const untouched = !base || same(history.present, base);
	if (same(from, incoming)) {
		if (untouched) {
			// Typically the echo of the user's own save: nothing to rebase, but adopt the loaded object
			// so callers can compare the present against the service baseline by identity.
			return { ...history, present: incoming };
		}
		return history;
	}
	const rebase = snapshotRebaser(from, incoming, options);
	const rebasedPresent = untouched ? incoming : rebase(history.present);
	const present = same(rebasedPresent, incoming) ? incoming : rebasedPresent;
	const past = history.past.map(rebase);
	const future = history.future.map(rebase);

	// Walk outward from the new present so each kept step differs from its neighbour.
	const keptPast: Architecture[] = [];
	let neighbour = present;
	for (let index = past.length - 1; index >= 0; index--) {
		if (!same(past[index], neighbour)) {
			keptPast.unshift(past[index]);
			neighbour = past[index];
		}
	}
	const keptFuture: Architecture[] = [];
	neighbour = present;
	for (const snapshot of future) {
		if (!same(snapshot, neighbour)) {
			keptFuture.push(snapshot);
			neighbour = snapshot;
		}
	}
	return { ...history, past: keptPast.slice(-MAX_PAST), present, future: keptFuture };
}
