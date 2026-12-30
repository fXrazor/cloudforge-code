/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FileType, Uri, workspace } from 'vscode';

/** Ready-made rules and their settings, in `resources/policies`. */
const starterFiles = ['company.rego', 'company.json'];

export type PolicyEnforcement = 'mandatory' | 'advisory' | 'remediate' | 'disabled';

export interface PolicyPackInfo {
	readonly id: string;
	readonly name: string;
	readonly description: string;
	readonly fileName: string;
}

export const POLICY_PACKS: readonly PolicyPackInfo[] = [
	{
		id: 'cis-baseline',
		name: 'CIS Cloud Security Baseline',
		description: 'Enforces HTTPS-only storage, TLS 1.2+, Key Vault purge protection, encrypted EBS/RDS, and uniform GCP bucket access.',
		fileName: 'pack-cis-baseline.rego'
	},
	{
		id: 'soc2-security',
		name: 'SOC 2 Security & Data Protection',
		description: 'Blocks public SQL/RDS databases and static IAM/service-account keys; advises on Key Vault RBAC.',
		fileName: 'pack-soc2-security.rego'
	},
	{
		id: 'finops-guardrails',
		name: 'FinOps Cost Guardrails',
		description: 'Advises on missing owner/environment/cost_center tags and very large VM SKUs before deployment.',
		fileName: 'pack-finops-guardrails.rego'
	}
];

export interface CompanyRuleSettings {
	readonly enforcement: PolicyEnforcement;
	readonly enforceOnBuild: boolean;
}

async function filesIn(folder: Uri): Promise<string[]> {
	try {
		return (await workspace.fs.readDirectory(folder)).filter(([, type]) => type === FileType.File).map(([name]) => name);
	} catch {
		return [];
	}
}

/**
 * The file to open for a project's company rules. A project without rules gets the ready-made ones;
 * rules that are already there are left as they are.
 */
export async function openableRules(project: Uri, extension: Uri): Promise<{ readonly settings: Uri; readonly added: boolean }> {
	const folder = Uri.joinPath(project, 'policies');
	const present = await filesIn(folder);
	const own = present.find(name => name.endsWith('.rego'));
	if (own) {
		return { settings: Uri.joinPath(folder, present.includes('company.json') ? 'company.json' : own), added: false };
	}
	for (const name of starterFiles.filter(name => !present.includes(name))) {
		await workspace.fs.copy(Uri.joinPath(extension, 'resources', 'policies', name), Uri.joinPath(folder, name), { overwrite: false });
	}
	return { settings: Uri.joinPath(folder, 'company.json'), added: true };
}

/** Reads the current CrossGuard enforcement mode and design-time build gate from `policies/company.json`. */
export async function readCompanySettings(project: Uri): Promise<CompanyRuleSettings> {
	const file = Uri.joinPath(project, 'policies', 'company.json');
	try {
		const raw = Buffer.from(await workspace.fs.readFile(file)).toString('utf8');
		const parsed = JSON.parse(raw) as { company?: { enforcement?: unknown; enforce_on_build?: unknown } };
		const mode = parsed.company?.enforcement;
		const enforcement: PolicyEnforcement = mode === 'advisory' || mode === 'remediate' || mode === 'disabled' ? mode : 'mandatory';
		return { enforcement, enforceOnBuild: parsed.company?.enforce_on_build === true };
	} catch {
		return { enforcement: 'mandatory', enforceOnBuild: false };
	}
}

/** Updates `enforcement` or `enforce_on_build` in `policies/company.json` while preserving all user rules. */
export async function updateCompanySettings(
	project: Uri,
	extension: Uri,
	patch: Partial<CompanyRuleSettings>
): Promise<Uri> {
	await openableRules(project, extension);
	const file = Uri.joinPath(project, 'policies', 'company.json');
	let parsed: Record<string, unknown> = {};
	try {
		parsed = JSON.parse(Buffer.from(await workspace.fs.readFile(file)).toString('utf8')) as Record<string, unknown>;
	} catch {
		parsed = {};
	}
	const company = (typeof parsed.company === 'object' && parsed.company !== null && !Array.isArray(parsed.company)
		? { ...(parsed.company as Record<string, unknown>) }
		: {}) as Record<string, unknown>;
	if (patch.enforcement !== undefined) {
		company.enforcement = patch.enforcement;
	}
	if (patch.enforceOnBuild !== undefined) {
		company.enforce_on_build = patch.enforceOnBuild;
	}
	parsed.company = company;
	await workspace.fs.writeFile(file, Buffer.from(`${JSON.stringify(parsed, null, '\t')}\n`, 'utf8'));
	return file;
}

/** Lists which built-in starter policy packs are currently active in `<project>/policies`. */
export async function installedPolicyPacks(project: Uri): Promise<Set<string>> {
	const present = new Set(await filesIn(Uri.joinPath(project, 'policies')));
	return new Set(POLICY_PACKS.filter(pack => present.has(pack.fileName)).map(pack => pack.id));
}

/** Installs or removes a built-in starter policy pack without touching `company.rego` or `company.json`. */
export async function togglePolicyPack(project: Uri, extension: Uri, packId: string, enable: boolean): Promise<boolean> {
	const pack = POLICY_PACKS.find(item => item.id === packId);
	if (!pack) {
		return false;
	}
	const folder = Uri.joinPath(project, 'policies');
	const target = Uri.joinPath(folder, pack.fileName);
	if (enable) {
		await workspace.fs.createDirectory(folder);
		const source = Uri.joinPath(extension, 'resources', 'policies', 'packs', `${pack.id}.rego`);
		await workspace.fs.copy(source, target, { overwrite: true });
	} else {
		await workspace.fs.delete(target, { useTrash: false });
	}
	return true;
}

/** Writes synced live-cloud policy snapshots (`cloud-<provider>.json`, `cloud-generated.rego`) into `<project>/policies`. */
export async function writeSyncedCloudPolicies(
	project: Uri,
	files: readonly { readonly name: string; readonly contents: string }[]
): Promise<readonly Uri[]> {
	const folder = Uri.joinPath(project, 'policies');
	await workspace.fs.createDirectory(folder);
	const written: Uri[] = [];
	for (const file of files) {
		if (!/^[a-z0-9._-]+\.(?:json|rego)$/i.test(file.name)) {
			continue;
		}
		const target = Uri.joinPath(folder, file.name);
		await workspace.fs.writeFile(target, Buffer.from(file.contents, 'utf8'));
		written.push(target);
	}
	return written;
}
