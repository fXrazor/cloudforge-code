/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pure same-field source conflict detection, secret-safe formatting, reconciliation across
// newer refreshes, and resolution patch application (M4 Studio T10). Zero React/DOM imports.

import type { Architecture, OutputDefinition, Resource } from './model.ts';
import type { VariableBinding } from './fieldBindings.ts';
import { resourceDefinition } from './fixture.ts';
import { buildIdentityIdRemap, keptNamed, keptResource, rebaseSnapshot, remapArchitectureIds, same, sameResourceType, SAVED_OUTPUT_FIELDS, SAVED_VARIABLE_FIELDS, withoutSource } from './historyRebase.ts';
import { createRekeyer } from './resourceIdentity.ts';
import { resourceTitle } from './resourceNaming.ts';
import type { VariableDefinition } from './variables.ts';

/** `deleted`: edited in Studio and no longer in the files. `baseValue` is then all of it, as the files last had it. */
export type ConflictFieldScope = 'property' | 'setting' | 'binding' | 'expression' | 'input' | 'deleted';
export type ConflictOwner = 'variable' | 'output';

export interface SourceFieldConflict {
	readonly id: string;
	/** Set when it is not about a resource; `resourceId` is then the id of the variable or output. */
	readonly owner?: ConflictOwner;
	readonly resourceId: string;
	readonly resourceLabel: string;
	readonly resourceType: string;
	readonly fieldPath: string;
	readonly scope: ConflictFieldScope;
	readonly key: string;
	readonly baseValue: unknown;
	readonly studioValue: unknown;
	readonly sourceValue: unknown;
	readonly sensitive: boolean;
	readonly sourceRevision?: string;
}

const EDITABLE_RESOURCE_PROPERTIES = [
	'name',
	'terraformName',
	'label',
	'region',
	'parentId',
	'visualParentId',
] as const;

type EditableResourceProperty = typeof EDITABLE_RESOURCE_PROPERTIES[number];

const SENSITIVE_FIELD_PATTERN = /(password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|connection[_-]?string|credential|sas|auth[_-]?key|signing[_-]?key|certificate[_-]?data|pfx)/i;

export function isSensitiveConflictField(fieldPath: string): boolean {
	return SENSITIVE_FIELD_PATTERN.test(fieldPath);
}

export function formatConflictValue(value: unknown, sensitive: boolean): string {
	if (sensitive) {
		return '[Redacted sensitive value]';
	}
	if (value === undefined) {
		return '(unset)';
	}
	if (value === null) {
		return 'null';
	}
	if (typeof value === 'object' && '$expr' in value && typeof value.$expr === 'string') {
		return formatConflictValue(value.$expr, false);
	}
	if (typeof value === 'string') {
		return value.length > 160 ? value.slice(0, 157) + '…' : value || '(empty string)';
	}
	if (typeof value === 'number' || typeof value === 'boolean') {
		return String(value);
	}
	try {
		const serialized = JSON.stringify(value);
		return serialized.length > 160 ? serialized.slice(0, 157) + '…' : serialized;
	} catch {
		return '[Complex value]';
	}
}

/** What a conflict is about, in a few words for a sentence. */
export function conflictName(conflict: SourceFieldConflict): string {
	return conflict.scope === 'deleted' ? `${conflict.resourceLabel} (deleted in the files)` : `${conflict.resourceLabel}.${conflict.fieldPath}`;
}

type Named = VariableDefinition | OutputDefinition;

function namedEntries(architecture: Architecture, owner: ConflictOwner): readonly Named[] {
	return (owner === 'variable' ? architecture.variables : architecture.outputs) ?? [];
}

function subjectOf(architecture: Architecture, conflict: SourceFieldConflict): Resource | Named | undefined {
	return (conflict.owner ? namedEntries(architecture, conflict.owner) : architecture.resources).find(entry => entry.id === conflict.resourceId);
}

function deletedConflict(owner: ConflictOwner | undefined, entry: Resource | Named, base: Resource | Named, label: string, type: string, sourceRevision?: string): SourceFieldConflict {
	return {
		id: `${owner ? owner + ':' : ''}${entry.id}:deleted`,
		...(owner ? { owner } : {}),
		resourceId: entry.id, resourceLabel: label, resourceType: type,
		fieldPath: 'deleted', scope: 'deleted', key: '',
		baseValue: structuredClone(base), studioValue: undefined, sourceValue: undefined,
		sensitive: false,
		...(sourceRevision ? { sourceRevision } : {}),
	};
}

