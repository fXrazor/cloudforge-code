import { memberShape, moduleShape, nestedIssue } from './moduleShape.ts';
import { bindingKey, type VariableBinding, type ResourceRefEntry } from './fieldBindings.ts';
import { inputKey } from './readyModules.ts';
import type { Resource } from './model.ts';
import type { HostModuleInspection, HostModuleVariable } from './webviewBridge.ts';
import type { FileResourceValues } from './resourceValues.ts';
import { isSensitiveProperty } from '../../src/canvas/sensitiveNames.ts';

export type LocalValue = string | boolean | { json: string } | VariableBinding | ResourceRefEntry;

export const localKey = (name: string) => bindingKey({ kind: 'setting', name: inputKey(name) });

export function validInput(name: string) {
	return /^[A-Za-z_][\w-]{0,127}$/.test(name) && !['source', 'version', 'providers', 'depends_on', 'count', 'for_each', 'lifecycle', 'locals', 'provider', '__proto__', 'constructor', 'prototype'].includes(name) && !isSensitiveProperty(name);
}

export function inputAccess(resource: Resource, inspection: HostModuleInspection, revision: string | undefined, caller: FileResourceValues | undefined, field: HostModuleVariable) {
	const label = resource.terraformName ?? resource.name;
	if (!inspection.directBindings) { return 'This inspection has no field mappings. Inputs are read-only.'; }
	if (resource.kind !== 'module' || inspection.status !== 'local' || inspection.sourceKind !== 'local' ||
		!inspection.moduleRevision || inspection.graph?.sourceRevision !== inspection.moduleRevision ||
		inspection.graph.status !== 'complete' || !revision || inspection.callerRevision !== revision ||
		inspection.modulePath.length !== 1 || inspection.modulePath[0] !== label ||
		resource.settings.Source !== inspection.source || caller?.address !== 'module.' + label ||
		caller.attributes.source?.kind !== 'literal' || caller.attributes.source.value !== inspection.source) {
		return 'Refresh the inspection after saving the module call.';
	}

	if (!inspection.variables.includes(field) || !validInput(field.name) || field.sensitive) { return 'Protected input. Edit in Terraform.'; }
	const shape = moduleShape(field.typeExpr);
	if (!shape) { return 'Edit this type in Terraform.'; }
	const uses = inspection.directBindings.filter(item => item.input === field.name);
	if (!uses.length) { return 'No verified direct field mapping.'; }
	if (uses.some(use => use.path.split('.').some(part => isSensitiveProperty(part)))) { return 'Protected child field.'; }
	if (uses.some(use => !memberShape(shape, use.inputPath))) { return 'Unknown input member. Edit in Terraform.'; }
	const existing = caller.attributes[field.name];
	if (existing || inspection.passedInputs.includes(field.name)) {
		if (existing?.kind !== 'literal' || nestedIssue(JSON.stringify(existing.value), shape)) {
			return 'Existing expression or protected value. Edit in Terraform.';
		}
	}
	return undefined;
}

export function inputPatch(resource: Resource, name: string, value: LocalValue | undefined) {
	const source = resource.settings.Source;
	const values = { ...(resource.localModuleEdits?.source === source ? resource.localModuleEdits?.values : {}) };
	const key = localKey(name);
	const resourceRefs = { ...resource.resourceRefs };
	const fieldBindings = { ...resource.fieldBindings };
	delete resourceRefs[key];
	delete fieldBindings[key];
	if (value === undefined) {
		delete values[name];
	} else if (typeof value === 'object' && 'json' in value) {
		values[name] = { literal: JSON.parse(value.json) };
	} else if (typeof value === 'object') {
		// The normal field bindings own IDs, dependency checks and variable renames.
		values[name] = null;
		if ('resourceId' in value) { resourceRefs[key] = { refs: [value] }; }
		else { fieldBindings[key] = value; }
	} else {
		values[name] = value;
	}
	return {
		localModuleEdits: Object.keys(values).length ? { source, values } : undefined,
		resourceRefs: Object.keys(resourceRefs).length ? resourceRefs : undefined,
		fieldBindings: Object.keys(fieldBindings).length ? fieldBindings : undefined,
	};
}

type Uses = NonNullable<HostModuleInspection['directBindings']>;

export function affectedResources(uses: Uses) {
	return [...new Set(uses.map(use => use.address))].sort();
}

/** A staged edit is deliberately outside the architecture, autosave and Undo history. */
export function inputDecision(field: HostModuleVariable, uses: Uses, next: LocalValue | undefined, approved = false) {
	const shape = moduleShape(field.typeExpr);
	if (!shape || field.sensitive || !validInput(field.name) || !uses.length || uses.some(use => use.input !== field.name || !memberShape(shape, use.inputPath))) { return { error: 'Refresh the inspection.', commit: false }; }
	const issue = next && typeof next === 'object' && 'json' in next ? nestedIssue(next.json, shape) : undefined;
	return { error: issue, commit: !issue && (approved || affectedResources(uses).length === 1) };
}
