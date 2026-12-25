/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * "Import from the cloud": what is in the linked account, and the resources picked from it. Shared by
 * the extension host (message validation) and the Studio webview (the dialog). Zero vscode imports.
 */

export type CloudName = 'azure' | 'aws' | 'google';

/** The service plans all picked resources together. Keep in step with MAX_ITEMS in cloudforge-backend. */
export const MAX_CLOUD_IMPORT = 500;
/** Rows in one list. Keep in step with MAX_RESOURCES in cloudforge-backend. */
const MAX_CLOUD_ROWS = 10_000;

export interface CloudResource {
	/** What Terraform imports it by. */
	readonly id: string;
	/** The Terraform type. */
	readonly type: string;
	readonly name: string;
	/** Azure resource group, or the ID of an AWS network. */
	readonly group?: string;
	readonly location?: string;
	/** Tags, or labels in Google Cloud. */
	readonly tags?: Readonly<Record<string, string>>;
	/** What looks after this resource, when it is normally left alone. */
	readonly owner?: string;
	/** This architecture already has it. */
	readonly managed?: boolean;
}

export interface CloudInventory {
	readonly status: string;
	readonly provider: CloudName;
	readonly region?: string;
	/** What the person called the linked account, when it has such a name. */
	readonly account?: string;
	readonly refreshedAt: string;
	readonly resources: readonly CloudResource[];
	/** Kinds of resources in the account that CloudForge cannot import. */
	readonly unsupported: number;
	readonly unsupportedKinds?: readonly { readonly kind: string; readonly count: number }[];
	/** Other subscriptions that the same sign-in can read. */
	readonly elsewhere?: readonly { readonly name: string; readonly count: number }[];
	/** Kinds that this account may not read. */
	readonly unreadable: number;
	readonly truncated: boolean;
}

export type CloudImportItem = Pick<CloudResource, 'type' | 'id' | 'name'>;

export interface CloudImportRequest {
	readonly provider: CloudName;
	readonly region?: string;
	readonly items: readonly CloudImportItem[];
}

export interface GeneratedImport {
	readonly status: 'ok' | 'failed';
	readonly detail?: string;
	readonly terraform?: string;
	readonly resources: readonly { readonly address: string; readonly name: string; readonly changes: readonly string[]; readonly secrets: readonly string[] }[];
	readonly leftOut: readonly { readonly name: string; readonly type: string; readonly reason: string }[];
}

/** What an import would add, read from the cloud and checked with a plan. Nothing is written yet. */
export interface CloudImportReview {
	/** Names this review when the person adds it. */
	readonly id: string;
	readonly terraform: string;
	readonly files: readonly string[];
	readonly resources: GeneratedImport['resources'];
	readonly leftOut: GeneratedImport['leftOut'];
	/** How the Terraform was fitted to the files that are there. */
	readonly notes: readonly string[];
	/** Variables that need a value before a deployment. */
	readonly secrets: readonly string[];
}

/** `link`: Cloud Accounts is the place to solve it. */
export type CloudImportAnswer = { readonly ok: true; readonly review: CloudImportReview } | { readonly ok: false; readonly message: string; readonly link?: boolean; readonly leftOut?: GeneratedImport['leftOut'] };

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

const text = (value: unknown, max: number): string | undefined =>
	typeof value === 'string' && value.trim() && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value) ? value : undefined;

const count = (value: unknown): number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;

/** Rows with a name and a count, such as the kinds that cannot be imported. */
const counted = <Key extends string>(value: unknown, key: Key) => (Array.isArray(value) ? value.slice(0, 200) : []).flatMap(row => {
	const name = isRecord(row) ? text(row[key], 256) : undefined;
	return name ? [{ [key]: name, count: count((row as Record<string, unknown>).count) } as { readonly [name in Key]: string } & { readonly count: number }] : [];
});

function tagsOf(value: unknown): Readonly<Record<string, string>> | undefined {
	const tags = isRecord(value) ? Object.entries(value).filter((entry): entry is [string, string] => !!text(entry[0], 128) && typeof entry[1] === 'string' && entry[1].length <= 128).slice(0, 20) : [];
	return tags.length ? Object.fromEntries(tags) : undefined;
}