function detectNamedConflicts(owner: ConflictOwner, present: Architecture, base: Architecture, incoming: Architecture, sourceRevision?: string): SourceFieldConflict[] {
	const fields = (owner === 'variable' ? SAVED_VARIABLE_FIELDS : SAVED_OUTPUT_FIELDS) as readonly (keyof Named)[];
	const before = new Map(namedEntries(base, owner).map(entry => [entry.id, entry]));
	const files = namedEntries(incoming, owner);
	const after = new Map(files.map(entry => [entry.id, entry]));
	const kept = keptNamed<Named>(fields, files);
	return namedEntries(present, owner).flatMap(mine => {
		const old = before.get(mine.id);
		const file = after.get(mine.id);
		if (!old) { return []; }
		if (!file) { return kept(mine, old) ? [deletedConflict(owner, mine, old, mine.name, owner, sourceRevision)] : []; }
		return fields.filter(field => !same(old[field], mine[field]) && !same(old[field], file[field]) && !same(mine[field], file[field])).map((field): SourceFieldConflict => ({
			id: `${owner}:${mine.id}:${field}`,
			owner,
			resourceId: mine.id, resourceLabel: mine.name, resourceType: owner,
			fieldPath: field, scope: 'property', key: field,
			baseValue: structuredClone(old[field]), studioValue: structuredClone(mine[field]), sourceValue: structuredClone(file[field]),
			sensitive: !!(old.sensitive || mine.sensitive || file.sensitive) || isSensitiveConflictField(mine.name),
			...(sourceRevision ? { sourceRevision } : {}),
		}));
	});
}

function readConflictValue(resource: Resource, scope: ConflictFieldScope, key: string): unknown {
	if (scope === 'setting') {
		return resource.settings[key];
	}
	if (scope === 'input') { return resource.localModuleEdits?.values[key]; }
	if (scope === 'expression') { return resource.terraformExtras?.attrs[key]; }
	if (scope === 'binding') {
		return resource.fieldBindings?.[key];
	}
	return (resource as unknown as Record<string, unknown>)[key];
}

function alignPresentAndBase(present: Architecture, base: Architecture, incoming: Architecture): {
	readonly alignedPresent: Architecture;
	readonly alignedBase: Architecture;
	readonly idRemap: ReadonlyMap<string, string>;
} {
	const idRemap = buildIdentityIdRemap(base.resources, incoming.resources);
	const presentRemap = new Map(idRemap);
	const extraRemap = buildIdentityIdRemap(present.resources, incoming.resources);
	for (const [oldId, newId] of extraRemap) {
		if (!presentRemap.has(oldId)) {
			presentRemap.set(oldId, newId);
		}
	}
	return {
		alignedPresent: remapArchitectureIds(present, presentRemap),
		alignedBase: remapArchitectureIds(base, idRemap),
		idRemap: presentRemap,
	};
}

/**
 * Detects same-field conflicts between an unsaved Studio draft (`present`) and an incoming
 * source refresh (`incoming`) relative to their shared baseline (`base`).
 */
