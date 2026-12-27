/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Providers views: shared controller and four focused TreeDataProviders under the Providers
// Activity Bar container ("In This Architecture", "Downloaded", "Terraform Registry", and
// "OpenTofu Registry"). Every download, extraction, and removal stays behind the Rust service.

import { EventEmitter, l10n, MarkdownString, ThemeColor, ThemeIcon, TreeItem, TreeItemCollapsibleState, Uri, type Event, type ExtensionContext, type TreeDataProvider } from 'vscode';
import { formatMirrorBytes } from '../providerMirror/model';
import {
	BROWSE_GROUPS,
	LOCAL_PLATFORM,
	OPENTOFU_REGISTRY_HOST,
	TERRAFORM_REGISTRY_HOST,
	browseGroupsForRegistry,
	classifyVersionConstraintFit,
	projectNextAction,
	projectStatusLabel,
	providerGuidance,
	registryDisplayName,
	registryHostOf,
	providerMarkFile,
	registryPageUrl,
	shortProviderName,
	type BrowseGroup,
	type BrowseProvider,
	type InstalledProviderRow,
	type InstalledVersionRow,
	type KnownRegistryHost,
	type ProjectProviderRow,
	type ProvidersModel,
} from './model';

export type ProvidersSectionKind = 'project' | 'installed' | 'terraformRegistry' | 'opentofuRegistry';

export type ProvidersNode =
	| { readonly type: 'browseGroup'; readonly registry: KnownRegistryHost; readonly id: string; readonly label: string; readonly providers: readonly BrowseProvider[] }
	| { readonly type: 'browseProvider'; readonly provider: BrowseProvider }
	| { readonly type: 'browseVersion'; readonly address: string; readonly version: string; readonly latest: boolean }
	| { readonly type: 'project'; readonly row: ProjectProviderRow }
	| { readonly type: 'provider'; readonly row: InstalledProviderRow }
	| { readonly type: 'version'; readonly row: InstalledVersionRow }
	| { readonly type: 'message'; readonly text: string; readonly icon?: string; readonly command?: { readonly id: string; readonly title: string; readonly arguments?: readonly unknown[] } };

export class ProvidersViewProvider {
	private readonly changeEmitter = new EventEmitter<ProvidersNode | undefined>();
	readonly onDidChangeTreeData: Event<ProvidersNode | undefined> = this.changeEmitter.event;
	private readonly modelEmitter = new EventEmitter<ProvidersModel | undefined>();
	readonly onDidChangeModel: Event<ProvidersModel | undefined> = this.modelEmitter.event;
	private model: ProvidersModel | undefined;
	private loading: Promise<void> | undefined;
	private refreshQueued = false;
	private failed = false;

	private readonly versions = new Map<string, { readonly versions: readonly string[]; readonly stale: boolean } | null>();
	private readonly extraBrowseByHost = new Map<KnownRegistryHost, BrowseProvider[]>([
		[TERRAFORM_REGISTRY_HOST, []],
		[OPENTOFU_REGISTRY_HOST, []],
	]);

	constructor(
		private readonly load: () => Promise<ProvidersModel | undefined>,
		private readonly loadVersions: (address: string, refresh: boolean) => Promise<{ readonly versions: readonly string[]; readonly stale: boolean } | undefined>,
		private readonly context?: ExtensionContext,
	) { }

	/** Official provider mark for a registry address (Terraform vs OpenTofu), so downloads don't get mixed up. */
	private providerMark(address: string): ThemeIcon | Uri {
		if (!this.context) {
			return new ThemeIcon('package');
		}
		return Uri.joinPath(this.context.extensionUri, 'resources', 'providers', providerMarkFile(address) + '.svg');
	}

	/** Creates a focused VS Code TreeDataProvider for one split view under `cloudforge-providers`. */
	sectionProvider(section: ProvidersSectionKind): TreeDataProvider<ProvidersNode> {
		return {
			onDidChangeTreeData: this.onDidChangeTreeData,
			getChildren: element => this.getChildrenForSection(section, element),
			getTreeItem: element => this.getTreeItem(element),
		};
	}

	/** Adds a provider typed by the user to the matching registry browse list for this session. */
	addBrowseProvider(address: string): void {
		const lower = address.toLowerCase();
		const host: KnownRegistryHost = registryHostOf(lower) === OPENTOFU_REGISTRY_HOST ? OPENTOFU_REGISTRY_HOST : TERRAFORM_REGISTRY_HOST;
		const curated = browseGroupsForRegistry(host);
		const extra = this.extraBrowseByHost.get(host)!;
		if (!curated.some(group => group.providers.some(item => item.address === lower)) && !extra.some(item => item.address === lower)) {
			const guidance = providerGuidance(lower);
			extra.push({
				address: lower,
				label: guidance?.label ?? shortProviderName(lower),
				description: shortProviderName(lower),
				...(guidance?.purpose ? { purpose: guidance.purpose } : {}),
				...(guidance?.studioSupportNote ? { studioSupportNote: guidance.studioSupportNote } : {}),
			});
		}
		this.changeEmitter.fire(undefined);
	}

