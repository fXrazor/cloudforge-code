/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Providers view: pure presentation model. Joins the architecture's dependency report, the local
// offline mirror inventory and the imported catalogue snapshots into Extensions-style rows.
// Zero vscode imports; safe to test directly in Node.

import type { CanvasCatalogueSnapshot, CanvasDependencyReport } from '../canvas/protocol';
import type { MirrorPackageSummary } from '../providerMirror/model';

/** The platform local schema extraction and offline init run on. */
export const LOCAL_PLATFORM = 'windows_amd64';

export type ProjectProviderStatus =
	/** Locked version has both a Windows package and a matching schema. */
	| 'ready'
	/** Locked version is in the mirror but its schema has not been extracted yet. */
	| 'schemaNotExtracted'
	/** Locked version has no Windows package in the mirror. Its schema may still be available. */
	| 'notDownloaded'
	/** No lock entry: the version Terraform would pick is not pinned yet. */
	| 'unlocked'
	/** The lock file and the constraints disagree, or no release matches. */
	| 'conflict';

export interface ProjectProviderRow {
	readonly address?: string;
	readonly display: string;
	readonly version?: string;
	readonly status: ProjectProviderStatus;
	readonly hasSchema: boolean;
	/** Newest extracted schema for this provider when it differs from the locked version. */
	readonly otherSchemaVersion?: string;
	readonly platforms: readonly string[];
	/** The combined version constraint from `required_providers`, when one is written. */
	readonly constraint?: string;
}

export interface InstalledVersionRow {
	readonly address: string;
	readonly version: string;
	readonly platforms: readonly string[];
	readonly sizeBytes: number;
	readonly hasSchema: boolean;
	readonly usedByProject: boolean;
	/** Imported straight from a schema snapshot file, with no mirrored package. */
	readonly schemaOnly: boolean;
}

export interface InstalledProviderRow {
	readonly address: string;
	readonly display: string;
	readonly versions: readonly InstalledVersionRow[];
}

export interface ProvidersModel {
	readonly hasArchitecture: boolean;
	readonly lockState?: CanvasDependencyReport['lockState'];
	readonly project: readonly ProjectProviderRow[];
	readonly installed: readonly InstalledProviderRow[];
	readonly attentionCount: number;
}

/** Canonical hostnames for the two built-in public provider registries. */
export const TERRAFORM_REGISTRY_HOST = 'registry.terraform.io' as const;
export const OPENTOFU_REGISTRY_HOST = 'registry.opentofu.org' as const;
export type KnownRegistryHost = typeof TERRAFORM_REGISTRY_HOST | typeof OPENTOFU_REGISTRY_HOST;

export function isKnownRegistryHost(value: string): value is KnownRegistryHost {
	return value === TERRAFORM_REGISTRY_HOST || value === OPENTOFU_REGISTRY_HOST;
}

/** `hostname/namespace/type` with registry-safe segments. */
export function isProviderAddress(value: string): boolean {
	const parts = value.split('/');
	return parts.length === 3 && /^[a-z0-9.-]+$/i.test(parts[0]) && parts[0].includes('.') && parts.slice(1).every(part => /^[a-z0-9_-]+$/i.test(part));
}

/** Extracts the lowercase registry hostname from a canonical `host/namespace/type` address. */
export function registryHostOf(address: string): string | undefined {
	if (!isProviderAddress(address)) {
		return undefined;
	}
	return address.split('/')[0].toLowerCase();
}

/** Human-readable registry name for known hosts; returns custom hosts verbatim. */
export function registryDisplayName(addressOrHost: string): string {
	const rawHost = addressOrHost.includes('/') ? registryHostOf(addressOrHost) : addressOrHost.toLowerCase();
	if (rawHost === TERRAFORM_REGISTRY_HOST) {
		return 'Terraform Registry';
	}
	if (rawHost === OPENTOFU_REGISTRY_HOST) {
		return 'OpenTofu Registry';
	}
	return rawHost ?? addressOrHost;
}