export function detectRebaseConflicts(
	present: Architecture,
	base: Architecture,
	incoming: Architecture,
	sourceRevision?: string,
): readonly SourceFieldConflict[] {
	if (same(present, base) || same(base, incoming)) {
		return [];
	}
	const { alignedPresent, alignedBase } = alignPresentAndBase(present, base, incoming);
	const baseById = new Map(alignedBase.resources.map(resource => [resource.id, resource]));
	const incomingById = new Map(incoming.resources.map(resource => [resource.id, resource]));
	const conflicts: SourceFieldConflict[] = [];

	for (const mine of alignedPresent.resources) {
		const before = baseById.get(mine.id);
		const after = incomingById.get(mine.id);
		if (before && !after && keptResource(mine, before)) {
			conflicts.push(deletedConflict(undefined, mine, withoutSource(before), resourceTitle(mine, present), resourceDefinition(mine).type, sourceRevision));
		}
		if (!before || !after || !sameResourceType(mine, after) || !sameResourceType(before, after)) {
			continue;
		}
		const resourceLabel = resourceTitle(mine, present);
		const resourceType = resourceDefinition(mine).type;

		for (const prop of EDITABLE_RESOURCE_PROPERTIES) {
			const baseValue = before[prop];
			const studioValue = mine[prop];
			const sourceValue = after[prop];
			if (!same(baseValue, studioValue) && !same(baseValue, sourceValue) && !same(studioValue, sourceValue)) {
				conflicts.push({
					id: `${mine.id}:${prop}`,
					resourceId: mine.id,
					resourceLabel,
					resourceType,
					fieldPath: prop,
					scope: 'property',
					key: prop,
					baseValue: structuredClone(baseValue),
					studioValue: structuredClone(studioValue),
					sourceValue: structuredClone(sourceValue),
					sensitive: isSensitiveConflictField(prop),
					...(sourceRevision ? { sourceRevision } : {}),
				});
			}
		}

		for (const key of Object.keys(mine.localModuleEdits?.values ?? {})) {
			const baseValue = before.localModuleEdits?.values[key];
			const studioValue = mine.localModuleEdits?.values[key];
			const sourceValue = after.localModuleEdits?.values[key];
			if (same(baseValue, studioValue) || same(baseValue, sourceValue) || same(studioValue, sourceValue)) { continue; }
			const fieldPath = 'input.' + key;
			conflicts.push({
				id: mine.id + ':' + fieldPath, resourceId: mine.id, resourceLabel, resourceType, fieldPath, scope: 'input', key,
				baseValue: structuredClone(baseValue), studioValue: structuredClone(studioValue), sourceValue: structuredClone(sourceValue),
				sensitive: isSensitiveConflictField(key), ...(sourceRevision ? { sourceRevision } : {}),
			});
		}

		const settingKeys = new Set([
			...Object.keys(mine.settings),
			...Object.keys(before.settings),
			...Object.keys(after.settings),
		]);
		for (const key of [...settingKeys].sort()) {
			const baseValue = before.settings[key];
			const studioValue = mine.settings[key];
			const sourceValue = after.settings[key];
			if (!same(baseValue, studioValue) && !same(baseValue, sourceValue) && !same(studioValue, sourceValue)) {
				const fieldPath = `settings.${key}`;
				conflicts.push({
					id: `${mine.id}:${fieldPath}`,
					resourceId: mine.id,
					resourceLabel,
					resourceType,
					fieldPath,
					scope: 'setting',
					key,
					baseValue: structuredClone(baseValue),
					studioValue: structuredClone(studioValue),
					sourceValue: structuredClone(sourceValue),
					sensitive: isSensitiveConflictField(fieldPath),
					...(sourceRevision ? { sourceRevision } : {}),
				});
			}
		}

		// Prefix/suffix templates and resource references are stored separately
		// from the literal fields. Compare the original expressions, not their display names.
		const attributes = new Set([before, mine, after].flatMap(item => Object.keys(item.terraformExtras?.attrs ?? {})));
		for (const key of attributes) {
			const baseValue = before.terraformExtras?.attrs[key];
			const studioValue = mine.terraformExtras?.attrs[key];
			const sourceValue = after.terraformExtras?.attrs[key];
			if (same(baseValue, studioValue) || same(baseValue, sourceValue) || same(studioValue, sourceValue)) { continue; }
			const fieldPath = 'expression.' + key;
			conflicts.push({
				id: mine.id + ':' + fieldPath, resourceId: mine.id, resourceLabel, resourceType, fieldPath, scope: 'expression', key,
				baseValue: structuredClone(baseValue), studioValue: structuredClone(studioValue), sourceValue: structuredClone(sourceValue),
				sensitive: isSensitiveConflictField(key), ...(sourceRevision ? { sourceRevision } : {}),
			});
		}

		const bindingKeys = new Set([
			...Object.keys(mine.fieldBindings ?? {}),
			...Object.keys(before.fieldBindings ?? {}),
			...Object.keys(after.fieldBindings ?? {}),
		]);
		for (const key of [...bindingKeys].sort()) {
			const baseValue = before.fieldBindings?.[key];
			const studioValue = mine.fieldBindings?.[key];
			const sourceValue = after.fieldBindings?.[key];
			if (!same(baseValue, studioValue) && !same(baseValue, sourceValue) && !same(studioValue, sourceValue)) {
				const fieldPath = `fieldBindings.${key}`;
				conflicts.push({
					id: `${mine.id}:${fieldPath}`,
					resourceId: mine.id,
					resourceLabel,
					resourceType,
					fieldPath,
					scope: 'binding',
					key,
					baseValue: structuredClone(baseValue),
					studioValue: structuredClone(studioValue),
					sourceValue: structuredClone(sourceValue),
					sensitive: isSensitiveConflictField(fieldPath),
					...(sourceRevision ? { sourceRevision } : {}),
				});
			}
		}
	}

	return [
		...conflicts,
		...detectNamedConflicts('variable', present, base, incoming, sourceRevision),
		...detectNamedConflicts('output', present, base, incoming, sourceRevision),
	];
}

