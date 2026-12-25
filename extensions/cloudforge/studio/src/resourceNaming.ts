/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// Three names per resource. The name in the cloud, the Terraform identifier in code (made from that name), and a display
// name that someone may type for the canvas. Only the display name can change without a cloud rebuilding the resource.

import type { Architecture, Resource } from './model.ts';
import type { VariableDefinition } from './variables.ts';
import { extraFieldValue, valueText } from './additionalTerraform.ts';
import { getDef } from './cloudlab-core/catalog/index.ts';
import { fieldExpression } from './fieldBindings.ts';
import { resourceDefinition } from './fixture.ts';
import { terraformIdentifier } from './resourceHierarchy.ts';
import { expressionPreview } from './terraformExpression.ts';

/** The Terraform identifier for a cloud name, as HashiCorp's style guide writes them (`rg-App 1` becomes `rg_app_1`). */
export function identifierFromName(name: string): string {
	const cleaned = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
	if (!cleaned) {
		return 'resource';
	}
	return /^[a-z]/.test(cleaned) ? cleaned : '_' + cleaned;
}

/** The identifier for a cloud name that no other block of the same type has. */
function freeIdentifier(resource: Resource, name: string, others: readonly Resource[]): string {
	const type = resourceDefinition(resource).type;
	const taken = new Set(others
		.filter(item => item.id !== resource.id && item.blockKind === resource.blockKind && resourceDefinition(item).type === type)
		.map(item => terraformIdentifier(item)));
	const base = identifierFromName(name);
	let candidate = base;
	for (let index = 2; taken.has(candidate); index++) {
		candidate = base + '_' + index;
	}
	return candidate;
}

/** A new resource with its identifier. One that already has an identifier keeps it. */
export function withIdentifier(resource: Resource, others: readonly Resource[]): Resource {
	return resource.terraformName ? resource : { ...resource, terraformName: freeIdentifier(resource, resource.name, others) };
}

/** Whether the identifier was made from the name, now or by an earlier version that kept hyphens and capitals. */
function followsName(resource: Resource): boolean {
	const identifier = resource.terraformName?.replace(/_\d+$/, '');
	return !identifier || [resource.name, resource.name.replace(/[-_ ]\d+$/, '')].some(name =>
		identifier === identifierFromName(name) || identifier === terraformIdentifier({ ...resource, name, terraformName: undefined }));
}

/**
 * The patch for a name edit. While a resource is not yet in the Terraform files and its
 * identifier still follows its name, the identifier follows the new name (kept unique per type).
 * Once saved, or after someone set the identifier by hand, only the name changes.
 */
export function namePatch(resource: Resource, name: string, architecture: Pick<Architecture, 'resources'> | undefined, sourceBacked: boolean): Pick<Resource, 'name'> & Partial<Pick<Resource, 'terraformName' | 'settings'>> {
	const settings = settingName(resource) === undefined ? undefined : { ...resource.settings };
	delete settings?.name;
	return {
		name,
		...(sourceBacked || !followsName(resource) ? {} : { terraformName: freeIdentifier(resource, name, architecture?.resources ?? []) }),
		...(settings ? { settings } : {})
	};
}

/** A name kept among the settings by an earlier version. It is the one the code uses, until the next rename drops it. */
function settingName(resource: Resource): string | undefined {
	return hasNameArgument(resource) ? resource.settings.name : undefined;
}

/** Whether the block has a `name` argument of its own. A role assignment or an association has none. */
export function hasNameArgument(resource: Resource): boolean {
	const type = resourceDefinition(resource).type;
	if (resource.kind === 'module' || resource.blockKind === 'data' || type === 'azurerm_role_assignment' || type.startsWith('azuread_')) { return false; }
	const def = getDef(type);
	return def ? def.attributes.some(attr => attr.name === 'name' && !attr.readOnly) : !resource.catalogue?.fields.length || resource.catalogue.fields.some(field => field.name === 'name');
}

