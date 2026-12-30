/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { CloudAccount, CloudAccountList } from './model.ts';

/**
 * Names for where a sign-in sits: an Azure management group and tenant, an AWS account alias,
 * or a Google organization. Ids stay in this module. The page only receives a display name.
 */
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AWS_ALIAS = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** A name that is safe to show. A GUID, a resource id, or a control character is refused. */
export function displayPlace(value: unknown): string | undefined {
	if (typeof value !== 'string') {
		return undefined;
	}
	const name = value.trim();
	if (!name || name.length > 128 || /[\u0000-\u001f\u007f]/.test(name) || GUID.test(name) || name.includes('://') || name.startsWith('/') || name.startsWith('Microsoft.')) {
		return undefined;
	}
	return name;
}

function rows(value: unknown): readonly unknown[] {
	if (Array.isArray(value)) {
		return value.slice(0, 2000);
	}
	if (value && typeof value === 'object' && Array.isArray((value as { value?: unknown }).value)) {
		return (value as { value: unknown[] }).value.slice(0, 2000);
	}
	return [];
}

function record(value: unknown): Record<string, unknown> | undefined {
	return value && typeof value === 'object' ? value as Record<string, unknown> : undefined;
}

export interface AzurePlaces {
	/** Tenant display name when every listed subscription shares that tenant. */
	readonly tenant?: string;
	/** Subscription id to management-group display name. The id is not shown. */
	readonly groups: Readonly<Record<string, string>>;
}

/** Reads `az account management-group entities list` and `az account tenant list`. */
export function parseAzurePlaces(entities: unknown, tenants: unknown, subscriptions: readonly { readonly id: string; readonly tenantId: string }[]): AzurePlaces {
	const names = new Map<string, string>();
	const parents = new Map<string, string>();
	for (const item of rows(entities)) {
		const row = record(item);
		if (!row) {
			continue;
		}
		const type = typeof row.type === 'string' ? row.type : '';
		const name = typeof row.name === 'string' ? row.name : '';
		const id = typeof row.id === 'string' ? row.id : '';
		const parent = record(row.parent);
		const parentId = parent && typeof parent.id === 'string' ? parent.id : '';
		if (type.includes('/subscriptions') && GUID.test(name)) {
			if (parentId) {
				parents.set(name.toLowerCase(), parentId);
			}
			continue;
		}
		const display = displayPlace(row.displayName);
		if (!display) {
			continue;
		}
		if (id) {
			names.set(id, display);
		}
		if (name) {
			names.set(name, display);
		}
		const tail = id.split('/').pop();
		if (tail) {
			names.set(tail, display);
		}
	}
	const groups: Record<string, string> = {};
	for (const subscription of subscriptions) {
		const parent = parents.get(subscription.id.toLowerCase());
		const group = parent ? names.get(parent) ?? names.get(parent.split('/').pop() ?? '') : undefined;
		if (group) {
			groups[subscription.id.toLowerCase()] = group;
		}
	}
	const wanted = new Set(subscriptions.map(item => item.tenantId.toLowerCase()));
	const labels = new Set<string>();
	for (const item of rows(tenants)) {
		const row = record(item);
		const id = row && typeof row.tenantId === 'string' ? row.tenantId.toLowerCase() : '';
		const display = row ? displayPlace(row.displayName) : undefined;
		if (display && wanted.has(id)) {
			labels.add(display);
		}
	}
	return { ...(labels.size === 1 ? { tenant: [...labels][0] } : {}), groups };
}

/** The alias from `aws iam list-account-aliases`. It belongs to the credentials the CLI is using. */
export function parseAwsAccountAlias(value: unknown): string | undefined {
	const aliases = record(value)?.AccountAliases;
	const alias = Array.isArray(aliases) ? aliases[0] : undefined;
	return typeof alias === 'string' && AWS_ALIAS.test(alias) ? alias : undefined;
}

export interface GooglePlaces {
	/** Organization display name when every matched project has that parent. */
	readonly home?: string;
	readonly parents: Readonly<Record<string, string>>;
}