	/** Browse groups for a specific built-in public registry, plus any user-added addresses for that registry. */
	browseGroupsFor(host: KnownRegistryHost): readonly BrowseGroup[] {
		const base = browseGroupsForRegistry(host);
		const extra = this.extraBrowseByHost.get(host) ?? [];
		return extra.length
			? [...base, { id: 'added', label: l10n.t('Added'), providers: [...extra] }]
			: base;
	}

	/** Legacy getter retained for Terraform Registry callers. */
	get browseGroups(): readonly BrowseGroup[] {
		return this.browseGroupsFor(TERRAFORM_REGISTRY_HOST);
	}

	/** Forgets cached version lists so the next expand asks the registry again. */
	refreshVersions(address?: string): void {
		if (address) { this.versions.delete(address.toLowerCase()); } else { this.versions.clear(); }
		this.changeEmitter.fire(undefined);
	}

	async versionsFor(address: string, refresh = false): Promise<{ readonly versions: readonly string[]; readonly stale: boolean } | undefined> {
		const key = address.toLowerCase();
		if (!refresh && this.versions.has(key)) {
			return this.versions.get(key) ?? undefined;
		}
		const loaded = await this.loadVersions(key, refresh).catch(() => undefined);
		this.versions.set(key, loaded ?? null);
		return loaded;
	}

	get current(): ProvidersModel | undefined {
		return this.model;
	}

	refresh(): Promise<void> {
		if (this.loading) {
			// The active architecture or provider inventory may have changed since this load began.
			this.refreshQueued = true;
			return this.loading;
		}
		this.loading = Promise.resolve().then(() => this.loadLatestModel());
		return this.loading;
	}

	private async loadLatestModel(): Promise<void> {
		do {
			this.refreshQueued = false;
			try {
				const model = await this.load();
				if (!this.refreshQueued) {
					this.model = model;
					this.failed = !model;
				}
			} catch {
				this.failed = true;
			}
		} while (this.refreshQueued);
		this.loading = undefined;
		this.changeEmitter.fire(undefined);
		this.modelEmitter.fire(this.model);
	}

	private async getChildrenForSection(section: ProvidersSectionKind, element?: ProvidersNode): Promise<ProvidersNode[]> {
		if (!this.model && !this.failed) {
			await (this.loading ?? this.refresh());
		}
		const model = this.model;
		if (!element) {
			if (section === 'terraformRegistry' || section === 'opentofuRegistry') {
				const registry: KnownRegistryHost = section === 'opentofuRegistry' ? OPENTOFU_REGISTRY_HOST : TERRAFORM_REGISTRY_HOST;
				const groups: ProvidersNode[] = this.browseGroupsFor(registry).map(group => ({ type: 'browseGroup', registry, ...group }));
				groups.push({
					type: 'message',
					text: l10n.t('Another provider…'),
					icon: 'add',
					command: { id: 'cloudforge.providers.browseOther', title: l10n.t('Another provider…'), arguments: [registry] },
				});
				return groups;
			}
			if (!model) {
				return [{ type: 'message', text: l10n.t('The CloudForge service is not available. Open a CloudForge project to manage providers.'), icon: 'warning' }];
			}
			if (section === 'project') {
				if (!model.hasArchitecture) {
					return [{ type: 'message', text: l10n.t('Open an architecture to see the providers it needs.'), icon: 'info' }];
				}
				if (!model.project.length) {
					return [{ type: 'message', text: l10n.t('This architecture declares no providers.'), icon: 'info' }];
				}
				return model.project.map(row => ({ type: 'project', row }));
			}
			if (!model.installed.length) {
				return [{ type: 'message', text: l10n.t('Nothing downloaded yet. Download a provider version to work offline.'), icon: 'cloud-download', command: { id: 'cloudforge.providers.download', title: l10n.t('Download Provider…') } }];
			}
			return model.installed.map(row => ({ type: 'provider', row }));
		}
		switch (element.type) {
			case 'provider':
				return element.row.versions.map(row => ({ type: 'version', row }));
			case 'browseGroup':
				return element.providers.map(provider => ({ type: 'browseProvider', provider }));
			case 'browseProvider': {
				const loaded = await this.versionsFor(element.provider.address);
				if (!loaded || !loaded.versions.length) {
					return [{ type: 'message', text: l10n.t('Could not reach {0}. Check the connection, then refresh.', registryDisplayName(element.provider.address)), icon: 'warning' }];
				}
				const nodes: ProvidersNode[] = loaded.versions.slice(0, 30).map((version, index) => ({ type: 'browseVersion', address: element.provider.address, version, latest: index === 0 }));
				if (loaded.stale) {
					nodes.unshift({ type: 'message', text: l10n.t('Offline: showing the last list fetched'), icon: 'cloud-offline' });
				}
				if (loaded.versions.length > 30) {
					nodes.push({ type: 'message', text: l10n.t('Older versions… ({0} more)', loaded.versions.length - 30), icon: 'history', command: { id: 'cloudforge.providers.download', title: '', arguments: [{ type: 'browseProvider', provider: element.provider }] } });
				}
				return nodes;
			}
			default:
				return [];
		}
	}

