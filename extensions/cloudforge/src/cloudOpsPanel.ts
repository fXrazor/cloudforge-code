/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pure, zero-vscode-dependency view-model, quota parsers, status-bar formatter, and CSP-strict
// HTML renderer for the CloudForge Cloud Bottom Panel (Sign-In tracker + Live Regional Quotas).

import type { CloudAccount, CloudConnection, CloudProvider, SignInCheck } from './sidePanel/model';
import { isProductionLabel } from './cloudTerminal.ts';

export interface AzureComputeQuotaInfo {
	readonly name: string;
	readonly localizedName: string;
	readonly currentValue: number;
	readonly limit: number;
}

export interface AzureComputeQuotasPayload {
	readonly status: 'ok' | 'cliMissing' | 'notSignedIn' | 'noAccess' | 'timedOut' | 'failed';
	readonly detail?: string;
	readonly location: string;
	readonly refreshedAt: string;
	readonly quotas: readonly AzureComputeQuotaInfo[];
	readonly truncated: boolean;
}

export interface AwsComputeQuotaInfo {
	readonly name: string;
	readonly code?: string;
	readonly value: number;
	readonly unit?: string;
	readonly adjustable: boolean;
}

export interface AwsComputeQuotasPayload {
	readonly status: 'ok' | 'cliMissing' | 'notSignedIn' | 'noAccess' | 'timedOut' | 'failed';
	readonly detail?: string;
	readonly region: string;
	readonly refreshedAt: string;
	readonly quotas: readonly AwsComputeQuotaInfo[];
	readonly truncated: boolean;
}

export interface GcpComputeQuotaInfo {
	readonly metric: string;
	readonly usage: number;
	readonly limit: number;
}

export interface GcpComputeQuotasPayload {
	readonly status: 'ok' | 'cliMissing' | 'notSignedIn' | 'noAccess' | 'timedOut' | 'failed';
	readonly detail?: string;
	readonly location: string;
	readonly refreshedAt: string;
	readonly quotas: readonly GcpComputeQuotaInfo[];
	readonly truncated: boolean;
}

export interface AzureResourceGroupInfo {
	readonly name: string;
	readonly location: string;
	readonly state?: string;
}

export interface AzureResourceGroupsPayload {
	readonly status: 'ok' | 'cliMissing' | 'notSignedIn' | 'noAccess' | 'timedOut' | 'failed';
	readonly detail?: string;
	readonly refreshedAt: string;
	readonly groups: readonly AzureResourceGroupInfo[];
	readonly truncated: boolean;
}

export interface AwsVpcInfo {
	readonly vpcId: string;
	readonly cidrBlock?: string;
	readonly isDefault: boolean;
	readonly state?: string;
	readonly name?: string;
}

export interface AwsVpcsPayload {
	readonly status: 'ok' | 'cliMissing' | 'notSignedIn' | 'noAccess' | 'timedOut' | 'failed';
	readonly detail?: string;
	readonly region: string;
	readonly refreshedAt: string;
	readonly vpcs: readonly AwsVpcInfo[];
	readonly truncated: boolean;
}

export interface GcpNetworkInfo {
	readonly name: string;
	readonly autoCreateSubnetworks: boolean;
	readonly routingMode?: string;
}

export interface GcpNetworksPayload {
	readonly status: 'ok' | 'cliMissing' | 'notSignedIn' | 'noAccess' | 'timedOut' | 'failed';
	readonly detail?: string;
	readonly refreshedAt: string;
	readonly networks: readonly GcpNetworkInfo[];
	readonly truncated: boolean;
}

export interface AzureKeyVaultInfo {
	readonly name: string;
	readonly resourceGroup: string;
	readonly location: string;
	readonly vaultUri: string;
}

export interface AzureKeyVaultsPayload {
	readonly status: 'ok' | 'cliMissing' | 'notSignedIn' | 'noAccess' | 'timedOut' | 'failed';
	readonly detail?: string;
	readonly items: readonly AzureKeyVaultInfo[];
	readonly truncated: boolean;
}

export interface AwsSecretInfo {
	readonly name: string;
	readonly arn: string;
	readonly description?: string;
}

export interface AwsSecretsPayload {
	readonly status: 'ok' | 'cliMissing' | 'notSignedIn' | 'noAccess' | 'timedOut' | 'failed';
	readonly detail?: string;
	readonly region: string;
	readonly items: readonly AwsSecretInfo[];
	readonly truncated: boolean;
}

export interface GcpSecretInfo {
	readonly name: string;
	readonly fullName: string;
	readonly createTime?: string;
}

export interface GcpSecretsPayload {
	readonly status: 'ok' | 'cliMissing' | 'notSignedIn' | 'noAccess' | 'timedOut' | 'failed';
	readonly detail?: string;
	readonly items: readonly GcpSecretInfo[];
	readonly truncated: boolean;
}

export type InventoryDataBlockKind = 'azureRg' | 'awsVpc' | 'gcpNetwork' | 'azureKeyVault' | 'awsSecret' | 'gcpSecret';

export type CloudOpsPanelMessage =
	| { readonly type: 'refreshAll' }
	| { readonly type: 'checkSignIn'; readonly provider: CloudProvider }
	| { readonly type: 'openTerminal'; readonly provider: CloudProvider }
	| { readonly type: 'signInTerminal'; readonly provider: CloudProvider }
	| { readonly type: 'openAccounts'; readonly provider: CloudProvider }
	| { readonly type: 'linkDefault'; readonly provider: CloudProvider }
	| { readonly type: 'checkAzureQuotas'; readonly location: string }
	| { readonly type: 'checkAwsQuotas'; readonly region: string }
	| { readonly type: 'checkGcpQuotas'; readonly location: string }
	| { readonly type: 'listAzureResourceGroups' }
	| { readonly type: 'listAwsVpcs'; readonly region: string }
	| { readonly type: 'listGcpNetworks' }
	| { readonly type: 'loadAzureKeyVaults' }
	| { readonly type: 'loadAwsSecrets'; readonly region: string }
	| { readonly type: 'loadGcpSecrets' }
	| { readonly type: 'copyText'; readonly text: string; readonly label: string }
	| { readonly type: 'copyDataBlock'; readonly kind: InventoryDataBlockKind; readonly id: string; readonly secondary?: string };

