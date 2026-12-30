/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Side panel view models: the Rust `summarizeState` and `listCloudConnections` results, checked
// and reduced to what the CloudForge side panel shows. No `vscode` imports, so it is unit tested.

import { SSH_PUBLIC_KEY } from '../credentialsModel.ts';
import { accountPlace } from './accountPlaces.ts';

export type CloudProvider = 'azure' | 'aws' | 'google';
export const CLOUD_PROVIDERS: readonly CloudProvider[] = ['azure', 'aws', 'google'];

export interface StateResource {
	readonly address: string;
	readonly mode: 'managed' | 'data';
	readonly type: string;
	readonly provider: string;
	readonly instances: number;
}

export interface StateSummary {
	readonly sourceRevision: string;
	readonly backend: { readonly type: string; readonly declared: boolean; readonly file?: string; readonly settings: readonly string[]; readonly conflict: boolean };
	readonly initializedBackend?: { readonly type?: string; readonly matchesConfiguration: boolean };
	readonly workspaces: readonly string[];
	readonly localState:
	| { readonly present: false }
	| { readonly present: true; readonly readable: false }
	| {
		readonly present: true;
		readonly readable: true;
		readonly terraformVersion?: string;
		readonly serial?: number;
		readonly resources: readonly StateResource[];
		readonly outputs: readonly { readonly name: string; readonly sensitive: boolean }[];
		readonly truncated: boolean;
	};
}

export interface CloudConnection {
	readonly provider: CloudProvider;
	readonly signIn: string;
	readonly cliFound: boolean;
	readonly linked: boolean;
	readonly keyStored: boolean;
	/** As the service shows it: GUIDs masked, names and labels as entered. */
	readonly binding?: Readonly<Record<string, string>>;
	/** Provider aliases (`azurerm.west`) linked to their own account in this project. */
	readonly aliases: readonly CloudAliasLink[];
}

/** One aliased provider configuration's link, and the variables its provider block reads. */
export interface CloudAliasLink {
	readonly alias: string;
	readonly binding: Readonly<Record<string, string>>;
	readonly variables: readonly { readonly argument: string; readonly variable: string }[];
}

/** A Terraform provider alias, as the service accepts it. */
export const PROVIDER_ALIAS = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

export const PROJECT_SECRET_TYPES = ['password', 'apiKey', 'token', 'privateKey', 'connectionString', 'generic'] as const;
/** `sshKey` is made by CloudForge only: it is no variable, and nobody types one in. */
export type ProjectSecretType = typeof PROJECT_SECRET_TYPES[number] | 'sshKey';
export const PROJECT_SECRET_VAR_NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;

/** Metadata-only summary of a DPAPI-encrypted project secret from `listProjectSecrets`. Never holds values. */
export interface ProjectSecretMeta {
	readonly secretId: string;
	readonly varName: string;
	readonly label: string;
	readonly secretType: ProjectSecretType;
	readonly createdAt: string;
	readonly updatedAt: string;
	readonly available: boolean;
	/** The half of an SSH key that is no secret. */
	readonly publicKey?: string;
}

export function secretTypeLabel(secretType: ProjectSecretType): string {
	switch (secretType) {
		case 'password': return 'Password';
		case 'apiKey': return 'API key';
		case 'token': return 'Token';
		case 'privateKey': return 'Private key';
		case 'connectionString': return 'Connection string';
		case 'generic': return 'Generic';
		case 'sshKey': return 'SSH key';
	}
}

export type SignInStatus = 'ok' | 'mismatch' | 'notSignedIn' | 'noAccess' | 'expired' | 'noProfile' | 'failed' | 'cliMissing' | 'timedOut';
const SIGN_IN_STATUSES: readonly SignInStatus[] = ['ok', 'mismatch', 'notSignedIn', 'noAccess', 'expired', 'noProfile', 'failed', 'cliMissing', 'timedOut'];

/** The Rust `checkCloudSignIn` result: which account the provider CLI is signed in to, masked. */
export interface SignInCheck {
	readonly provider: CloudProvider;
	/** Set when the check was for a provider alias's link. */
	readonly alias?: string;
	readonly status: SignInStatus;
	readonly detail: string;
	readonly signedInAs?: string;
	readonly accountType?: string;
	readonly targetName?: string;
	/** Seconds since the Unix epoch. */
	readonly checkedAt?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, max = 512): string | undefined {
	return typeof value === 'string' && value.length > 0 && value.length <= max ? value : undefined;
}

function names(value: unknown, limit: number): string[] {
	return Array.isArray(value) ? value.map(item => text(item)).filter((item): item is string => !!item).slice(0, limit) : [];
}

function count(value: unknown): number | undefined {
	return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
}

export function parseStateSummary(value: unknown): StateSummary | undefined {
	if (!isRecord(value) || !text(value.sourceRevision, 64) || !isRecord(value.backend) || !text(value.backend.type, 64) || !isRecord(value.localState)) {
		return undefined;
	}
	const backend = value.backend;
	const local = value.localState;
	let localState: StateSummary['localState'];
	if (local.present !== true) {
		localState = { present: false };
	} else if (local.readable !== true) {
		localState = { present: true, readable: false };
	} else {
		const resources: StateResource[] = [];
		for (const item of Array.isArray(local.resources) ? local.resources.slice(0, 2048) : []) {
			if (isRecord(item) && text(item.address) && (item.mode === 'managed' || item.mode === 'data') && text(item.type, 128)) {
				resources.push({ address: item.address as string, mode: item.mode, type: item.type as string, provider: text(item.provider, 128) ?? '', instances: count(item.instances) ?? 0 });
			}
		}
		const outputs = (Array.isArray(local.outputs) ? local.outputs.slice(0, 512) : [])
			.filter(isRecord)
			.filter(item => !!text(item.name))
			.map(item => ({ name: item.name as string, sensitive: item.sensitive === true }));
		localState = {
			present: true,
			readable: true,
			...(text(local.terraformVersion, 32) ? { terraformVersion: local.terraformVersion as string } : {}),
			...(count(local.serial) !== undefined ? { serial: count(local.serial) } : {}),
			resources,
			outputs,
			truncated: local.truncated === true,
		};
	}
	const initialized = isRecord(value.initializedBackend)
		? { ...(text(value.initializedBackend.type, 64) ? { type: value.initializedBackend.type as string } : {}), matchesConfiguration: value.initializedBackend.matchesConfiguration === true }
		: undefined;
	return {
		sourceRevision: value.sourceRevision as string,
		backend: {
			type: backend.type as string,
			declared: backend.declared === true,
			...(text(backend.file, 255) ? { file: backend.file as string } : {}),
			settings: names(backend.settings, 64),
			conflict: backend.conflict === true,
		},
		...(initialized ? { initializedBackend: initialized } : {}),
		workspaces: names(value.workspaces, 256),
		localState,
	};
}

function shownBinding(value: unknown): Record<string, string> {
	const binding: Record<string, string> = {};
	if (isRecord(value)) {
		for (const [key, entry] of Object.entries(value).slice(0, 16)) {
			const shown = text(entry, 256);
			if (shown && /^[A-Za-z]{1,32}$/.test(key)) {
				binding[key] = shown;
			}
		}
	}
	return binding;
}

export function parseCloudConnections(value: unknown): CloudConnection[] | undefined {
	if (!isRecord(value) || !Array.isArray(value.connections)) {
		return undefined;
	}
	const rows: CloudConnection[] = [];
	for (const item of value.connections) {
		if (!isRecord(item) || !CLOUD_PROVIDERS.includes(item.provider as CloudProvider)) {
			continue;
		}
		const binding = shownBinding(item.binding);
		const aliases: CloudAliasLink[] = [];
		for (const entry of Array.isArray(item.aliases) ? item.aliases.slice(0, 32) : []) {
			if (!isRecord(entry) || typeof entry.alias !== 'string' || !PROVIDER_ALIAS.test(entry.alias)) {
				continue;
			}
			const variables = (Array.isArray(entry.variables) ? entry.variables.slice(0, 8) : [])
				.filter(isRecord)
				.filter(row => /^[a-z_]{1,32}$/.test(String(row.argument)) && /^[A-Za-z][A-Za-z0-9_]{0,96}$/.test(String(row.variable)))
				.map(row => ({ argument: row.argument as string, variable: row.variable as string }));
			aliases.push({ alias: entry.alias, binding: shownBinding(entry.binding), variables });
		}
		rows.push({
			provider: item.provider as CloudProvider,
			signIn: text(item.signIn, 64) ?? '',
			cliFound: item.cliFound === true,
			linked: item.linked === true,
			keyStored: item.keyStored === true,
			...(item.linked === true ? { binding } : {}),
			aliases,
		});
	}
	return rows;
}

export function parseSignInCheck(value: unknown, expectedProvider?: CloudProvider): SignInCheck | undefined {
	if (!isRecord(value) || !CLOUD_PROVIDERS.includes(value.provider as CloudProvider) || (expectedProvider && value.provider !== expectedProvider) || !SIGN_IN_STATUSES.includes(value.status as SignInStatus)) {
		return undefined;
	}
	const signedInAs = text(value.signedInAs, 128);
	const accountType = text(value.accountType, 32);
	const targetName = text(value.targetName, 128);
	return {
		provider: value.provider as CloudProvider,
		...(typeof value.alias === 'string' && PROVIDER_ALIAS.test(value.alias) ? { alias: value.alias } : {}),
		status: value.status as SignInStatus,
		detail: text(value.detail, 512) ?? '',
		...(signedInAs ? { signedInAs } : {}),
		...(accountType ? { accountType } : {}),
		...(targetName ? { targetName } : {}),
		...(count(value.checkedAt) !== undefined ? { checkedAt: count(value.checkedAt) } : {}),
	};
}

/** One account the signed-in CLI can use, from Rust `listCloudAccounts` (the link picker). */
export type CloudAccount =
	| { readonly provider: 'azure'; readonly subscriptionId: string; readonly tenantId: string; readonly name: string; readonly cloud: string; readonly isDefault: boolean; readonly group?: string }
	| { readonly provider: 'aws'; readonly profile: string }
	| { readonly provider: 'google'; readonly projectId: string; readonly name: string; readonly parent?: string };

export interface CloudAccountList {
	readonly provider: CloudProvider;
	readonly status: 'ok' | 'notSignedIn' | 'failed' | 'cliMissing' | 'timedOut';
	readonly detail: string;
	readonly accounts: readonly CloudAccount[];
	readonly truncated: boolean;
	/** Tenant, account alias, or organization display name. Set from the CLI, never from the service payload. */
	readonly home?: string;
}

const ACCOUNT_LIST_STATUSES = ['ok', 'notSignedIn', 'failed', 'cliMissing', 'timedOut'];
const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const AZURE_CLOUDS = ['AzureCloud', 'AzureUSGovernment', 'AzureChinaCloud'];
const PROFILE_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;
const GOOGLE_PROJECT_PATTERN = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;

function displayName(value: unknown, fallback: string): string {
	const name = text(value, 128);
	return name && !/[\u0000-\u001f\u007f]/.test(name) ? name : fallback;
}