export function isCloudName(value: unknown): value is CloudName {
	return value === 'azure' || value === 'aws' || value === 'google';
}

/** Only AWS lists its resources one region at a time. */
export function isAwsRegion(value: unknown): value is string {
	return typeof value === 'string' && /^[a-z]{2}(?:-[a-z]+)+-\d{1,2}$/.test(value) && value.length <= 32;
}

function item(value: unknown): CloudImportItem | undefined {
	if (!isRecord(value)) { return undefined; }
	const type = text(value.type, 100), id = text(value.id, 1024), name = text(value.name, 256);
	return type && /^(?:azurerm|aws|google)_[a-z0-9_]+$/.test(type) && id && !/["\\$%`<>]/.test(id) && name ? { type, id, name } : undefined;
}

/** Validates what the dialog asks for. */
export function parseCloudImportRequest(value: Record<string, unknown>): CloudImportRequest | undefined {
	if (!isCloudName(value.provider) || !Array.isArray(value.items) || !value.items.length || value.items.length > MAX_CLOUD_IMPORT) { return undefined; }
	if (value.region !== undefined && !(value.provider === 'aws' && isAwsRegion(value.region))) { return undefined; }
	const items = value.items.map(item);
	return items.every(found => !!found) ? { provider: value.provider, ...(value.region !== undefined ? { region: value.region as string } : {}), items: items as CloudImportItem[] } : undefined;
}

/** Validates the service's `listCloudResources` answer; malformed rows are dropped. */
export function parseCloudInventory(value: unknown, provider: CloudName): CloudInventory | undefined {
	if (!isRecord(value) || value.provider !== provider || !text(value.status, 32) || !Array.isArray(value.resources)) { return undefined; }
	const resources = value.resources.slice(0, MAX_CLOUD_ROWS).flatMap((row): CloudResource[] => {
		const known = item(row);
		if (!known || !isRecord(row)) { return []; }
		const group = text(row.group, 256), location = text(row.location, 64), owner = text(row.owner, 256), tags = tagsOf(row.tags);
		return [{ ...known, ...(group ? { group } : {}), ...(location ? { location } : {}), ...(tags ? { tags } : {}), ...(owner ? { owner } : {}), ...(row.managed === true ? { managed: true } : {}) }];
	});
	return {
		status: value.status as string, provider, ...(isAwsRegion(value.region) ? { region: value.region } : {}), ...(text(value.account, 128) ? { account: value.account as string } : {}), refreshedAt: text(value.refreshedAt, 64) ?? '',
		resources, unsupported: count(value.unsupported), unreadable: count(value.unreadable), unsupportedKinds: counted(value.unsupportedKinds, 'kind'), elsewhere: counted(value.elsewhere, 'name'), truncated: value.truncated === true,
	};
}

/** Validates the service's `generateCloudImport` answer. */
export function parseGeneratedImport(value: unknown): GeneratedImport | undefined {
	if (!isRecord(value) || (value.status !== 'ok' && value.status !== 'failed') || !Array.isArray(value.resources) || !Array.isArray(value.leftOut)) { return undefined; }
	const names = (list: unknown) => Array.isArray(list) ? list.filter((name): name is string => !!text(name, 256)) : [];
	const detail = typeof value.detail === 'string' ? value.detail.slice(0, 1000) : undefined;
	return {
		status: value.status,
		...(detail ? { detail } : {}),
		...(typeof value.terraform === 'string' && value.terraform.trim() ? { terraform: value.terraform } : {}),
		resources: value.resources.flatMap(row => isRecord(row) && text(row.address, 256) ? [{ address: row.address as string, name: text(row.name, 256) ?? row.address as string, changes: names(row.changes), secrets: names(row.secrets) }] : []),
		leftOut: value.leftOut.flatMap(row => isRecord(row) && text(row.type, 100) ? [{ name: text(row.name, 256) ?? '', type: row.type as string, reason: typeof row.reason === 'string' ? row.reason.slice(0, 400) : '' }] : []),
	};
}