/**
 * `base` with what the files no longer have but the user has not decided about yet. The next
 * refresh then finds the same edit again, and when the block comes back (cut in one file and
 * pasted into another) the edit is merged with it field by field.
 */
export function withUndecided(base: Architecture, conflicts: readonly SourceFieldConflict[]): Architecture {
	const missing = conflicts.filter(conflict => conflict.scope === 'deleted' && !subjectOf(base, conflict));
	if (!missing.length) { return base; }
	const of = <T>(owner?: ConflictOwner) => missing.filter(conflict => conflict.owner === owner).map(conflict => conflict.baseValue as T);
	const variables = of<VariableDefinition>('variable');
	const outputs = of<OutputDefinition>('output');
	return {
		...base,
		resources: [...base.resources, ...of<Resource>()],
		...(variables.length ? { variables: [...base.variables ?? [], ...variables] } : {}),
		...(outputs.length ? { outputs: [...base.outputs ?? [], ...outputs] } : {}),
	};
}

/**
 * The conflicts after a refresh, and the base to rebase the canvas with. `present`, `base` and
 * `conflicts` still have the ids from before the refresh; `rekey` has the new ones.
 */
export function refreshConflicts(conflicts: readonly SourceFieldConflict[], present: Architecture, base: Architecture, incoming: Architecture, sourceRevision?: string, rekey: ReadonlyMap<string, string> = new Map()): { readonly conflicts: readonly SourceFieldConflict[]; readonly base: Architecture } {
	const full = withUndecided(base, conflicts);
	const renamed = createRekeyer(rekey);
	const known = conflicts.map(conflict => conflict.owner || !rekey.has(conflict.resourceId) ? conflict : { ...conflict, resourceId: rekey.get(conflict.resourceId)! });
	return { conflicts: reconcilePendingConflicts(known, renamed(present), renamed(full), incoming, sourceRevision), base: full };
}

/** Conflicts that still need an answer: undo can take back the edit that caused one, and redo brings it back. */
export function openConflicts(conflicts: readonly SourceFieldConflict[], architecture: Architecture): readonly SourceFieldConflict[] {
	const open = conflicts.filter(conflict => {
		const subject = subjectOf(architecture, conflict);
		return !!subject && (conflict.scope === 'deleted' || !same(readConflictValue(subject as Resource, conflict.scope, conflict.key), conflict.sourceValue));
	});
	return open.length === conflicts.length ? conflicts : open;
}

/**
 * The files answer with what Studio saved a moment ago while the user already types the next
 * change. Where they say exactly that, it becomes the base, so it is not taken for somebody
 * else's change.
 */
export function acknowledgeSaved(base: Architecture, saved: Architecture | undefined, incoming: Architecture): Architecture {
	if (!saved) { return base; }
	const settle = <T extends { id: string }>(entries: readonly T[] | undefined, sent: readonly T[] | undefined, files: readonly T[] | undefined, fields: readonly (keyof T)[]) => entries?.map(entry => {
		const mine = sent?.find(item => item.id === entry.id);
		const file = files?.find(item => item.id === entry.id);
		const written = mine && file ? fields.filter(field => same(mine[field], file[field]) && !same(entry[field], file[field])) : [];
		return written.length ? { ...entry, ...Object.fromEntries(written.map(field => [field, file![field]])) } : entry;
	});
	const variables = settle(base.variables, saved.variables, incoming.variables, SAVED_VARIABLE_FIELDS);
	const outputs = settle(base.outputs, saved.outputs, incoming.outputs, SAVED_OUTPUT_FIELDS);
	return { ...base, ...(variables ? { variables } : {}), ...(outputs ? { outputs } : {}) };
}

