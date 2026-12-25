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

/** What can be picked: not here already, and not something else's unless the person asks to see that. */
export function cloudRows(inventory: CloudInventory, options: { readonly query: string; readonly owned: boolean }): CloudResource[] {
	const words = options.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	return inventory.resources.filter(row => {
		if (row.owner && !row.managed && !options.owned) { return false; }
		const text = [row.name, row.type, cloudTypeLabel(row.type), row.group, row.location, row.id].join(' ').toLowerCase();
		return words.every(word => text.includes(word));
	});
}

/** Resources that belong together: an Azure resource group, an AWS network, or else one kind. */
export function cloudGroups(inventory: CloudInventory, rows: readonly CloudResource[]): CloudGroup[] {
	const networks = new Map(inventory.resources.filter(row => row.type === 'aws_vpc').map(row => [row.id, row.name]));
	const groups = new Map<string, { label: string; first: boolean; rows: CloudResource[] }>();
	for (const row of rows) {
		const key = row.group ? 'group:' + row.group : 'type:' + row.type;
		const label = row.group ? networks.get(row.group) ?? row.group : cloudTypeLabel(row.type);
		const group = groups.get(key) ?? { label, first: !!row.group, rows: [] };
		group.rows.push(row);
		groups.set(key, group);
	}
	// The network or resource group itself comes first, because the others need it.
	const holds = (row: CloudResource) => row.type === 'azurerm_resource_group' || row.type === 'aws_vpc' ? 0 : 1;
	return [...groups].map(([key, group]) => ({ key, label: group.label, first: group.first, rows: group.rows.sort((a, b) => holds(a) - holds(b) || a.type.localeCompare(b.type) || a.name.localeCompare(b.name)) }))
		.sort((a, b) => Number(b.first) - Number(a.first) || a.label.localeCompare(b.label));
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