const VALID_STATUSES = new Set(['ok', 'cliMissing', 'notSignedIn', 'noAccess', 'timedOut', 'failed']);
const VALID_PROVIDERS = new Set<string>(['azure', 'aws', 'google']);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmpty(value: unknown, max: number): string | undefined {
	if (typeof value !== 'string') { return undefined; }
	const trimmed = value.trim();
	return trimmed.length > 0 && trimmed.length <= max && !/[\u0000-\u001f\u007f]/.test(trimmed) ? trimmed : undefined;
}

export function parseAzureComputeQuotasPayload(value: unknown, fallbackLocation: string): AzureComputeQuotasPayload | undefined {
	if (!isRecord(value) || typeof value.status !== 'string' || !VALID_STATUSES.has(value.status) || !Array.isArray(value.quotas)) {
		return undefined;
	}
	const location = nonEmpty(value.location, 40)?.toLowerCase() ?? fallbackLocation;
	const refreshedAt = nonEmpty(value.refreshedAt, 64) ?? new Date().toISOString();
	const quotas: AzureComputeQuotaInfo[] = [];
	for (const entry of value.quotas) {
		if (quotas.length >= 200) { break; }
		if (!isRecord(entry)) { continue; }
		const name = nonEmpty(entry.name, 96);
		const localizedName = nonEmpty(entry.localizedName, 128) ?? name;
		if (!name || !localizedName) { continue; }
		if (typeof entry.currentValue !== 'number' || !Number.isFinite(entry.currentValue) || entry.currentValue < 0) { continue; }
		if (typeof entry.limit !== 'number' || !Number.isFinite(entry.limit) || entry.limit < 0) { continue; }
		quotas.push({ name, localizedName, currentValue: Math.floor(entry.currentValue), limit: Math.floor(entry.limit) });
	}
	return {
		status: value.status as AzureComputeQuotasPayload['status'],
		...(nonEmpty(value.detail, 256) ? { detail: nonEmpty(value.detail, 256) } : {}),
		location,
		refreshedAt,
		quotas,
		truncated: value.truncated === true || value.quotas.length > 200,
	};
}

export function parseAwsComputeQuotasPayload(value: unknown, fallbackRegion: string): AwsComputeQuotasPayload | undefined {
	if (!isRecord(value) || typeof value.status !== 'string' || !VALID_STATUSES.has(value.status) || !Array.isArray(value.quotas)) {
		return undefined;
	}
	const region = nonEmpty(value.region, 32)?.toLowerCase() ?? fallbackRegion;
	const refreshedAt = nonEmpty(value.refreshedAt, 64) ?? new Date().toISOString();
	const quotas: AwsComputeQuotaInfo[] = [];
	for (const entry of value.quotas) {
		if (quotas.length >= 200) { break; }
		if (!isRecord(entry)) { continue; }
		const name = nonEmpty(entry.name, 160);
		if (!name || typeof entry.value !== 'number' || !Number.isFinite(entry.value)) { continue; }
		quotas.push({
			name,
			...(nonEmpty(entry.code, 32) ? { code: nonEmpty(entry.code, 32) } : {}),
			value: entry.value,
			...(nonEmpty(entry.unit, 32) ? { unit: nonEmpty(entry.unit, 32) } : {}),
			adjustable: entry.adjustable === true,
		});
	}
	return {
		status: value.status as AwsComputeQuotasPayload['status'],
		...(nonEmpty(value.detail, 256) ? { detail: nonEmpty(value.detail, 256) } : {}),
		region,
		refreshedAt,
		quotas,
		truncated: value.truncated === true || value.quotas.length > 200,
	};
}

export function parseGcpComputeQuotasPayload(value: unknown, fallbackLocation: string): GcpComputeQuotasPayload | undefined {
	if (!isRecord(value) || typeof value.status !== 'string' || !VALID_STATUSES.has(value.status) || !Array.isArray(value.quotas)) {
		return undefined;
	}
	const location = nonEmpty(value.location, 40)?.toLowerCase() ?? fallbackLocation;
	const refreshedAt = nonEmpty(value.refreshedAt, 64) ?? new Date().toISOString();
	const quotas: GcpComputeQuotaInfo[] = [];
	for (const entry of value.quotas) {
		if (quotas.length >= 200) { break; }
		if (!isRecord(entry)) { continue; }
		const metric = nonEmpty(entry.metric, 96);
		if (!metric || typeof entry.usage !== 'number' || !Number.isFinite(entry.usage) || typeof entry.limit !== 'number' || !Number.isFinite(entry.limit)) { continue; }
		quotas.push({ metric, usage: entry.usage, limit: entry.limit });
	}
	return {
		status: value.status as GcpComputeQuotasPayload['status'],
		...(nonEmpty(value.detail, 256) ? { detail: nonEmpty(value.detail, 256) } : {}),
		location,
		refreshedAt,
		quotas,
		truncated: value.truncated === true || value.quotas.length > 200,
	};
}

export function parseAzureResourceGroupsPayload(value: unknown): AzureResourceGroupsPayload | undefined {
	if (!isRecord(value) || typeof value.status !== 'string' || !VALID_STATUSES.has(value.status) || !Array.isArray(value.groups)) {
		return undefined;
	}
	const refreshedAt = nonEmpty(value.refreshedAt, 64) ?? new Date().toISOString();
	const groups: AzureResourceGroupInfo[] = [];
	for (const entry of value.groups) {
		if (groups.length >= 200) { break; }
		if (!isRecord(entry)) { continue; }
		const name = nonEmpty(entry.name, 96);
		const location = nonEmpty(entry.location, 48);
		if (!name || !location) { continue; }
		groups.push({ name, location, ...(nonEmpty(entry.state, 32) ? { state: nonEmpty(entry.state, 32) } : {}) });
	}
	return {
		status: value.status as AzureResourceGroupsPayload['status'],
		...(nonEmpty(value.detail, 256) ? { detail: nonEmpty(value.detail, 256) } : {}),
		refreshedAt,
		groups,
		truncated: value.truncated === true || value.groups.length > 200,
	};
}