/** The Terraform expression that sets the name, when it is not plain text. */
export function nameExpression(resource: Resource, variables?: readonly VariableDefinition[]): string | undefined {
	return fieldExpression(resource, { kind: 'name' }, variables as VariableDefinition[] | undefined) ?? valueText(extraFieldValue(resource, { kind: 'name' }));
}

/** Arguments that hold the cloud name of types without a `name`. */
const otherNameArguments = ['name', 'display_name', 'bucket', 'function_name', 'identifier', 'cluster_identifier'];
const plainText = (value: string | undefined) => value?.trim() && !/[$%]\{|^(?:var|local|data|module|each|count)\./.test(value) ? value.trim() : undefined;

/** The name in the cloud, or the Terraform identifier when the resource has none or it is not known before a plan. */
export function cloudName(resource: Resource, variables?: readonly VariableDefinition[]): string {
	const expression = nameExpression(resource, variables);
	if (expression) { return expressionPreview(expression, variables) || terraformIdentifier(resource); }
	if (hasNameArgument(resource)) { return plainText(settingName(resource)) ?? (resource.name || terraformIdentifier(resource)); }
	if (resource.kind !== 'module') {
		for (const argument of otherNameArguments) {
			const value = plainText(resource.settings[argument]);
			if (value) { return value; }
		}
		// The AWS console shows the Name tag of a network, a subnet or an instance.
		try {
			const tag = resource.settings.tags ? (JSON.parse(resource.settings.tags) as { Name?: unknown } | null)?.Name : undefined;
			const value = typeof tag === 'string' ? plainText(tag) : undefined;
			if (value) { return value; }
		} catch { /* tags written as an expression */ }
	}
	return terraformIdentifier(resource);
}

const titles = new WeakMap<Resource, { readonly variables: readonly VariableDefinition[] | undefined; readonly title: string }>();

/**
 * The name a resource is shown with, everywhere: its display name if someone typed one, otherwise its name in the cloud.
 */
export function resourceTitle(resource: Resource, architecture?: Pick<Architecture, 'variables'>): string {
	const variables = architecture?.variables;
	const known = titles.get(resource);
	if (known && known.variables === variables) { return known.title; }
	const title = displayName(resource, architecture) ?? cloudName(resource, variables);
	titles.set(resource, { variables, title });
	return title;
}

/** The name someone typed for the canvas only, if it says something else than the other two. */
export function displayName(resource: Resource, architecture?: Pick<Architecture, 'variables'>): string | undefined {
	const label = resource.label?.trim();
	const identifier = terraformIdentifier(resource);
	// The service used to send the address as the label.
	return !label || [resource.name, identifier, cloudName(resource, architecture?.variables)].includes(label) || label.endsWith('.' + identifier) && /^[a-z0-9_.]+\.[^.\s]+$/.test(label) ? undefined : label;
}

/** Changes the name in the cloud, or says why that cannot be done here. */
export function renameResource(resource: Resource, wanted: string, architecture: Pick<Architecture, 'resources' | 'variables'> | undefined, sourceBacked = !!resource.hasSource): { readonly patch: Partial<Pick<Resource, 'name' | 'terraformName' | 'settings'>> } | { readonly problem: string } {
	const name = wanted.trim();
	if (!name) { return { problem: 'The new name is empty.' }; }
	if (name.length > 128 || /[\n"\\]|[$%]\{/.test(name)) { return { problem: 'That cannot be the name of a resource.' }; }
	if (nameExpression(resource, architecture?.variables)) { return { problem: 'The name is set by a variable or an expression. Change that instead.' }; }
	if (!hasNameArgument(resource) && sourceBacked) { return { problem: 'This block has no name argument that can be changed here. It shows its Terraform name, which is fixed once it is saved.' }; }
	return { patch: namePatch(resource, name, architecture, sourceBacked) };
}
