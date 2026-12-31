import { bindingKey, type VariableBinding, type ResourceRefEntry } from './fieldBindings.ts';
import { inputKey } from './readyModules.ts';
import type { Resource } from './model.ts';
import type { HostModuleInspection, HostModuleVariable } from './webviewBridge.ts';
import type { FileResourceValues } from './resourceValues.ts';
import { isSensitiveProperty } from '../../src/canvas/sensitiveNames.ts';

export type LocalValue = string | boolean | VariableBinding | ResourceRefEntry;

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
	if (field.typeExpr !== 'string' && field.typeExpr !== 'bool') { return 'Edit this type in Terraform.'; }
	const uses = inspection.directBindings.filter(item => item.input === field.name);
	if (!uses.length) { return 'No verified direct field mapping.'; }
	if (uses.some(use => use.path.split('.').some(part => isSensitiveProperty(part)))) { return 'Protected child field.'; }
	if (new Set(uses.map(item => item.address)).size > 1) { return 'Shared input. Review affected resources in Terraform.'; }
	const existing = caller.attributes[field.name];
	if (existing || inspection.passedInputs.includes(field.name)) {
		if (existing?.kind !== 'literal' || typeof existing.value !== (field.typeExpr === 'bool' ? 'boolean' : 'string')) {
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