/**
 * Which official mark file a provider address should use, so Terraform and OpenTofu
 * packages aren't mixed up. Unknown hosts fall back to the Terraform mark.
 */
export function providerMarkFile(address: string): 'terraform' | 'opentofu' {
	return registryHostOf(address) === OPENTOFU_REGISTRY_HOST ? 'opentofu' : 'terraform';
}

/** `registry.terraform.io/hashicorp/azurerm` → `hashicorp/azurerm`. */
export function shortProviderName(address: string): string {
	const parts = address.split('/');
	return parts.length === 3 ? parts[1] + '/' + parts[2] : address;
}

/** Public registry page for a provider (and version), for "Show in Registry". */
export function registryPageUrl(address: string, version?: string): string | undefined {
	const [host, namespace, type] = address.split('/');
	if (!namespace || !type || !/^[a-z0-9_-]+$/i.test(namespace) || !/^[a-z0-9_-]+$/i.test(type)) {
		return undefined;
	}
	const safeVersion = version && /^[A-Za-z0-9._+-]+$/.test(version) ? version : undefined;
	if (host === TERRAFORM_REGISTRY_HOST) {
		return `https://registry.terraform.io/providers/${namespace}/${type}/${safeVersion ?? 'latest'}`;
	}
	if (host === OPENTOFU_REGISTRY_HOST) {
		return `https://search.opentofu.org/provider/${namespace}/${type}${safeVersion ? '/v' + safeVersion : ''}`;
	}
	return undefined;
}

export interface ProviderDocLink { readonly label: string; readonly url: string }

/** The provider's reference documentation at its registry, for one version or the latest. */
export function providerDocsUrl(address: string, version?: string): string | undefined {
	const page = registryPageUrl(address, version);
	if (!page) {
		return undefined;
	}
	// The Terraform Registry keeps documentation on its own page. At OpenTofu the provider page is the documentation.
	return page.startsWith('https://registry.terraform.io/') ? page + '/docs' : version ? page : page + '/latest';
}

/** Guides by the vendor itself, next to the reference at the registry. */
const VENDOR_DOCS: Readonly<Record<string, ProviderDocLink>> = {
	'hashicorp/azurerm': { label: 'Terraform on Azure', url: 'https://learn.microsoft.com/azure/developer/terraform/overview' },
	'azure/azapi': { label: 'AzAPI guide', url: 'https://learn.microsoft.com/en-us/azure/developer/terraform/overview-azapi-provider' },
	'hashicorp/azuread': { label: 'Microsoft Entra docs', url: 'https://learn.microsoft.com/en-us/entra/' },
	'hashicorp/aws': { label: 'AWS best practices', url: 'https://docs.aws.amazon.com/prescriptive-guidance/latest/terraform-aws-provider-best-practices/structure.html' },
	'hashicorp/google': { label: 'Terraform on Google Cloud', url: 'https://docs.cloud.google.com/docs/terraform/terraform-overview' },
	'hashicorp/google-beta': { label: 'Terraform on Google Cloud', url: 'https://docs.cloud.google.com/docs/terraform/terraform-overview' },
	'hashicorp/kubernetes': { label: 'Kubernetes docs', url: 'https://kubernetes.io/docs/home/' },
	'hashicorp/helm': { label: 'Helm docs', url: 'https://helm.sh/docs/' },
	'integrations/github': { label: 'GitHub docs', url: 'https://docs.github.com/en' },
	'cloudflare/cloudflare': { label: 'Cloudflare Terraform docs', url: 'https://developers.cloudflare.com/terraform/' },
	'datadog/datadog': { label: 'Datadog Terraform docs', url: 'https://docs.datadoghq.com/integrations/terraform/' },
};

/** Documentation to open for a provider: its reference first, then the vendor's own guide where there is one. */
export function providerDocLinks(address: string, version?: string): readonly ProviderDocLink[] {
	const reference = providerDocsUrl(address, version);
	const vendor = VENDOR_DOCS[shortProviderName(address).toLowerCase()];
	return [...(reference ? [{ label: 'Documentation', url: reference }] : []), ...(vendor ? [vendor] : [])];
}

