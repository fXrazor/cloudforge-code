/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * How a resource is associated with others, Brainboard-style. Two kinds of link exist in Terraform:
 *
 * - A reference: one resource's argument points at another (`subnet_id = azurerm_subnet.app.id`).
 * - An association resource: a small resource whose only job is to join two others
 *   (`azurerm_subnet_network_security_group_association`, `aws_route_table_association`,
 *   `google_compute_instance_group_membership`...). The providers publish hundreds of these.
 *
 * `incomingLinks` lists what already points at a resource. `associationOptions` finds, from the
 * provider schemas, every association type with a required reference to this resource's type, so
 * the form can offer "Associate with…" and create one wired to both ends.
 */

import type { Architecture, CatalogueEntry, Resource } from './model.ts';
import { bindingKey, type ResourceRefBinding } from './fieldBindings.ts';
import { catalogEntries, getDef, type AttrDef, type ProviderId } from './cloudlab-core/catalog/index.ts';
import { containerRules } from './containerRules.ts';
import { withInferredReferenceTypes } from './referenceInference.ts';
import { resourceDefinition } from './fixture.ts';
import { inheritedReferences } from './resourceHierarchy.ts';
import { fieldLabel } from './fieldLabel.ts';
import { resourceTitle } from './resourceNaming.ts';

/** Type names of resources that exist to join two others. */
export const ASSOCIATION_TYPE = /_(association|associations|attachment|attachments|assignment|binding|membership|member|peering|link)$/;

/** Fields an association inherits from its container rather than asking for a second resource. */
const ambient = new Set(['resource_group_name', 'location', 'region', 'project', 'zone']);
/** `name` is the resource's own name on the canvas, so an association that needs one still fits. */
const filled = new Set(['name']);
/** Joins whose name does not repeat the type's stem: a policy definition is assigned, a policy attached. */
const related: Readonly<Record<string, RegExp>> = {
	azurerm_policy_definition: /_policy_assignment$/,
	azurerm_policy_set_definition: /_policy_assignment$/,
	aws_iam_policy: /^aws_iam_(role|user|group)_policy_attachment$/,
	aws_iam_role: /^aws_iam_role_policy_attachment$/,
};

export interface IncomingLink {
	readonly from: Resource;
	readonly field: string;
	readonly inherited: boolean;
}

/** Every resource whose arguments reference `resource`, typed or inherited from a container. */
export function incomingLinks(architecture: Architecture, resource: Resource): IncomingLink[] {
	const out: IncomingLink[] = [];
	for (const other of architecture.resources) {
		if (other.id === resource.id) { continue; }
		for (const [key, binding] of Object.entries(other.resourceRefs ?? {})) {
			if (!binding.refs.some(entry => entry.resourceId === resource.id) && !binding.items?.some(entry => entry.kind === 'ref' && entry.resourceId === resource.id)) { continue; }
			let field = key;
			try { const parts = JSON.parse(key) as unknown[]; field = String(parts[parts.length - 1]); } catch { /* keep the key */ }
			out.push({ from: other, field, inherited: false });
		}
		for (const reference of inheritedReferences(architecture, other)) {
			if (reference.source.id === resource.id) { out.push({ from: other, field: reference.path.join('.'), inherited: true }); }
		}
	}
	return out;
}

/** Words of a type's stem to look for in association names: `linux_virtual_machine` → `virtual_machine`. */
export function stemKeys(type: string): string[] {
	const words = type.replace(/^(azurerm|aws|google)_/, '').split('_');
	const keys: string[] = [];
	for (let start = 0; start < words.length; start++) {
		if (words.length - start < Math.min(2, words.length)) { break; }
		keys.push(words.slice(start).join('_'));
	}
	return keys;
}

/** Association types to load for `type`: names that mention its stem. Their schemas decide the rest. */
export function associationCandidates(type: string, provider: ProviderId): string[] {
	const keys = stemKeys(type);
	return catalogEntries(provider).map(entry => entry.type).filter(name => name !== type && ASSOCIATION_TYPE.test(name) && (keys.some(key => name.includes(key)) || !!related[type]?.test(name)));
}

