/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pure same-field source conflict detection, secret-safe formatting, reconciliation across
// newer refreshes, and resolution patch application (M4 Studio T10). Zero React/DOM imports.

import type { Architecture, Resource } from './model.ts';
import type { VariableBinding } from './fieldBindings.ts';
import { resourceDefinition } from './fixture.ts';
import { buildIdentityIdRemap, remapArchitectureIds, same, sameResourceType } from './historyRebase.ts';
import { resourceTitle } from './resourceNaming.ts';

export type ConflictFieldScope = 'property' | 'setting' | 'binding';

export interface SourceFieldConflict {
	readonly id: string;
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

function readConflictValue(resource: Resource, scope: ConflictFieldScope, key: string): unknown {
	if (scope === 'setting') {
		return resource.settings[key];
	}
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

	return conflicts;
}

/**
 * Reconciles existing pending conflicts with a newer incoming refresh:
 * - Updates still-divergent conflicts to the newest `sourceValue` and `sourceRevision`
 * - Drops conflicts that now match Studio's value or whose resource no longer exists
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
		merged.set(fresh.id, fresh);
	}

	return [...merged.values()];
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
	const byResource = new Map<string, SourceFieldConflict[]>();
	for (const conflict of conflicts) {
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