/** Validates a `listCloudAccounts` result; entries that would not make a valid binding are dropped. */
export function parseCloudAccountList(value: unknown, expectedProvider?: CloudProvider): CloudAccountList | undefined {
	if (!isRecord(value) || !CLOUD_PROVIDERS.includes(value.provider as CloudProvider) || (expectedProvider && value.provider !== expectedProvider) || !ACCOUNT_LIST_STATUSES.includes(value.status as string)) {
		return undefined;
	}
	const provider = value.provider as CloudProvider;
	const accounts: CloudAccount[] = [];
	for (const item of Array.isArray(value.accounts) ? value.accounts.slice(0, 200) : []) {
		if (!isRecord(item)) {
			continue;
		}
		if (provider === 'azure') {
			const subscriptionId = typeof item.subscriptionId === 'string' ? item.subscriptionId.toLowerCase() : '';
			const tenantId = typeof item.tenantId === 'string' ? item.tenantId.toLowerCase() : '';
			if (GUID_PATTERN.test(subscriptionId) && GUID_PATTERN.test(tenantId) && AZURE_CLOUDS.includes(item.cloud as string)) {
				accounts.push({ provider, subscriptionId, tenantId, name: displayName(item.name, subscriptionId), cloud: item.cloud as string, isDefault: item.isDefault === true });
			}
		} else if (provider === 'aws') {
			if (typeof item.profile === 'string' && PROFILE_PATTERN.test(item.profile)) {
				accounts.push({ provider, profile: item.profile });
			}
		} else if (typeof item.projectId === 'string' && GOOGLE_PROJECT_PATTERN.test(item.projectId)) {
			accounts.push({ provider, projectId: item.projectId, name: displayName(item.name, item.projectId) });
		}
	}
	return {
		provider,
		status: value.status as CloudAccountList['status'],
		detail: text(value.detail, 512) ?? '',
		accounts,
		truncated: value.truncated === true,
	};
}

/** Pick-list rows for the accounts, the CLI default (or the current link) first. */
export function cloudAccountPickItems(list: CloudAccountList, current: Readonly<Record<string, string>> = {}): { readonly label: string; readonly description: string; readonly account: CloudAccount }[] {
	const tail = (id: string) => '…' + id.slice(-4);
	const rows = list.accounts.map(account => {
		switch (account.provider) {
			case 'azure': {
				const linked = current.subscriptionId === account.subscriptionId;
				const notes = [`subscription ${tail(account.subscriptionId)}`, `tenant ${tail(account.tenantId)}`];
				if (account.cloud !== 'AzureCloud') {
					notes.push(account.cloud);
				}
				if (linked) {
					notes.push('linked now');
				} else if (account.isDefault) {
					notes.push('CLI default');
				}
				return { label: account.name, description: notes.join(' · '), account, rank: linked ? 0 : account.isDefault ? 1 : 2 };
			}
			case 'aws': {
				const linked = current.profile === account.profile;
				return { label: account.profile, description: linked ? 'linked now' : account.profile === 'default' ? 'default profile' : '', account, rank: linked ? 0 : account.profile === 'default' ? 1 : 2 };
			}
			default: {
				const linked = current.projectId === account.projectId;
				return { label: account.name, description: account.projectId + (linked ? ' · linked now' : ''), account, rank: linked ? 0 : 2 };
			}
		}
	});
	return rows
		.sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label))
		.map(({ label, description, account }) => ({ label, description, account }));
}

/** Short words for a sign-in status, for tree rows and the status tab. */
export function signInLabel(status: SignInStatus): string {
	switch (status) {
		case 'ok': return 'Signed in';
		case 'mismatch': return 'Signed in elsewhere';
		case 'notSignedIn': return 'Not signed in';
		case 'noAccess': return 'No access';
		case 'expired': return 'Sign-in expired';
		case 'noProfile': return 'Profile missing';
		case 'cliMissing': return 'CLI not found';
		case 'timedOut': return 'Sign-in timed out';
		default: return 'Check failed';
	}
}

/** One line for a finished check: the status, who is signed in, and the target name when known. */
export function describeSignInCheck(check: SignInCheck): string {
	const who = check.signedInAs ? ` as ${check.signedInAs}` : '';
	const target = check.targetName ? ` · ${check.targetName}` : '';
	return `${signInLabel(check.status)}${who}${target}`;
}

export function providerLabel(provider: CloudProvider): string {
	return provider === 'azure' ? 'Azure' : provider === 'aws' ? 'AWS' : 'Google Cloud';
}

/** One line that says which target a linked connection points at. */
export function describeConnection(connection: CloudConnection): string {
	if (!connection.linked || !connection.binding) {
		const cli = connection.signIn || providerLabel(connection.provider);
		return connection.cliFound
			? `Not linked · ${cli} ready to link`
			: `Not linked · ${cli} not found — install it to link`;
	}
	const b = connection.binding;
	const label = b.label ? `${b.label} · ` : '';
	const key = connection.keyStored ? ' · key stored' : '';
	switch (connection.provider) {
		case 'azure':
			return `${label}subscription ${b.subscriptionId ?? '?'}${b.cloud && b.cloud !== 'AzureCloud' ? ` (${b.cloud})` : ''}${key}`;
		case 'aws':
			return `${label}profile ${b.profile ?? '?'}${b.region ? ` · ${b.region}` : ''}${key}`;
		default:
			return `${label}project ${b.projectId ?? '?'}${b.region ? ` · ${b.region}` : ''}`;
	}
}

/** Short state line for the status view and status tab. */
export function describeState(state: StateSummary): string {
	const backend = state.backend.declared ? `${state.backend.type} backend` : 'local state (no backend block)';
	const init = state.initializedBackend && !state.initializedBackend.matchesConfiguration ? ' · run init: backend changed' : '';
	if (!state.localState.present) {
		return `${backend}${init}`;
	}
	if (!state.localState.readable) {
		return `${backend} · terraform.tfstate unreadable${init}`;
	}
	const serial = state.localState.serial !== undefined ? ` · serial ${state.localState.serial}` : '';
	return `${backend} · ${state.localState.resources.length} resources in state${serial}${init}`;
}

/** Which providers an architecture uses, from its graph's resource types. */
export function providersInUse(resourceTypes: readonly (string | null | undefined)[]): CloudProvider[] {
	const used = new Set<CloudProvider>();
	for (const type of resourceTypes) {
		if (!type) {
			continue;
		}
		if (type.startsWith('azurerm_') || type.startsWith('azapi_') || type.startsWith('azuread_')) {
			used.add('azure');
		} else if (type.startsWith('aws_') || type.startsWith('awscc_')) {
			used.add('aws');
		} else if (type.startsWith('google_') || type.startsWith('google-beta_')) {
			used.add('google');
		}
	}
	return CLOUD_PROVIDERS.filter(provider => used.has(provider));
}

/** In-state resources the configuration no longer declares, and declared ones not yet in state. */
export function stateDrift(state: StateSummary, declared: readonly string[]): { readonly onlyInState: string[]; readonly notInState: string[] } {
	if (!state.localState.present || !state.localState.readable) {
		return { onlyInState: [], notInState: [] };
	}
	const inState = new Set(state.localState.resources.filter(resource => !resource.address.startsWith('module.')).map(resource => resource.address));
	const config = new Set(declared);
	return {
		onlyInState: [...inState].filter(address => !config.has(address)).sort(),
		notInState: [...config].filter(address => !inState.has(address)).sort(),
	};
}

// The Project Status tab: one page for the active project and architecture (graph, checks,
// Terraform state, cloud connections) with buttons that post back to the extension. Values come
// only from redacted service summaries.

export interface ProjectArchitectureStatus {
	readonly architectureId: string;
	readonly name: string;
	readonly active: boolean;
	readonly diagnostics?: { readonly errors: number; readonly warnings: number };
}

export interface StatusPageInput {
	readonly projectName?: string;
	readonly architectures?: readonly ProjectArchitectureStatus[];
	readonly architectureName?: string;
	readonly sourceRevision?: string;
	readonly resourceCount: number;
	readonly errorCount: number;
	readonly warningCount: number;
	readonly declaredAddresses: readonly string[];
	readonly providersInUse: readonly CloudProvider[];
	readonly state?: StateSummary;
	readonly stateError?: string;
	readonly connections?: readonly CloudConnection[];
	/** The last sign-in check for each provider in this session, if any. */
	readonly signInChecks?: Partial<Readonly<Record<CloudProvider, SignInCheck>>>;
	/** Providers whose CLI sign-in check is currently running. */
	readonly checking?: readonly CloudProvider[];
}

/** Messages the page may post; the extension accepts nothing else. */
export type StatusPageMessage =
	| { readonly type: 'openCanvas' }
	| { readonly type: 'openArchitecture'; readonly architectureId: string }
	| { readonly type: 'validate' }
	| { readonly type: 'refresh' }
	| { readonly type: 'linkConnection'; readonly provider: CloudProvider }
	| { readonly type: 'storeKey'; readonly provider: CloudProvider }
	| { readonly type: 'checkSignIn'; readonly provider: CloudProvider }
	| { readonly type: 'installCli'; readonly provider: CloudProvider }
	| { readonly type: 'openCloudAccounts'; readonly provider?: CloudProvider };

export function parseStatusPageMessage(value: unknown): StatusPageMessage | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}
	const message = value as { type?: unknown; provider?: unknown; architectureId?: unknown };
	switch (message.type) {
		case 'openArchitecture':
			return typeof message.architectureId === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(message.architectureId)
				? { type: 'openArchitecture', architectureId: message.architectureId }
				: undefined;
		case 'openCanvas':
		case 'validate':
		case 'refresh':
			return { type: message.type };
		case 'openCloudAccounts':
			return message.provider === 'azure' || message.provider === 'aws' || message.provider === 'google' ? { type: 'openCloudAccounts', provider: message.provider } : { type: 'openCloudAccounts' };
		case 'linkConnection':
		case 'storeKey':
		case 'checkSignIn':
		case 'installCli':
			return message.provider === 'azure' || message.provider === 'aws' || message.provider === 'google'
				? { type: message.type, provider: message.provider }
				: undefined;
		default:
			return undefined;
	}
}

export function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[character]!);
}

function card(title: string, body: string, actions = ''): string {
	return `<section class="card"><header><h2>${escapeHtml(title)}</h2>${actions}</header>${body}</section>`;
}

function list(items: readonly string[], empty: string, limit = 40): string {
	if (!items.length) {
		return `<p class="muted">${escapeHtml(empty)}</p>`;
	}
	const shown = items.slice(0, limit).map(item => `<li><code>${escapeHtml(item)}</code></li>`).join('');
	const more = items.length > limit ? `<li class="muted">and ${items.length - limit} more</li>` : '';
	return `<ul>${shown}${more}</ul>`;
}

