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
	if (!uses.length) { return 'No verified field mapping.'; }
	if (!uses.some(reversible)) { return 'The child computes this value. Edit the caller in Terraform.'; }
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

type Binding = NonNullable<HostModuleInspection['directBindings']>[number];
export type InputUse = Omit<Binding, 'mode'> & { mode?: Binding['mode'] | 'downstream' };
type Uses = readonly InputUse[];

export function reversible(use: InputUse) {
	return use.mode === undefined || use.mode === 'alias';
}

export function formatUse(use: InputUse) {
	if (use.mode === 'downstream') { return 'Depends on an affected resource'; }
	if (use.mode === 'lookup') { return use.path + ' (calculated lookup, read-only)'; }
	if (use.mode === 'expression') { return use.path + ' (derived expression, read-only)'; }
	const suffix = use.inputPath?.map(part => typeof part === 'number' ? '[' + part + ']' : '.' + part).join('') ?? '';
	return use.input + suffix + (use.mode === 'alias' ? ' via local' : '') + ' → ' + use.path;
}

/** The host normalises child edges into provider-to-consumer order. Follow
 * references through intermediate nodes, without treating them as writable. */
export function reviewUses(inspection: HostModuleInspection, input: string): InputUse[] {
	const uses: InputUse[] = inspection.directBindings?.filter(item => item.input === input) ?? [];
	const graph = inspection.graph;
	if (!graph || !uses.length) { return uses; }
	const addresses = new Set(uses.map(use => use.address));
	const edges = new Map<string, string[]>();
	for (const edge of graph.edges) {
		if (!['reference', 'explicit'].includes(edge.kind.toLowerCase())) { continue; }
		const list = edges.get(edge.fromId) ?? [];
		list.push(edge.toId);
		edges.set(edge.fromId, list);
	}
	const visited = new Set(graph.nodes.filter(node => node.kind === 'resource' && addresses.has(node.resourceType + '.' + node.name)).map(node => node.id));
	for (const id of visited) {
		for (const target of edges.get(id) ?? []) { visited.add(target); }
	}
	for (const node of graph.nodes) {
		if (node.kind !== 'resource' || !visited.has(node.id)) { continue; }
		const address = node.resourceType + '.' + node.name;
		if (!addresses.has(address)) {
			uses.push({ input, address, mode: 'downstream', path: '' });
			addresses.add(address);
		}
	}
	return uses;
}

export function affectedResources(uses: Uses) {
	return [...new Set(uses.map(use => use.address))].sort();
}

/** A staged edit is deliberately outside the architecture, autosave and Undo history. */
export function inputDecision(field: HostModuleVariable, uses: Uses, next: LocalValue | undefined, approved = false) {
	const shape = moduleShape(field.typeExpr);
	if (!shape || field.sensitive || !validInput(field.name) || !uses.some(reversible) || uses.some(use => use.input !== field.name || !memberShape(shape, use.inputPath))) { return { error: 'Refresh the inspection.', commit: false }; }
	const issue = next && typeof next === 'object' && 'json' in next ? nestedIssue(next.json, shape, uses.map(use => use.inputPath ?? [])) : undefined;
	return { error: issue, commit: !issue && (approved || affectedResources(uses).length === 1) };
}