/**
 * Reconciles existing pending conflicts with a newer incoming refresh:
 * - Updates still-divergent conflicts to the newest `sourceValue` and `sourceRevision`
 * - Drops conflicts that now match Studio's value, whose resource no longer exists, or whose source value is the old one again
 * - Merges in any newly detected same-field conflicts
 */
export function reconcilePendingConflicts(
	existing: readonly SourceFieldConflict[],
	present: Architecture,
	base: Architecture,
	incoming: Architecture,
	sourceRevision?: string,
): readonly SourceFieldConflict[] {
	const { alignedPresent, idRemap } = alignPresentAndBase(present, base, incoming);
	const presentById = new Map(alignedPresent.resources.map(resource => [resource.id, resource]));
	const incomingById = new Map(incoming.resources.map(resource => [resource.id, resource]));
	const merged = new Map<string, SourceFieldConflict>();

	for (const prior of existing) {
		// `withUndecided` puts these in `base`, so they are found again below.
		if (prior.scope === 'deleted') { continue; }
		if (prior.owner) {
			const mine = subjectOf(present, prior) as Named | undefined;
			const after = subjectOf(incoming, prior) as Named | undefined;
			const studioValue = mine?.[prior.key as keyof Named];
			const sourceValue = after?.[prior.key as keyof Named];
			if (mine && after && !same(studioValue, sourceValue)) {
				merged.set(prior.id, { ...prior, resourceLabel: mine.name, studioValue: structuredClone(studioValue), sourceValue: structuredClone(sourceValue), sensitive: prior.sensitive || !!after.sensitive, ...(sourceRevision ? { sourceRevision } : {}) });
			}
			continue;
		}
		const nextResourceId = idRemap.get(prior.resourceId) ?? prior.resourceId;
		const mine = presentById.get(nextResourceId);
		const after = incomingById.get(nextResourceId);
		if (!mine || !after) {
			continue;
		}
		const studioValue = readConflictValue(mine, prior.scope, prior.key);
		const sourceValue = readConflictValue(after, prior.scope, prior.key);
		if (same(studioValue, sourceValue)) {
			continue;
		}
		const id = `${nextResourceId}:${prior.fieldPath}`;
		merged.set(id, {
			...prior,
			id,
			resourceId: nextResourceId,
			resourceLabel: resourceTitle(mine, present),
			studioValue: structuredClone(studioValue),
			sourceValue: structuredClone(sourceValue),
			...(sourceRevision ? { sourceRevision } : {}),
		});
	}

	for (const fresh of detectRebaseConflicts(present, base, incoming, sourceRevision)) {
		merged.set(fresh.id, { ...fresh, baseValue: merged.get(fresh.id)?.baseValue ?? fresh.baseValue });
	}

	// The files say again what they said before the edit, so only the user changed it. This happens on
	// every refresh: the graph names a resource by its Terraform name until the values of the files follow.
	return [...merged.values()].filter(conflict => conflict.scope === 'deleted' || !same(conflict.baseValue, conflict.sourceValue));
}

/**
 * Applies chosen `Use Source` conflict resolutions onto `architecture` in one immutable step.
 * Unrelated fields and resources are untouched.
 */