/** Files in `resources/providers/logos`. Providers without one get a drawn symbol or their first letter. */
const PROVIDER_LOGOS: Readonly<Record<string, string>> = {
	'hashicorp/azurerm': 'azure', 'azure/azapi': 'azure', 'hashicorp/azuread': 'entra', 'hashicorp/aws': 'aws', 'hashicorp/awscc': 'aws', 'hashicorp/google': 'google', 'hashicorp/google-beta': 'google',
	'hashicorp/kubernetes': 'kubernetes', 'hashicorp/helm': 'helm', 'integrations/github': 'github', 'cloudflare/cloudflare': 'cloudflare', 'datadog/datadog': 'datadog',
};
export function providerLogo(address: string): string | undefined {
	return PROVIDER_LOGOS[shortProviderName(address).toLowerCase()];
}

/** Numeric-aware descending semver-ish sort; prerelease tails sort after their release. */
export function compareVersionsDesc(a: string, b: string): number {
	const parse = (value: string) => {
		const [core, pre] = value.split('-', 2);
		return { nums: core.split('.').map(part => Number.parseInt(part, 10) || 0), pre };
	};
	const left = parse(a); const right = parse(b);
	for (let i = 0; i < Math.max(left.nums.length, right.nums.length); i++) {
		const diff = (right.nums[i] ?? 0) - (left.nums[i] ?? 0);
		if (diff) { return diff; }
	}
	if (left.pre && !right.pre) { return 1; }
	if (!left.pre && right.pre) { return -1; }
	return (right.pre ?? '').localeCompare(left.pre ?? '');
}

const key = (address: string, version: string) => address.toLowerCase() + '@' + version;

/**
 * Whether `version` meets a Terraform version constraint such as `~> 5.14, != 5.20.0`. Mirrors the
 * Rust `Constraint::matches`: a prerelease only matches an exact `=` pin. Unparseable input is false.
 */
export function versionMatchesConstraint(version: string, constraint: string): boolean {
	const parse = (text: string) => {
		const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(text.trim());
		return match ? { nums: [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)] as const, pre: match[4], components: [match[1], match[2], match[3]].filter(part => part !== undefined).length } : undefined;
	};
	const target = parse(version);
	if (!target || target.components !== 3) {
		return false;
	}
	const compare = (a: string, b: string) => -compareVersionsDesc(a, b);
	const conditions = constraint.split(',').map(part => part.trim());
	if (!conditions.length || conditions.some(part => !part)) {
		return false;
	}
	let pinned = false;
	for (const condition of conditions) {
		const operator = ['~>', '>=', '<=', '!=', '>', '<', '='].find(symbol => condition.startsWith(symbol)) ?? '=';
		const rest = condition.startsWith(operator) ? condition.slice(operator.length) : condition;
		const bound = parse(rest);
		if (!bound) {
			return false;
		}
		const boundText = bound.nums.join('.') + (bound.pre ? '-' + bound.pre : '');
		if (target.pre) {
			if (operator === '=' && compare(version, boundText) === 0) { pinned = true; continue; }
			if (operator === '!=' && compare(version, boundText) !== 0) { continue; }
			return false;
		}
		const order = compare(version, boundText);
		const ok = operator === '=' ? order === 0
			: operator === '!=' ? order !== 0
				: operator === '>' ? order > 0
					: operator === '>=' ? order >= 0
						: operator === '<' ? order < 0
							: operator === '<=' ? order <= 0
								: order >= 0 && compare(version, bound.components >= 3 ? `${bound.nums[0]}.${bound.nums[1] + 1}.0` : `${bound.nums[0] + 1}.0.0`) < 0;
		if (!ok) {
			return false;
		}
	}
	return target.pre ? pinned : true;
}