export function parseAwsVpcsPayload(value: unknown, fallbackRegion: string): AwsVpcsPayload | undefined {
	if (!isRecord(value) || typeof value.status !== 'string' || !VALID_STATUSES.has(value.status) || !Array.isArray(value.vpcs)) {
		return undefined;
	}
	const region = nonEmpty(value.region, 32)?.toLowerCase() ?? fallbackRegion;
	const refreshedAt = nonEmpty(value.refreshedAt, 64) ?? new Date().toISOString();
	const vpcs: AwsVpcInfo[] = [];
	for (const entry of value.vpcs) {
		if (vpcs.length >= 200) { break; }
		if (!isRecord(entry)) { continue; }
		const vpcId = nonEmpty(entry.vpcId, 48);
		if (!vpcId) { continue; }
		vpcs.push({
			vpcId,
			...(nonEmpty(entry.cidrBlock, 48) ? { cidrBlock: nonEmpty(entry.cidrBlock, 48) } : {}),
			isDefault: entry.isDefault === true,
			...(nonEmpty(entry.state, 32) ? { state: nonEmpty(entry.state, 32) } : {}),
			...(nonEmpty(entry.name, 96) ? { name: nonEmpty(entry.name, 96) } : {}),
		});
	}
	return {
		status: value.status as AwsVpcsPayload['status'],
		...(nonEmpty(value.detail, 256) ? { detail: nonEmpty(value.detail, 256) } : {}),
		region,
		refreshedAt,
		vpcs,
		truncated: value.truncated === true || value.vpcs.length > 200,
	};
}

export function parseGcpNetworksPayload(value: unknown): GcpNetworksPayload | undefined {
	if (!isRecord(value) || typeof value.status !== 'string' || !VALID_STATUSES.has(value.status) || !Array.isArray(value.networks)) {
		return undefined;
	}
	const refreshedAt = nonEmpty(value.refreshedAt, 64) ?? new Date().toISOString();
	const networks: GcpNetworkInfo[] = [];
	for (const entry of value.networks) {
		if (networks.length >= 200) { break; }
		if (!isRecord(entry)) { continue; }
		const name = nonEmpty(entry.name, 96);
		if (!name) { continue; }
		networks.push({
			name,
			autoCreateSubnetworks: entry.autoCreateSubnetworks === true,
			...(nonEmpty(entry.routingMode, 32) ? { routingMode: nonEmpty(entry.routingMode, 32) } : {}),
		});
	}
	return {
		status: value.status as GcpNetworksPayload['status'],
		...(nonEmpty(value.detail, 256) ? { detail: nonEmpty(value.detail, 256) } : {}),
		refreshedAt,
		networks,
		truncated: value.truncated === true || value.networks.length > 200,
	};
}

export function parseAzureKeyVaultsPayload(value: unknown): AzureKeyVaultsPayload | undefined {
	if (!isRecord(value) || typeof value.status !== 'string' || !VALID_STATUSES.has(value.status) || !Array.isArray(value.items)) {
		return undefined;
	}
	const items: AzureKeyVaultInfo[] = [];
	for (const entry of value.items) {
		if (items.length >= 200) { break; }
		if (!isRecord(entry)) { continue; }
		const name = nonEmpty(entry.name, 64);
		const resourceGroup = nonEmpty(entry.resourceGroup, 128);
		const location = nonEmpty(entry.location, 64) ?? '';
		const vaultUri = nonEmpty(entry.vaultUri, 256) ?? '';
		if (!name || !resourceGroup) { continue; }
		items.push({ name, resourceGroup, location, vaultUri });
	}
	return {
		status: value.status as AzureKeyVaultsPayload['status'],
		...(nonEmpty(value.detail, 256) ? { detail: nonEmpty(value.detail, 256) } : {}),
		items,
		truncated: value.truncated === true || value.items.length > 200,
	};
}

export function parseAwsSecretsPayload(value: unknown, fallbackRegion: string): AwsSecretsPayload | undefined {
	if (!isRecord(value) || typeof value.status !== 'string' || !VALID_STATUSES.has(value.status) || !Array.isArray(value.items)) {
		return undefined;
	}
	const region = nonEmpty(value.region, 32)?.toLowerCase() ?? fallbackRegion;
	const items: AwsSecretInfo[] = [];
	for (const entry of value.items) {
		if (items.length >= 200) { break; }
		if (!isRecord(entry)) { continue; }
		const name = nonEmpty(entry.name, 256);
		const arn = nonEmpty(entry.arn, 512) ?? '';
		if (!name) { continue; }
		items.push({
			name,
			arn,
			...(nonEmpty(entry.description, 256) ? { description: nonEmpty(entry.description, 256) } : {}),
		});
	}
	return {
		status: value.status as AwsSecretsPayload['status'],
		...(nonEmpty(value.detail, 256) ? { detail: nonEmpty(value.detail, 256) } : {}),
		region,
		items,
		truncated: value.truncated === true || value.items.length > 200,
	};
}

export function parseGcpSecretsPayload(value: unknown): GcpSecretsPayload | undefined {
	if (!isRecord(value) || typeof value.status !== 'string' || !VALID_STATUSES.has(value.status) || !Array.isArray(value.items)) {
		return undefined;
	}
	const items: GcpSecretInfo[] = [];
	for (const entry of value.items) {
		if (items.length >= 200) { break; }
		if (!isRecord(entry)) { continue; }
		const name = nonEmpty(entry.name, 256);
		const fullName = nonEmpty(entry.fullName, 512) ?? name ?? '';
		if (!name) { continue; }
		items.push({
			name,
			fullName,
			...(nonEmpty(entry.createTime, 64) ? { createTime: nonEmpty(entry.createTime, 64) } : {}),
		});
	}
	return {
		status: value.status as GcpSecretsPayload['status'],
		...(nonEmpty(value.detail, 256) ? { detail: nonEmpty(value.detail, 256) } : {}),
		items,
		truncated: value.truncated === true || value.items.length > 200,
	};
}

