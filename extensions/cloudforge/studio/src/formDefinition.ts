import { moduleFor, inputKey } from './readyModules.ts';
import { schemaKey } from './liveSchema.ts';
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { Architecture, Resource, ResourceBlock } from './model.ts';
import { getDataDef, getDef, type AttrDef } from './cloudlab-core/catalog/index.ts';
import { resourceDefinition } from './fixture.ts';
import { bindingKey, bindingTarget, fieldDefinition, fieldPath, fieldTargetPath, resourceRefBindingIssue, variableBindingIssue, hasRefBinding, type FieldTarget } from './fieldBindings.ts';
import { inheritedReference } from './resourceHierarchy.ts';
import { liveSchemaAttributes, liveSchemaBlocks, type LiveSchemaMap } from './liveSchema.ts';
import { dynamicBlockConfigured, extraFieldValue, setOnlyInFile } from './additionalTerraform.ts';
import { formatIssue, limitIssue, listed, looksLikeExpression, oneOfIssues } from './providerRules.ts';
import { literalIssue } from '../../src/canvas/literalSchema.ts';

export interface BlockDefinition {
	type: string;
	label: string;
	max: number;
	min?: number;
	fields: Record<string, string>;
	children: BlockDefinition[];
	required?: boolean;
	deprecated?: boolean;
	description?: string;
	helpUrl?: string;
	attributes?: AttrDef[];
}

export function blockDefinitions(attributes: AttrDef[]): BlockDefinition[] {
	return attributes.filter(attribute => attribute.type === 'block').map(attribute => ({
		type: attribute.name, label: attribute.name.replaceAll('_', ' '), max: attribute.maxItems && attribute.maxItems > 0 ? attribute.maxItems : attribute.repeat ? Infinity : 1,
		required: attribute.required, description: attribute.description, helpUrl: attribute.helpUrl, min: attribute.minItems,
		attributes: attribute.children?.filter(child => child.type !== 'block' && !child.readOnly) ?? [],
		fields: Object.fromEntries((attribute.children ?? []).filter(child => child.type !== 'block' && child.default !== undefined).map(child => [child.name, typeof child.default === 'string' ? child.default : JSON.stringify(child.default)])),
		children: blockDefinitions(attribute.children ?? [])
	}));
}

/** How many of a block the provider requires (min_items, or 1 for a required block). */
export const requiredBlockCount = (definition: BlockDefinition): number => definition.min ?? (definition.required ? 1 : 0);

/** The blocks a new resource starts with: every required block (and the required blocks inside it), with schema defaults. */
export function requiredBlockInstances(definitions: readonly BlockDefinition[], newId: () => string = () => crypto.randomUUID()): ResourceBlock[] {
	return definitions.flatMap(definition => Array.from({ length: Math.min(requiredBlockCount(definition), 8) }, () => ({ id: newId(), type: definition.type, values: { ...definition.fields }, blocks: requiredBlockInstances(definition.children, newId) })));
}

/** Merge live version-matched Rust FormSchema, curated metadata, and imported primitive descriptors. */
export function editableFields(resource: Resource, liveSchemas?: LiveSchemaMap): AttrDef[] {
	const typeName = resourceDefinition(resource).type;
	const dataDef = resource.blockKind === 'data' ? getDataDef(typeName) : undefined;
	const curated = (resource.blockKind === 'data' ? dataDef : getDef(typeName))?.attributes.filter(field => field.type !== 'block' && !field.readOnly) ?? [];
	const live = liveSchemas?.[schemaKey(typeName, resource.blockKind)];
	const base = live ? liveSchemaAttributes(live, curated) : curated;
	const fields = new Map(base.map(field => [field.name, field]));
	// Provider catalogue fields fill the gaps; a required one is kept even beside a curated definition (Form Build Terraform).
	for (const field of live ? [] : (resource.blockKind === 'data' ? dataDef : getDef(typeName))?.schemaVersion ? (resource.catalogue?.fields ?? []).filter(item => item.required) : resource.catalogue?.fields ?? []) {
		if (!fields.has(field.name)) { fields.set(field.name, { ...field, description: field.description ?? '' }); }
	}
	// The catalogue describes the resource. A data source without its own schema cannot reuse resource required flags.
	return resource.blockKind === 'data' && !live && !dataDef ? [...fields.values()].map(field => ({ ...field, required: false })) : [...fields.values()];
}