/** The newest release in `versions` that meets `constraint`; with no constraint, the newest release. */
export function newestMatchingVersion(versions: readonly string[], constraint: string | undefined): string | undefined {
	const releases = [...versions].sort(compareVersionsDesc);
	return constraint
		? releases.find(version => versionMatchesConstraint(version, constraint))
		: releases.find(version => !version.includes('-'));
}

export type ConstraintFit = 'fits' | 'outside' | 'none';

/** Classifies whether `version` satisfies an architecture's `required_providers` constraint. */
export function classifyVersionConstraintFit(version: string, constraint: string | undefined): ConstraintFit {
	const trimmed = constraint?.trim();
	if (!trimmed) {
		return 'none';
	}
	return versionMatchesConstraint(version, trimmed) ? 'fits' : 'outside';
}

export function buildProvidersModel(input: {
	readonly report?: CanvasDependencyReport;
	readonly packages: readonly MirrorPackageSummary[];
	readonly snapshots: readonly CanvasCatalogueSnapshot[];
}): ProvidersModel {
	const schemas = new Set(input.snapshots.map(snapshot => key(snapshot.address, snapshot.version)));
	const mirrored = new Map<string, MirrorPackageSummary[]>();
	for (const pkg of input.packages) {
		const id = key(pkg.key.address, pkg.key.version);
		mirrored.set(id, [...(mirrored.get(id) ?? []), pkg]);
	}
	const lockVersions = new Map((input.report?.lockEntries ?? []).map(entry => [entry.address.toLowerCase(), entry.version]));
	const used = new Set<string>();

	const project: ProjectProviderRow[] = (input.report?.providers ?? []).map(provider => {
		const address = provider.address?.toLowerCase();
		const version = provider.lockedVersion ?? (address ? lockVersions.get(address) : undefined);
		if (address && version) { used.add(key(address, version)); }
		const packages = address && version ? mirrored.get(key(address, version)) ?? [] : [];
		const hasSchema = !!(address && version && schemas.has(key(address, version)));
		const otherSchemaVersion = address
			? input.snapshots.filter(snapshot => snapshot.address.toLowerCase() === address && snapshot.version !== version).map(snapshot => snapshot.version).sort(compareVersionsDesc)[0]
			: undefined;
		let status: ProjectProviderStatus;
		if (provider.status === 'conflict' || provider.status === 'lockOutsideConstraints' || provider.status === 'noMatchingRelease') {
			status = 'conflict';
		} else if (!version) {
			status = 'unlocked';
		} else if (!packages.some(pkg => pkg.key.platform === LOCAL_PLATFORM)) {
			status = 'notDownloaded';
		} else {
			status = hasSchema ? 'ready' : 'schemaNotExtracted';
		}
		return {
			...(address ? { address } : {}),
			display: provider.display,
			...(version ? { version } : {}),
			status,
			hasSchema,
			...(otherSchemaVersion ? { otherSchemaVersion } : {}),
			platforms: packages.map(pkg => pkg.key.platform).sort(),
			...(provider.constraint ? { constraint: provider.constraint } : {}),
		};
	}).sort((a, b) => a.display.localeCompare(b.display));

	const byAddress = new Map<string, Map<string, InstalledVersionRow>>();
	const versionRow = (address: string, version: string): InstalledVersionRow => {
		const versions = byAddress.get(address) ?? new Map<string, InstalledVersionRow>();
		byAddress.set(address, versions);
		return versions.get(version) ?? { address, version, platforms: [], sizeBytes: 0, hasSchema: schemas.has(key(address, version)), usedByProject: used.has(key(address, version)), schemaOnly: true };
	};
	for (const pkg of input.packages) {
		const address = pkg.key.address.toLowerCase();
		const row = versionRow(address, pkg.key.version);
		byAddress.get(address)!.set(pkg.key.version, { ...row, platforms: [...row.platforms, pkg.key.platform].sort(), sizeBytes: row.sizeBytes + pkg.sizeBytes, schemaOnly: false });
	}
	for (const snapshot of input.snapshots) {
		const address = snapshot.address.toLowerCase();
		const row = versionRow(address, snapshot.version);
		byAddress.get(address)!.set(snapshot.version, { ...row, hasSchema: true });
	}
	const installed: InstalledProviderRow[] = [...byAddress.entries()]
		.map(([address, versions]) => ({ address, display: shortProviderName(address), versions: [...versions.values()].sort((a, b) => compareVersionsDesc(a.version, b.version)) }))
		.sort((a, b) => a.display.localeCompare(b.display));

	return {
		hasArchitecture: !!input.report,
		...(input.report ? { lockState: input.report.lockState } : {}),
		project,
		installed,
		attentionCount: project.filter(row => row.status !== 'ready').length,
	};
}