export function parseCloudOpsMessage(value: unknown): CloudOpsPanelMessage | undefined {
	if (!isRecord(value) || typeof value.type !== 'string') { return undefined; }
	if (value.type === 'refreshAll' || value.type === 'listAzureResourceGroups' || value.type === 'listGcpNetworks' || value.type === 'loadAzureKeyVaults' || value.type === 'loadGcpSecrets') {
		return { type: value.type };
	}
	if (value.type === 'checkAzureQuotas') {
		const location = typeof value.location === 'string' ? value.location.trim().toLowerCase() : '';
		return /^[a-z0-9]{2,40}$/.test(location) ? { type: 'checkAzureQuotas', location } : undefined;
	}
	if (value.type === 'checkAwsQuotas' || value.type === 'listAwsVpcs' || value.type === 'loadAwsSecrets') {
		const region = typeof value.region === 'string' ? value.region.trim().toLowerCase() : '';
		return region.length >= 4 && region.length <= 32 && /^[a-z][a-z0-9-]*[a-z0-9]$/.test(region) && region.includes('-') && !region.includes('--')
			? { type: value.type, region }
			: undefined;
	}
	if (value.type === 'checkGcpQuotas') {
		const location = typeof value.location === 'string' ? value.location.trim().toLowerCase() : '';
		return location.length >= 4 && location.length <= 40 && /^[a-z][a-z0-9-]*[a-z0-9]$/.test(location) && location.includes('-') && !location.includes('--')
			? { type: 'checkGcpQuotas', location }
			: undefined;
	}
	if (value.type === 'copyText') {
		const text = nonEmpty(value.text, 512);
		const label = nonEmpty(value.label, 64);
		return text && label ? { type: 'copyText', text, label } : undefined;
	}
	if (value.type === 'copyDataBlock') {
		const id = nonEmpty(value.id, 256);
		if (!id) { return undefined; }
		if (value.kind === 'azureRg' || value.kind === 'awsVpc' || value.kind === 'gcpNetwork' || value.kind === 'gcpSecret') {
			return /^[A-Za-z0-9._-]+$/.test(id) ? { type: 'copyDataBlock', kind: value.kind, id } : undefined;
		}
		if (value.kind === 'awsSecret') {
			return /^[A-Za-z0-9._/@+=-]+$/.test(id) ? { type: 'copyDataBlock', kind: 'awsSecret', id } : undefined;
		}
		if (value.kind === 'azureKeyVault') {
			const secondary = nonEmpty(value.secondary, 128);
			return /^[A-Za-z0-9-]+$/.test(id) && secondary && /^[A-Za-z0-9._()-]+$/.test(secondary)
				? { type: 'copyDataBlock', kind: 'azureKeyVault', id, secondary }
				: undefined;
		}
		return undefined;
	}
	if (typeof value.provider !== 'string' || !VALID_PROVIDERS.has(value.provider)) { return undefined; }
	const provider = value.provider as CloudProvider;
	switch (value.type) {
		case 'checkSignIn':
		case 'openTerminal':
		case 'signInTerminal':
		case 'openAccounts':
		case 'linkDefault':
			return { type: value.type, provider };
		default:
			return undefined;
	}
}

export interface CloudOpsPanelState {
	readonly projectOpen: boolean;
	readonly projectName?: string;
	readonly terminalEnabled: boolean;
	readonly usedProviders?: readonly CloudProvider[];
	readonly connections?: readonly CloudConnection[];
	readonly signInChecks: Readonly<Partial<Record<CloudProvider, SignInCheck>>>;
	readonly defaultAccounts?: Readonly<Partial<Record<CloudProvider, { readonly label: string }>>>;
	readonly checking: readonly CloudProvider[];
	readonly azureQuotas?: { readonly loading: boolean; readonly data?: AzureComputeQuotasPayload };
	readonly awsQuotas?: { readonly loading: boolean; readonly data?: AwsComputeQuotasPayload };
	readonly gcpQuotas?: { readonly loading: boolean; readonly data?: GcpComputeQuotasPayload };
	readonly azureResourceGroups?: { readonly loading: boolean; readonly data?: AzureResourceGroupsPayload };
	readonly awsVpcs?: { readonly loading: boolean; readonly data?: AwsVpcsPayload };
	readonly gcpNetworks?: { readonly loading: boolean; readonly data?: GcpNetworksPayload };
	readonly azureKeyVaults?: { readonly loading: boolean; readonly data?: AzureKeyVaultsPayload };
	readonly awsSecrets?: { readonly loading: boolean; readonly data?: AwsSecretsPayload };
	readonly gcpSecrets?: { readonly loading: boolean; readonly data?: GcpSecretsPayload };
	readonly defaultAzureLocation: string;
	readonly defaultAwsRegion: string;
	readonly defaultGcpLocation?: string;
	readonly nowSec?: number;
}

export function formatCheckedAge(checkedAt: number | undefined, nowSec = Math.floor(Date.now() / 1000)): string | undefined {
	if (typeof checkedAt !== 'number' || !Number.isFinite(checkedAt) || checkedAt <= 0) { return undefined; }
	const delta = Math.max(0, Math.floor(nowSec - checkedAt));
	if (delta < 60) { return 'just now'; }
	const mins = Math.floor(delta / 60);
	if (mins < 60) { return `${mins}m ago`; }
	const hrs = Math.floor(mins / 60);
	return `${hrs}h ago`;
}

/** Returns true when a linked cloud connection or sign-in target indicates a Production account. */
export function isProductionConnection(conn: CloudConnection | undefined, check: SignInCheck | undefined): boolean {
	if (!conn?.linked) { return false; }
	return (
		isProductionLabel(conn.binding?.label) ||
		isProductionLabel(conn.binding?.profile) ||
		isProductionLabel(conn.binding?.projectId) ||
		isProductionLabel(check?.targetName)
	);
}

/** Picks the best 1-click default account from `listCloudAccounts` output (Azure isDefault, AWS default profile, first GCP project). */
export function pickDefaultCloudAccount(accounts: readonly CloudAccount[]): { readonly account: CloudAccount; readonly label: string } | undefined {
	if (accounts.length === 0) { return undefined; }
	const first = accounts[0];
	switch (first.provider) {
		case 'azure': {
			const match = accounts.find((a): a is Extract<CloudAccount, { provider: 'azure' }> => a.provider === 'azure' && a.isDefault) ?? first;
			return { account: match, label: match.name || match.subscriptionId };
		}
		case 'aws': {
			const match = accounts.find((a): a is Extract<CloudAccount, { provider: 'aws' }> => a.provider === 'aws' && a.profile === 'default') ?? first;
			return { account: match, label: match.profile };
		}
		case 'google':
			return { account: first, label: first.name || first.projectId };
	}
}