	getTreeItem(element: ProvidersNode): TreeItem {
		switch (element.type) {
			case 'project': {
				const row = element.row;
				const item = new TreeItem(row.display, TreeItemCollapsibleState.None);
				item.id = 'project:' + (row.address ?? row.display);
				const hostTag = row.address && registryHostOf(row.address) !== TERRAFORM_REGISTRY_HOST ? registryDisplayName(row.address) + ' · ' : '';
				item.description = hostTag + (row.version ? row.version + ' · ' : row.constraint ? row.constraint + ' · ' : '') + projectStatusLabel(row);
				item.iconPath = projectIcon(row);
				const next = projectNextAction(row);
				item.contextValue = 'providerProject' + (next ? '.' + next : '') + (row.address ? '.registry' : '');
				item.tooltip = projectTooltip(row);
				if (next === 'extractSchema' || next === 'download') {
					item.command = { command: next === 'extractSchema' ? 'cloudforge.providers.extractSchema' : 'cloudforge.providers.download', title: '', arguments: [element] };
				}
				return item;
			}
			case 'provider': {
				const row = element.row;
				const item = new TreeItem(row.display, TreeItemCollapsibleState.Collapsed);
				item.id = 'provider:' + row.address;
				item.description = registryDisplayName(row.address);
				item.iconPath = this.providerMark(row.address);
				item.contextValue = 'providerInstalled.registry';
				item.tooltip = installedProviderTooltip(row);
				return item;
			}
			case 'version': {
				const row = element.row;
				const item = new TreeItem(row.version, TreeItemCollapsibleState.None);
				item.id = 'version:' + row.address + '@' + row.version;
				const parts = [
					row.schemaOnly ? l10n.t('schema only') : row.platforms.join(', '),
					row.hasSchema ? l10n.t('schema ready') : l10n.t('no schema'),
					...(row.sizeBytes ? [formatMirrorBytes(row.sizeBytes)] : []),
					...(row.usedByProject ? [l10n.t('used by this project')] : []),
				];
				item.description = parts.join(' · ');
				item.iconPath = new ThemeIcon(row.hasSchema ? 'pass-filled' : 'circle-large-outline', row.hasSchema ? new ThemeColor('testing.iconPassed') : undefined);
				const extractable = !row.hasSchema && row.platforms.includes(LOCAL_PLATFORM);
				item.contextValue = 'providerVersion' + (row.schemaOnly ? '' : '.removable') + (extractable ? '.extractSchema' : '') + '.registry';
				return item;
			}
			case 'browseGroup': {
				const item = new TreeItem(element.label, TreeItemCollapsibleState.Collapsed);
				item.id = `browse-group:${element.registry}:${element.id}`;
				item.description = String(element.providers.length);
				item.contextValue = 'providersBrowseGroup';
				return item;
			}
			case 'browseProvider': {
				const provider = element.provider;
				const item = new TreeItem(provider.label, TreeItemCollapsibleState.Collapsed);
				item.id = 'browse:' + provider.address;
				const installed = this.model?.installed.find(row => row.address === provider.address);
				const used = this.model?.project.find(row => row.address === provider.address);
				item.description = provider.description + (installed ? ' · ' + l10n.t('{0} downloaded', installed.versions.length) : '') + (used?.version ? ' · ' + l10n.t('project uses {0}', used.version) : '');
				item.iconPath = this.providerMark(provider.address);
				item.contextValue = 'providerBrowse.registry';
				item.tooltip = browseProviderTooltip(provider);
				return item;
			}
			case 'browseVersion': {
				const installed = this.model?.installed.find(row => row.address === element.address)?.versions.find(row => row.version === element.version);
				const projectRow = this.model?.project.find(row => row.address === element.address);
				const used = projectRow?.version === element.version;
				const fit = classifyVersionConstraintFit(element.version, projectRow?.constraint);
				const item = new TreeItem(element.version, TreeItemCollapsibleState.None);
				item.id = 'browse-version:' + element.address + '@' + element.version;
				item.description = [
					...(element.latest ? [l10n.t('latest listed')] : []),
					...(used ? [l10n.t('used by this project')] : []),
					...(fit === 'fits' ? [l10n.t('fits constraint')] : fit === 'outside' ? [l10n.t('outside constraint')] : []),
					...(installed ? [installed.hasSchema ? l10n.t('downloaded · schema ready') : l10n.t('downloaded')] : []),
				].join(' · ');
				item.iconPath = new ThemeIcon(installed?.hasSchema ? 'pass-filled' : installed ? 'package' : 'circle-large-outline', installed?.hasSchema ? new ThemeColor('testing.iconPassed') : undefined);
				item.contextValue = 'providerBrowseVersion' + (installed ? '.installed' : '.download') + '.registry';
				return item;
			}
			case 'message': {
				const item = new TreeItem(element.text, TreeItemCollapsibleState.None);
				item.iconPath = element.icon ? new ThemeIcon(element.icon) : undefined;
				item.contextValue = 'providersMessage';
				if (element.command) {
					item.command = { command: element.command.id, title: element.command.title, ...(element.command.arguments ? { arguments: [...element.command.arguments] } : {}) };
				}
				return item;
			}
		}
	}
}

