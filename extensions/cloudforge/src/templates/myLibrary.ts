/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// My Library: save the open architecture as a template, save a new version, edit a template's
// details, and export any template as a .cftemplate.zip. The files are prepared and sanitised
// here (authoring.ts) and shown for review; the Rust service builds the manifest, checks the
// package again and stores it. Nothing here runs Terraform or touches the architecture.

import { l10n, Uri, window, workspace, type QuickPickItem } from 'vscode';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { filterTemplateLayout, highestVersion, localTemplateId, nextVersion, normaliseTags, packageAddresses, prepareTemplateFiles, sliceTerraform, TEMPLATE_CATEGORIES, type Removal, type VersionBump } from './authoring';
import type { ArchitectureSourceRead } from './libraryPanel';
import type { TemplateClient, TemplateDifficulty, TemplateSummary } from './model';
import type { TemplateStore } from './store';

export interface MyLibraryHost {
	readonly client: TemplateClient;
	readonly store: TemplateStore;
	readActiveArchitecture(): Promise<ArchitectureSourceRead>;
	openDetails(templateId: string, version: string): void;
	/**
	 * The canvas layout (layout.json) of an architecture open on the canvas, of every resource or
	 * only the given addresses. Undefined when the canvas is not showing it.
	 */
	readCanvasLayout?(architectureId: string, addresses?: readonly string[]): Promise<Readonly<Record<string, unknown>> | undefined>;
}

/** How many addresses a selection review lists by name. */
const LISTED_ADDRESSES = 6;

function addressList(addresses: readonly string[]): string {
	return addresses.slice(0, LISTED_ADDRESSES).join(', ') + (addresses.length > LISTED_ADDRESSES ? l10n.t(', and {0} more', addresses.length - LISTED_ADDRESSES) : '');
}

interface Metadata {
	readonly name: string;
	readonly summary: string;
	readonly categories: readonly string[];
	readonly tags: readonly string[];
	readonly difficulty: TemplateDifficulty;
}

const DIFFICULTY: readonly { readonly value: TemplateDifficulty; readonly label: string; readonly detail: string }[] = [
	{ value: 'beginner', label: 'Basic', detail: 'One concept, a handful of resources.' },
	{ value: 'intermediate', label: 'Intermediate', detail: 'One workload with its network, identity and monitoring.' },
	{ value: 'advanced', label: 'Advanced', detail: 'A shared platform: several networks, governance and logging.' },
];

const PROVIDER_LABEL: Record<string, string> = { azure: 'Azure', aws: 'AWS', gcp: 'Google Cloud', kubernetes: 'Kubernetes' };

async function askMetadata(step: (n: number) => string, defaults: Partial<Metadata>): Promise<Metadata | undefined> {
	const name = await window.showInputBox({
		title: step(1),
		prompt: l10n.t('Template name, as it appears in the library'),
		value: defaults.name ?? '',
		ignoreFocusOut: true,
		validateInput: text => text.trim() && text.trim().length <= 120 ? undefined : l10n.t('Enter a name of up to 120 characters.'),
	});
	if (name === undefined) {
		return undefined;
	}
	const summary = await window.showInputBox({
		title: step(2),
		prompt: l10n.t('One sentence: what it builds and when to use it'),
		value: defaults.summary ?? '',
		ignoreFocusOut: true,
		validateInput: text => text.trim() && text.trim().length <= 400 ? undefined : l10n.t('Enter a summary of up to 400 characters.'),
	});
	if (summary === undefined) {
		return undefined;
	}
	const chosen = new Set(defaults.categories ?? []);
	const categoryItems: QuickPickItem[] = [...new Set([...TEMPLATE_CATEGORIES, ...chosen])].map(category => ({ label: category, picked: chosen.has(category) }));
	const categories = await window.showQuickPick(categoryItems, {
		title: step(3),
		placeHolder: l10n.t('Pick at least one category'),
		canPickMany: true,
		ignoreFocusOut: true,
	});
	if (!categories) {
		return undefined;
	}
	if (!categories.length) {
		void window.showWarningMessage(l10n.t('Pick at least one category so the template can be found.'));
		return undefined;
	}
	const tagText = await window.showInputBox({
		title: step(4),
		prompt: l10n.t('Tags, separated by commas (for example: lab, az-104, work). Optional.'),
		value: (defaults.tags ?? []).join(', '),
		ignoreFocusOut: true,
	});
	if (tagText === undefined) {
		return undefined;
	}
	const level = await window.showQuickPick(DIFFICULTY.map(item => ({ label: item.label, detail: item.detail, value: item.value, picked: item.value === (defaults.difficulty ?? 'intermediate') })), {
		title: step(5),
		placeHolder: l10n.t('Level'),
		ignoreFocusOut: true,
	});
	if (!level) {
		return undefined;
	}
	return { name: name.trim(), summary: summary.trim(), categories: categories.map(item => item.label), tags: normaliseTags(tagText), difficulty: level.value };
}

