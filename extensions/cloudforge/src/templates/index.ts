/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Template Library wiring: the shared store, the Templates view, the library page and commands.

import { commands, env, l10n, Uri, window, workspace, type Event, type ExtensionContext } from 'vscode';
import { loadIconCatalogue } from './iconCatalogue';
import { studioAssets } from './studioAssets';
import { TemplateLibraryPanel, type ArchitectureApplyResult, type ArchitectureSourceFile, type ArchitectureSourceRead, type LibraryProjectInfo, type TemplateLayoutSeed } from './libraryPanel';
import { createTemplateClient, isTemplateId, isTemplateVersion, type CatalogueAutoRefresh, type CatalogueRefreshReport, type ServiceCall, type TemplateClient, type TemplateFinding } from './model';
import type { CatalogueLookup } from './preview';
import { TemplateStore } from './store';
import type { DesignStory, ExplainedFile } from '../learning/plainWords/explainDesign.ts';
import type { TemplateGuide } from './templateGuide.ts';
import { TemplatesViewProvider, type TemplatesNode } from './templatesView';
import { downloadTemplatePackage, editTemplateDetails, exportTemplatePackage, saveArchitectureAsTemplate, saveSelectionAsTemplate, type MyLibraryHost } from './myLibrary';

export interface TemplatesHost {
	readonly callService: ServiceCall;
	project(): LibraryProjectInfo | undefined;
	readonly onDidChangeProject: Event<void>;
	createArchitecture(name: string, files: readonly { readonly fileName: string; readonly contents: string }[], layout?: TemplateLayoutSeed): Promise<boolean>;
	readActiveArchitecture(): Promise<ArchitectureSourceRead>;
	applyNewArchitectureFiles(sourceRevision: string, files: readonly ArchitectureSourceFile[]): Promise<ArchitectureApplyResult>;
	isValidArchitectureName(name: string): boolean;
	/** The canvas's layout.json of an open architecture, of every resource or only the given addresses. */
	readCanvasLayout?(architectureId: string, addresses?: readonly string[]): Promise<Readonly<Record<string, unknown>> | undefined>;
	/** Lays a template's layout over an architecture's canvas when its next graph arrives. */
	seedTemplateLayout?(architectureId: string, seed: TemplateLayoutSeed): void;
	/** Offers to lay out a just-imported file's resources on that architecture's canvas. */
	organiseImportedFile?(architectureId: string, fileName: string): void;
	/** The open local architecture's folder on disk, for an advisory Trivy scan after adding. */
	activeArchitectureFolder?(): string | undefined;
	/** Writes the page that explains a new architecture in plain words. */
	explainDesign?(architecture: string, files: readonly ExplainedFile[], summary: string, story?: DesignStory): Promise<void>;
	/** Keeps the deployment guide of a template with the project documents. */
	keepGuide?(guide: TemplateGuide): Promise<void>;
}

const MAX_SELECTION = 2000;
const ADDRESS = /^(?:data\.)?(?:module\.)?[A-Za-z_][A-Za-z0-9_-]*\.[A-Za-z_][A-Za-z0-9_-]*$/;

/** Terraform addresses from a command argument, or undefined when it is not a list of them. */
function selectionArgs(value: unknown): string[] | undefined {
	if (!Array.isArray(value) || !value.length || value.length > MAX_SELECTION || !value.every(item => typeof item === 'string' && item.length <= 300 && ADDRESS.test(item))) {
		return undefined;
	}
	return [...new Set(value as string[])];
}

/** id and version from a command argument: a Templates view node, or the two strings. */
function templateArgs(first: unknown, second: unknown): { templateId: string; version?: string } | undefined {
	if (typeof first === 'object' && first !== null && (first as TemplatesNode).kind === 'template') {
		const template = (first as Extract<TemplatesNode, { kind: 'template' }>).template;
		return { templateId: template.id, version: template.version };
	}
	if (typeof first === 'object' && first !== null && (first as TemplatesNode).kind === 'available') {
		const pack = (first as Extract<TemplatesNode, { kind: 'available' }>).pack;
		return { templateId: pack.templateId, version: pack.version };
	}
	if (isTemplateId(first)) {
		return { templateId: first, ...(isTemplateVersion(second) ? { version: second } : {}) };
	}
	return undefined;
}