export interface AssociationEnd {
	readonly field: string;
	readonly refTypes: readonly string[];
	readonly refAttr: string;
}

export interface AssociationOption {
	readonly type: string;
	readonly label: string;
	/** The field that points at the selected resource. */
	readonly self: AssociationEnd;
	/** The other resource to join, if the association needs one. */
	readonly other?: AssociationEnd;
	readonly description: string;
}

const end = (type: string, attribute: AttrDef): AssociationEnd | undefined => {
	const typed = withInferredReferenceTypes(type, attribute);
	return typed?.refTypes?.length ? { field: typed.name, refTypes: typed.refTypes, refAttr: typed.refAttr ?? 'id' } : undefined;
};

/**
 * Association types (with loaded schemas) that join a `type` resource to at most one other
 * resource. Required references to the resource group or region come from the container.
 */
export function associationOptions(type: string, candidates: readonly string[]): AssociationOption[] {
	const options: AssociationOption[] = [];
	for (const candidate of candidates) {
		const def = getDef(candidate);
		if (!def) { continue; }
		const required = def.attributes.filter(attribute => attribute.required && !attribute.readOnly && attribute.type !== 'block' && !ambient.has(attribute.name) && !filled.has(attribute.name));
		const ends = required.map(attribute => ({ attribute, end: end(candidate, attribute) }));
		const self = ends.find(item => item.end?.refTypes.includes(type))?.end;
		if (!self) { continue; }
		const rest = ends.filter(item => item.end !== self);
		// Every other required argument must be a reference we can fill, and at most one of them.
		if (rest.length > 1 || rest.some(item => !item.end)) { continue; }
		options.push({ type: candidate, label: def.displayName && def.displayName !== candidate ? def.displayName : fieldLabel(candidate.replace(/^(azurerm|aws|google)_/, '')), self, ...(rest[0]?.end ? { other: rest[0].end } : {}), description: (def.learn || '').replace(/\s*Generated from the [a-z]+ provider documentation[^.]*\.?/i, '').trim() || def.attributes.find(attribute => attribute.name === self.field)?.description || '' });
	}
	return options.sort((a, b) => a.label.localeCompare(b.label));
}

/** Resources on the canvas that can be the other end of `option` (same provider, matching type). */
export function associationTargets(architecture: Architecture, resource: Resource, option: AssociationOption): Resource[] {
	if (!option.other) { return []; }
	return architecture.resources.filter(item => item.id !== resource.id && item.provider === resource.provider && option.other!.refTypes.includes(resourceDefinition(item).type));
}

/** Whether `resource` is already joined to `target` (or to anything, without a target) by `option`. */
export function associationExists(architecture: Architecture, resource: Resource, option: AssociationOption, target?: Resource): boolean {
	return architecture.resources.some(item => {
		if (resourceDefinition(item).type !== option.type) { return false; }
		const links = (id: string, field: string) => Object.entries(item.resourceRefs ?? {}).some(([key, binding]) => key.endsWith('"' + field + '"]') && binding.refs.some(entry => entry.resourceId === id))
			|| inheritedReferences(architecture, item).some(reference => reference.source.id === id && reference.path.join('.') === field);
		return links(resource.id, option.self.field) && (!target || !option.other || links(target.id, option.other.field));
	});
}

/** Association types where Azure allows only one association per target slot. */
const SINGLE_SLOT_ASSOCIATIONS: Readonly<Record<string, { field: string; label: string }>> = {
	azurerm_subnet_network_security_group_association: { field: 'subnet_id', label: 'an NSG association' },
	azurerm_network_interface_security_group_association: { field: 'network_interface_id', label: 'an NSG association' },
	azurerm_subnet_route_table_association: { field: 'subnet_id', label: 'a route table association' },
};

const NSG_FORBIDDEN_SUBNETS = new Set(['AzureFirewallSubnet', 'AzureFirewallManagementSubnet', 'RouteServerSubnet']);

