/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// The region a resource ends up in. `resource.region` only holds a region typed on the resource itself, so it is
// empty for `location = azurerm_resource_group.main.location`. Whatever needs a region (live lists of sizes, images
// and versions, checks, the globe) asks here instead.

import type { Architecture, Provider, Resource } from './model.ts';
import { extraFieldValue, valueText } from './additionalTerraform.ts';
import { bindingKey, boundVariable, regionAttribute, variableBindingExpression, type FieldTarget } from './fieldBindings.ts';
import { projectRegion } from './fixture.ts';
import { inheritedReference, referencedResource, resourceById } from './resourceHierarchy.ts';
import { expressionPreview, variableCurrentValue } from './terraformExpression.ts';
import { variableValueAt } from './variables.ts';

/** The region of something only the cloud account knows about, such as a resource group read with a data source. */
export type KnownRegion = (resource: Resource) => string | undefined;

/** The region Terraform will use, or an empty text when it is only known after a plan. */
export function resourceRegion(architecture: Architecture | undefined, resource: Resource, known?: KnownRegion): string {
	const seen = new Set<string>();
	const visit = (item: Resource): string => {
		if (seen.has(item.id)) { return ''; }
		seen.add(item.id);
		const attribute = regionAttribute(item);
		const own = attribute && item.settings[attribute]?.trim() || item.region?.trim() || '';
		if (!architecture) { return own; }
		const follow = (source: Resource, name: string) => name === 'location' || name === 'region' ? visit(source) : '';
		if (attribute) {
			// Terraform kept from the files is written last, so it wins over everything else.
			const written = extraFieldValue(item, { kind: 'region' });
			if (written !== undefined) {
				const reference = referencedResource(architecture, written);
				if (reference) { return follow(reference.source, reference.attribute); }
				return typeof written === 'string' ? written : expressionPreview(valueText(written) ?? '', architecture.variables) ?? '';
			}
			const inherited = inheritedReference(architecture, item, [attribute]);
			if (inherited) { return follow(inherited.source, inherited.attribute); }
			for (const target of [{ kind: 'region' }, { kind: 'setting', name: attribute }] satisfies FieldTarget[]) {
				const key = bindingKey(target);
				const reference = item.resourceRefs?.[key]?.refs[0];
				const source = reference && resourceById(architecture, reference.resourceId);
				if (source) { return follow(source, reference.attribute); }
				const binding = item.fieldBindings?.[key];
				if (binding) {
					const variable = boundVariable(architecture, item, target);
					if (!variable || variable.sensitive) { return ''; }
					const value = binding.path?.length ? variableValueAt(variable, binding.path) : variableCurrentValue(variable);
					return typeof value === 'string' ? value : expressionPreview(variableBindingExpression(variable, binding), architecture.variables) ?? '';
				}
			}
			if (own) { return own; }
		}
		const found = item.blockKind === 'data' ? known?.(item) : undefined;
		if (found) { return found; }
		// A subnet has no region of its own: it is where its network is.
		const parent = resourceById(architecture, item.parentId);
		return parent && visit(parent) || own;
	};
	return visit(resource);
}

/** The other resource this one takes its region from, so a message can say where to set it. */
export function regionSource(architecture: Architecture | undefined, resource: Resource): Resource | undefined {
	const attribute = regionAttribute(resource);
	if (!architecture || !attribute) { return undefined; }
	const written = extraFieldValue(resource, { kind: 'region' });
	if (written !== undefined) { return referencedResource(architecture, written)?.source; }
	return inheritedReference(architecture, resource, [attribute])?.source
		?? resourceById(architecture, resource.resourceRefs?.[bindingKey({ kind: 'region' })]?.refs[0]?.resourceId);
}

/** The resource to set a region on so that this one gets it. Nothing when a variable, an expression or the cloud decides. */
export function regionOwner(architecture: Architecture | undefined, resource: Resource): Resource | undefined {
	const seen = new Set<string>();
	let item: Resource | undefined = resource;
	while (item && !seen.has(item.id)) {
		seen.add(item.id);
		if (item.blockKind === 'data') { return undefined; }
		const attribute = regionAttribute(item);
		if (!attribute) { item = architecture && resourceById(architecture, item.parentId); continue; }
		const source = regionSource(architecture, item);
		if (source) { item = source; continue; }
		const keys = [bindingKey({ kind: 'region' }), bindingKey({ kind: 'setting', name: attribute })];
		const decided = extraFieldValue(item, { kind: 'region' }) !== undefined || keys.some(key => item!.fieldBindings?.[key] || item!.resourceRefs?.[key]);
		return decided ? undefined : item;
	}
	return undefined;
}

/** Where to look things up for a resource without a region: the design's default, or the one region its resources share. */
export function suggestedRegion(architecture: Architecture | undefined, provider: Provider): string {
	return architecture ? architecture.defaultRegions?.[provider] || projectRegion(architecture, provider) : '';
}