export function buildStatusHtml(input: StatusPageInput, nonce: string, cspSource: string): string {
	const project = input.architectures ? card('Project architectures', input.architectures.length ? `<ul class="connections">${input.architectures.map(row => {
		const errors = row.diagnostics?.errors ?? 0;
		const warnings = row.diagnostics?.warnings ?? 0;
		const dotClass = row.diagnostics
			? (errors > 0 ? 'is-error' : warnings > 0 ? 'is-warning' : 'is-ok')
			: 'is-pending';
		const dotTitle = row.diagnostics
			? (errors > 0 ? `${errors} errors, ${warnings} warnings` : warnings > 0 ? `${warnings} warnings` : 'No errors or warnings')
			: 'Diagnostics pending';
		const detail = row.diagnostics
			? `${row.active ? '' : 'Last read · '}${errors} errors · ${warnings} warnings`
			: 'Graph diagnostics available after opening';
		return `<li class="connection"><div><span class="arch-dot ${dotClass}" title="${escapeHtml(dotTitle)}" aria-hidden="true"></span><strong>${escapeHtml(row.name)}</strong>${row.active ? ' <span class="muted">Active</span>' : ''}<div class="muted">${detail}</div></div><div class="actions"><button data-message="openArchitecture" data-architecture="${escapeHtml(row.architectureId)}" aria-label="Open ${escapeHtml(row.name)}">Open</button></div></li>`;
	}).join('')}</ul>` : '<p class="muted">This project has no architectures yet.</p>') : '';
	const architecture = input.architectureName
		? card('Active architecture', `
			<dl>
				<dt>Name</dt><dd>${escapeHtml(input.architectureName)}</dd>
				<dt>Revision</dt><dd><code>${escapeHtml((input.sourceRevision ?? '').slice(0, 12))}</code></dd>
				<dt>Resources</dt><dd>${input.resourceCount}</dd>
				<dt>Graph diagnostics</dt><dd>${input.errorCount} errors · ${input.warningCount} warnings</dd>
			</dl>`, '<div class="actions"><button data-message="openCanvas">Open canvas</button><button data-message="validate">Run checks</button></div>')
		: card('Active architecture', '<p class="muted">Open an architecture to see its status.</p>');

	let state = '';
	if (input.stateError) {
		state = card('Terraform state', `<p class="muted">${escapeHtml(input.stateError)}</p>`);
	} else if (input.state) {
		const s = input.state;
		const drift = stateDrift(s, input.declaredAddresses);
		const local = s.localState.present && s.localState.readable ? s.localState : undefined;
		state = card('Terraform state', `
			<p>${escapeHtml(describeState(s))}</p>
			<dl>
				<dt>Backend</dt><dd>${escapeHtml(s.backend.type)}${s.backend.file ? ` <span class="muted">in ${escapeHtml(s.backend.file)}</span>` : ''}${s.backend.conflict ? ' <strong>(more than one backend block)</strong>' : ''}</dd>
				<dt>Backend settings</dt><dd>${s.backend.settings.length ? s.backend.settings.map(name => `<code>${escapeHtml(name)}</code>`).join(' ') : '<span class="muted">none</span>'} <span class="muted">(names only)</span></dd>
				<dt>Workspaces</dt><dd>${s.workspaces.length ? s.workspaces.map(name => escapeHtml(name)).join(', ') : 'default'}</dd>
				${local?.terraformVersion ? `<dt>Written by</dt><dd>Terraform ${escapeHtml(local.terraformVersion)}</dd>` : ''}
			</dl>
			${local ? `<h3>In state, not in configuration</h3>${list(drift.onlyInState, 'None.')}<h3>In configuration, not yet in state</h3>${list(drift.notInState, 'None.')}<h3>Outputs</h3>${list(local.outputs.map(output => output.name + (output.sensitive ? ' (sensitive)' : '')), 'No outputs.')}` : '<p class="muted">Remote or missing state is not read. CloudForge shows only what is on disk in this architecture.</p>'}`);
	}

	let connections = '';
	if (input.connections) {
		const rows = input.connections.map(connection => {
			const used = input.providersInUse.includes(connection.provider);
			const warn = used && !connection.linked ? ' <strong>Used by this architecture but not linked.</strong>' : '';
			const key = connection.provider !== 'google' && connection.linked
				? `<button data-message="storeKey" data-provider="${connection.provider}">${connection.keyStored ? 'Replace key' : 'Store key'}</button>`
				: '';
			const check = connection.linked ? input.signInChecks?.[connection.provider] : undefined;
			const isChecking = connection.linked && (input.checking?.includes(connection.provider) ?? false);
			const checked = isChecking
				? '<div class="check muted" aria-live="polite">Checking CLI sign-in…</div>'
				: check
					? `<div class="check ${check.status === 'ok' ? 'good' : 'bad'}">${escapeHtml(describeSignInCheck(check))}${check.status === 'ok' ? '' : `<div class="muted">${escapeHtml(check.detail)}</div>`}</div>`
					: '';
			const checkButton = connection.linked
				? `<button data-message="checkSignIn" data-provider="${connection.provider}"${isChecking ? ' disabled aria-busy="true"' : ''}>${isChecking ? 'Checking…' : 'Check sign-in'}</button>`
				: '';
			const installButton = connection.cliFound
				? ''
				: `<button data-message="installCli" data-provider="${connection.provider}">Install ${escapeHtml(providerLabel(connection.provider))} CLI</button>`;
			return `<li class="connection"><div><strong>${escapeHtml(providerLabel(connection.provider))}</strong> <span class="muted">${escapeHtml(describeConnection(connection))}</span>${warn}${checked}</div>
				<div class="actions"><button data-message="linkConnection" data-provider="${connection.provider}">${connection.linked ? 'Change' : 'Link'}</button>${key}${checkButton}${installButton}</div></li>`;
		}).join('');
		connections = card('Cloud connections', `<ul class="connections">${rows}</ul><p class="muted">Linking lets a plan run against your real account after a sign-in check. Sign-in stays with the Azure, AWS and Google CLIs. Windows protects saved keys for this user.</p>`, '<button data-message="openCloudAccounts">Cloud accounts</button>');
	}

	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Project Status</title>
<style nonce="${nonce}">
* { box-sizing: border-box; }
body { font-family: "Mona Sans", var(--vscode-font-family), "Segoe UI", sans-serif; color: var(--vscode-foreground); background: var(--vscode-editor-background); margin: 0; padding: 28px 36px 40px; font-size: 13px; line-height: 20px; }
h1 { font-size: 20px; line-height: 28px; font-weight: 600; margin: 0 0 2px; } h2 { font-size: 14px; line-height: 20px; font-weight: 600; margin: 0; } h3 { font-size: 12px; line-height: 18px; font-weight: 600; margin: 16px 0 6px; color: var(--vscode-descriptionForeground); }
.top { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 20px; max-width: 1200px; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px; max-width: 1200px; }
.card { border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border)); border-radius: 10px; padding: 16px 18px; background: var(--vscode-editorWidget-background, var(--vscode-sideBar-background)); }
.card header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 12px; }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px 14px; margin: 0; font-size: 13px; } dt { color: var(--vscode-descriptionForeground); } dd { margin: 0; }
ul { margin: 0; padding-left: 18px; font-size: 13px; } .connections { list-style: none; padding: 0; } .connection { display: flex; justify-content: space-between; gap: 10px; padding: 10px 0; border-top: 1px solid var(--vscode-panel-border); } .connection:first-child { border-top: 0; }
.muted { color: var(--vscode-descriptionForeground); font-size: 12px; } code { font-family: var(--vscode-editor-font-family); font-size: 12px; }
.actions { display: flex; gap: 6px; flex-wrap: wrap; align-content: flex-start; }
.check { margin-top: 4px; font-size: 12px; } .check.good { color: var(--vscode-testing-iconPassed, var(--vscode-foreground)); } .check.bad { color: var(--vscode-editorWarning-foreground, var(--vscode-foreground)); }
.arch-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 7px; vertical-align: middle; background: var(--vscode-descriptionForeground); opacity: 0.45; }
.arch-dot.is-error { background: var(--vscode-problemsErrorIcon-foreground, var(--vscode-errorForeground, #e51400)); opacity: 1; }
.arch-dot.is-warning { background: var(--vscode-problemsWarningIcon-foreground, var(--vscode-editorWarning-foreground, #cca700)); opacity: 1; }
.arch-dot.is-ok { background: var(--vscode-testing-iconPassed, #388a34); opacity: 0.85; }
button { font: inherit; font-size: 12px; font-weight: 500; color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 1px solid transparent; border-radius: 6px; padding: 4px 10px; cursor: pointer; }
button:hover:not(:disabled) { background: var(--vscode-button-hoverBackground); } button:disabled { opacity: 0.6; cursor: default; } button:focus-visible { outline: 2px solid var(--vscode-focusBorder); outline-offset: 2px; }
@media (max-width: 760px) { body { padding: 20px; } .grid { grid-template-columns: 1fr; } }
</style>
</head>
<body>
<div class="top"><div><h1>${escapeHtml(input.projectName ?? input.architectureName ?? 'CloudForge')}</h1><div class="muted">Project status</div></div><button data-message="refresh">Refresh</button></div>
<div class="grid">${project}${architecture}${state}${connections}</div>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
document.addEventListener('click', event => {
	const button = event.target instanceof Element ? event.target.closest('button[data-message]') : null;
	if (!button) { return; }
	const message = { type: button.getAttribute('data-message') };
	const provider = button.getAttribute('data-provider');
	if (provider) { message.provider = provider; }
	const architectureId = button.getAttribute('data-architecture');
	if (architectureId) { message.architectureId = architectureId; }
	vscode.postMessage(message);
});
</script>
</body>
</html>`;
}

/**
 * Providers a plan should run signed in for: those the root's verified destinations (or graph
 * resource types) use that also have a matching default or alias link in this project. Order
 * follows CLOUD_PROVIDERS so the request is stable.
 */
export function planCloudProviders(
	resourceTypes: readonly (string | null | undefined)[],
	connections: readonly CloudConnection[],
	targetDestinations?: readonly { readonly provider: string; readonly alias?: string }[],
): CloudProvider[] {
	if (targetDestinations && targetDestinations.length > 0) {
		const used = new Set<CloudProvider>();
		for (const dest of targetDestinations) {
			if (!CLOUD_PROVIDERS.includes(dest.provider as CloudProvider)) {
				continue;
			}
			const cloud = dest.provider as CloudProvider;
			const connection = connections.find(item => item.provider === cloud);
			if (!connection) {
				continue;
			}
			const hasMatch = dest.alias
				? connection.aliases.some(item => item.alias === dest.alias)
				: connection.linked;
			if (hasMatch) {
				used.add(cloud);
			}
		}
		return CLOUD_PROVIDERS.filter(provider => used.has(provider));
	}
	// Reuse providersInUse so the providers a plan signs in for never drift from the providers the
	// status view reports (both must count azurerm_, azapi_ and azuread_ as Azure).
	const used = new Set(providersInUse(resourceTypes));
	return CLOUD_PROVIDERS.filter(provider => used.has(provider) && connections.some(connection => connection.provider === provider && (connection.linked || connection.aliases.length > 0)));
}

// ---- The Cloud Accounts page --------------------------------------------------------------
// One tab per cloud (Azure, AWS, Google Cloud) where a person links the accounts their CLI
// sign-in can use to this project, for the default provider configuration and for each provider
// alias (`azurerm.west`). Credentials never reach this page: the cloud CLIs keep sign-in, the
// service stores only which account a project uses (outside the project), IDs arrive masked, and
// the full IDs of listed accounts stay in the extension; the page refers to them by index.

/** The Terraform provider each cloud account configures. */
export const TERRAFORM_PROVIDER: Readonly<Record<CloudProvider, string>> = { azure: 'azurerm', aws: 'aws', google: 'google' };

/** Which cloud a Terraform provider name belongs to, when a linked account can configure it. */
export function cloudOfTerraformProvider(name: string): CloudProvider | undefined {
	return name === 'azurerm' || name === 'azapi' || name === 'azuread'
		? 'azure'
		: name === 'aws' || name === 'awscc'
			? 'aws'
			: name === 'google' || name === 'google-beta'
				? 'google'
				: undefined;
}

/** The aliases a project's provider blocks declare, by cloud, from `readResourceValues` `scaffold.providerConfigs` (`azurerm.west`). */
export function declaredAliases(configs: readonly string[]): Record<CloudProvider, string[]> {
	const out: Record<CloudProvider, string[]> = { azure: [], aws: [], google: [] };
	for (const config of configs) {
		const dot = config.indexOf('.');
		if (dot < 0) {
			continue;
		}
		const cloud = cloudOfTerraformProvider(config.slice(0, dot));
		const alias = config.slice(dot + 1);
		if (cloud && PROVIDER_ALIAS.test(alias) && !out[cloud].includes(alias)) {
			out[cloud].push(alias);
		}
	}
	return out;
}

/** The variables an alias's provider block reads; the same names the service fills at plan time. */
export function aliasVariables(provider: CloudProvider, alias: string): { readonly argument: string; readonly variable: string; readonly required: boolean }[] {
	const stem = alias.replace(/-/g, '_');
	switch (provider) {
		case 'azure':
			return [{ argument: 'subscription_id', variable: `${stem}_subscription_id`, required: true }, { argument: 'tenant_id', variable: `${stem}_tenant_id`, required: false }];
		case 'aws':
			return [{ argument: 'profile', variable: `${stem}_aws_profile`, required: true }, { argument: 'region', variable: `${stem}_aws_region`, required: false }];
		default:
			return [{ argument: 'project', variable: `${stem}_google_project`, required: true }, { argument: 'region', variable: `${stem}_google_region`, required: false }];
	}
}

/**
 * The provider block and variable declarations an alias needs so CloudForge can fill its account
 * when it runs a plan. The account's IDs stay out of the files; anyone running Terraform without
 * CloudForge sets the variables themselves (for example in a .tfvars file that is not committed).
 */
export function aliasProviderBlock(provider: CloudProvider, alias: string): string {
	const name = TERRAFORM_PROVIDER[provider];
	const variables = aliasVariables(provider, alias);
	const width = Math.max('alias'.length, ...variables.map(item => item.argument.length));
	const pad = (key: string) => key.padEnd(width);
	const lines = [`provider "${name}" {`, `  ${pad('alias')} = "${alias}"`];
	if (provider === 'azure') {
		lines.push('  features {}');
	}
	lines.push(...variables.map(item => `  ${pad(item.argument)} = var.${item.variable}`), '}');
	for (const item of variables) {
		lines.push('', `variable "${item.variable}" {`, '  type        = string');
		if (!item.required) {
			lines.push('  default     = null');
		}
		lines.push(`  description = "${item.argument} for ${name}.${alias}. CloudForge fills it from the linked account when it runs a plan."`, '}');
	}
	return lines.join('\n') + '\n';
}

/** The binding `setCloudConnection` stores for a listed account. Region and configuration are kept from the current link. */
export function bindingForAccount(account: CloudAccount, current: Readonly<Record<string, string>> = {}): Record<string, string> {
	switch (account.provider) {
		case 'azure':
			return { cloud: account.cloud, tenantId: account.tenantId, subscriptionId: account.subscriptionId, label: account.name.slice(0, 128) };
		case 'aws':
			return { profile: account.profile, ...(current.region && /^[a-z0-9-]{2,32}$/.test(current.region) ? { region: current.region } : {}) };
		default:
			return { projectId: account.projectId, label: account.name.slice(0, 128), ...(current.region && /^[a-z0-9-]{2,32}$/.test(current.region) ? { region: current.region } : {}) };
	}
}

/** Fixed sign-in commands the page can type into a terminal (never run for the person). */
export const SIGN_IN_COMMANDS = {
	azureLogin: 'az login',
	awsSsoSetup: 'aws configure sso',
	awsSsoLogin: 'aws sso login',
	gcloudLogin: 'gcloud auth login',
	gcloudAdc: 'gcloud auth application-default login',
} as const;
export type SignInCommand = keyof typeof SIGN_IN_COMMANDS;

/** Official install guides, opened in the browser from the page. */
export const CLI_INSTALL_URLS: Readonly<Record<CloudProvider, string>> = {
	azure: 'https://learn.microsoft.com/cli/azure/install-azure-cli-windows',
	aws: 'https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html',
	google: 'https://cloud.google.com/sdk/docs/install',
};

// ---------------------------------------------------------------------------------------------
// Credential safety check (Rust `checkCredentialSafety`, Stage 11G). Findings name a file, line
// and an identifier; values never reach the extension.

export const MAX_CREDENTIAL_FINDINGS = 200;

export const CREDENTIAL_CODES = [
	'PROVIDER_CREDENTIAL', 'PROVIDER_KEY_FILE', 'PROVIDER_CREDENTIAL_VARIABLE', 'SENSITIVE_LITERAL', 'SECRET_SHAPE', 'TFVARS_SECRET',
	'VARIABLE_NOT_SENSITIVE', 'VARIABLE_SECRET_DEFAULT', 'KEY_FILE', 'ENV_FILE', 'LOCAL_STATE', 'GIT_NOT_IGNORED',
] as const;
export type CredentialCode = typeof CREDENTIAL_CODES[number];
export type CredentialSeverity = 'high' | 'warning' | 'notice';

export interface CredentialFinding {
	readonly code: CredentialCode;
	readonly severity: CredentialSeverity;
	readonly file: string;
	readonly line?: number;
	readonly subject?: string;
}

export interface CredentialCheck {
	readonly sourceRevision?: string;
	readonly findings: readonly CredentialFinding[];
	readonly counts: { readonly high: number; readonly warning: number; readonly notice: number };
	readonly checkedFiles: number;
	readonly inGit: boolean;
	readonly truncated: boolean;
}

/** One folder-level name: no separators, no `..`, nothing a Windows path could turn into a drive. */
const hasControl = (text: string) => [...text].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
const isFindingFile = (value: unknown): value is string =>
	typeof value === 'string' && value.length > 0 && value.length <= 255 && !/[\\/:*?"<>|]/.test(value) && !hasControl(value) && value !== '.' && value !== '..';
const isSubject = (value: unknown): value is string =>
	typeof value === 'string' && value.length > 0 && value.length <= 160 && !hasControl(value);
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export function parseCredentialCheck(value: unknown): CredentialCheck | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}
	const raw = value as Record<string, unknown>;
	const counts = raw.counts as Record<string, unknown> | undefined;
	if (!Array.isArray(raw.findings) || raw.findings.length > MAX_CREDENTIAL_FINDINGS || typeof counts !== 'object' || counts === null || !isCount(counts.high) || !isCount(counts.warning) || !isCount(counts.notice) || !isCount(raw.checkedFiles)) {
		return undefined;
	}
	const findings: CredentialFinding[] = [];
	for (const item of raw.findings as unknown[]) {
		if (typeof item !== 'object' || item === null) {
			return undefined;
		}
		const f = item as Record<string, unknown>;
		if (!(CREDENTIAL_CODES as readonly unknown[]).includes(f.code) || (f.severity !== 'high' && f.severity !== 'warning' && f.severity !== 'notice') || !isFindingFile(f.file)
			|| (f.line !== undefined && !(isCount(f.line) && f.line >= 1)) || (f.subject !== undefined && !isSubject(f.subject))) {
			return undefined;
		}
		findings.push({ code: f.code as CredentialCode, severity: f.severity, file: f.file, ...(f.line !== undefined ? { line: f.line as number } : {}), ...(f.subject !== undefined ? { subject: f.subject as string } : {}) });
	}
	return {
		...(typeof raw.sourceRevision === 'string' && /^[0-9a-f]{64}$/.test(raw.sourceRevision) ? { sourceRevision: raw.sourceRevision } : {}),
		findings,
		counts: { high: counts.high, warning: counts.warning, notice: counts.notice },
		checkedFiles: raw.checkedFiles,
		inGit: raw.inGit === true,
		truncated: raw.truncated === true,
	};
}

/** Findings the editor can open at their line: Terraform and variable files. */
export function canOpenFinding(finding: CredentialFinding): boolean {
	return /\.(tf|tf\.json|tfvars|tfvars\.json)$/i.test(finding.file) && finding.code !== 'GIT_NOT_IGNORED';
}

export interface CredentialProblem {
	readonly file: string;
	/** Zero-based; 0 when the finding is about the whole file. */
	readonly line: number;
	readonly severity: 'warning' | 'information';
	readonly code: CredentialCode;
	readonly message: string;
}

/**
 * The credential check as Problems-panel entries, grouped by file. High and warning findings are
 * warnings; notices are information. The message is the plain title and what to do, never a value.
 */
export function credentialProblems(check: CredentialCheck): Map<string, CredentialProblem[]> {
	const out = new Map<string, CredentialProblem[]>();
	for (const finding of check.findings) {
		const { title, advice } = describeCredentialFinding(finding);
		const list = out.get(finding.file) ?? [];
		list.push({
			file: finding.file,
			line: finding.line ? finding.line - 1 : 0,
			severity: finding.severity === 'notice' ? 'information' : 'warning',
			code: finding.code,
			message: `${title}. ${advice}`,
		});
		out.set(finding.file, list);
	}
	// Order each file's problems by line (whole-file findings, line 0, first).
	for (const [file, list] of out) {
		list.sort((a, b) => a.line - b.line);
		out.set(file, list);
	}
	return out;
}

/** A title and what to do, in plain words. `subject` is text from the project, escaped by the caller. */
export function describeCredentialFinding(finding: CredentialFinding): { readonly title: string; readonly advice: string } {
	const subject = finding.subject ?? '';
	switch (finding.code) {
		case 'PROVIDER_CREDENTIAL':
			return { title: `A credential is typed into the provider block (${subject})`, advice: 'Delete it and link an account on this page instead: CloudForge plans with your CLI sign-in. Then rotate the secret, because it has been saved in the file.' };
		case 'PROVIDER_KEY_FILE':
			return { title: `The provider reads a key file (${subject})`, advice: 'Use your CLI sign-in instead (for Google, Application Default Credentials). If a pipeline needs the key, keep the file outside the project folder.' };
		case 'PROVIDER_CREDENTIAL_VARIABLE':
			return { title: `The provider can take a credential from a variable (${subject})`, advice: 'Fine for pipelines. Leave the variable unset on this PC; CloudForge plans with your CLI sign-in.' };
		case 'SENSITIVE_LITERAL':
			return { title: 'A value that looks like a secret is typed into the file', advice: 'Pass it in as a variable with sensitive = true, or read it from Key Vault, Secrets Manager or Secret Manager. Rotate the value if the file was shared.' };
		case 'SECRET_SHAPE':
			return { title: `This looks like a ${subject || 'secret'}`, advice: 'Remove it from the file and rotate it. Pass it in as a sensitive variable or read it from a secret store.' };
		case 'TFVARS_SECRET':
			return { title: subject ? `A ${subject} is saved in a variables file` : 'A secret is saved in a variables file', advice: 'Keep this file out of Git and project bundles, or set the value as TF_VAR_<name> in your terminal when you plan.' };
		case 'VARIABLE_NOT_SENSITIVE':
			return { title: `Variable ${subject} looks secret but is not marked sensitive`, advice: 'Add sensitive = true so Terraform hides its value in plan output and logs.' };
		case 'VARIABLE_SECRET_DEFAULT':
			return { title: `Variable ${subject} has a secret default value`, advice: 'Remove the default and supply the value when you plan, so it is not saved in the file.' };
		case 'KEY_FILE':
			return { title: subject === 'key file' || !subject ? 'A key file is in the project folder' : `A ${subject} is in the project folder`, advice: 'Move it out of the project, and rotate the key if the project has been shared or pushed.' };
		case 'ENV_FILE':
			return { title: 'An environment file is in the project folder', advice: 'These often hold secrets. Keep it out of Git and project bundles.' };
		case 'LOCAL_STATE':
			return { title: `Local state: ${subject || finding.file}`, advice: 'Terraform state stores resource secrets in plain text. Use a remote backend with encryption and access control (azurerm, s3 or gcs) for shared work, and never commit state.' };
		case 'GIT_NOT_IGNORED':
			return { title: `Git would pick up ${subject}`, advice: finding.severity === 'notice' ? 'Add the state rules to .gitignore now, before the first apply writes state.' : 'Add it to .gitignore. Copy .gitignore rules gives you the recommended set.' };
	}
}

/** The .gitignore rules HashiCorp recommends for Terraform, plus key and environment files. */
export const CREDENTIAL_IGNORE_RULES = `# Terraform: local state, provider cache and variables that may hold secrets
**/.terraform/*
*.tfstate
*.tfstate.*
crash.log
crash.*.log
*.tfvars
*.tfvars.json
override.tf
override.tf.json
*_override.tf
*_override.tf.json
.terraformrc
terraform.rc
# Keys and environment files
*.pem
*.pfx
*.p12
*.key
.env
.env.*
`;

/** A one-line summary for the side panel. */
export function describeCredentialCheck(check: CredentialCheck): string {
	const { high, warning } = check.counts;
	if (!high && !warning) {
		return check.counts.notice ? `No problems · ${check.counts.notice} note${check.counts.notice === 1 ? '' : 's'}` : 'No problems found';
	}
	return [high ? `${high} to fix` : '', warning ? `${warning} to review` : ''].filter(Boolean).join(' · ');
}

export function parseProjectSecrets(value: unknown): ProjectSecretMeta[] | undefined {
	if (!isRecord(value) || !Array.isArray(value.secrets)) {
		return undefined;
	}
	const rows: ProjectSecretMeta[] = [];
	for (const item of value.secrets.slice(0, 64)) {
		if (!isRecord(item)) {
			continue;
		}
		const secretId = text(item.secretId, 256);
		const varName = text(item.varName, 64);
		const label = text(item.label, 120);
		if (
			!secretId || hasControl(secretId) ||
			!varName || !PROJECT_SECRET_VAR_NAME.test(varName) || varName.startsWith('TF_VAR_') ||
			!label || hasControl(label) ||
			!(PROJECT_SECRET_TYPES as readonly unknown[]).includes(item.secretType) && !(item.secretType === 'sshKey' && typeof item.publicKey === 'string' && SSH_PUBLIC_KEY.test(item.publicKey))
		) {
			continue;
		}
		rows.push({
			secretId,
			varName,
			label,
			secretType: item.secretType as ProjectSecretType,
			createdAt: text(item.createdAt, 64) ?? '',
			updatedAt: text(item.updatedAt, 64) ?? '',
			available: item.available === true,
			...(item.secretType === 'sshKey' ? { publicKey: item.publicKey as string } : {}),
		});
	}
	return rows;
}

export type CloudAccountsMessage =
	| { readonly type: 'refresh' }
	| { readonly type: 'selectProvider'; readonly provider: CloudProvider }
	| { readonly type: 'loadAccounts'; readonly provider: CloudProvider }
	/** Opens the Studio's import on this cloud. */
	| { readonly type: 'importResources'; readonly provider: CloudProvider }
	/** Pick which configuration the account list links to: the default ('' ) or an alias. */
	| { readonly type: 'chooseFor'; readonly provider: CloudProvider; readonly alias: string }
	| { readonly type: 'addAlias'; readonly provider: CloudProvider }
	| { readonly type: 'link'; readonly provider: CloudProvider; readonly index: number; readonly alias: string }
	| { readonly type: 'linkManually'; readonly provider: CloudProvider }
	| { readonly type: 'unlink'; readonly provider: CloudProvider; readonly alias: string }
	| { readonly type: 'checkSignIn'; readonly provider: CloudProvider; readonly alias: string }
	| { readonly type: 'copyBlock'; readonly provider: CloudProvider; readonly alias: string }
	| { readonly type: 'signIn'; readonly provider: CloudProvider; readonly command: SignInCommand }
	| { readonly type: 'openTerminal'; readonly provider: CloudProvider }
	| { readonly type: 'installCli'; readonly provider: CloudProvider }
	| { readonly type: 'storeKey'; readonly provider: CloudProvider }
	| { readonly type: 'deleteKey'; readonly provider: CloudProvider }
	| { readonly type: 'checkCredentials' }
	| { readonly type: 'openFinding'; readonly index: number }
	| { readonly type: 'copyIgnoreRules' }
	| { readonly type: 'addProjectSecret' }
	| { readonly type: 'generateSshKey' }
	/** Adds the script that makes keys and passwords in a terminal. */
	| { readonly type: 'addSecretScripts' }
	| { readonly type: 'copyProjectSecret'; readonly secretId: string }
	| { readonly type: 'copyPublicKey'; readonly secretId: string }
	| { readonly type: 'saveSshKey'; readonly secretId: string }
	| { readonly type: 'replaceProjectSecret'; readonly secretId: string }
	| { readonly type: 'deleteProjectSecret'; readonly secretId: string };

const isProvider = (value: unknown): value is CloudProvider => value === 'azure' || value === 'aws' || value === 'google';
const aliasOf = (value: unknown): string | undefined => value === undefined || value === null || value === '' ? '' : typeof value === 'string' && PROVIDER_ALIAS.test(value) ? value : undefined;

/** Messages the page may post; anything else is ignored. */
export function parseCloudAccountsMessage(value: unknown): CloudAccountsMessage | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}
	const message = value as Record<string, unknown>;
	if (message.type === 'refresh' || message.type === 'checkCredentials' || message.type === 'copyIgnoreRules' || message.type === 'addProjectSecret' || message.type === 'generateSshKey' || message.type === 'addSecretScripts') {
		return { type: message.type };
	}
	if (message.type === 'replaceProjectSecret' || message.type === 'deleteProjectSecret' || message.type === 'copyProjectSecret' || message.type === 'copyPublicKey' || message.type === 'saveSshKey') {
		const secretId = typeof message.secretId === 'string' && message.secretId.length > 0 && message.secretId.length <= 256 && !hasControl(message.secretId)
			? message.secretId
			: undefined;
		return secretId ? { type: message.type, secretId } : undefined;
	}
	if (message.type === 'openFinding') {
		const index = typeof message.index === 'string' ? Number(message.index) : message.index;
		return typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < MAX_CREDENTIAL_FINDINGS ? { type: 'openFinding', index } : undefined;
	}
	if (!isProvider(message.provider)) {
		return undefined;
	}
	const provider = message.provider;
	switch (message.type) {
		case 'selectProvider':
		case 'loadAccounts':
		case 'importResources':
		case 'addAlias':
		case 'linkManually':
		case 'installCli':
		case 'openTerminal':
			return { type: message.type, provider };
		case 'deleteKey':
			return { type: message.type, provider };
		case 'storeKey':
			return provider === 'google' ? undefined : { type: message.type, provider };
		case 'chooseFor':
		case 'unlink':
		case 'checkSignIn': {
			const alias = aliasOf(message.alias);
			return alias === undefined ? undefined : { type: message.type, provider, alias };
		}
		case 'copyBlock': {
			const alias = aliasOf(message.alias);
			return alias ? { type: 'copyBlock', provider, alias } : undefined;
		}
		case 'link': {
			const alias = aliasOf(message.alias);
			const index = typeof message.index === 'string' ? Number(message.index) : message.index;
			return alias !== undefined && typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < 200
				? { type: 'link', provider, index, alias }
				: undefined;
		}
		case 'signIn': {
			const command = message.command;
			return typeof command === 'string' && Object.prototype.hasOwnProperty.call(SIGN_IN_COMMANDS, command)
				? { type: 'signIn', provider, command: command as SignInCommand }
				: undefined;
		}
		default:
			return undefined;
	}
}

export interface CloudAccountsPageInput {
	readonly provider: CloudProvider;
	readonly projectName?: string;
	readonly projectOpen: boolean;
	readonly connections?: readonly CloudConnection[];
	/** Clouds the open architecture's resources use. */
	readonly usedProviders: readonly CloudProvider[];
	/** Aliases the project's provider blocks declare, by cloud; undefined when the files could not be read. */
	readonly declaredAliases?: Readonly<Record<CloudProvider, readonly string[]>>;
	/** Aliases added on this page that are not linked yet. */
	readonly pendingAliases?: Readonly<Record<CloudProvider, readonly string[]>>;
	readonly accounts?: CloudAccountList | 'loading';
	/** The configuration the account list links to: '' for the default, else an alias. */
	readonly target: string;
	/** Sign-in checks by `provider` or `provider:alias`. */
	readonly checks: Readonly<Record<string, SignInCheck>>;
	readonly checking: readonly string[];
	/** Logo URIs: `azure`, `aws`, `awsDark` (white wordmark), `google`. */
	readonly logos: Readonly<Record<'azure' | 'aws' | 'awsDark' | 'google', string>>;
	/** Row marks: Azure subscription, AWS account, Google Cloud project. */
	readonly marks?: Readonly<Record<'azureSubscription' | 'awsAccount' | 'googleProject', string>>;
	/** The open architecture's credential safety check; undefined when no architecture is open. */
	readonly credentials?: CredentialCheck | 'checking' | 'failed';
	readonly architectureName?: string;
	/** Project-scoped DPAPI-encrypted secret metadata (never values). */
	readonly projectSecrets?: readonly ProjectSecretMeta[];
}

const tail = (id: string) => '…' + id.slice(-4);

/** One line about a listed account, IDs masked. */
function accountLine(account: CloudAccount): { readonly name: string; readonly detail: string } {
	switch (account.provider) {
		case 'azure':
			return { name: account.name, detail: [`subscription ${tail(account.subscriptionId)}`, `tenant ${tail(account.tenantId)}`, ...(account.cloud !== 'AzureCloud' ? [account.cloud] : [])].join(' · ') };
		case 'aws':
			return { name: account.profile, detail: account.profile === 'default' ? 'default profile' : 'AWS CLI profile' };
		default:
			return { name: account.name, detail: account.projectId };
	}
}

/** Whether a listed account is what a link (masked binding) points at. */
export function accountMatchesBinding(account: CloudAccount, binding: Readonly<Record<string, string>> | undefined): boolean {
	if (!binding) {
		return false;
	}
	switch (account.provider) {
		case 'azure':
			return !!binding.subscriptionId && binding.subscriptionId === tail(account.subscriptionId);
		case 'aws':
			return binding.profile === account.profile;
		default:
			return binding.projectId === account.projectId;
	}
}

const PURPOSE: Readonly<Record<CloudProvider, string>> = {
	azure: 'Link the subscription this project deploys to. CloudForge then runs plans against your real Azure account, after checking that the Azure CLI is signed in to exactly that subscription. You do not need a link to design, save or validate Terraform.',
	aws: 'Link the AWS CLI profile this project deploys with. CloudForge then runs plans against your real AWS account, after checking that the profile is signed in. You do not need a link to design, save or validate Terraform.',
	google: 'Link the Google Cloud project this project deploys to. CloudForge then runs plans against it with your gcloud sign-in, after checking that gcloud is set to that project. You do not need a link to design, save or validate Terraform.',
};

function button(label: string, data: Record<string, string | number>, options: { primary?: boolean; danger?: boolean; disabled?: boolean; title?: string } = {}): string {
	const attrs = Object.entries(data).map(([key, value]) => ` data-${key}="${escapeHtml(String(value))}"`).join('');
	return `<button${options.danger ? ' class="danger"' : options.primary ? ' class="primary"' : ''}${attrs}${options.disabled ? ' disabled' : ''}${options.title ? ` title="${escapeHtml(options.title)}"` : ''}>${escapeHtml(label)}</button>`;
}

function rowIcon(input: CloudAccountsPageInput, provider: CloudProvider): string {
	const src = input.marks?.[provider === 'azure' ? 'azureSubscription' : provider === 'aws' ? 'awsAccount' : 'googleProject'];
	return src ? `<img class="row-icon" src="${escapeHtml(src)}" alt="">` : '';
}

function logo(input: CloudAccountsPageInput, provider: CloudProvider, size: 'small' | 'large'): string {
	if (provider === 'aws') {
		return `<img class="logo ${size} only-light" src="${escapeHtml(input.logos.aws)}" alt=""><img class="logo ${size} only-dark" src="${escapeHtml(input.logos.awsDark)}" alt="">`;
	}
	return `<img class="logo ${size}" src="${escapeHtml(input.logos[provider])}" alt="">`;
}

export function buildCloudAccountsHtml(input: CloudAccountsPageInput, nonce: string, cspSource: string, viewId = 0): string {
	const provider = input.provider;
	const label = providerLabel(provider);
	const connection = input.connections?.find(item => item.provider === provider);
	const tfName = TERRAFORM_PROVIDER[provider];
	const checkKey = (alias: string) => alias ? `${provider}:${alias}` : provider;

	const rail = (['azure', 'aws', 'google'] as const).map(cloud => {
		const row = input.connections?.find(item => item.provider === cloud);
		const linkedCount = (row?.linked ? 1 : 0) + (row?.aliases.length ?? 0);
		const used = input.usedProviders.includes(cloud);
		const state = linkedCount ? `${linkedCount} linked` : used ? 'Used here, not linked' : 'Not linked';
		return `<button class="prov${cloud === provider ? ' is-active' : ''}" data-message="selectProvider" data-provider="${cloud}" aria-current="${cloud === provider ? 'page' : 'false'}">${logo(input, cloud, 'small')}<span><strong>${escapeHtml(providerLabel(cloud))}</strong><small class="${linkedCount ? 'ok' : used ? 'warn' : ''}">${escapeHtml(state)}</small></span></button>`;
	}).join('');

	const railCheck = (() => {
		const check = input.credentials;
		if (!input.projectOpen || check === undefined || check === 'checking' || check === 'failed') {
			return '';
		}
		const bad = check.counts.high + check.counts.warning;
		return `<a class="prov check-link" href="#credentials"><span class="shield ${check.counts.high ? 'bad' : bad ? 'warn' : 'ok'}" aria-hidden="true"></span><span><strong>Credential check</strong><small class="${check.counts.high || bad ? 'warn' : 'ok'}">${escapeHtml(describeCredentialCheck(check))}</small></span></a>`;
	})();

	const cliLine = connection
		? connection.cliFound ? `Signs in with ${connection.signIn}` : `${connection.signIn} was not found in its standard install location`
		: '';

	let project = '';
	if (!input.projectOpen) {
		project = `<section class="card"><h2>This project</h2><p class="muted">Open a CloudForge project to link ${escapeHtml(label)} accounts to it. Sign-in below works without one.</p></section>`;
	} else if (!input.connections) {
		project = `<section class="card"><h2>This project</h2><p class="muted">Loading…</p></section>`;
	} else {
		const declared = input.declaredAliases?.[provider] ?? [];
		const linkedAliases = connection?.aliases ?? [];
		const aliasNames = [...new Set([...declared, ...linkedAliases.map(item => item.alias), ...(input.pendingAliases?.[provider] ?? [])])].sort();
		const row = (alias: string) => {
			const link = alias ? linkedAliases.find(item => item.alias === alias) : undefined;
			const linked = alias ? !!link : !!connection?.linked;
			const shown = alias
				? link ? describeConnection({ ...connection!, linked: true, keyStored: false, binding: link.binding }) : 'Not linked'
				: connection ? describeConnection(connection) : 'Not linked';
			const check = linked ? input.checks[checkKey(alias)] : undefined;
			const checking = input.checking.includes(checkKey(alias));
			const notes: string[] = [];
			if (alias && input.declaredAliases && !declared.includes(alias)) {
				notes.push(`<p class="note warn">No <code>provider "${escapeHtml(tfName)}"</code> block with <code>alias = "${escapeHtml(alias)}"</code> in this project yet. Copy its block into providers.tf.</p>`);
			} else if (alias && linked) {
				notes.push(`<p class="note">Its provider block reads ${aliasVariables(provider, alias).map(item => `<code>var.${escapeHtml(item.variable)}</code>`).join(' and ')}; CloudForge fills them from this link when it runs a plan.</p>`);
			}
			const status = checking
				? '<p class="check muted" aria-live="polite">Checking sign-in…</p>'
				: check ? `<p class="check ${check.status === 'ok' ? 'good' : 'bad'}">${escapeHtml(describeSignInCheck(check))}${check.status === 'ok' ? '' : ` · ${escapeHtml(check.detail)}`}</p>` : '';
			const isTarget = input.target === alias;
			const group = provider === 'azure' && linked && input.accounts && input.accounts !== 'loading' && input.accounts.status === 'ok'
				? input.accounts.accounts.find(account => account.provider === 'azure' && account.group && accountMatchesBinding(account, (alias ? link?.binding : connection?.binding) ?? {}))
				: undefined;
			if (group && group.provider === 'azure' && group.group) {
				notes.push(`<p class="note">Management group ${escapeHtml(group.group)}.</p>`);
			}
			const actions = [
				button(linked ? 'Change account' : 'Choose account', { message: 'chooseFor', provider, alias }, { primary: !linked }),
				linked && !alias && input.architectureName ? button('Import resources…', { message: 'importResources', provider }, { primary: true, title: `Bring what already exists in this account into ${input.architectureName}` }) : '',
				linked ? button(checking ? 'Checking…' : 'Check sign-in', { message: 'checkSignIn', provider, alias }, { disabled: checking }) : '',
				alias ? button('Copy provider block', { message: 'copyBlock', provider, alias }) : '',
				linked ? button('Unlink', { message: 'unlink', provider, alias }) : '',
			].join('');
			return `<li class="target${isTarget ? ' is-target' : ''}"><div class="acct-main">${rowIcon(input, provider)}<div class="who"><div><code>${escapeHtml(alias ? `${tfName}.${alias}` : tfName)}</code> <span class="tag">${alias ? 'Alias' : 'Default'}</span></div><div class="acct${linked ? '' : ' muted'}">${escapeHtml(shown)}</div>${status}${notes.join('')}</div></div><div class="actions">${actions}</div></li>`;
		};
		const used = input.usedProviders.includes(provider);
		const intro = used || connection?.linked || aliasNames.length
			? `<p class="muted">Each provider configuration in your Terraform can use its own account. The default one is <code>${escapeHtml(tfName)}</code>; aliases such as <code>${escapeHtml(tfName)}.west</code> deploy to another ${provider === 'azure' ? 'subscription' : provider === 'aws' ? 'account or region' : 'project'}.</p>`
			: `<p class="muted">This architecture does not use ${escapeHtml(label)} yet. You can still link an account for later.</p>`;
		project = `<section class="card"><header><h2>This project${input.projectName ? ` · ${escapeHtml(input.projectName)}` : ''}</h2>${button('Add alias…', { message: 'addAlias', provider })}</header>${intro}<ul class="targets">${[row(''), ...aliasNames.map(row)].join('')}</ul></section>`;
	}

	let accounts = '';
	if (input.projectOpen) {
		const targetName = input.target ? `${tfName}.${input.target}` : `${tfName} (default)`;
		const list = input.accounts;
		let body: string;
		if (list === undefined) {
			body = `<p class="muted">CloudForge asks ${escapeHtml(connection?.signIn ?? 'the CLI')} which ${provider === 'azure' ? 'subscriptions' : provider === 'aws' ? 'profiles' : 'projects'} you can use. Nothing is changed.</p>${button(`Show my ${provider === 'azure' ? 'subscriptions' : provider === 'aws' ? 'profiles' : 'projects'}`, { message: 'loadAccounts', provider }, { primary: true })}`;
		} else if (list === 'loading') {
			body = `<p class="muted" aria-live="polite">Asking ${escapeHtml(connection?.signIn ?? 'the CLI')}…</p>`;
		} else if (list.status !== 'ok' || !list.accounts.length) {
			const reason = list.status === 'cliMissing'
				? `${connection?.signIn ?? 'The CLI'} is not installed.`
				: list.status === 'notSignedIn' || list.status === 'ok'
					? 'You are not signed in yet, or your sign-in has no accounts. Sign in below, then show the list again.'
					: list.status === 'timedOut' ? 'The CLI did not answer in time. Check your network and try again.' : 'The CLI could not list your accounts.';
			body = `<p class="note warn">${escapeHtml(reason)}</p><div class="actions">${list.status === 'cliMissing' ? button(`Install ${connection?.signIn ?? 'the CLI'}`, { message: 'installCli', provider }, { primary: true }) : button('Try again', { message: 'loadAccounts', provider })}${button('Enter details by hand…', { message: 'linkManually', provider })}</div>`;
		} else {
			const linkedTo = (account: CloudAccount) => {
				const names: string[] = [];
				if (connection?.linked && accountMatchesBinding(account, connection.binding)) {
					names.push(tfName);
				}
				for (const link of connection?.aliases ?? []) {
					if (accountMatchesBinding(account, link.binding)) {
						names.push(`${tfName}.${link.alias}`);
					}
				}
				return names;
			};
			const rows = list.accounts.map((account, index) => {
				const line = accountLine(account);
				const chips = [
					...(account.provider === 'azure' && account.isDefault ? ['<span class="chip">CLI default</span>'] : []),
					...linkedTo(account).map(name => `<span class="chip ok">Linked to ${escapeHtml(name)}</span>`),
				].join('');
				return `<li class="account"><div class="acct-main">${rowIcon(input, provider)}<div><strong>${escapeHtml(line.name)}</strong>${chips}<div class="muted">${escapeHtml(line.detail + accountPlace(account, list.home))}</div></div></div>${button(`Link to ${targetName}`, { message: 'link', provider, index, alias: input.target }, { title: `Link to ${targetName}` })}</li>`;
			}).join('');
			const noun = provider === 'azure' ? 'subscription' : provider === 'aws' ? 'profile' : 'project';
			const countNote = provider === 'azure'
				? 'Linking stores the account in CloudForge. This page shows the last four characters of a subscription or tenant id. An agent is not given the rest.'
				: provider === 'aws'
					? 'Linking stores the profile name in CloudForge. Access keys are not on this page, and an agent is not given them.'
					: 'Linking stores the project in CloudForge. A service account key is not on this page, and an agent is not given it.';
			const where = !list.home ? '.' : provider === 'aws' ? `. Account alias ${escapeHtml(list.home)}.` : ` in ${escapeHtml(list.home)}.`;
			body = `<p class="muted">${list.accounts.length} ${noun}${list.accounts.length === 1 ? '' : 's'}${where} ${countNote}</p><ul class="accounts">${rows}</ul>${list.truncated ? '<p class="muted">Showing the first 200.</p>' : ''}<div class="actions">${button('Refresh list', { message: 'loadAccounts', provider })}${button('Enter details by hand…', { message: 'linkManually', provider })}</div>`;
		}
		accounts = `<section class="card" id="accounts"><header><h2>Accounts your sign-in can use</h2><span class="muted">Link to <code>${escapeHtml(targetName)}</code></span></header>${body}</section>`;
	}

	const credentials = (() => {
		const check = input.credentials;
		if (!input.projectOpen || check === undefined) {
			return '';
		}
		const title = `<h2>Credential check${input.architectureName ? ` · ${escapeHtml(input.architectureName)}` : ''}</h2>`;
		if (check === 'checking') {
			return `<section class="card" id="credentials"><header>${title}</header><p class="muted" aria-live="polite">Checking the project files…</p></section>`;
		}
		if (check === 'failed') {
			return `<section class="card" id="credentials"><header>${title}${button('Check again', { message: 'checkCredentials' })}</header><p class="note warn">CloudForge could not read the project files to check them.</p></section>`;
		}
		const label = { high: 'Fix', warning: 'Review', notice: 'Note' } as const;
		const rows = check.findings.map((finding, index) => {
			const text = describeCredentialFinding(finding);
			const where = `${finding.file}${finding.line ? `:${finding.line}` : ''}`;
			const open = canOpenFinding(finding) ? button('Open', { message: 'openFinding', index }, { title: `Open ${where}` }) : '';
			return `<li class="finding ${finding.severity}"><span class="sev ${finding.severity}">${label[finding.severity]}</span><div class="who"><strong>${escapeHtml(text.title)}</strong><div class="muted"><code>${escapeHtml(where)}</code></div><p class="note">${escapeHtml(text.advice)}</p></div><div class="actions">${open}</div></li>`;
		}).join('');
		const ignore = check.findings.some(finding => finding.code === 'GIT_NOT_IGNORED') ? button('Copy .gitignore rules', { message: 'copyIgnoreRules' }) : '';
		const summary = check.findings.length
			? `<p class="muted">${escapeHtml(describeCredentialCheck(check))}. CloudForge shows where, never the value.${check.truncated ? ' Showing the first 200.' : ''}</p>`
			: `<p class="good-line">No secrets, key files or unprotected state found in ${check.checkedFiles} file${check.checkedFiles === 1 ? '' : 's'}${check.inGit ? ', and Git ignores state' : ''}.</p>`;
		return `<section class="card" id="credentials"><header>${title}<div class="actions">${ignore}${button('Check again', { message: 'checkCredentials' })}</div></header>${summary}${rows ? `<ul class="findings">${rows}</ul>` : ''}</section>`;
	})();

	const signIn = (() => {
		const rows: string[] = [];
		if (provider === 'azure') {
			rows.push(`<li><div><strong>Azure CLI</strong><div class="muted">Opens your browser to sign in. Tokens stay in the Azure CLI's encrypted cache.</div></div>${button('Type az login', { message: 'signIn', provider, command: 'azureLogin' })}</li>`);
		} else if (provider === 'aws') {
			rows.push(`<li><div><strong>IAM Identity Center (recommended)</strong><div class="muted">Short-lived credentials for a named profile. Set it up once, then sign in when it expires.</div></div><div class="actions">${button('Type aws configure sso', { message: 'signIn', provider, command: 'awsSsoSetup' })}${button('Type aws sso login', { message: 'signIn', provider, command: 'awsSsoLogin' })}</div></li>`);
		} else {
			rows.push(`<li><div><strong>gcloud</strong><div class="muted">Lets CloudForge list your projects and check which one gcloud is set to.</div></div>${button('Type gcloud auth login', { message: 'signIn', provider, command: 'gcloudLogin' })}</li>`);
			rows.push(`<li><div><strong>Application Default Credentials (for Terraform)</strong><div class="muted">What the Google provider uses to plan. Recommended by Google over key files.</div></div>${button('Type gcloud auth application-default login', { message: 'signIn', provider, command: 'gcloudAdc' })}</li>`);
		}
		const install = connection && !connection.cliFound ? `<p class="note warn">${escapeHtml(connection.signIn)} was not found. ${button('Install it', { message: 'installCli', provider })}</p>` : '';
		const openShell = input.projectOpen ? `<div class="actions">${button(`Open Guarded ${label} Terminal`, { message: 'openTerminal', provider })}</div>` : '';
		return `<section class="card"><header><h2>Sign in &amp; Cloud CLI</h2>${openShell}</header><p class="muted">CloudForge launches a Guarded Cloud Terminal with your verified external CLI and non-secret project context only. Stored keys are never exported to terminals.</p>${install}<ul class="signin">${rows.join('')}</ul></section>`;
	})();

	const projectSecrets = (() => {
		if (!input.projectOpen) {
			return '';
		}
		const list = input.projectSecrets;
		const explanation = '<p class="muted">Encrypted in your Windows profile (DPAPI). Injected as <code>TF_VAR_&lt;name&gt;</code> only during plan/apply and never written to <code>.tf</code> files, exports, or webviews. CloudForge can make passwords and SSH keys itself, so neither you nor an AI agent has to type or see them.</p><p class="muted">Generate SSH key keeps the private key in CloudForge. Save to .ssh writes that same key outside the project. Add script to project copies <code>scripts/cloudforge-secrets.ps1</code>. Running it makes a file key: the private half lands in your <code>.ssh</code> folder as <code>cloudforge_&lt;name&gt;</code>, and only the public half is copied to <code>ssh-public-keys</code>.</p>';
		const addBtn = `<div class="actions">${button('Add secret…', { message: 'addProjectSecret' }, { primary: !list?.length })}${button('Generate SSH key…', { message: 'generateSshKey' })}${button('Add script to project', { message: 'addSecretScripts' })}</div>`;
		if (list === undefined) {
			return `<section class="card" id="project-secrets"><header><h2>Project Secrets (Encrypted Local Store)</h2>${addBtn}</header>${explanation}<p class="muted">Loading…</p></section>`;
		}
		if (list.length === 0) {
			return `<section class="card" id="project-secrets"><header><h2>Project Secrets (Encrypted Local Store)</h2>${addBtn}</header>${explanation}<p class="muted">No project secrets stored yet.</p></section>`;
		}
		const rows = list.map(secret => {
			const statusChip = secret.available
				? '<span class="chip ok">Ready</span>'
				: '<span class="tag warn">Missing</span>';
			const updated = secret.updatedAt ? ` · Updated ${escapeHtml(secret.updatedAt)}` : '';
			if (secret.publicKey) {
				return `<li class="target"><div class="who"><div><code>${escapeHtml(secret.varName)}</code> <span class="tag">${secret.publicKey.startsWith('ssh-rsa') ? 'SSH key · RSA' : 'SSH key'}</span>${statusChip}</div><div class="muted">Private key stays in CloudForge, not in this project${updated}</div></div><div class="actions">${button('Copy public key', { message: 'copyPublicKey', 'secret-id': secret.secretId })}${button('Save private key…', { message: 'saveSshKey', 'secret-id': secret.secretId })}${button('Delete', { message: 'deleteProjectSecret', 'secret-id': secret.secretId }, { danger: true })}</div></li>`;
			}
			return `<li class="target"><div class="who"><div><code>var.${escapeHtml(secret.varName)}</code> <span class="tag">${escapeHtml(secretTypeLabel(secret.secretType))}</span>${statusChip}</div><div class="muted">${escapeHtml(secret.label)}${updated}</div></div><div class="actions">${button('Copy', { message: 'copyProjectSecret', 'secret-id': secret.secretId })}${button('Replace…', { message: 'replaceProjectSecret', 'secret-id': secret.secretId })}${button('Delete', { message: 'deleteProjectSecret', 'secret-id': secret.secretId }, { danger: true })}</div></li>`;
		}).join('');
		return `<section class="card" id="project-secrets"><header><h2>Project Secrets (Encrypted Local Store)</h2>${addBtn}</header>${explanation}<ul class="targets">${rows}</ul></section>`;
	})();

	const keys = input.projectOpen && provider === 'google' && connection?.keyStored
		? `<section class="card"><h2>Stored key</h2><p class="muted">Windows protects the service account key for this user with DPAPI. Deleting it keeps the project link and does not revoke the key in Google Cloud.</p><div class="actions">${button('Delete key', { message: 'deleteKey', provider }, { danger: true })}</div></section>`
		: input.projectOpen && provider !== 'google' && connection?.linked
		? `<section class="card"><h2>Stored key <span class="tag warn">Not recommended</span></h2><p class="muted">${connection.keyStored ? 'A key is stored for this project in Windows Credential Manager. It is never shown again.' : `No key is stored. CloudForge uses your ${escapeHtml(connection.signIn)} sign-in, which is safer than a long-lived ${provider === 'azure' ? 'client secret' : 'access key'}.`}</p><div class="actions">${button(connection.keyStored ? 'Replace key…' : 'Store a key…', { message: 'storeKey', provider })}${connection.keyStored ? button('Delete key', { message: 'deleteKey', provider }, { danger: true }) : ''}</div></section>`
		: '';

	const safety = `<details class="card how"><summary><h2>How CloudForge keeps your credentials safe</h2></summary><ul>
<li>Your sign-in stays with the cloud CLIs (az, aws, gcloud). Their tokens never pass through CloudForge.</li>
<li>CloudForge stores only which account each project uses (subscription, profile or project) in your Windows profile, never in the project folder or its Git repository. IDs are masked on screen.</li>
<li>Before a plan, CloudForge checks that the CLI is signed in to exactly the linked account. If it is not, nothing runs.</li>
<li>Provider aliases read their account from variables CloudForge sets only for the plan, so account IDs stay out of your Terraform files.</li>
<li>Azure and AWS keys use Windows Credential Manager. Google service account keys use Windows DPAPI. Unlinking the default removes its local key. Unlinking an alias removes only that link. Neither action revokes cloud credentials or signs out of the CLI.</li>
<li>The credential check reads your project files on this PC and reports where a secret, key file or unprotected state is, never its value.</li>
<li>Guarded Cloud Terminals verify the external CLI path (refusing any CLI inside the project folder), never export stored keys, and can be disabled via <code>cloudforge.cloudTerminal.enabled</code>.</li>
<li>This page never includes a secret value, a private key, or a full Azure subscription or tenant id. An agent is not given those.</li>
</ul></details>`;

	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${cspSource}; style-src ${cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Cloud Accounts</title>
<style nonce="${nonce}">
* { box-sizing: border-box; }
html, body { height: 100%; }
body { font-family: "Mona Sans", var(--vscode-font-family), "Segoe UI", sans-serif; color: var(--vscode-foreground); background: var(--vscode-editor-background); margin: 0; font-size: 13px; line-height: 20px; }
.shell { display: grid; grid-template-columns: 232px minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); height: 100%; min-height: 100%; }
.rail { border-right: 1px solid var(--vscode-panel-border); padding: 24px 12px; display: flex; flex-direction: column; gap: 4px; min-height: 0; overflow: auto; background: var(--vscode-sideBar-background, transparent); }
.rail h1 { font-size: 13px; line-height: 20px; font-weight: 600; margin: 0 10px 10px; color: var(--vscode-descriptionForeground); text-transform: none; }
.prov { display: flex; align-items: center; gap: 12px; text-align: left; width: 100%; padding: 10px; border-radius: 8px; background: transparent; color: var(--vscode-foreground); border: 1px solid transparent; }
.prov:hover:not(:disabled), a.prov:hover { background: var(--vscode-list-hoverBackground); }
.prov.is-active { background: var(--vscode-list-activeSelectionBackground, var(--vscode-list-hoverBackground)); color: var(--vscode-list-activeSelectionForeground, var(--vscode-foreground)); }
.prov span { display: flex; flex-direction: column; min-width: 0; } .prov strong { font-size: 13px; font-weight: 600; } .prov small { font-size: 12px; color: var(--vscode-descriptionForeground); }
.prov.is-active small { color: inherit; opacity: .85; } small.ok::before { content: "● "; color: var(--vscode-testing-iconPassed, #3fb950); } small.warn::before { content: "● "; color: var(--vscode-editorWarning-foreground, #d29922); }
.logo { object-fit: contain; flex: none; } .logo.small { width: 28px; height: 28px; } .logo.large { width: 44px; height: 44px; }
body.vscode-dark .only-light, body.vscode-high-contrast:not(.vscode-high-contrast-light) .only-light { display: none; }
body:not(.vscode-dark):not(.vscode-high-contrast) .only-dark, body.vscode-high-contrast-light .only-dark { display: none; }
main { padding: 28px 32px 48px; min-width: 0; min-height: 0; height: 100%; display: flex; flex-direction: column; gap: 20px; overflow: auto; }
.work { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 20px 24px; align-items: stretch; flex: 1 1 auto; width: 100%; min-height: 0; }
.stack { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.stack > :last-child { flex: 1 1 auto; }
.acct-main { display: flex; gap: 10px; align-items: flex-start; min-width: 0; }
.row-icon { width: 18px; height: 18px; flex: none; margin-top: 1px; }
.head { display: flex; align-items: center; gap: 14px; } .head div { flex: 1; } .head h1 { font-size: 22px; line-height: 28px; font-weight: 600; margin: 0; }
.purpose { margin: 0; max-width: 72ch; }
h2 { font-size: 14px; line-height: 20px; font-weight: 600; margin: 0; display: inline-flex; align-items: center; gap: 8px; }
.card { border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border)); border-radius: 10px; padding: 16px 18px; background: var(--vscode-editorWidget-background, var(--vscode-sideBar-background)); }
.card header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; flex-wrap: wrap; }
.card > h2 { margin-bottom: 6px; }
.muted { color: var(--vscode-descriptionForeground); font-size: 12px; } p { margin: 0 0 10px; } p:last-child { margin-bottom: 0; }
code { font-family: var(--vscode-editor-font-family); font-size: 12px; }
ul { list-style: none; margin: 0; padding: 0; }
.targets > li, .accounts > li, .signin > li { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; padding: 12px 0; border-top: 1px solid var(--vscode-panel-border); }
.targets > li:first-child, .accounts > li:first-child, .signin > li:first-child { border-top: 0; }
.target.is-target { box-shadow: inset 3px 0 0 var(--vscode-focusBorder); padding-left: 12px; margin-left: -12px; }
.who { min-width: 0; } .acct { margin-top: 2px; }
.tag { display: inline-block; font-size: 11px; line-height: 16px; padding: 0 6px; border-radius: 9px; border: 1px solid var(--vscode-panel-border); color: var(--vscode-descriptionForeground); font-weight: 500; }
.tag.warn { color: var(--vscode-editorWarning-foreground, inherit); border-color: currentColor; }
.chip { display: inline-block; margin-left: 8px; font-size: 11px; line-height: 16px; padding: 0 6px; border-radius: 9px; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
.chip.ok { background: transparent; color: var(--vscode-testing-iconPassed, inherit); border: 1px solid currentColor; }
.check { margin: 4px 0 0; font-size: 12px; } .check.good { color: var(--vscode-testing-iconPassed, var(--vscode-foreground)); } .check.bad { color: var(--vscode-editorWarning-foreground, var(--vscode-foreground)); }
.note { font-size: 12px; margin: 6px 0 0; color: var(--vscode-descriptionForeground); } .note.warn { color: var(--vscode-editorWarning-foreground, var(--vscode-foreground)); }
.actions { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; justify-content: flex-end; }
.card > .actions, .card > p + .actions { justify-content: flex-start; margin-top: 10px; }
.findings > li { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 12px; align-items: start; padding: 12px 0; border-top: 1px solid var(--vscode-panel-border); }
.findings > li:first-child { border-top: 0; }
.sev { min-width: 58px; text-align: center; font-size: 11px; line-height: 16px; font-weight: 600; padding: 1px 7px; border-radius: 9px; border: 1px solid currentColor; margin-top: 2px; }
.sev.high { color: var(--vscode-errorForeground, #f85149); } .sev.warning { color: var(--vscode-editorWarning-foreground, #d29922); } .sev.notice { color: var(--vscode-descriptionForeground); }
.good-line { color: var(--vscode-testing-iconPassed, var(--vscode-foreground)); }
.check-link { margin-top: 12px; border-top: 1px solid var(--vscode-panel-border); border-radius: 0 0 8px 8px; text-decoration: none; }
.shield { width: 28px; height: 28px; flex: none; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; border: 1px solid currentColor; }
.shield::before { content: "✓"; font-weight: 700; } .shield.warn::before { content: "!"; } .shield.bad::before { content: "!"; }
.shield.ok { color: var(--vscode-testing-iconPassed, #3fb950); } .shield.warn { color: var(--vscode-editorWarning-foreground, #d29922); } .shield.bad { color: var(--vscode-errorForeground, #f85149); }
.how summary { cursor: pointer; list-style: revert; } .how ul { list-style: disc; padding-left: 18px; margin-top: 10px; } .how li { margin: 4px 0; }
button { font: inherit; font-size: 12px; font-weight: 500; color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 1px solid var(--vscode-button-border, transparent); border-radius: 6px; padding: 4px 10px; cursor: pointer; white-space: nowrap; }
button.primary { color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
button:hover:not(:disabled) { background: var(--vscode-button-hoverBackground); } button.primary:hover:not(:disabled) { background: var(--vscode-button-hoverBackground); }
button.danger { color: var(--vscode-errorForeground); background: transparent; border-color: var(--vscode-errorForeground); } button.danger:hover:not(:disabled) { background: color-mix(in srgb, var(--vscode-errorForeground) 14%, transparent); }
button:disabled { opacity: 0.6; cursor: default; } button:focus-visible { outline: 2px solid var(--vscode-focusBorder); outline-offset: 2px; }
::selection { background: var(--vscode-editor-selectionBackground); color: var(--vscode-editor-selectionForeground); }
.prov:focus-visible, summary:focus-visible { outline: 2px solid var(--vscode-focusBorder); outline-offset: 2px; }
@media (max-width: 1100px) { .work { grid-template-columns: 1fr; } }
@media (max-width: 720px) { .shell { grid-template-columns: 1fr; grid-template-rows: auto minmax(0, 1fr); } .rail { flex-direction: row; overflow-x: auto; border-right: 0; border-bottom: 1px solid var(--vscode-panel-border); padding: 12px; } .rail h1 { display: none; } .prov { width: auto; } main { padding: 20px 16px 32px; } .targets > li, .accounts > li, .signin > li { flex-direction: column; } .actions { justify-content: flex-start; } .findings > li { grid-template-columns: auto minmax(0, 1fr); } .findings .actions { grid-column: 2; } .check-link { margin-top: 0; border-top: 0; border-left: 1px solid var(--vscode-panel-border); border-radius: 8px; } }
</style>
</head>
<body>
<div class="shell">
<nav class="rail" aria-label="Cloud providers"><h1>Cloud accounts</h1>${rail}${railCheck}</nav>
<main>
<div class="head">${logo(input, provider, 'large')}<div><h1>${escapeHtml(label)}</h1><div class="muted">${escapeHtml(cliLine)}</div></div>${button('Refresh', { message: 'refresh' })}</div>
<p class="purpose">${escapeHtml(PURPOSE[provider])}</p>
<div class="work">
<div class="stack">${project}${projectSecrets}${keys}</div>
<div class="stack">${accounts}${credentials}</div>
</div>
${signIn}
${safety}
</main>
</div>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
document.addEventListener('click', event => {
	const button = event.target instanceof Element ? event.target.closest('button[data-message]') : null;
	if (!button || button.disabled) { return; }
	const message = { type: button.dataset.message, viewId: ${viewId} };
	for (const key of ['provider', 'alias', 'index', 'command', 'secretId']) {
		if (button.dataset[key] !== undefined) { message[key] = button.dataset[key]; }
	}
	vscode.postMessage(message);
});
</script>
</body>
</html>`;
}