/**
 * Returns a plain-English conflict reason when creating `option` between `resource` and `target`
 * would violate cloud provider association rules (e.g., 1-to-1 subnet NSG limit or reserved firewall subnet).
 */
export function associationConflictReason(
	architecture: Architecture,
	resource: Resource,
	option: AssociationOption,
	target?: Resource,
): string | undefined {
	if (option.type === 'azurerm_subnet_network_security_group_association') {
		const subnet = option.self.field === 'subnet_id' ? resource : option.other?.field === 'subnet_id' ? target : undefined;
		if (subnet && NSG_FORBIDDEN_SUBNETS.has(subnet.name.trim())) {
			return 'Azure does not allow associating an NSG with ' + resourceTitle(subnet, architecture) + '.';
		}
	}
	const singleSlot = SINGLE_SLOT_ASSOCIATIONS[option.type];
	if (singleSlot) {
		const slotResource = option.self.field === singleSlot.field ? resource : option.other?.field === singleSlot.field ? target : undefined;
		if (slotResource) {
			const existing = architecture.resources.find(item => {
				if (resourceDefinition(item).type !== option.type) { return false; }
				return Object.entries(item.resourceRefs ?? {}).some(([key, binding]) => key.endsWith('"' + singleSlot.field + '"]') && binding.refs.some(entry => entry.resourceId === slotResource.id))
					|| inheritedReferences(architecture, item).some(reference => reference.source.id === slotResource.id && reference.path.join('.') === singleSlot.field);
			});
			if (existing) {
				return resourceTitle(slotResource, architecture) + ' already has ' + singleSlot.label + ' (' + resourceTitle(existing, architecture) + ').';
			}
		}
	}
	return undefined;
}

/**
 * The association resource joining `resource` (and `target`) for `option`. It goes inside the end
 * the provider places it in (a subnet association sits in its subnet), which then supplies that
 * reference by inheritance; otherwise beside `resource`, in the same container.
 */
export function buildAssociation(architecture: Architecture, resource: Resource, option: AssociationOption, target: Resource | undefined, entry: CatalogueEntry, id: string): Resource {
	const rules = containerRules({ id, kind: 'generic', catalogue: entry, provider: resource.provider, name: '', region: '', settings: {}, blocks: [], positions: resource.positions });
	const ends = [{ end: option.self, with: resource }, ...(option.other && target ? [{ end: option.other, with: target }] : [])];
	const container = ends.map(item => item.with).find(item => rules.parents.includes(resourceDefinition(item).type));
	const inheritedField = (field: string) => !!container && rules.inherit.some(rule => rule.attr === field && rule.fromType === resourceDefinition(container).type);
	const resourceRefs: Record<string, ResourceRefBinding> = {};
	const settings: Record<string, string> = {};
	for (const item of ends) {
		if (inheritedField(item.end.field)) { continue; }
		resourceRefs[bindingKey({ kind: 'setting', name: item.end.field })] = { refs: [{ resourceId: item.with.id, attribute: item.end.refAttr }] };
		settings[item.end.field] = '';
	}
	const anchor = container ?? resource;
	const position = container ? { x: container.positions.visual.x + 24, y: container.positions.visual.y + 64 } : { x: resource.positions.visual.x + 160, y: resource.positions.visual.y };
	// `web_app_association`: the two ends plus the kind of link, short enough to read on the canvas.
	const name = [resource, target].filter(Boolean).map(item => item!.name).join('_') + '_' + (option.type.match(ASSOCIATION_TYPE)?.[1] ?? 'link');
	return {
		id, kind: 'generic', catalogue: entry, provider: resource.provider,
		name: name.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64),
		...(container ? { parentId: container.id } : anchor.parentId ? { parentId: anchor.parentId } : {}),
		...(resource.sourceFile ? { sourceFile: resource.sourceFile } : {}),
		region: resource.region, settings, blocks: [], resourceRefs,
		positions: { visual: position, technical: position },
	};
}
