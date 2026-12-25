/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { CloudInventory, CloudName, CloudResource } from '../../src/canvas/cloudInventory.ts';
import { getDef } from './cloudlab-core/catalog/index.ts';

export const cloudNames: Readonly<Record<CloudName, string>> = { azure: 'Azure', aws: 'AWS', google: 'Google Cloud' };

export interface CloudGroup {
	readonly key: string;
	readonly label: string;
	readonly rows: readonly CloudResource[];
}

/** The Terraform type in words: `aws_security_group` is "Security group". */
export function cloudTypeLabel(type: string): string {
	const known = getDef(type)?.displayName;
	if (known) { return known; }
	const words = type.replace(/^[a-z]+_/, '').replace(/_/g, ' ');
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What a list can be narrowed down by. */
export type CloudFacet = 'group' | 'type' | 'place' | 'tag';
export type CloudFilters = Readonly<Record<CloudFacet, ReadonlySet<string>>>;
export const noFilters: CloudFilters = { group: new Set(), type: new Set(), place: new Set(), tag: new Set() };
export const facetNames: Readonly<Record<CloudFacet, string>> = { group: 'Resource group', type: 'Type', place: 'Region', tag: 'Tag' };
const facets: readonly CloudFacet[] = ['group', 'type', 'place', 'tag'];

const valuesOf = (row: CloudResource, facet: CloudFacet): readonly string[] => {
	switch (facet) {
		case 'group': return row.group ? [row.group] : [];
		case 'type': return [row.type];
		case 'place': return row.location ? [row.location] : [];
		case 'tag': return Object.entries(row.tags ?? {}).map(([key, value]) => value ? `${key}: ${value}` : key);
	}
};

const networkNames = (inventory: CloudInventory) => new Map(inventory.resources.filter(row => row.type === 'aws_vpc').map(row => [row.id, row.name]));

export interface CloudView {
	readonly query: string;
	/** Also what belongs to something else. */
	readonly owned: boolean;
	readonly filters?: CloudFilters;
}

/** What can be picked: not here already, and not something else's unless the person asks to see that. */
export function cloudRows(inventory: CloudInventory, { query, owned, filters = noFilters }: CloudView, except?: CloudFacet): CloudResource[] {
	const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	const active = facets.filter(facet => facet !== except && filters[facet].size);
	return inventory.resources.filter(row => {
		if (row.owner && !row.managed && !owned) { return false; }
		if (!active.every(facet => valuesOf(row, facet).some(value => filters[facet].has(value)))) { return false; }
		if (!words.length) { return true; }
		const text = [row.name, row.type, cloudTypeLabel(row.type), row.id, ...facets.flatMap(facet => valuesOf(row, facet))].join(' ').toLowerCase();
		return words.every(word => text.includes(word));
	});
}

export interface CloudFacetValue { readonly value: string; readonly label: string; readonly count: number }

/** The values to narrow down by. Each facet counts what the other ones leave over, so a choice never leads to nothing. */
export function cloudFacets(inventory: CloudInventory, view: CloudView): { readonly facet: CloudFacet; readonly values: readonly CloudFacetValue[] }[] {
	const networks = networkNames(inventory);
	return facets.map(facet => {
		const counts = new Map<string, number>([...view.filters?.[facet] ?? []].map(value => [value, 0]));
		for (const row of cloudRows(inventory, view, facet)) {
			for (const value of valuesOf(row, facet)) { counts.set(value, (counts.get(value) ?? 0) + 1); }
		}
		const label = (value: string) => facet === 'type' ? cloudTypeLabel(value) : facet === 'group' ? networks.get(value) ?? value : value;
		return { facet, values: [...counts].map(([value, count]) => ({ value, label: label(value), count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)) };
	});
}

/** Rows in groups. By `group`: an Azure resource group, an AWS network, or else one kind. */
export function cloudGroups(inventory: CloudInventory, rows: readonly CloudResource[], by: 'group' | 'type' | 'place' = 'group'): CloudGroup[] {
	const networks = networkNames(inventory);
	const groups = new Map<string, { label: string; first: boolean; rows: CloudResource[] }>();
	for (const row of rows) {
		const own = by === 'group' ? row.group : by === 'place' ? row.location ?? 'global' : undefined;
		const key = own ? by + ':' + own : 'type:' + row.type;
		const label = own ? networks.get(own) ?? own : cloudTypeLabel(row.type);
		const group = groups.get(key) ?? { label, first: !!own, rows: [] };
		group.rows.push(row);
		groups.set(key, group);
	}
	// The network or resource group itself comes first, because the others need it.
	const holds = (row: CloudResource) => row.type === 'azurerm_resource_group' || row.type === 'aws_vpc' ? 0 : 1;
	return [...groups].map(([key, group]) => ({ key, label: group.label, first: group.first, rows: group.rows.sort((a, b) => holds(a) - holds(b) || a.type.localeCompare(b.type) || a.name.localeCompare(b.name)) }))
		.sort((a, b) => Number(b.first) - Number(a.first) || a.label.localeCompare(b.label));
}

/** Resources in the list that the Terraform refers to by ID, but that were not picked. */
export function alsoUsed(inventory: CloudInventory, terraform: string, picked: ReadonlyMap<string, unknown>): CloudResource[] {
	const mentioned = new Set([...terraform.matchAll(/"([^"\n]{3,1024})"/g)].map(match => match[1].toLowerCase()));
	const groups = new Set([...terraform.matchAll(/^\s*resource_group_name\s*=\s*"([^"\n]+)"/gm)].map(match => match[1].toLowerCase()));
	// A plain name can be anything; an ID cannot.
	const unmistakable = (id: string) => /^(?:\/|arn:|projects\/|[a-z]+-[0-9a-f]{8,}$)/.test(id);
	return inventory.resources.filter(row => !row.managed && !row.owner && !picked.has(row.id)
		&& (unmistakable(row.id) && mentioned.has(row.id.toLowerCase()) || row.type === 'azurerm_resource_group' && groups.has(row.name.toLowerCase())));
}

/** How many can be picked without asking for what belongs to something else. */
export const importable = (inventory: CloudInventory): number => inventory.resources.filter(row => !row.managed && !row.owner).length;

/** The account has to be linked or signed in first. */
export const needsLink = (inventory: CloudInventory): boolean => !!cloudProblem(inventory)?.link;

/** Why there is no list, in words that say what to do. `link` offers Cloud Accounts. */
export function cloudProblem(inventory: CloudInventory): { readonly text: string; readonly link?: boolean } | undefined {
	const cloud = cloudNames[inventory.provider];
	switch (inventory.status) {
		case 'ok': return undefined;
		case 'unlinked': return { text: `This project has no ${cloud} account yet. Link one in Cloud Accounts.`, link: true };
		case 'signInRequired': return { text: `The sign-in for ${cloud} has expired. Sign in again.`, link: true };
		case 'credentials': return { text: `CloudForge could not sign in to ${cloud}. Check the linked account.`, link: true };
		case 'changed': return { text: 'The linked account changed. Refresh the list.' };
		case 'denied': return { text: inventory.provider === 'aws' ? 'This AWS account may not list resources. It needs cloudformation:ListResources and read access to each service.' : inventory.provider === 'google' ? 'This account may not search the project. It needs the Cloud Asset Viewer role.' : 'This account may not read the subscription. It needs the Reader role.' };
		case 'apiDisabled': return { text: 'The Cloud Asset API is off in this Google Cloud project. Turn it on, wait a minute, then refresh.' };
		case 'throttled': return { text: `${cloud} asks to wait a moment. Refresh in a minute.` };
		case 'timedOut': return { text: `${cloud} took too long to answer. Refresh to try again.` };
		default: return { text: `CloudForge could not list what is in ${cloud}. Refresh to try again.` };
	}
}