/** Local shape checks only. Expressions and provider constraints require Terraform. */
export function fieldIssue(value: string, attribute?: AttrDef): string | undefined {
	if (!value.trim()) { return attribute?.required ? 'Required value' : undefined; }
	if (/^var\.[A-Za-z_][A-Za-z0-9_-]*$/.test(value)) { return undefined; }
	if (attribute?.type === 'number' && !Number.isFinite(Number(value))) { return 'Enter a finite number'; }
	if (attribute?.type === 'bool' && !['true', 'false'].includes(value)) { return 'Choose true or false'; }
	if (attribute?.options?.length && !listed(value, attribute.options, attribute.anyCase)) { return 'Choose a listed value'; }
	if (attribute) { const issue = limitIssue(value, attribute); if (issue) { return issue; } }
	if (attribute?.format) { const issue = formatIssue(value, attribute); if (issue) { return issue; } }
	if (attribute?.itemOptions?.length && attribute.type === 'list') { try { const parsed: unknown = JSON.parse(value); if (Array.isArray(parsed)) { const wrong = parsed.find(item => typeof item === 'string' && !looksLikeExpression(item) && !listed(item, attribute.itemOptions!, attribute.anyCase)); if (wrong !== undefined) { return 'Each item must be one of ' + attribute.itemOptions.join(', '); } } } catch { /* the list check below reports it */ } }
	if (attribute?.type === 'json') { try { return literalIssue(JSON.parse(value), attribute.literalShape); } catch { return 'Enter a JSON value'; } }
	if (attribute?.type === 'list' || attribute?.type === 'map') {
		try { const parsed: unknown = JSON.parse(value); if (attribute.type === 'list' ? !Array.isArray(parsed) : !parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { return 'Enter a JSON ' + (attribute.type === 'list' ? 'array' : 'object'); } const issue = literalIssue(parsed, attribute.literalShape); if (issue) { return issue; } }
		catch { return 'Enter a JSON ' + (attribute.type === 'list' ? 'array' : 'object'); }
	}
	return undefined;
}

/**
 * Resolves the setting key(s) on `resource` that map to Terraform attribute `attrName` via
 * `fieldTargetPath` (for example `'Size'` -> `'size'`, `'Tier'` -> `'account_tier'`,
 * `'Address space'` -> `'address_space'`), including variable and resource-reference bindings.
 */
export function settingStateForAttribute(resource: Resource, attrName: string): { readonly name: string; readonly value: string; readonly bound: boolean; readonly hasExtra: boolean } {
	const names = new Set<string>([attrName]);
	for (const name of Object.keys(resource.settings)) {
		if (fieldTargetPath(resource, { kind: 'setting', name }).join('.') === attrName) { names.add(name); }
	}
	for (const key of [...Object.keys(resource.fieldBindings ?? {}), ...Object.keys(resource.resourceRefs ?? {})]) {
		const target = bindingTarget(key);
		if (target?.kind === 'setting' && fieldTargetPath(resource, target).join('.') === attrName) { names.add(target.name); }
	}
	let bound = false;
	let hasExtra = false;
	let chosenName = attrName;
	let chosenValue = resource.settings[attrName] ?? '';
	for (const name of names) {
		const target: FieldTarget = { kind: 'setting', name };
		const key = bindingKey(target);
		if (resource.fieldBindings?.[key] || hasRefBinding(resource.resourceRefs?.[key])) { bound = true; chosenName = name; }
		if (extraFieldValue(resource, target) !== undefined) { hasExtra = true; }
		const val = resource.settings[name];
		if (val !== undefined && val.trim() !== '' && !chosenValue.trim()) {
			chosenName = name;
			chosenValue = val;
		}
	}
	return { name: chosenName, value: chosenValue, bound, hasExtra };
}

function normalizeFormValue(resource: Resource, raw: string, field: AttrDef): string {
	let value = raw;
	if (!resource.catalogue && field.type === 'list' && value && !value.startsWith('[')) { value = JSON.stringify([value]); }
	if (field.type === 'bool' && ['Enabled', 'Disabled'].includes(value)) { value = value === 'Enabled' ? 'true' : 'false'; }
	return value;
}

export function resourceFormIssues(resource: Resource, variables?: import('./variables.ts').VariableDefinition[], architecture?: Architecture, liveSchemas?: LiveSchemaMap): string[] {
	const issues: string[] = [];
	const module = moduleFor(resource);
	if (module) {
		for (const [name, input] of Object.entries(module.inputs)) {
			const key = inputKey(name);
			const id = bindingKey({ kind: 'setting', name: key });
			const ref = resource.resourceRefs?.[id]?.refs[0];
			if (ref && architecture && !architecture.resources.some(r => r.id === ref.resourceId)) {
				issues.push(name + ': The referenced resource is missing.');
			} else if (input.required && !ref && !resource.settings[key] && !resource.setInFile?.includes(id)) {
				issues.push(name + ': A value is required.');
			}
		}
		return issues;
	}
	for (const [key, binding] of Object.entries(resource.fieldBindings ?? {})) { const target = bindingTarget(key); const issue = variableBindingIssue(binding, variables ?? [], target ? fieldDefinition(resource, target, liveSchemas) : undefined); if (issue) { issues.push((target?.kind === 'setting' || target?.kind === 'block' ? target.name : target?.kind ?? 'Field') + ': ' + issue); } }
	for (const [key, binding] of Object.entries(resource.resourceRefs ?? {})) { const target = bindingTarget(key); const issue = resourceRefBindingIssue(binding, architecture, resource, target ? fieldDefinition(resource, target, liveSchemas) : undefined); if (issue) { issues.push((target?.kind === 'setting' || target?.kind === 'block' ? target.name : target?.kind ?? 'Field') + ': ' + issue); } }
	if (resource.catalogue || liveSchemas?.[schemaKey(resourceDefinition(resource).type, resource.blockKind)]) {
		for (const field of editableFields(resource, liveSchemas)) {
			if (['name', 'location', 'region'].includes(field.name)) { continue; }
			if (setOnlyInFile(resource, field.name)) { continue; }
			if (architecture && inheritedReference(architecture, resource, [field.name])) { continue; }
			const state = settingStateForAttribute(resource, field.name);
			if (state.hasExtra || state.bound) { continue; }
			const issue = fieldIssue(normalizeFormValue(resource, state.value, field), field);
			if (issue) { issues.push(field.name + ': ' + issue); }
		}
	}
	const visit = (blocks: ResourceBlock[], definitions: BlockDefinition[], path: string, parentBlockId?:string) => {
		for (const definition of definitions) {
			const matching = blocks.filter(block => block.type === definition.type);
			if (matching.length < (definition.min ?? (definition.required ? 1 : 0)) && !dynamicBlockConfigured(resource,definition.type,parentBlockId)) { issues.push(path + definition.type + ': Required block count ' + (definition.min ?? 1)); }
			if (matching.length > definition.max) { issues.push(path + definition.type + ': Too many blocks'); }
			matching.forEach((block, index) => {
				const prefix = path + definition.type + '[' + (index + 1) + '].';
				for (const field of definition.attributes ?? []) {
					const valueKey = Object.hasOwn(block.values, field.name) && block.values[field.name].trim() !== ''
						? field.name
						: Object.keys(block.values).find(name => fieldPath(name).join('.') === field.name && block.values[name].trim() !== '')
							?? Object.keys(block.values).find(name => fieldPath(name).join('.') === field.name)
							?? field.name;
					const target: FieldTarget = { kind: 'block', blockId: block.id, name: valueKey };
					if (extraFieldValue(resource, target) !== undefined || extraFieldValue(resource, { kind: 'block', blockId: block.id, name: field.name }) !== undefined || setOnlyInFile(resource, field.name, block.id)) { continue; }
					if (architecture && inheritedReference(architecture, resource, fieldTargetPath(resource, target), block.id)) { continue; }
					const key = bindingKey(target);
					const rawKey = bindingKey({ kind: 'block', blockId: block.id, name: field.name });
					const bound = !!(resource.fieldBindings?.[key] || resource.fieldBindings?.[rawKey] || hasRefBinding(resource.resourceRefs?.[key]) || hasRefBinding(resource.resourceRefs?.[rawKey]));
					const issue = bound ? undefined : fieldIssue(normalizeFormValue(resource, block.values[valueKey] ?? '', field), field);
					if (issue) { issues.push(prefix + field.name + ': ' + issue); }
				}
				visit(block.blocks, definition.children, prefix, block.id);
			});
		}
	};
	visit(resource.blocks, additionalBlocks(resource, liveSchemas), '');
	// Pick-one groups the provider enforces in code (networks and subnets get a friendlier message from networkAddressing).
	// They are learnt for resources: a data source of the same type asks for other arguments.
	const typeName = resourceDefinition(resource).type;
	if (resource.blockKind !== 'data') { issues.push(...oneOfIssues(resource, typeName, typeName === 'azurerm_virtual_network' || typeName === 'azurerm_subnet')); }
	return issues;
}

/** Prefer live version-matched Rust FormSchema when connected; fall back to curated bundled definitions. */
export function additionalBlocks(resource: Resource, liveSchemas?: LiveSchemaMap): BlockDefinition[] {
	const typeName = resourceDefinition(resource).type;
	const schema = resource.blockKind === 'data' ? getDataDef(typeName) : getDef(typeName);
	const live = liveSchemas?.[schemaKey(typeName, resource.blockKind)];
	if (live) {
		return liveSchemaBlocks(live, schema?.attributes ?? []).filter(block => !(block.type === 'default_node_pool' && Object.hasOwn(resource.settings, 'Node count')));
	}
	if (schema) {
		// The sample cluster already represents its default pool through shared settings.
		return blockDefinitions(schema.attributes).filter(block => !(block.type === 'default_node_pool' && Object.hasOwn(resource.settings, 'Node count')));
	}
	if (resource.provider !== 'azure') { return []; }
	switch (resource.kind) {
		case 'cluster':
			return [{
				type: 'network_profile', label: 'Network Profile', max: 1,
				fields: { 'Network plugin': 'azure', 'Service CIDR': '10.30.0.0/16' },
				children: [{
					type: 'load_balancer_profile', label: 'Load Balancer Profile', max: 1,
					fields: { 'Managed outbound IP count': '1' }, children: []
				}]
			}];
		case 'network':
			return [{ type: 'subnet', label: 'Subnet', max: 8, fields: { 'Subnet name': 'snet-new', 'Address prefix': '10.20.2.0/24' }, children: [] }];
		case 'storage':
			return [{ type: 'blob_properties', label: 'Blob Properties', max: 1, fields: { 'Versioning enabled': 'true' }, children: [] }];
		case 'gateway':
			return [{ type: 'backend_address_pool', label: 'Backend Address Pool', max: 8, fields: { 'Pool name': 'backend', 'IP address': '10.20.1.4' }, children: [] }];
		default:
			return [];
	}
}