async function askVersion(current: string, title: string): Promise<{ version: string; changelog: string } | undefined> {
	const bumps: readonly { label: string; bump: VersionBump; detail: string }[] = [
		{ label: nextVersion(current, 'minor'), bump: 'minor', detail: l10n.t('Minor: new resources or options. Architectures made from {0} are not changed.', current) },
		{ label: nextVersion(current, 'patch'), bump: 'patch', detail: l10n.t('Patch: fixes and wording.') },
		{ label: nextVersion(current, 'major'), bump: 'major', detail: l10n.t('Major: a different design or renamed variables.') },
	];
	const picked = await window.showQuickPick(bumps, { title, placeHolder: l10n.t('New version (latest is {0})', current), ignoreFocusOut: true });
	if (!picked) {
		return undefined;
	}
	const changelog = await window.showInputBox({
		title,
		prompt: l10n.t('What changed in {0}? One line for the changelog.', picked.label),
		ignoreFocusOut: true,
		validateInput: text => text.trim() && text.trim().length <= 300 ? undefined : l10n.t('Describe the change in up to 300 characters.'),
	});
	return changelog === undefined ? undefined : { version: picked.label, changelog: changelog.trim() };
}

function removalLines(removals: readonly Removal[], skipped: readonly string[]): string {
	const lines = removals.slice(0, 12).map(item => `• ${item.file}:${item.line}  ${item.what}`);
	if (removals.length > 12) {
		lines.push(l10n.t('• …and {0} more', removals.length - 12));
	}
	if (skipped.length) {
		lines.push(l10n.t('• Not included: {0}', skipped.slice(0, 8).join(', ') + (skipped.length > 8 ? ', …' : '')));
	}
	return lines.join('\n');
}

function localVersions(store: TemplateStore, templateId: string): string[] {
	return (store.current?.templates ?? []).filter(t => t.id === templateId && t.source === 'local').map(t => t.version);
}

async function pickProviders(detected: readonly string[]): Promise<string[] | undefined> {
	if (detected.length) {
		return [...detected];
	}
	const picked = await window.showQuickPick(Object.entries(PROVIDER_LABEL).map(([value, label]) => ({ label, value })), {
		placeHolder: l10n.t('The Terraform does not name a cloud. Which cloud is this template for?'),
		canPickMany: true,
		ignoreFocusOut: true,
	});
	return picked && picked.length ? picked.map(item => item.value) : undefined;
}

async function store(host: MyLibraryHost, request: Parameters<TemplateClient['saveLocal']>[0]): Promise<void> {
	const result = await host.client.saveLocal(request);
	if (!result.ok) {
		void window.showErrorMessage(result.message);
		return;
	}
	const outcome = result.value;
	if (!outcome.saved) {
		const detail = outcome.reason === 'SECRET_IN_TERRAFORM'
			? l10n.t('A value that looks like a password, key or token is written in the Terraform ({0}). Make it a sensitive variable, save the architecture, and try again.', outcome.findings.filter(f => f.code === 'SENSITIVE_LITERAL').slice(0, 4).map(f => f.file + (f.line ? ':' + f.line : '')).join(', '))
			: outcome.reason === 'HIGH_RISK_CONTENT'
				? outcome.findings.filter(f => f.risk === 'high').slice(0, 6).map(f => `• ${f.file}${f.line ? ':' + f.line : ''}: ${f.message}`).join('\n')
				: outcome.problems.filter(p => p.severity === 'error').slice(0, 6).map(p => '• ' + p.message).join('\n');
		void window.showErrorMessage(l10n.t('{0} was not saved to My Library.', request.name), { modal: true, detail });
		return;
	}
	await host.store.load(true);
	const open = l10n.t('Open');
	const text = outcome.outcome === 'unchanged'
		? l10n.t('{0} {1} is already in My Library.', request.name, outcome.version)
		: l10n.t('Saved {0} {1} to My Library ({2} resources). Nothing was run.', request.name, outcome.version, outcome.resourceCount);
	if (await window.showInformationMessage(text, open) === open) {
		host.openDetails(outcome.templateId, outcome.version);
	}
}

/**
 * Save Architecture as Template, or (with `existing`) save the open architecture as the next
 * version of a My Library template.
 */