/** Compact Status Bar summary showing which clouds are signed in for the active project. */
export function formatCloudStatusBar(state: Pick<CloudOpsPanelState, 'projectOpen' | 'connections' | 'signInChecks' | 'defaultAccounts'>): { readonly text: string; readonly tooltip: string; readonly isProduction: boolean } {
	if (!state.projectOpen) {
		return { text: '$(cloud) CloudForge', tooltip: 'Open a CloudForge project to track cloud sign-in and quotas.', isProduction: false };
	}
	const labels: Record<CloudProvider, string> = { azure: 'Azure', aws: 'AWS', google: 'GCP' };
	const anyLinked = Boolean(state.connections?.some(c => c.linked));
	if (!anyLinked) {
		const readyProviders = (['azure', 'aws', 'google'] as const).filter(p => state.signInChecks[p]?.status === 'ok' || !!state.defaultAccounts?.[p]);
		if (readyProviders.length > 0) {
			return {
				text: '$(cloud) Cloud: CLI ready',
				tooltip: `CLI sign-in detected (${readyProviders.map(p => labels[p]).join(', ')}). Click to open Cloud Operations and link an account to this project.`,
				isProduction: false,
			};
		}
		return {
			text: '$(cloud) Cloud: Not linked',
			tooltip: 'No cloud accounts are linked to this project. Click to open Cloud Operations and link an account.',
			isProduction: false,
		};
	}
	const parts: string[] = [];
	const tips: string[] = [];
	let isProduction = false;
	for (const p of ['azure', 'aws', 'google'] as const) {
		const conn = state.connections?.find(c => c.provider === p);
		const check = state.signInChecks[p];
		if (isProductionConnection(conn, check)) {
			isProduction = true;
		}
		if (check?.status === 'ok') {
			parts.push(`${labels[p]} ✓`);
			tips.push(`${labels[p]}: Signed in${check.targetName ? ` (${check.targetName})` : ''}`);
		} else if (check && check.status !== 'cliMissing') {
			parts.push(`${labels[p]} !`);
			tips.push(`${labels[p]}: ${check.status} — ${check.detail}`);
		} else if (conn?.linked) {
			parts.push(`${labels[p]} ·`);
			tips.push(`${labels[p]}: Linked (click to check sign-in)`);
		}
	}
	if (parts.length === 0) {
		return { text: '$(cloud) Cloud: Not linked', tooltip: 'No cloud accounts are linked to this project. Click to open Cloud Operations and link an account.', isProduction: false };
	}
	const prefix = isProduction ? '$(shield) PROD · ' : '$(cloud) ';
	const prodTip = isProduction ? '⚠ Production cloud account linked — verify target before running plans or terminal commands.\n' : '';
	return {
		text: `${prefix}${parts.join(' · ')}`,
		tooltip: `${prodTip}${tips.join('\n')}\nClick to open CloudForge Cloud Ops panel.`,
		isProduction,
	};
}

/** Formats a clean Terraform `data` source snippet for an existing inventory resource. */
export function buildInventoryDataBlock(kind: InventoryDataBlockKind, id: string, secondary?: string): string {
	const safeIdent = id.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z]+/, 'existing_').replace(/_+$/, '') || 'existing';
	switch (kind) {
		case 'azureRg':
			return `data "azurerm_resource_group" "${safeIdent}" {\n  name = "${id}"\n}\n`;
		case 'awsVpc':
			return `data "aws_vpc" "${safeIdent}" {\n  id = "${id}"\n}\n`;
		case 'gcpNetwork':
			return `data "google_compute_network" "${safeIdent}" {\n  name = "${id}"\n}\n`;
		case 'azureKeyVault':
			return `data "azurerm_key_vault" "${safeIdent}" {\n  name                = "${id}"\n  resource_group_name = "${secondary ?? ''}"\n}\n`;
		case 'awsSecret':
			return `data "aws_secretsmanager_secret_version" "${safeIdent}" {\n  secret_id = "${id}"\n}\n`;
		case 'gcpSecret':
			return `data "google_secret_manager_secret_version" "${safeIdent}" {\n  secret = "${id}"\n}\n`;
	}
}