export function applyConflictResolutions(
	architecture: Architecture,
	conflicts: readonly SourceFieldConflict[],
): Architecture {
	if (!conflicts.length) {
		return architecture;
	}
	const deleted = conflicts.filter(conflict => conflict.scope === 'deleted' && subjectOf(architecture, conflict));
	if (deleted.length) {
		const gone = (owner?: ConflictOwner) => new Set(deleted.filter(conflict => conflict.owner === owner).map(conflict => conflict.resourceId));
		const resources = gone();
		const variables = gone('variable');
		const outputs = gone('output');
		// The same way out as when the files delete something that was not edited.
		architecture = rebaseSnapshot(architecture, architecture, {
			...architecture,
			resources: architecture.resources.filter(resource => !resources.has(resource.id)),
			...(architecture.variables ? { variables: architecture.variables.filter(variable => !variables.has(variable.id)) } : {}),
			...(architecture.outputs ? { outputs: architecture.outputs.filter(output => !outputs.has(output.id)) } : {}),
		});
	}
	const settle = <T extends Named>(owner: ConflictOwner, entries: readonly T[] | undefined): T[] | undefined => {
		const mine = conflicts.filter(conflict => conflict.owner === owner && conflict.scope !== 'deleted');
		return entries && mine.length ? entries.map(entry => {
			const values = mine.filter(conflict => conflict.resourceId === entry.id).map(conflict => [conflict.key, structuredClone(conflict.sourceValue)] as const);
			if (!values.length) { return entry; }
			const next = { ...entry, ...Object.fromEntries(values) } as T;
			for (const [key, value] of values) { if (value === undefined) { delete next[key as keyof T]; } }
			return next;
		}) : undefined;
	};
	const variables = settle<VariableDefinition>('variable', architecture.variables);
	const outputs = settle<OutputDefinition>('output', architecture.outputs);
	if (variables || outputs) { architecture = { ...architecture, ...(variables ? { variables } : {}), ...(outputs ? { outputs } : {}) }; }
	const byResource = new Map<string, SourceFieldConflict[]>();
	for (const conflict of conflicts) {
		if (conflict.owner || conflict.scope === 'deleted') { continue; }
		const list = byResource.get(conflict.resourceId) ?? [];
		list.push(conflict);
		byResource.set(conflict.resourceId, list);
	}
	let changed = false;
	const resources = architecture.resources.map(resource => {
		const items = byResource.get(resource.id);
		if (!items?.length) {
			return resource;
		}
		let next: Resource = {
			...resource,
			settings: { ...resource.settings },
			...(resource.fieldBindings ? { fieldBindings: { ...resource.fieldBindings } } : {}),
		};
		for (const item of items) {
			const currentValue = readConflictValue(next, item.scope, item.key);
			if (same(currentValue, item.sourceValue)) {
				continue;
			}
			changed = true;
			if (item.scope === 'setting') {
				if (item.sourceValue === undefined) {
					delete next.settings[item.key];
				} else {
					next.settings[item.key] = structuredClone(item.sourceValue) as Resource['settings'][string];
				}
			} else if (item.scope === 'input') {
				const values = { ...next.localModuleEdits?.values };
				if (item.sourceValue === undefined) { delete values[item.key]; }
				else { values[item.key] = structuredClone(item.sourceValue) as typeof values[string]; }
				next.localModuleEdits = Object.keys(values).length ? { source: next.settings.Source, values } : undefined;
			} else if (item.scope === 'expression') {
				const attrs = { ...next.terraformExtras?.attrs };
				if (item.sourceValue === undefined) { delete attrs[item.key]; }
				else { attrs[item.key] = structuredClone(item.sourceValue) as typeof attrs[string]; }
				const blocks = next.terraformExtras?.blocks ?? [];
				next = { ...next, terraformExtras: Object.keys(attrs).length || blocks.length ? { attrs, blocks } : undefined };
			} else if (item.scope === 'binding') {
				const bindings: Record<string, VariableBinding> = { ...(next.fieldBindings ?? {}) };
				if (item.sourceValue === undefined) {
					delete bindings[item.key];
				} else {
					bindings[item.key] = structuredClone(item.sourceValue) as VariableBinding;
				}
				next = Object.keys(bindings).length
					? { ...next, fieldBindings: bindings }
					: (() => { const copy = { ...next }; delete copy.fieldBindings; return copy; })();
			} else {
				const prop = item.key as EditableResourceProperty;
				const record = next as unknown as Record<string, unknown>;
				if (item.sourceValue === undefined) {
					delete record[prop];
				} else {
					record[prop] = structuredClone(item.sourceValue);
				}
			}
		}
		return next;
	});
	return changed ? { ...architecture, resources } : architecture;
}