export function saveArchitectureAsTemplate(host: MyLibraryHost, existing?: TemplateSummary): Promise<void> {
	return saveTemplate(host, existing);
}

/**
 * Save Selection as Template: the selected resources (by Terraform address), with what they
 * reference, become a template of their own. The review lists what came along and why.
 */
export function saveSelectionAsTemplate(host: MyLibraryHost, addresses: readonly string[]): Promise<void> {
	return saveTemplate(host, undefined, addresses);
}

async function saveTemplate(host: MyLibraryHost, existing?: TemplateSummary, selection?: readonly string[]): Promise<void> {
	const architecture = await host.readActiveArchitecture();
	if (!architecture.ok) {
		void window.showWarningMessage(architecture.message);
		return;
	}
	const slice = selection ? sliceTerraform(architecture.files, selection) : undefined;
	if (slice && !slice.included.length) {
		void window.showWarningMessage(l10n.t('The selected resources are not in the Terraform of {0} yet. Save the architecture, then try again.', architecture.architectureName));
		return;
	}
	// The layout is read now, while the canvas still shows what the user saved.
	const canvasLayout = architecture.architectureId && host.readCanvasLayout ? await host.readCanvasLayout(architecture.architectureId, slice?.included) : undefined;
	if (existing && existing.source !== 'local') {
		void window.showInformationMessage(l10n.t('Only templates in My Library get new versions. Save the architecture as a new template instead.'));
		return;
	}
	const title = existing ? l10n.t('New Version of {0}', existing.name) : slice ? l10n.t('Save Selection as Template') : l10n.t('Save {0} as Template', architecture.architectureName);
	const meta = await askMetadata(n => `${title} (${n}/5)`, existing
		? { name: existing.name, summary: existing.summary, categories: existing.categories, tags: existing.tags, difficulty: existing.difficulty }
		: { name: slice ? l10n.t('{0} selection', architecture.architectureName) : architecture.architectureName, categories: [] });
	if (!meta) {
		return;
	}
	await host.store.load();
	let templateId = existing?.id ?? localTemplateId(meta.name);
	let version = '1.0.0';
	let changelog: string | undefined;
	const versions = localVersions(host.store, templateId);
	if (!existing && versions.length) {
		const asVersion = l10n.t('Save as New Version');
		const separate = l10n.t('Save as Separate Template');
		const choice = await window.showWarningMessage(l10n.t('{0} is already in My Library.', meta.name), { modal: true, detail: l10n.t('A new version keeps {0} and its history. A separate template gets its own name in the library.', highestVersion(versions) ?? '') }, asVersion, separate);
		if (!choice) {
			return;
		}
		if (choice === separate) {
			let n = 2;
			while (localVersions(host.store, `${templateId}-${n}`).length) {
				n++;
			}
			templateId = `${templateId}-${n}`;
		} else {
			const next = await askVersion(highestVersion(versions)!, title);
			if (!next) {
				return;
			}
			({ version, changelog } = next);
		}
	} else if (existing) {
		const next = await askVersion(highestVersion(localVersions(host.store, existing.id)) ?? existing.version, title);
		if (!next) {
			return;
		}
		({ version, changelog } = next);
	}
	const prepared = prepareTemplateFiles(slice?.files ?? architecture.files, {
		name: meta.name,
		summary: meta.summary,
		architectureName: architecture.architectureName,
		savedOn: new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }),
	});
	if (!prepared.resourceCount) {
		void window.showWarningMessage(l10n.t('{0} has no resources to save as a template.', architecture.architectureName));
		return;
	}
	const providers = await pickProviders(prepared.providers);
	if (!providers) {
		return;
	}
	const layout = filterTemplateLayout(canvasLayout, packageAddresses(prepared.files));
	const files = layout ? [...prepared.files, { path: 'layout.json', contents: JSON.stringify(layout, null, '\t') + '\n' }] : prepared.files;
	const save = l10n.t('Save to My Library');
	const selectionNotes = slice ? [
		...(slice.addedForReferences.length ? [l10n.t('Also included because the selection uses them: {0}.', addressList(slice.addedForReferences))] : []),
		...(slice.missing.length ? [l10n.t('Not in the Terraform yet, so left out: {0}.', addressList(slice.missing))] : []),
	].join('\n') : '';
	const detail = (selectionNotes ? selectionNotes + '\n\n' : '') + (prepared.removals.length || prepared.skippedFiles.length
		? l10n.t('These values belong to you or your accounts and are left out of the template:') + '\n' + removalLines(prepared.removals, prepared.skippedFiles) + '\n\n'
		: l10n.t('Nothing private was found to remove.') + '\n\n')
		+ l10n.t('{0} resources, {1} variables, {2} Terraform files. The architecture itself is not changed.', prepared.resourceCount, prepared.variables.length, prepared.files.filter(file => file.path.startsWith('terraform/')).length)
		+ (layout ? '\n' + l10n.t('The canvas layout is saved with it.') : '');
	const confirmed = await window.showInformationMessage(l10n.t('Save {0} {1} to My Library?', meta.name, version), { modal: true, detail }, save);
	if (confirmed !== save) {
		return;
	}
	await store(host, { templateId, version, ...meta, providers, ...(changelog ? { changelog } : {}), files });
}