/** Reads `gcloud projects list` parents against `gcloud organizations list` display names. */
export function parseGoogleParents(projects: unknown, organizations: unknown): GooglePlaces {
	const orgNames = new Map<string, string>();
	for (const item of rows(organizations)) {
		const row = record(item);
		const display = row ? displayPlace(row.displayName) : undefined;
		if (!row || !display) {
			continue;
		}
		const id = typeof row.organizationId === 'string' ? row.organizationId : '';
		const tail = typeof row.name === 'string' ? row.name.split('/').pop() ?? '' : '';
		if (/^\d{6,20}$/.test(id)) {
			orgNames.set(id, display);
		}
		if (/^\d{6,20}$/.test(tail)) {
			orgNames.set(tail, display);
		}
	}
	const parents: Record<string, string> = {};
	const seen = new Set<string>();
	for (const item of rows(projects)) {
		const row = record(item);
		const projectId = row && typeof row.projectId === 'string' ? row.projectId : '';
		if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)) {
			continue;
		}
		const parent = record(row?.parent);
		const id = parent && typeof parent.id === 'string' ? parent.id : '';
		const name = parent && parent.type === 'organization' ? orgNames.get(id) : undefined;
		if (name) {
			parents[projectId] = name;
			seen.add(name);
		}
	}
	return { ...(seen.size === 1 ? { home: [...seen][0] } : {}), parents };
}

function json(text: string | undefined): unknown {
	if (!text) {
		return undefined;
	}
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return undefined;
	}
}

export type CliRun = (command: string, args: readonly string[]) => Promise<string | undefined>;

/** Asks the cloud CLI where the listed accounts sit. A failure leaves the list unchanged. */
export async function enrichAccountList(list: CloudAccountList, run: CliRun, platform = process.platform): Promise<CloudAccountList> {
	if (list.status !== 'ok' || list.accounts.length === 0) {
		return list;
	}
	const windows = platform === 'win32';
	if (list.provider === 'azure') {
		const command = windows ? 'az.cmd' : 'az';
		const [entities, tenants] = await Promise.all([
			run(command, ['account', 'management-group', 'entities', 'list', '-o', 'json']),
			run(command, ['account', 'tenant', 'list', '-o', 'json']),
		]);
		const places = parseAzurePlaces(json(entities), json(tenants), list.accounts.flatMap(account => account.provider === 'azure' ? [{ id: account.subscriptionId, tenantId: account.tenantId }] : []));
		return {
			...list,
			...(places.tenant ? { home: places.tenant } : {}),
			accounts: list.accounts.map(account => account.provider === 'azure' && places.groups[account.subscriptionId] ? { ...account, group: places.groups[account.subscriptionId] } : account),
		};
	}
	if (list.provider === 'aws') {
		const alias = parseAwsAccountAlias(json(await run(windows ? 'aws.cmd' : 'aws', ['iam', 'list-account-aliases', '--output', 'json'])));
		return alias ? { ...list, home: alias } : list;
	}
	const [projects, organizations] = await Promise.all([
		run(windows ? 'gcloud.cmd' : 'gcloud', ['projects', 'list', '--format=json']),
		run(windows ? 'gcloud.cmd' : 'gcloud', ['organizations', 'list', '--format=json']),
	]);
	const places = parseGoogleParents(json(projects), json(organizations));
	return {
		...list,
		...(places.home ? { home: places.home } : {}),
		accounts: list.accounts.map(account => account.provider === 'google' && places.parents[account.projectId] ? { ...account, parent: places.parents[account.projectId] } : account),
	};
}

/** The extra words on one account row. Empty when the CLI did not name a place. */
export function accountPlace(account: CloudAccount, home?: string): string {
	if (account.provider === 'azure' && account.group) {
		return ` · management group ${account.group}`;
	}
	if (account.provider === 'google' && account.parent && account.parent !== home) {
		return ` · organization ${account.parent}`;
	}
	return '';
}