export function projectStatusLabel(row: ProjectProviderRow): string {
	switch (row.status) {
		case 'ready': return 'Schema ready';
		case 'schemaNotExtracted': return 'Downloaded · schema not extracted';
		case 'notDownloaded': return row.hasSchema ? 'Schema ready · Windows package missing' : 'Windows package missing';
		case 'unlocked': return 'Version not locked';
		case 'conflict': return 'Version conflict';
	}
}

/** The single next step a row offers, so the view reads as a to-do list. */
export function projectNextAction(row: ProjectProviderRow): 'extractSchema' | 'download' | 'lock' | 'review' | undefined {
	switch (row.status) {
		case 'ready': return undefined;
		case 'schemaNotExtracted': return 'extractSchema';
		case 'notDownloaded': return 'download';
		case 'unlocked': return 'lock';
		case 'conflict': return 'review';
	}
}

export interface BrowseProvider {
	readonly address: string;
	readonly label: string;
	readonly description: string;
	readonly purpose?: string;
	readonly studioSupportNote?: string;
	readonly logo?: string;
	readonly docs?: readonly ProviderDocLink[];
}

export interface BrowseGroup {
	readonly id: string;
	readonly label: string;
	readonly providers: readonly BrowseProvider[];
}

export interface ProviderGuidance {
	readonly shortName: string;
	readonly label: string;
	readonly purpose: string;
	readonly studioSupportNote?: string;
}

export interface ArtifactTaxonomyEntry {
	readonly id: 'provider' | 'schema' | 'module' | 'template';
	readonly label: string;
	readonly summary: string;
	readonly boundary: string;
}

/** Keeps provider binaries, extracted schemas, Terraform modules, and CloudForge templates distinct. */
export const PROVIDER_ARTIFACT_TAXONOMY: readonly ArtifactTaxonomyEntry[] = [
	{
		id: 'provider',
		label: 'Provider archive',
		summary: 'A platform-specific executable mirrored from a Terraform or OpenTofu registry.',
		boundary: 'Downloading caches the binary locally; it does not edit HCL, update .terraform.lock.hcl, or run init.',
	},
	{
		id: 'schema',
		label: 'Provider schema',
		summary: 'Resource and argument metadata extracted offline from a verified Windows provider archive or imported snapshot.',
		boundary: 'A schema powers Studio forms and local checks; it cannot run init or plan on its own.',
	},
	{
		id: 'module',
		label: 'Terraform module',
		summary: 'Reusable HCL referenced by a module block from a local path, Git repository, or module registry.',
		boundary: 'Imported from Studio Resource Catalogue; separate from provider binaries and never auto-downloaded here.',
	},
	{
		id: 'template',
		label: 'CloudForge template',
		summary: 'A curated starter architecture package managed in the Template Library.',
		boundary: 'Starter HCL and optional canvas layout; separate from provider mirrors and Terraform modules.',
	},
];

export type ProviderLibraryMessage =
	| { readonly type: 'ready' | 'refresh' | 'importSchema' }
	| { readonly type: 'browseOther'; readonly registry?: KnownRegistryHost }
	| { readonly type: 'versions'; readonly address: string; readonly refresh: boolean }
	| { readonly type: 'chooseVersion'; readonly address: string }
	| { readonly type: 'download' | 'extract' | 'registry'; readonly address: string; readonly version: string };