// Re-export helpers retained for existing callers.
export { BROWSE_GROUPS, registryPageUrl };

function projectIcon(row: ProjectProviderRow): ThemeIcon {
	switch (row.status) {
		case 'ready': return new ThemeIcon('pass-filled', new ThemeColor('testing.iconPassed'));
		case 'schemaNotExtracted': return new ThemeIcon('symbol-structure', new ThemeColor('editorWarning.foreground'));
		case 'notDownloaded': return new ThemeIcon('cloud-download', new ThemeColor('editorWarning.foreground'));
		case 'unlocked': return new ThemeIcon('unlock', new ThemeColor('editorWarning.foreground'));
		case 'conflict': return new ThemeIcon('error', new ThemeColor('editorError.foreground'));
	}
}

function projectTooltip(row: ProjectProviderRow): MarkdownString {
	const lines = [`**${row.display}**${row.version ? ' ' + row.version : ''}`];
	if (row.address) {
		lines.push('', `${registryDisplayName(row.address)} · \`${row.address}\``);
	}
	lines.push('', projectStatusLabel(row));
	switch (row.status) {
		case 'ready':
			lines.push('', l10n.t('Studio forms and the resource library use this exact provider version.'));
			break;
		case 'schemaNotExtracted':
			lines.push('', l10n.t('The package is downloaded. Extract its schema so Studio shows the fields for this version.'));
			break;
		case 'notDownloaded':
			lines.push('', row.hasSchema
				? l10n.t('Studio can already show the fields for this version. Download the Windows package to run init and plan offline.')
				: l10n.t('Download this version for Windows to get its schema and to run init and plan offline.'));
			break;
		case 'unlocked':
			lines.push('', row.constraint
				? l10n.t('No .terraform.lock.hcl entry yet. Get Ready downloads the newest version that fits {0} and creates the lock file offline.', row.constraint)
				: l10n.t('No .terraform.lock.hcl entry and no version constraint. Get Ready downloads the latest version and creates the lock file offline.'));
			break;
		case 'conflict':
			lines.push('', l10n.t('The lock file and the version constraints disagree. Review the provider dependency report.'));
			break;
	}
	if (row.otherSchemaVersion) {
		lines.push('', l10n.t('Another schema is downloaded for {0}: {1}.', shortProviderName(row.address ?? row.display), row.otherSchemaVersion));
	}
	const guidance = row.address ? providerGuidance(row.address) : undefined;
	if (guidance?.studioSupportNote) {
		lines.push('', guidance.studioSupportNote);
	}
	return new MarkdownString(lines.join('\n'));
}

function installedProviderTooltip(row: InstalledProviderRow): MarkdownString {
	const lines = [`**${row.display}**`, '', `${registryDisplayName(row.address)} · \`${row.address}\``];
	const guidance = providerGuidance(row.address);
	if (guidance?.purpose) {
		lines.push('', guidance.purpose);
	}
	if (guidance?.studioSupportNote) {
		lines.push('', guidance.studioSupportNote);
	}
	return new MarkdownString(lines.join('\n'));
}

function browseProviderTooltip(provider: BrowseProvider): MarkdownString {
	const lines = [`**${provider.label}**`, '', `${registryDisplayName(provider.address)} · \`${provider.address}\``];
	if (provider.purpose) {
		lines.push('', provider.purpose);
	}
	if (provider.studioSupportNote) {
		lines.push('', provider.studioSupportNote);
	}
	return new MarkdownString(lines.join('\n'));
}