/** Edit Details: the same Terraform under new metadata, saved as a new version. */
export async function editTemplateDetails(host: MyLibraryHost, template: TemplateSummary): Promise<void> {
	if (template.source !== 'local') {
		void window.showInformationMessage(l10n.t('Built-in templates cannot be edited. Create an architecture from it, then save that as your own template.'));
		return;
	}
	const view = await host.store.view(template.id, template.version);
	if (!view.ok) {
		void window.showErrorMessage(view.message);
		return;
	}
	const title = l10n.t('Edit {0}', template.name);
	const meta = await askMetadata(n => `${title} (${n}/5)`, { name: template.name, summary: template.summary, categories: template.categories, tags: template.tags, difficulty: template.difficulty });
	if (!meta) {
		return;
	}
	await host.store.load();
	const latest = highestVersion(localVersions(host.store, template.id)) ?? template.version;
	const changelog = await window.showInputBox({ title, prompt: l10n.t('What changed? One line for the changelog.'), value: l10n.t('Updated name, summary or tags.'), ignoreFocusOut: true });
	if (changelog === undefined) {
		return;
	}
	const { details } = view.value;
	const files = [
		...details.terraformFiles.map(file => ({ path: 'terraform/' + file.fileName, contents: file.contents })),
		...(details.parameters !== undefined ? [{ path: 'parameters.schema.json', contents: JSON.stringify(details.parameters, null, '\t') + '\n' }] : []),
		...(details.layout !== undefined ? [{ path: 'layout.json', contents: JSON.stringify(details.layout, null, '\t') + '\n' }] : []),
		...(details.readme ? [{ path: 'README.md', contents: details.readme }] : []),
	];
	await store(host, { templateId: template.id, version: nextVersion(latest, 'patch'), ...meta, providers: template.providers, templateType: template.templateType, changelog: changelog.trim() || l10n.t('Updated details.'), files });
}

/** The user's Downloads folder, when it can be resolved (easy to find for a separate download). */
function downloadsFolder(): Uri | undefined {
	try {
		return Uri.file(join(homedir(), 'Downloads'));
	} catch {
		return undefined;
	}
}

/** Export Package: writes the exact stored package where the user chooses. */
export async function exportTemplatePackage(host: MyLibraryHost, template: TemplateSummary, kind: 'export' | 'download' = 'export'): Promise<void> {
	const result = await host.client.exportPackage(template.id, template.version);
	if (!result.ok) {
		void window.showErrorMessage(result.message);
		return;
	}
	const folder = kind === 'download' ? downloadsFolder() : workspace.workspaceFolders?.[0]?.uri;
	const target = await window.showSaveDialog({
		...(folder ? { defaultUri: Uri.joinPath(folder, result.value.fileName) } : {}),
		filters: { [l10n.t('CloudForge template package')]: ['zip'] },
		saveLabel: kind === 'download' ? l10n.t('Download') : l10n.t('Export'),
		title: kind === 'download'
			? l10n.t('Download {0} {1}', template.name, template.version)
			: l10n.t('Export {0} {1}', template.name, template.version),
	});
	if (!target) {
		return;
	}
	const name = target.path.split('/').pop() ?? result.value.fileName;
	try {
		await workspace.fs.writeFile(target, result.value.bytes);
	} catch {
		void window.showErrorMessage(l10n.t('Could not write {0}.', name));
		return;
	}
	const done = kind === 'download'
		? l10n.t('Downloaded {0}. SHA-256 {1}. Import it with Import Template File on any CloudForge.', name, result.value.sha256.slice(0, 12) + '…')
		: l10n.t('Exported {0}. SHA-256 {1}. Import it with Import Template File on any CloudForge.', name, result.value.sha256.slice(0, 12) + '…');
	void window.showInformationMessage(done);
}

/** Download a single template package into the user's Downloads folder (separate from Export). */
export function downloadTemplatePackage(host: MyLibraryHost, template: TemplateSummary): Promise<void> {
	return exportTemplatePackage(host, template, 'download');
}