export function parseProviderLibraryMessage(value: unknown): ProviderLibraryMessage | undefined {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		return undefined;
	}
	const { type, address, version, refresh, registry } = value as Record<string, unknown>;
	switch (type) {
		case 'ready': case 'refresh': case 'importSchema':
			return { type };
		case 'browseOther': {
			if (registry === undefined) {
				return { type };
			}
			if (typeof registry !== 'string') {
				return undefined;
			}
			const normalizedHost = registry.trim().toLowerCase();
			return isKnownRegistryHost(normalizedHost) ? { type, registry: normalizedHost } : undefined;
		}
	}
	if (typeof address !== 'string' || address.length > 256 || !isProviderAddress(address)) {
		return undefined;
	}
	const normalized = address.toLowerCase();
	switch (type) {
		case 'versions':
			return { type, address: normalized, refresh: refresh === true };
		case 'chooseVersion':
			return { type, address: normalized };
		case 'download': case 'extract': case 'registry':
			return typeof version === 'string' && version.length <= 64 && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)
				? { type, address: normalized, version }
				: undefined;
		default:
			return undefined;
	}
}

interface CuratedProviderSpec {
	readonly shortName: string;
	readonly label: string;
	readonly purpose: string;
	readonly studioSupportNote?: string;
}

interface CuratedGroupSpec {
	readonly id: string;
	readonly label: string;
	readonly providers: readonly CuratedProviderSpec[];
}

/** Curated starter providers shared across Terraform Registry and OpenTofu Registry. */
const CURATED_GROUPS: readonly CuratedGroupSpec[] = [
	{ id: 'cloud', label: 'Cloud platforms', providers: [
		{ shortName: 'hashicorp/azurerm', label: 'Azure Resource Manager', purpose: 'Provisions core Microsoft Azure infrastructure resources via ARM.', studioSupportNote: 'Studio visual forms supported for bundled AzureRM resource types.' },
		{ shortName: 'azure/azapi', label: 'Azure API', purpose: 'Manages Azure ARM REST APIs directly, including preview features before AzureRM support.', studioSupportNote: 'Edit generic azapi resources in Terraform HCL or extracted schema fields.' },
		{ shortName: 'hashicorp/azuread', label: 'Microsoft Entra ID', purpose: 'Manages Microsoft Entra ID directory users, groups, applications, and service principals.', studioSupportNote: 'Studio supports workload applications, service principals and federation with an imported Entra schema. Other directory objects remain available in HCL.' },
		{ shortName: 'hashicorp/aws', label: 'Amazon Web Services', purpose: 'Provisions Amazon Web Services cloud infrastructure and managed services.', studioSupportNote: 'Studio visual forms supported for bundled AWS resource types.' },
		{ shortName: 'hashicorp/google', label: 'Google Cloud', purpose: 'Provisions generally available Google Cloud infrastructure and services.', studioSupportNote: 'Studio visual forms supported for bundled Google Cloud resource types.' },
		{ shortName: 'hashicorp/google-beta', label: 'Google Cloud (beta)', purpose: 'Exposes Google Cloud beta APIs and preview resource fields alongside google.', studioSupportNote: 'Extract a schema snapshot or author beta-specific fields in Terraform HCL.' },
	] },
	{ id: 'containers', label: 'Containers', providers: [
		{ shortName: 'hashicorp/kubernetes', label: 'Kubernetes', purpose: 'Manages Kubernetes namespaces, workloads, services, and cluster configuration.' },
		{ shortName: 'hashicorp/helm', label: 'Helm', purpose: 'Deploys and manages Kubernetes applications packaged as Helm charts.' },
	] },
	{ id: 'utility', label: 'Utility', providers: [
		{ shortName: 'hashicorp/random', label: 'Random', purpose: 'Generates deterministic random suffixes, IDs, and passwords stored in state.' },
		{ shortName: 'hashicorp/null', label: 'Null', purpose: 'Runs lifecycle triggers without provisioning an external cloud resource.' },
		{ shortName: 'hashicorp/local', label: 'Local', purpose: 'Reads and renders local workspace files during configuration evaluation.' },
		{ shortName: 'hashicorp/tls', label: 'TLS', purpose: 'Generates private keys, certificate signing requests, and self-signed TLS certificates.' },
		{ shortName: 'hashicorp/time', label: 'Time', purpose: 'Tracks static timestamps, rotation windows, and controlled delays in state.' },
		{ shortName: 'hashicorp/http', label: 'HTTP', purpose: 'Reads data from HTTP/HTTPS endpoints via read-only data sources.' },
		{ shortName: 'hashicorp/archive', label: 'Archive', purpose: 'Packages local source files into ZIP or tar archives for functions and deployments.' },
	] },
	{ id: 'services', label: 'Services', providers: [
		{ shortName: 'integrations/github', label: 'GitHub', purpose: 'Manages GitHub repositories, teams, branch protections, and Actions settings.' },
		{ shortName: 'cloudflare/cloudflare', label: 'Cloudflare', purpose: 'Configures Cloudflare DNS zones, WAF rules, Workers, and Zero Trust policies.' },
		{ shortName: 'datadog/datadog', label: 'Datadog', purpose: 'Manages Datadog monitors, dashboards, SLOs, and cloud integrations.' },
	] },
];