function escapeHtml(text: string): string {
	return text.replace(/[&<>"']/g, ch => ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;');
}

export function buildCloudOpsPanelHtml(state: CloudOpsPanelState, nonce: string): string {
	const providers: readonly { readonly id: CloudProvider; readonly name: string; readonly cli: string }[] = [
		{ id: 'azure', name: 'Azure', cli: 'az' },
		{ id: 'aws', name: 'AWS', cli: 'aws' },
		{ id: 'google', name: 'Google Cloud', cli: 'gcloud' },
	];

	const cards = providers.map(p => {
		const conn = state.connections?.find(c => c.provider === p.id);
		const check = state.signInChecks[p.id];
		const isChecking = state.checking.includes(p.id);
		const badgeClass = isChecking ? 'muted' : check?.status === 'ok' ? 'ok' : check ? 'warn' : 'muted';
		const badgeText = isChecking
			? 'Checking…'
			: check?.status === 'ok'
				? 'Signed in'
				: check?.status === 'notSignedIn'
					? 'Not signed in'
					: check?.status === 'expired'
						? 'Expired'
						: check?.status === 'mismatch'
							? 'Account mismatch'
							: check?.status === 'cliMissing'
								? 'CLI missing'
								: check
									? check.status
									: 'Not checked';
		const accountLine = check?.targetName
			? escapeHtml(check.targetName)
			: conn?.linked
				? 'Linked to project'
				: 'No project link';
		const isUsed = state.usedProviders?.includes(p.id) ?? false;
		const usedChip = isUsed ? '<span class="pill used">Used here</span>' : '';
		const prodChip = isProductionConnection(conn, check) ? '<span class="pill prod">PROD</span>' : '';
		const age = !isChecking ? formatCheckedAge(check?.checkedAt, state.nowSec) : undefined;
		const ageText = age ? ` · Checked ${age}` : '';
		const detailLine = check && check.status !== 'ok' ? `<div class="detail">${escapeHtml(check.detail)}</div>` : '';
		const defaultAcc = !conn?.linked ? state.defaultAccounts?.[p.id] : undefined;
		const linkDefaultBtn = defaultAcc
			? `<button type="button" class="primary" data-action="linkDefault" data-provider="${p.id}"${!state.projectOpen ? ' disabled' : ''}>Link ${escapeHtml(defaultAcc.label)}</button>`
			: '';
		const terminalBtns = state.terminalEnabled
			? `<button type="button" data-action="signInTerminal" data-provider="${p.id}">CLI Sign-In</button><button type="button" data-action="openTerminal" data-provider="${p.id}">Terminal</button>`
			: '';
		return `<div class="card">
			<div class="card-head"><strong>${escapeHtml(p.name)}</strong><span>${prodChip} ${usedChip} <span class="pill ${badgeClass}">${escapeHtml(badgeText)}</span></span></div>
			<div class="meta">CLI: <code>${p.cli}</code>${conn ? (conn.cliFound ? ' (found)' : ' (missing)') : ''} · ${accountLine}${escapeHtml(ageText)}</div>
			${detailLine}
			<div class="actions">
				${linkDefaultBtn}
				<button type="button" data-action="checkSignIn" data-provider="${p.id}"${isChecking || !state.projectOpen ? ' disabled' : ''}>Check Sign-In</button>
				${terminalBtns}
				<button type="button" data-action="openAccounts" data-provider="${p.id}">Accounts</button>
			</div>
		</div>`;
	}).join('');

	const azQuotasHtml = (() => {
		const q = state.azureQuotas;
		if (!q) { return ''; }
		if (q.loading) { return '<p class="muted">Querying live Azure Compute quotas…</p>'; }
		if (!q.data) { return ''; }
		if (q.data.status !== 'ok') { return `<p class="warn-text">${escapeHtml(q.data.detail ?? 'Could not load Azure quotas.')}</p>`; }
		const rows = q.data.quotas.slice(0, 12).map(item => {
			const pct = item.limit > 0 ? Math.round((item.currentValue / item.limit) * 100) : 0;
			const high = pct >= 80 ? ' class="high"' : '';
			return `<tr${high}><td>${escapeHtml(item.localizedName)}</td><td>${item.currentValue} / ${item.limit}</td><td>${pct}%</td></tr>`;
		}).join('');
		return `<div class="quota-box"><h3>Azure Compute Quotas (${escapeHtml(q.data.location)}) · session-only · read-only</h3><table><thead><tr><th>Resource</th><th>Used / Limit</th><th>%</th></tr></thead><tbody>${rows}</tbody></table></div>`;
	})();

	const awsQuotasHtml = (() => {
		const q = state.awsQuotas;
		if (!q) { return ''; }
		if (q.loading) { return '<p class="muted">Querying live AWS EC2 service quotas…</p>'; }
		if (!q.data) { return ''; }
		if (q.data.status !== 'ok') { return `<p class="warn-text">${escapeHtml(q.data.detail ?? 'Could not load AWS quotas.')}</p>`; }
		const rows = q.data.quotas.slice(0, 12).map(item =>
			`<tr><td>${escapeHtml(item.name)}</td><td>${item.value}${item.unit && item.unit !== 'None' ? ' ' + escapeHtml(item.unit) : ''}</td><td>${item.adjustable ? 'Yes' : 'No'}</td></tr>`
		).join('');
		return `<div class="quota-box"><h3>AWS EC2 Service Quotas (${escapeHtml(q.data.region)}) · session-only · read-only</h3><table><thead><tr><th>Quota</th><th>Limit</th><th>Adjustable</th></tr></thead><tbody>${rows}</tbody></table></div>`;
	})();

	const gcpQuotasHtml = (() => {
		const q = state.gcpQuotas;
		if (!q) { return ''; }
		if (q.loading) { return '<p class="muted">Querying live GCP Compute quotas…</p>'; }
		if (!q.data) { return ''; }
		if (q.data.status !== 'ok') { return `<p class="warn-text">${escapeHtml(q.data.detail ?? 'Could not load GCP quotas.')}</p>`; }
		const rows = q.data.quotas.slice(0, 12).map(item => {
			const pct = item.limit > 0 ? Math.round((item.usage / item.limit) * 100) : 0;
			const high = pct >= 80 ? ' class="high"' : '';
			return `<tr${high}><td>${escapeHtml(item.metric)}</td><td>${item.usage} / ${item.limit}</td><td>${pct}%</td></tr>`;
		}).join('');
		return `<div class="quota-box"><h3>GCP Compute Quotas (${escapeHtml(q.data.location)}) · session-only · read-only</h3><table><thead><tr><th>Metric</th><th>Used / Limit</th><th>%</th></tr></thead><tbody>${rows}</tbody></table></div>`;
	})();

	const inventoryHtml = [
		(() => {
			const inv = state.azureResourceGroups;
			if (!inv) { return ''; }
			if (inv.loading) { return '<p class="muted">Listing Azure Resource Groups…</p>'; }
			if (!inv.data) { return ''; }
			if (inv.data.status !== 'ok') { return `<p class="warn-text">${escapeHtml(inv.data.detail ?? 'Could not list Azure Resource Groups.')}</p>`; }
			const rows = inv.data.groups.slice(0, 20).map(g =>
				`<tr><td><code>${escapeHtml(g.name)}</code></td><td>${escapeHtml(g.location)}</td><td>${escapeHtml(g.state ?? '')}</td><td><button type="button" data-action="copyText" data-text="${escapeHtml(g.name)}" data-label="Resource group name">Copy</button> <button type="button" data-action="copyDataBlock" data-kind="azureRg" data-id="${escapeHtml(g.name)}">Copy data</button></td></tr>`
			).join('');
			return `<div class="quota-box"><h3>Azure Resource Groups (${inv.data.groups.length}) · read-only</h3><table><thead><tr><th>Name</th><th>Location</th><th>State</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>`;
		})(),
		(() => {
			const inv = state.awsVpcs;
			if (!inv) { return ''; }
			if (inv.loading) { return '<p class="muted">Listing AWS VPCs…</p>'; }
			if (!inv.data) { return ''; }
			if (inv.data.status !== 'ok') { return `<p class="warn-text">${escapeHtml(inv.data.detail ?? 'Could not list AWS VPCs.')}</p>`; }
			const rows = inv.data.vpcs.slice(0, 20).map(v =>
				`<tr><td><code>${escapeHtml(v.vpcId)}</code>${v.isDefault ? ' (default)' : ''}</td><td>${escapeHtml(v.name ?? '—')}</td><td><code>${escapeHtml(v.cidrBlock ?? '')}</code></td><td><button type="button" data-action="copyText" data-text="${escapeHtml(v.vpcId)}" data-label="VPC ID">Copy</button> <button type="button" data-action="copyDataBlock" data-kind="awsVpc" data-id="${escapeHtml(v.vpcId)}">Copy data</button></td></tr>`
			).join('');
			return `<div class="quota-box"><h3>AWS VPCs (${escapeHtml(inv.data.region)}, ${inv.data.vpcs.length}) · read-only</h3><table><thead><tr><th>VPC ID</th><th>Name</th><th>CIDR</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>`;
		})(),
		(() => {
			const inv = state.gcpNetworks;
			if (!inv) { return ''; }
			if (inv.loading) { return '<p class="muted">Listing GCP VPC Networks…</p>'; }
			if (!inv.data) { return ''; }
			if (inv.data.status !== 'ok') { return `<p class="warn-text">${escapeHtml(inv.data.detail ?? 'Could not list GCP VPC Networks.')}</p>`; }
			const rows = inv.data.networks.slice(0, 20).map(n =>
				`<tr><td><code>${escapeHtml(n.name)}</code></td><td>${escapeHtml(n.routingMode ?? '')}</td><td>${n.autoCreateSubnetworks ? 'Auto' : 'Custom'}</td><td><button type="button" data-action="copyText" data-text="${escapeHtml(n.name)}" data-label="GCP network name">Copy</button> <button type="button" data-action="copyDataBlock" data-kind="gcpNetwork" data-id="${escapeHtml(n.name)}">Copy data</button></td></tr>`
			).join('');
			return `<div class="quota-box"><h3>GCP VPC Networks (${inv.data.networks.length}) · read-only</h3><table><thead><tr><th>Name</th><th>Routing</th><th>Subnets</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>`;
		})(),
		(() => {
			const inv = state.azureKeyVaults;
			if (!inv) { return ''; }
			if (inv.loading) { return '<p class="muted">Listing Azure Key Vaults…</p>'; }
			if (!inv.data) { return ''; }
			if (inv.data.status !== 'ok') { return `<p class="warn-text">${escapeHtml(inv.data.detail ?? 'Could not list Azure Key Vaults.')}</p>`; }
			const rows = inv.data.items.slice(0, 20).map(v =>
				`<tr><td><code>${escapeHtml(v.name)}</code></td><td><code>${escapeHtml(v.resourceGroup)}</code></td><td>${escapeHtml(v.location)}</td><td><code>${escapeHtml(v.vaultUri)}</code></td><td><button type="button" data-action="copyText" data-text="${escapeHtml(v.name)}" data-label="Key Vault name">Copy</button> <button type="button" data-action="copyDataBlock" data-kind="azureKeyVault" data-id="${escapeHtml(v.name)}" data-secondary="${escapeHtml(v.resourceGroup)}">Copy data</button></td></tr>`
			).join('');
			return `<div class="quota-box"><h3>Azure Key Vaults (${inv.data.items.length}) · metadata-only</h3>${rows ? `<table><thead><tr><th>Name</th><th>Resource Group</th><th>Location</th><th>Vault URI</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="muted">No Azure Key Vaults found.</p>'}</div>`;
		})(),
		(() => {
			const inv = state.awsSecrets;
			if (!inv) { return ''; }
			if (inv.loading) { return '<p class="muted">Listing AWS Secrets Manager metadata…</p>'; }
			if (!inv.data) { return ''; }
			if (inv.data.status !== 'ok') { return `<p class="warn-text">${escapeHtml(inv.data.detail ?? 'Could not list AWS Secrets.')}</p>`; }
			const rows = inv.data.items.slice(0, 20).map(s =>
				`<tr><td><code>${escapeHtml(s.name)}</code></td><td><code>${escapeHtml(s.arn)}</code></td><td>${escapeHtml(s.description ?? '—')}</td><td><button type="button" data-action="copyText" data-text="${escapeHtml(s.name)}" data-label="AWS secret name">Copy</button> <button type="button" data-action="copyDataBlock" data-kind="awsSecret" data-id="${escapeHtml(s.name)}">Copy data</button></td></tr>`
			).join('');
			return `<div class="quota-box"><h3>AWS Secrets Manager (${escapeHtml(inv.data.region)}, ${inv.data.items.length}) · metadata-only</h3>${rows ? `<table><thead><tr><th>Name</th><th>ARN</th><th>Description</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="muted">No AWS Secrets found in this region.</p>'}</div>`;
		})(),
		(() => {
			const inv = state.gcpSecrets;
			if (!inv) { return ''; }
			if (inv.loading) { return '<p class="muted">Listing GCP Secret Manager metadata…</p>'; }
			if (!inv.data) { return ''; }
			if (inv.data.status !== 'ok') { return `<p class="warn-text">${escapeHtml(inv.data.detail ?? 'Could not list GCP Secrets.')}</p>`; }
			const rows = inv.data.items.slice(0, 20).map(s =>
				`<tr><td><code>${escapeHtml(s.name)}</code></td><td><code>${escapeHtml(s.fullName)}</code></td><td>${escapeHtml(s.createTime ?? '—')}</td><td><button type="button" data-action="copyText" data-text="${escapeHtml(s.name)}" data-label="GCP secret name">Copy</button> <button type="button" data-action="copyDataBlock" data-kind="gcpSecret" data-id="${escapeHtml(s.name)}">Copy data</button></td></tr>`
			).join('');
			return `<div class="quota-box"><h3>GCP Secret Manager (${inv.data.items.length}) · metadata-only</h3>${rows ? `<table><thead><tr><th>Name</th><th>Resource</th><th>Created</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="muted">No GCP Secrets found.</p>'}</div>`;
		})(),
	].join('');

	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">
body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); background: var(--vscode-panel-background, var(--vscode-editor-background)); margin: 0; padding: 10px 14px; font-size: 12px; }
.topbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; flex-wrap: wrap; }
.topbar-title { font-weight: 600; font-size: 13px; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 10px; margin-bottom: 12px; }
.card { border: 1px solid var(--vscode-panel-border); border-radius: 6px; padding: 10px 12px; background: var(--vscode-editorWidget-background, transparent); display: flex; flex-direction: column; gap: 6px; }
.card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.pill { font-size: 11px; padding: 1px 7px; border-radius: 10px; border: 1px solid var(--vscode-panel-border); }
.pill.ok { color: var(--vscode-testing-iconPassed, #3fb950); border-color: currentColor; }
.pill.warn { color: var(--vscode-editorWarning-foreground, #d29922); border-color: currentColor; }
.pill.muted { color: var(--vscode-descriptionForeground); }
.pill.used { color: var(--vscode-textLink-foreground, #58a6ff); border-color: currentColor; }
.pill.prod { color: var(--vscode-editorWarning-foreground, #d29922); border-color: currentColor; font-weight: 600; }
.meta, .muted { color: var(--vscode-descriptionForeground); font-size: 11px; }
.detail, .warn-text { color: var(--vscode-editorWarning-foreground, #d29922); font-size: 11px; }
.actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 2px; }
button { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: 1px solid var(--vscode-panel-border); border-radius: 4px; padding: 3px 8px; font-size: 11px; cursor: pointer; }
button:hover:not(:disabled) { background: var(--vscode-button-secondaryHoverBackground); }
button.primary { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border-color: transparent; }
button.primary:hover:not(:disabled) { background: var(--vscode-button-hoverBackground); }
button:disabled { opacity: 0.5; cursor: default; }
.quota-controls { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding-top: 8px; border-top: 1px solid var(--vscode-panel-border); margin-bottom: 8px; }
input { background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); border-radius: 4px; padding: 3px 6px; font-size: 11px; width: 120px; }
.quota-box { margin-top: 8px; }
.quota-box h3 { font-size: 12px; margin: 0 0 6px; font-weight: 600; }
table { width: 100%; border-collapse: collapse; font-size: 11px; }
th, td { text-align: left; padding: 4px 6px; border-bottom: 1px solid var(--vscode-panel-border); }
tr.high td { color: var(--vscode-editorWarning-foreground, #d29922); font-weight: 600; }
.notice { font-size: 11px; color: var(--vscode-descriptionForeground); margin-top: 6px; }
</style>
</head>
<body>
<div class="topbar">
	<span class="topbar-title">CloudForge Cloud Operations${state.projectName ? ' · ' + escapeHtml(state.projectName) : ''}</span>
	<button type="button" data-action="refreshAll"${!state.projectOpen ? ' disabled' : ''}>Check All Sign-Ins</button>
</div>
<div class="grid">${cards}</div>
<div class="quota-controls">
	<span class="muted">Regional Quotas:</span>
	<input id="az-loc" type="text" value="${escapeHtml(state.defaultAzureLocation)}" aria-label="Azure location" placeholder="uksouth" />
	<button type="button" data-action="checkAzureQuotas"${!state.projectOpen ? ' disabled' : ''}>Azure Quotas</button>
	<input id="aws-reg" type="text" value="${escapeHtml(state.defaultAwsRegion)}" aria-label="AWS region" placeholder="us-east-1" />
	<button type="button" data-action="checkAwsQuotas"${!state.projectOpen ? ' disabled' : ''}>AWS Quotas</button>
	<input id="gcp-loc" type="text" value="${escapeHtml(state.defaultGcpLocation ?? 'us-central1')}" aria-label="GCP region" placeholder="us-central1" />
	<button type="button" data-action="checkGcpQuotas"${!state.projectOpen ? ' disabled' : ''}>GCP Quotas</button>
</div>
<div class="quota-controls">
	<span class="muted">Read-Only Inventory:</span>
	<button type="button" data-action="listAzureResourceGroups"${!state.projectOpen ? ' disabled' : ''}>Azure Resource Groups</button>
	<button type="button" data-action="listAwsVpcs"${!state.projectOpen ? ' disabled' : ''}>AWS VPCs</button>
	<button type="button" data-action="listGcpNetworks"${!state.projectOpen ? ' disabled' : ''}>GCP Networks</button>
	<button type="button" data-action="loadAzureKeyVaults"${!state.projectOpen ? ' disabled' : ''}>Azure Key Vaults</button>
	<button type="button" data-action="loadAwsSecrets"${!state.projectOpen ? ' disabled' : ''}>AWS Secrets</button>
	<button type="button" data-action="loadGcpSecrets"${!state.projectOpen ? ' disabled' : ''}>GCP Secrets</button>
</div>
${azQuotasHtml}
${awsQuotasHtml}
${gcpQuotasHtml}
${inventoryHtml}
<p class="notice">Interactive CLI sign-in only. Stored CloudForge keys are never exported to terminals or shown here.</p>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
document.addEventListener('click', e => {
	const btn = e.target.closest('button[data-action]');
	if (!btn || btn.disabled) return;
	const action = btn.dataset.action;
	if (action === 'checkAzureQuotas') {
		const loc = document.getElementById('az-loc')?.value || '';
		vscode.postMessage({ type: 'checkAzureQuotas', location: loc });
	} else if (action === 'checkAwsQuotas' || action === 'listAwsVpcs' || action === 'loadAwsSecrets') {
		const reg = document.getElementById('aws-reg')?.value || '';
		vscode.postMessage({ type: action, region: reg });
	} else if (action === 'checkGcpQuotas') {
		const loc = document.getElementById('gcp-loc')?.value || '';
		vscode.postMessage({ type: 'checkGcpQuotas', location: loc });
	} else if (action === 'refreshAll' || action === 'listAzureResourceGroups' || action === 'listGcpNetworks' || action === 'loadAzureKeyVaults' || action === 'loadGcpSecrets') {
		vscode.postMessage({ type: action });
	} else if (action === 'copyText') {
		vscode.postMessage({ type: 'copyText', text: btn.dataset.text || '', label: btn.dataset.label || 'Value' });
	} else if (action === 'copyDataBlock') {
		vscode.postMessage({ type: 'copyDataBlock', kind: btn.dataset.kind || '', id: btn.dataset.id || '', ...(btn.dataset.secondary ? { secondary: btn.dataset.secondary } : {}) });
	} else {
		vscode.postMessage({ type: action, provider: btn.dataset.provider });
	}
});
</script>
</body>
</html>`;
}