function findingsText(findings: readonly TemplateFinding[]): string {
	return findings.filter(f => f.risk === 'high').slice(0, 8).map(f => `• ${f.file}${f.line ? ':' + f.line : ''}: ${f.message}`).join('\n');
}

async function importTemplate(client: TemplateClient, store: TemplateStore, panel: TemplateLibraryPanel, options: { replace?: boolean; acceptHighRisk?: boolean } = {}): Promise<void> {
	const result = await client.importFile(options);
	if (!result.ok) {
		if (result.code === 'CANCELLED') {
			return;
		}
		if (result.code === 'TEMPLATE_EXISTS' && !options.replace) {
			const replace = l10n.t('Choose File and Replace');
			const choice = await window.showWarningMessage(result.message, {
				modal: true,
				detail: l10n.t('A different package with the same id and version is already in My Library. Choose the file again to replace it. Architectures created from the old one are not changed.'),
			}, replace);
			if (choice === replace) {
				await importTemplate(client, store, panel, { ...options, replace: true });
			}
			return;
		}
		void window.showErrorMessage(result.message);
		return;
	}
	const outcome = result.value;
	if (!outcome.imported) {
		if (outcome.reason === 'HIGH_RISK_NOT_ACCEPTED') {
			const accept = l10n.t('Choose File and Accept');
			const choice = await window.showWarningMessage(l10n.t('{0} {1} has high-risk content.', outcome.templateId, outcome.version), {
				modal: true,
				detail: findingsText(outcome.findings) + '\n\n' + l10n.t('CloudForge never runs a template, but Terraform would run this content when you plan or apply. Choose the file again to import it labelled "High risk accepted".'),
			}, accept);
			if (choice === accept) {
				await importTemplate(client, store, panel, { ...options, acceptHighRisk: true });
			}
			return;
		}
		const problems = outcome.problems.filter(p => p.severity === 'error').slice(0, 6).map(p => '• ' + p.message).join('\n');
		void window.showErrorMessage(l10n.t('{0} {1} is not a valid template package.', outcome.templateId, outcome.version), { modal: true, detail: problems });
		return;
	}
	await store.load(true);
	const open = l10n.t('Open');
	const text = outcome.outcome === 'unchanged'
		? l10n.t('{0} {1} is already in My Library.', outcome.summary.name, outcome.version)
		: outcome.outcome === 'replaced'
			? l10n.t('Replaced {0} {1} in My Library.', outcome.summary.name, outcome.version)
			: l10n.t('Imported {0} {1} into My Library.', outcome.summary.name, outcome.version);
	const choice = await window.showInformationMessage(text, open);
	if (choice === open) {
		panel.show({ templateId: outcome.templateId, version: outcome.version, mode: 'details' });
	}
}

/** Tells the user what a Refresh they asked for did, when it did not simply work. */
export function refreshNotice(report: CatalogueRefreshReport | undefined, mode: CatalogueAutoRefresh): { kind: 'info' | 'warn'; text: string } | undefined {
	if (!report) {
		return mode === 'off' ? { kind: 'info', text: l10n.t('Downloading the online catalogue is turned off (Settings › CloudForge › Templates: Auto Refresh).') } : undefined;
	}
	if (report.state === 'failed') {
		return { kind: 'warn', text: report.message };
	}
	if (report.failed.length) {
		return { kind: 'warn', text: report.message };
	}
	return report.state === 'updated' ? { kind: 'info', text: report.message } : undefined;
}