const CURATED_BY_SHORT_NAME: ReadonlyMap<string, ProviderGuidance> = new Map(
	CURATED_GROUPS.flatMap(group => group.providers.map(provider => [
		provider.shortName.toLowerCase(),
		{
			shortName: provider.shortName,
			label: provider.label,
			purpose: provider.purpose,
			...(provider.studioSupportNote ? { studioSupportNote: provider.studioSupportNote } : {}),
		},
	] as const))
);

/** Returns curated purpose and Studio-boundary guidance for known providers; undefined for unknown addresses. */
export function providerGuidance(address: string): ProviderGuidance | undefined {
	if (!isProviderAddress(address)) {
		return undefined;
	}
	return CURATED_BY_SHORT_NAME.get(shortProviderName(address).toLowerCase());
}

/** Projects the curated starter provider groups onto a specific public registry host. */
export function browseGroupsForRegistry(host: KnownRegistryHost): readonly BrowseGroup[] {
	return CURATED_GROUPS.map(group => ({
		id: group.id,
		label: group.label,
		providers: group.providers.map(provider => ({
			address: `${host}/${provider.shortName}`,
			label: provider.label,
			description: provider.shortName,
			purpose: provider.purpose,
			...(provider.studioSupportNote ? { studioSupportNote: provider.studioSupportNote } : {}),
			...(providerLogo(provider.shortName) ? { logo: providerLogo(provider.shortName) } : {}),
			docs: providerDocLinks(`${host}/${provider.shortName}`),
		})),
	}));
}

/** Common providers for Terraform Registry; any other address can be added by hand. */
export const BROWSE_GROUPS: readonly BrowseGroup[] = browseGroupsForRegistry(TERRAFORM_REGISTRY_HOST);

/** Strict parse of a `listProviderVersions` result. */
export function parseProviderVersions(value: unknown): { readonly versions: readonly string[]; readonly stale: boolean; readonly refreshedAt?: string } | undefined {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		return undefined;
	}
	const record = value as Record<string, unknown>;
	if (!Array.isArray(record.versions) || typeof record.stale !== 'boolean') {
		return undefined;
	}
	const versions = record.versions.filter((item): item is string => typeof item === 'string' && /^[A-Za-z0-9._+-]{1,64}$/.test(item)).slice(0, 200);
	return { versions, stale: record.stale, ...(typeof record.refreshedAt === 'string' ? { refreshedAt: record.refreshedAt.slice(0, 40) } : {}) };
}