function reportRefresh(report: CatalogueRefreshReport | undefined, mode: CatalogueAutoRefresh): void {
	const notice = refreshNotice(report, mode);
	if (notice) {
		void (notice.kind === 'warn' ? window.showWarningMessage(notice.text) : window.showInformationMessage(notice.text));
	}
}

export function activateTemplates(context: ExtensionContext, host: TemplatesHost): TemplateLibraryPanel {
	const client = createTemplateClient(host.callService);
	const assetsRoot = studioAssets(context.extensionUri);
	let catalogue: Promise<CatalogueLookup> | undefined;
	const autoRefresh = (): CatalogueAutoRefresh => {
		const value = workspace.getConfiguration('cloudforge').get<string>('templates.autoRefresh', 'daily');
		return value === 'manual' || value === 'off' ? value : 'daily';
	};
	const store = new TemplateStore(client, () => (catalogue ??= loadIconCatalogue(assetsRoot?.fsPath)), autoRefresh);
	const panel = new TemplateLibraryPanel(context, {
		client,
		store,
		project: () => host.project(),
		onDidChangeProject: host.onDidChangeProject,
		createArchitecture: (name, files, layout) => host.createArchitecture(name, files, layout),
		readActiveArchitecture: () => host.readActiveArchitecture(),
		applyNewArchitectureFiles: (sourceRevision, files) => host.applyNewArchitectureFiles(sourceRevision, files),
		isValidArchitectureName: name => host.isValidArchitectureName(name),
		...(host.seedTemplateLayout ? { seedTemplateLayout: host.seedTemplateLayout } : {}),
		...(host.organiseImportedFile ? { organiseImportedFile: host.organiseImportedFile } : {}),
		...(host.activeArchitectureFolder ? { activeArchitectureFolder: () => host.activeArchitectureFolder!() } : {}),
		...(host.keepGuide ? { keepGuide: host.keepGuide } : {}),
		...(host.explainDesign ? { explainDesign: host.explainDesign } : {}),
		assetsRoot,
	});
	const myLibrary: MyLibraryHost = {
		client,
		store,
		readActiveArchitecture: () => host.readActiveArchitecture(),
		openDetails: (templateId, version) => panel.show({ templateId, version, mode: 'details' }),
		...(host.readCanvasLayout ? { readCanvasLayout: host.readCanvasLayout } : {}),
	};
	const templateFor = (first: unknown, second: unknown) => {
		const args = templateArgs(first, second);
		return args && store.find(args.templateId, args.version);
	};
	const view = new TemplatesViewProvider(store);
	context.subscriptions.push(store, panel, window.createTreeView('cloudforge.templates', { treeDataProvider: view, dragAndDropController: view, showCollapseAll: true }));

	context.subscriptions.push(
		commands.registerCommand('cloudforge.openTemplateLibrary', (target?: unknown) => panel.show(undefined, target === 'architecture' ? 'architecture' : 'new')),
		commands.registerCommand('cloudforge.templates.openFolder', async () => {
			const result = await client.templateStorePath();
			if (!result.ok) {
				void window.showWarningMessage(l10n.t('CloudForge could not open the template store, so the local data folder was opened instead.'));
				await env.openExternal(context.globalStorageUri);
				return;
			}
			await env.openExternal(Uri.file(result.value.path));
		}),
		commands.registerCommand('cloudforge.templates.createDraft', (id: unknown, version: unknown) =>
			isTemplateId(id) && isTemplateVersion(version) ? panel.createDraft(id, version) : undefined),
		commands.registerCommand('cloudforge.templates.refresh', async () => {
			await store.load(true);
			reportRefresh(await store.refreshOnline(true), autoRefresh());
			await store.loadOnline(true);
		}),
		commands.registerCommand('cloudforge.templates.importFile', () => importTemplate(client, store, panel)),
		commands.registerCommand('cloudforge.templates.openTemplate', (first: unknown, second: unknown) => {
			const args = templateArgs(first, second);
			panel.show(args ? { ...args, mode: 'details' } : undefined);
		}),
		commands.registerCommand('cloudforge.templates.createArchitecture', (first: unknown, second: unknown) => {
			const args = templateArgs(first, second);
			panel.show(args ? { ...args, mode: 'create' } : undefined);
		}),
		commands.registerCommand('cloudforge.templates.saveArchitecture', () => saveArchitectureAsTemplate(myLibrary)),
		// From the canvas's selection menu only; not in the Command Palette.
		commands.registerCommand('cloudforge.templates.saveSelection', (addresses: unknown) => {
			const selection = selectionArgs(addresses);
			return selection ? saveSelectionAsTemplate(myLibrary, selection) : undefined;
		}),
		commands.registerCommand('cloudforge.templates.newVersion', async (first: unknown, second: unknown) => {
			await store.load();
			const template = templateFor(first, second);
			if (template) {
				await saveArchitectureAsTemplate(myLibrary, template);
			}
		}),
		commands.registerCommand('cloudforge.templates.editDetails', async (first: unknown, second: unknown) => {
			await store.load();
			const template = templateFor(first, second);
			if (template) {
				await editTemplateDetails(myLibrary, template);
			}
		}),
		commands.registerCommand('cloudforge.templates.exportPackage', async (first: unknown, second: unknown) => {
			await store.load();
			const template = templateFor(first, second);
			if (template) {
				await exportTemplatePackage(myLibrary, template);
			}
		}),
		commands.registerCommand('cloudforge.templates.download', async (first: unknown, second: unknown) => {
			await store.load();
			const template = templateFor(first, second);
			if (template) {
				await downloadTemplatePackage(myLibrary, template);
			}
		}),
		commands.registerCommand('cloudforge.templates.fetchOnline', async (first: unknown, second: unknown) => {
			const args = templateArgs(first, second);
			if (!args?.version) {
				return;
			}
			const result = await store.downloadOnline(args.templateId, args.version);
			if (!result.ok) {
				void window.showErrorMessage(result.message);
				return;
			}
			if (!result.value.downloaded) {
				void window.showWarningMessage(result.value.message);
				return;
			}
			const name = store.find(args.templateId, args.version)?.name ?? args.templateId;
			void window.showInformationMessage(l10n.t('Downloaded {0}. It is in Downloaded.', name));
		}),
		commands.registerCommand('cloudforge.templates.remove', async (first: unknown, second: unknown) => {
			const args = templateArgs(first, second);
			const template = args && store.find(args.templateId, args.version);
			if (!template) {
				return;
			}
			if (template.source === 'builtin') {
				void window.showInformationMessage(l10n.t('Built-in templates cannot be removed.'));
				return;
			}
			const downloaded = template.source === 'remote';
			const remove = l10n.t('Remove');
			const choice = await window.showWarningMessage(downloaded
				? l10n.t('Remove {0} {1} from Downloaded?', template.name, template.version)
				: l10n.t('Remove {0} {1} from My Library?', template.name, template.version), {
				modal: true,
				detail: downloaded
					? l10n.t('Only the downloaded copy on this PC is removed. You can download it again from the catalogue. Architectures created from it are not changed.')
					: l10n.t('Only the stored package is removed. Architectures created from it are not changed.'),
			}, remove);
			if (choice !== remove) {
				return;
			}
			const result = downloaded
				? await client.removeOnline(template.id, template.version)
				: await client.remove(template.id, template.version);
			if (!result.ok) {
				void window.showErrorMessage(result.message);
				return;
			}
			await store.load(true);
			if (downloaded) {
				await store.loadOnline(true);
			}
			void window.showInformationMessage(downloaded
				? l10n.t('Removed {0} {1} from Downloaded.', template.name, template.version)
				: l10n.t('Removed {0} {1} from My Library.', template.name, template.version));
		}),
	);
	return panel;
}

