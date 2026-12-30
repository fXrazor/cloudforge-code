/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
	commands,
	EventEmitter,
	FileType,
	l10n,
	QuickPickItemKind,
	RelativePattern,
	Uri,
	window,
	workspace,
	type Disposable,
	type Event,
	type ExtensionContext,
	type QuickPickItem,
	type WorkspaceFolder
} from 'vscode';
import { BundleReadError, bundleArchitectureName, readTerraformZipArchive, WORK_FILE, type ZipArchiveImportResult } from './projectBundle';
import { isValidArchitectureName, validateImportSelections, type ImportSelection, type ImportSelectionError } from '../importSelections';
import { findProjectRootTerraformFiles, findTerraformImportCandidates } from '../terraformDetection';
import { ensureGit, repositoryRemote } from './git';
import {
	buildArchitectureSwitchItems,
	cloneUrlPrefix,
	describeImportCopies,
	isPathComponent,
	parseImportCopies,
	parseCreatedProject,
	parseInspection,
	parseProjectResult,
	parseProjectWindowPreference,
	pickProjectWorkspaceEntry,
	resolveProjectWindowOpenAction,
	sanitizeRemoteUrl,
	carryArchitectureId,
	linkedArchitectureId,
	neededRepositories,
	selectDefaultArchitecture,
	suggestArchitectureName,
	validateCloneUrl,
	type ArchitectureDiagnosticCounts,
	type CloneProvider,
	type Finding,
	type FindingCode,
	type ProjectResult
} from './model';
import type { CanvasPictures } from './canvasPictures';
import { SecretFindings } from './secretFindings';
import { callProjectService, projectErrorMessage, showProjectError } from './service';
import type { TemplateLayoutSeed } from '../templates/libraryPanel';
import { pendingDraftMatches, type PendingCanvasDraft } from './pendingCanvasDraft';
import { isNextPlace, recentProjects, type NextPlace, type ProjectPlace } from './places';
import {
	architectureDeleteQuestion,
	discardQuestion,
	goneArchitectures,
	parseArchitectureDeletePreview,
	parseDeletedArchitectures,
	parseProjectDeletePreview,
	projectDeleteQuestion,
	restoredName,
	type ArchitectureDeletePreview,
	type DeletedArchitecture,
	type DeleteQuestion
} from './deletion';
import { describeLost, isPendingRecovery, lostProjectAt, parseLostProjects, recoverQuestion, type LostArchitecture, type LostProject, type PendingRecovery } from './recovery';
import { parseArchitectureSummaries, relativeTime, type ArchitectureSummary } from './gallery';

const PROJECT_MARKER = 'cloudforge.project.json';
const REPOSITORIES_FOLDER = 'repos';
const ARCHITECTURES_FOLDER = 'architectures';
const IGNORED_FOLDERS_KEY = 'cloudforge.ignoredImportFolders';
const IGNORED_ROOT_TERRAFORM_KEY = 'cloudforge.ignoredRootTerraform';
const LAST_ARCHITECTURE_NAME_KEY = 'cloudforge.lastArchitectureName';
const PENDING_CLONE_KEY = 'cloudforge.pendingClone';
const PENDING_CLONE_LIFETIME_MS = 15 * 60 * 1000;
/** Longer than the pause the desktop keeps between two starts of the service. */
const SERVICE_RETRY_MS = 2_500;
const NEXT_PLACE_KEY = 'cloudforge.nextPlace';
/** A project this window just created; the reopened window gives it a first blank architecture. */
const PENDING_NEW_PROJECT_KEY = 'cloudforge.pendingNewProject';
/** A canvas drawn before any project existed, carried across the window reload that opens one. */
const PENDING_CANVAS_DRAFT_KEY = 'cloudforge.pendingCanvasDraft';
/** A deleted project this window just recovered; the reopened window puts its canvas back. */
const PENDING_RECOVERY_KEY = 'cloudforge.pendingRecovery';
/** Drafts larger than this stay on the canvas; the user saves them into a project opened first. Room for the largest layout and files the canvas sends. */
const PENDING_CANVAS_DRAFT_MAX_CHARS = 8 * 1024 * 1024;
const WORKSPACE_FOLDER_ADD_TIMEOUT_MS = 5000;

interface ArchitectureScopeRef {
	readonly workspaceId: string;
	readonly architectureId: string;
}

/** Shows an architecture's graph in the Stage 1 graph view and Architecture Canvas. */
export interface GraphHost {
	show(workspaceId: string, architectureId: string, architectureName?: string, openTab?: boolean): Promise<boolean>;
	openCanvas?(focusMode?: boolean): Promise<void>;
	validateArchitecture?(): Promise<void>;
	planArchitecture?(): Promise<void>;
	openTemplates?(): void;
	/** Opens the one-page New project setup in Studio. */
	openProjectSetup?(): void;
	/** Opens a new quick sketch in Studio. */
	openNewSketch?(): void;
	/** Hands a project bundle's canvas model to the canvas for one architecture. */
	seedBundleLayout?(architectureId: string, architecture: unknown): void;
	/** Brings in the canvas layout a cloned repository keeps beside its Terraform, for an architecture copied from it. */
	bringInSharedLayout?(folder: Uri, workspaceId: string, architectureId: string, name: string): Promise<void>;
	/** Puts the canvas of the newest revision in place, for an architecture of a recovered project. */
	bringBackCanvas?(scope: ArchitectureScopeRef, name: string): Promise<void>;
	/** Hands a template's layout.json to the canvas for one architecture. */
	seedTemplateLayout?(architectureId: string, seed: TemplateLayoutSeed): void;
	/** An architecture's display name changed: update the canvas title, Studio and side panel. */
	architectureRenamed?(architectureId: string, name: string, previousName: string): void;
	/** The canvas pictures of this project's architectures. */
	readonly pictures?: CanvasPictures;
	/** The canvas tab of an architecture has edits that are not in its Terraform files. */
	hasUnsavedCanvas?(scope: ArchitectureScopeRef): boolean;
	/** Saves open text files and records the last steps. False when a file could not be saved. */
	beforeArchitectureDelete?(scope: ArchitectureScopeRef): Promise<boolean>;
	/** Closes every tab of an architecture that left the project, and sets its canvas aside under `deletedId`. */
	architectureDeleted?(scope: ArchitectureScopeRef, name: string, deletedId: string | undefined, /** Makes project pages of the notes on its canvas. */ keepNotes?: boolean): Promise<void>;
	/** How many notes are part of the canvas, and go when it goes. */
	canvasNotes?(architectureId: string, name: string): number;
	/** Gives a restored architecture its canvas back. */
	architectureRestored?(deletedId: string, name: string, before?: string): Promise<void>;
	/** Forgets what this window kept. `name` is set when no other architecture uses it. */
	architectureDiscarded?(deletedId: string, name: string | undefined): Promise<void>;
	/** Puts back the tabs and side bars the project was left with. True when that opened an architecture. */
	restoreProjectWindow?(project: ProjectResult): Promise<boolean>;
	/** The project is open and its window is ready: remember it from here on. */
	projectWindowReady?(): void;
	/** The project folder was deleted. Drop the deployment history this window kept for it. */
	projectDeleted?(): Promise<void>;
	/** The architecture the canvas is showing, when one is open. */
	currentArchitecture?(): { readonly workspaceId: string; readonly architectureId: string } | undefined;
	/** Last-read error/warning counts for a project architecture (graph + CLI validate). */
	getArchitectureDiagnostics?(workspaceId: string, architectureId: string): ArchitectureDiagnosticCounts | undefined;
	readonly onDidChangeDiagnostics?: Event<void>;
}

interface PendingClone {
	readonly provider: CloneProvider;
	readonly createdAt: number;
}

interface PendingNewProject {
	readonly workspaceFile: string;
	readonly createdAt: number;
	/** Set by the setup page: open the Template Library or the existing-Terraform choices instead of a blank architecture. */
	readonly then?: 'template' | 'existing';
	/** Starter files from the setup page (versions.tf, providers.tf, variables.tf for the chosen cloud). */
	readonly starterFiles?: readonly { readonly fileName: string; readonly contents: string }[];
}

/** What the New project setup page sends: never a path, only where (Documents\CloudForge or a picker). */
export interface ProjectSetup {
	readonly name: string;
	readonly location: 'documents' | 'choose';
	readonly startFrom: 'blank' | 'template' | 'sketch' | 'existing';
	readonly files?: readonly { readonly fileName: string; readonly contents: string }[];
	readonly layout?: TemplateLayoutSeed;
}

export type ProjectSetupResult =
	| { readonly ok: true; readonly projectName: string }
	| { readonly ok: false; readonly cancelled: boolean; readonly message: string };

interface CanvasDraft {
	readonly files: readonly { readonly fileName: string; readonly contents: string }[];
	readonly layout: TemplateLayoutSeed;
}

/**
 * The window's CloudForge project (D2), plus the import (D4), clone (D5), and create flows. One
 * instance per window; the service holds the actual grant and the bridge tracks its IDs.
 */
export class ProjectController implements Disposable {
	private project: ProjectResult | undefined;
	private activeArchitectureIdValue: string | undefined;
	private connecting: Promise<void> | undefined;
	private architectureOpening: Promise<unknown> = Promise.resolve();
	/** Set when the user declined consent; cleared only by an explicit refresh. */
	private consentDeclined = false;
	/** Tracks whether this window already auto-opened an architecture on connect. */
	private hasAutoOpenedArchitecture = false;
	private readonly offered = new Set<string>();
	private readonly changeEmitter = new EventEmitter<void>();
	readonly onDidChange: Event<void> = this.changeEmitter.event;
	private readonly diagnosticsSubscription: Disposable | undefined;
	private readonly focusSubscription: Disposable;
	private others: readonly ProjectPlace[] = [];
	private summaries: Map<string, ArchitectureSummary> | undefined;
	private summaryWorkspaceId: string | undefined;
	private summaryTicket = 0;
	private deleted: readonly DeletedArchitecture[] = [];
	/** Architectures this window deleted itself, so their disappearance needs no second message. */
	private readonly handled = new Set<string>();
	private deletingProject = false;
	readonly secrets: SecretFindings;

	constructor(private readonly context: ExtensionContext, private readonly graph: GraphHost) {
		this.secrets = new SecretFindings(context.workspaceState);
		this.diagnosticsSubscription = graph.onDidChangeDiagnostics?.(() => this.changeEmitter.fire());
		// A project that was open already only comes to the front, without a reload.
		this.focusSubscription = window.onDidChangeWindowState(state => { if (state.focused && this.project && !this.connecting) { void this.takeNextPlace().then(next => next && this.arrive(next)); } });
	}

	architectureDiagnostics(architectureId: string): ArchitectureDiagnosticCounts | undefined {
		const workspaceId = this.project?.workspaceId;
		return workspaceId ? this.graph.getArchitectureDiagnostics?.(workspaceId, architectureId) : undefined;
	}

	/** Read-only `summarizeArchitectures` rows for the open project, once that call has settled. */
	architectureSummaries(): ReadonlyMap<string, ArchitectureSummary> | undefined {
		if (!this.project || this.summaryWorkspaceId !== this.project.workspaceId) {
			return undefined;
		}
		return this.summaries;
	}

	architectureSummary(architectureId: string): ArchitectureSummary | undefined {
		return this.architectureSummaries()?.get(architectureId);
	}

	get current(): ProjectResult | undefined {
		return this.project;
	}

	get activeArchitectureId(): string | undefined {
		return this.activeArchitectureIdValue;
	}

	/**
	 * The canvas is already showing this project architecture. Remember it without loading the graph
	 * again, so Template Library can add into the architecture the user opened the library from.
	 */
	rememberOpenArchitecture(architectureId: string): void {
		const architecture = this.project?.architectures.find(item => item.architectureId === architectureId);
		if (!architecture || this.activeArchitectureIdValue === architecture.architectureId) {
			return;
		}
		this.hasAutoOpenedArchitecture = true;
		this.activeArchitectureIdValue = architecture.architectureId;
		void this.context.workspaceState.update(LAST_ARCHITECTURE_NAME_KEY, architecture.displayName);
		this.changeEmitter.fire();
	}

	/** The folder that holds the project marker: the workspace file's folder, or the single folder. */
	projectFolder(): Uri | undefined {
		const file = workspace.workspaceFile;
		if (file?.scheme === 'file') {
			return Uri.joinPath(file, '..');
		}
		const folders = workspace.workspaceFolders ?? [];
		return folders.length === 1 && folders[0].uri.scheme === 'file' ? folders[0].uri : undefined;
	}

	/** Connects to the window's project, asking for consent once when needed. */
	connect(explicit = false): Promise<void> {
		if (explicit) {
			this.consentDeclined = false;
		}
		void this.findOtherProjects();
		return this.connecting ??= this.doConnect().finally(() => { this.connecting = undefined; });
	}

	/** Projects opened before, to choose from beside the open one. */
	get otherProjects(): readonly ProjectPlace[] {
		return this.others;
	}

	private async findOtherProjects(): Promise<void> {
		const recent = await commands.executeCommand<{ readonly workspaces?: readonly { readonly folderUri?: Uri; readonly workspace?: { readonly configPath: Uri } }[] }>('_workbench.getRecentlyOpened').then(value => value, () => undefined);
		const paths = (recent?.workspaces ?? []).map(entry => entry.folderUri ?? entry.workspace?.configPath).flatMap(uri => uri?.scheme === 'file' ? [Uri.from(uri).fsPath] : []);
		this.others = await recentProjects(paths, this.projectFolder()?.fsPath);
		this.changeEmitter.fire();
	}

	/** Opens another project, and there the architecture and the place the person came from. Without a target it asks for one. */
	async openPlace(from: NextPlace['from'], target?: string, architecture?: string): Promise<void> {
		const uri = target ? Uri.file(target) : await this.pickProjectToOpen(l10n.t('Open CloudForge Project'), l10n.t('Open'));
		if (!uri) {
			return;
		}
		const next: NextPlace = { target: uri.fsPath, ...(architecture ? { architecture } : {}), from, at: Date.now() };
		await this.context.globalState.update(NEXT_PLACE_KEY, next);
		// Not asked each time: in a window of its own, the agents in this one keep working. A project that is open already only comes to the front.
		await commands.executeCommand('vscode.openFolder', uri, { forceNewWindow: this.projectWindowAction() !== 'currentWindow' });
	}

	private async takeNextPlace(): Promise<NextPlace | undefined> {
		const next = this.context.globalState.get<unknown>(NEXT_PLACE_KEY);
		const folder = this.projectFolder();
		if (!folder || !isNextPlace(next, folder.fsPath, Date.now())) {
			return undefined;
		}
		await this.context.globalState.update(NEXT_PLACE_KEY, undefined);
		return next;
	}

	private async arrive(next: NextPlace): Promise<void> {
		const architecture = next.architecture && this.project?.architectures.find(item => item.displayName.toLowerCase() === next.architecture?.toLowerCase());
		if (architecture && architecture.architectureId !== this.graph.currentArchitecture?.()?.architectureId) {
			await this.openArchitecture(architecture.architectureId);
		}
		await commands.executeCommand(next.from === 'agents' ? 'cloudforge.aiStudio.agents' : 'cloudforge.aiStudio.open');
	}

	/** Why the last connect found no project, when that was a failure and not a window without a project. */
	private connectProblem: string | undefined;

	get problem(): string | undefined {
		return this.connectProblem;
	}

	private async doConnect(): Promise<void> {
		this.connectProblem = undefined;
		if (this.deletingProject) {
			return;
		}
		const folder = this.projectFolder();
		if (!folder || !(await exists(Uri.joinPath(folder, PROJECT_MARKER)))) {
			this.setProject(undefined);
			if (folder) {
				void this.offerAdoptPlainFolder(folder);
			}
			return;
		}
		if (!workspace.workspaceFile && await this.offerOpenAsProject(folder)) {
			return;
		}
		let result = await callProjectService('openProject', {});
		if (!result.ok && result.code === 'SERVICE_UNAVAILABLE') {
			// The desktop starts a service that ended again, but not at once. One more try covers a slow start of the computer.
			await new Promise(resolve => setTimeout(resolve, SERVICE_RETRY_MS));
			result = await callProjectService('openProject', {});
		}
		if (!result.ok && result.code === 'CONSENT_REQUIRED') {
			if (this.consentDeclined) {
				this.setProject(undefined);
				return;
			}
			const allow = l10n.t('Allow');
			const choice = await window.showInformationMessage(
				l10n.t('Allow CloudForge to read this project and its imported repos?'),
				{ modal: true, detail: l10n.t('CloudForge reads project files and Terraform to show your architectures. It never changes files inside your repositories. You can withdraw access with CloudForge: Forget Project Access.') },
				allow
			);
			if (choice !== allow) {
				this.consentDeclined = true;
				this.setProject(undefined);
				return;
			}
			result = await callProjectService('grantProject', {});
		}
		if (!result.ok) {
			this.setProject(undefined);
			// Stay quiet when the window is not a project, or when the broker does not offer the
			// Stage 2 methods yet (it answers INVALID_PARAMS for methods it does not know).
			if (result.code !== 'UNSUPPORTED_FORMAT' && result.code !== 'INVALID_STATE' && result.code !== 'INVALID_PARAMS') {
				this.connectProblem = projectErrorMessage(result.code);
				if (result.code === 'SERVICE_UNAVAILABLE') {
					void this.offerToConnectAgain();
				} else {
					showProjectError(result.code);
				}
			}
			return;
		}
		let project = this.accept(result.value);
		if (!project) {
			return;
		}
		await this.finishRecovery(project);
		if (await this.startNewProject(project)) {
			project = this.project ?? project;
		} else if (await this.savePendingCanvasDraft(project)) {
			project = this.project ?? project;
		}
		const next = await this.takeNextPlace();
		if (!this.hasAutoOpenedArchitecture && !await this.graph.restoreProjectWindow?.(project)) {
			const lastName = next?.architecture ?? this.context.workspaceState.get<string>(LAST_ARCHITECTURE_NAME_KEY);
			const initial = selectDefaultArchitecture(project, lastName);
			if (initial) {
				this.hasAutoOpenedArchitecture = true;
				await this.openArchitecture(initial.architectureId);
			}
		}
		this.graph.projectWindowReady?.();
		if (next) {
			await this.arrive(next);
		}
		void this.offerMissingRepositories(project);
		if (!project.hasWorkspaceFile) {
			void this.offerWorkspaceFile(project, folder);
		}
		await this.resumePendingClone();
		await this.offerImports();
		if (project.architectures.length === 0) {
			await this.offerAdoptRootTerraform(folder, project);
		}
	}

	private async offerToConnectAgain(): Promise<void> {
		const again = l10n.t('Try Again');
		if (await window.showErrorMessage(l10n.t('The CloudForge service did not start, so this project could not be opened.'), again) === again) {
			await this.connect();
		}
	}

	/** Reloads the project without prompting (after a change on disk or in the window). */
	async refresh(): Promise<void> {
		if (this.connecting) {
			await this.connecting;
			return;
		}
		const result = await callProjectService('openProject', {});
		if (result.ok) {
			this.accept(result.value);
		} else {
			this.setProject(undefined);
		}
	}

	async forgetAccess(): Promise<void> {
		const result = await callProjectService('forgetProjectAccess', {});
		if (!result.ok) {
			showProjectError(result.code);
			return;
		}
		this.setProject(undefined);
		void window.showInformationMessage(l10n.t('CloudForge will ask again before reading this project.'));
	}

	/** What Terraform state lists as deployed for one architecture, or undefined when it cannot be read. */
	async deploymentsOf(architectureId: string): Promise<Pick<ArchitectureDeletePreview, 'deployments' | 'remoteState'> | undefined> {
		const workspaceId = this.project?.workspaceId;
		const result = workspaceId ? await callProjectService('previewArchitectureDelete', { workspaceId, architectureId }) : undefined;
		return result?.ok ? parseArchitectureDeletePreview(result.value, architectureId) : undefined;
	}

	/** Architectures kept after a deletion, newest first. */
	get deletedArchitectures(): readonly DeletedArchitecture[] {
		return this.deleted;
	}

	private async refreshDeleted(): Promise<void> {
		const workspaceId = this.project?.workspaceId;
		const result = workspaceId ? await callProjectService('listDeletedArchitectures', { workspaceId }) : undefined;
		if (workspaceId !== this.project?.workspaceId) {
			return;
		}
		// Old service or an unreadable folder: show none rather than an error on every refresh.
		const next = workspaceId && result?.ok ? parseDeletedArchitectures(result.value, workspaceId) ?? [] : [];
		if (JSON.stringify(next) !== JSON.stringify(this.deleted)) {
			this.deleted = next;
			this.changeEmitter.fire();
		}
	}

	/** True when a click is enough, or when the person typed the name of something still deployed. */
	private async confirmDelete(question: DeleteQuestion, name: string, actions: readonly string[], typeNameFor: (action: string) => boolean = () => question.typeName): Promise<string | undefined> {
		const choice = await window.showWarningMessage(question.message, { modal: true, detail: question.detail }, ...actions);
		if (!choice || !typeNameFor(choice)) {
			return choice;
		}
		const typed = await window.showInputBox({
			title: question.message,
			prompt: l10n.t('Type {0} to confirm.', name),
			placeHolder: name,
			ignoreFocusOut: true,
			validateInput: value => value.trim() === name ? undefined : l10n.t('Type the name exactly: {0}', name),
		});
		return typed?.trim() === name ? choice : undefined;
	}

	/**
	 * Deletes one architecture after a question that says what goes and what stays deployed. Its folder
	 * moves to the project's deleted architectures; a linked one only leaves the project.
	 */
	async deleteArchitecture(architectureId: string): Promise<void> {
		const project = this.project;
		const architecture = project?.architectures.find(item => item.architectureId === architectureId);
		if (!project || !architecture) {
			return;
		}
		const name = architecture.displayName;
		const scope = { workspaceId: project.workspaceId, architectureId };
		const checked = await callProjectService('previewArchitectureDelete', scope);
		const preview = checked.ok ? parseArchitectureDeletePreview(checked.value, architectureId) : undefined;
		if (!preview) {
			await this.refresh();
			showProjectError(checked.ok ? 'SERVICE_ERROR' : checked.code);
			return;
		}
		const notes = preview.removes === 'files' ? this.graph.canvasNotes?.(architectureId, name) ?? 0 : 0;
		const question = architectureDeleteQuestion(preview, this.graph.hasUnsavedCanvas?.(scope) ?? false, notes);
		const keep = l10n.t('Keep Notes and Delete');
		const remove = preview.removes === 'link' ? l10n.t('Remove from Project') : l10n.t('Delete');
		const choice = await this.confirmDelete(question, name, notes ? [keep, remove] : [remove]);
		if (choice !== remove && choice !== keep) {
			return;
		}
		// Unsaved text goes with the files, and the last steps go into the history that comes back.
		if (preview.removes === 'files' && !await this.graph.beforeArchitectureDelete?.(scope)) {
			void window.showErrorMessage(l10n.t('{0} was not deleted, because its unsaved files could not be saved.', name));
			return;
		}
		this.handled.add(architectureId);
		const result = await callProjectService('deleteArchitecture', scope);
		if (!result.ok) {
			this.handled.delete(architectureId);
			if (result.code === 'WORKSPACE_UNAVAILABLE') {
				void window.showErrorMessage(l10n.t('{0} was not deleted, because something is using its folder. Close terminals and programs that have it open, wait for a running deployment, and try again.', name));
			} else {
				showProjectError(result.code);
			}
			await this.refresh();
			return;
		}
		const deletedId = (result.value as { deletedId?: unknown } | undefined)?.deletedId;
		await this.graph.architectureDeleted?.(scope, name, typeof deletedId === 'string' ? deletedId : undefined, choice === keep);
		this.accept(result.value);
		this.handled.delete(architectureId);
		if (typeof deletedId !== 'string') {
			void window.showInformationMessage(l10n.t('Removed {0} from this project.', name));
			return;
		}
		const restore = l10n.t('Restore');
		void window.showInformationMessage(l10n.t('Deleted {0}. It is kept under Deleted architectures.', name), restore).then(choice => {
			if (choice === restore) {
				void this.restoreDeletedArchitecture(deletedId);
			}
		});
	}

	/**
	 * The Explorer is about to delete a folder. For an architecture of this project, CloudForge asks and
	 * deletes it instead. Returns false when the folder is not one, so the Explorer goes on by itself.
	 */
	async deleteArchitectureFolder(uri: Uri): Promise<boolean> {
		const id = this.architectureAt(uri);
		if (!id) {
			return false;
		}
		await this.deleteArchitecture(id);
		return true;
	}

	private architectureAt(uri: Uri): string | undefined {
		const folder = this.projectFolder();
		return folder && this.project?.architectures.find(item => item.source === 'local' && isPathComponent(item.displayName)
			&& Uri.joinPath(folder, ARCHITECTURES_FOLDER, item.displayName).fsPath.toLowerCase() === uri.fsPath.toLowerCase())?.architectureId;
	}

	/** Restores a deleted architecture, or lets the person pick one. */
	async restoreDeletedArchitecture(deletedId?: string): Promise<void> {
		const project = this.project;
		if (!project) {
			void window.showInformationMessage(l10n.t('Open a CloudForge project to see its deleted architectures.'));
			return;
		}
		await this.refreshDeleted();
		const item = await this.pickDeleted(deletedId, l10n.t('Restore a Deleted Architecture'));
		if (!item) {
			return;
		}
		const taken = project.architectures.map(architecture => architecture.displayName);
		let name = item.displayName;
		if (restoredName(name, taken) !== name) {
			const picked = await window.showInputBox({
				title: l10n.t('Restore {0}', item.displayName),
				prompt: l10n.t('Another architecture now has this name. Choose a name for the restored one.'),
				value: restoredName(name, taken),
				validateInput: value => !isValidArchitectureName(value.trim())
					? l10n.t('Use a valid Windows folder name.')
					: taken.some(other => other.toLowerCase() === value.trim().toLowerCase()) ? l10n.t('Another architecture in this project already uses that name.') : undefined,
			});
			if (picked === undefined) {
				return;
			}
			name = picked.trim();
		}
		const result = await callProjectService('restoreDeletedArchitecture', { workspaceId: project.workspaceId, deletedId: item.deletedId, ...(name === item.displayName ? {} : { name }) });
		if (!result.ok) {
			showProjectError(result.code);
			await this.refresh();
			return;
		}
		await this.graph.architectureRestored?.(item.deletedId, name, item.displayName);
		const restoredId = (result.value as { restoredArchitectureId?: unknown } | undefined)?.restoredArchitectureId;
		if (this.accept(result.value) && typeof restoredId === 'string') {
			await this.openArchitectureCanvas(restoredId);
			void window.showInformationMessage(l10n.t('Restored {0}.', name));
		}
	}

	/** Removes a deleted architecture, and everything CloudForge kept about it, for good. */
	async discardDeletedArchitecture(deletedId?: string): Promise<void> {
		const project = this.project;
		if (!project) {
			return;
		}
		await this.refreshDeleted();
		const item = await this.pickDeleted(deletedId, l10n.t('Delete an Architecture Permanently'));
		if (!item) {
			return;
		}
		const remove = l10n.t('Delete Permanently');
		if (await this.confirmDelete(discardQuestion(item), item.displayName, [remove]) !== remove) {
			return;
		}
		const result = await callProjectService('discardDeletedArchitecture', { workspaceId: project.workspaceId, deletedId: item.deletedId, force: item.deployedResources > 0 });
		if (!result.ok) {
			showProjectError(result.code);
		} else {
			await this.graph.architectureDiscarded?.(item.deletedId, project.architectures.some(other => other.displayName.toLowerCase() === item.displayName.toLowerCase()) ? undefined : item.displayName);
			void window.showInformationMessage(l10n.t('Deleted {0} permanently.', item.displayName));
		}
		await this.refreshDeleted();
	}

	private async pickDeleted(deletedId: string | undefined, title: string): Promise<DeletedArchitecture | undefined> {
		if (deletedId) {
			const known = this.deleted.find(item => item.deletedId === deletedId);
			if (!known) {
				void window.showInformationMessage(l10n.t('That deleted architecture is no longer kept.'));
			}
			return known;
		}
		if (!this.deleted.length) {
			void window.showInformationMessage(l10n.t('This project has no deleted architectures. One deleted outside CloudForge may be in the Windows Recycle Bin.'));
			return undefined;
		}
		const picked = await window.showQuickPick(this.deleted.map(item => ({
			label: item.displayName,
			description: l10n.t('deleted {0}', relativeTime(new Date(item.deletedMs).toISOString(), Date.now()) ?? ''),
			detail: item.deployedResources ? l10n.t('Still deployed: {0}', item.deployedResources) : undefined,
			item,
		})), { title });
		return picked?.item;
	}

	/**
	 * Brings back a project whose folder is gone, from the history CloudForge kept outside it, as a new
	 * project. `path` is the folder or workspace file it had, when the person came from a recent entry.
	 */
	async recoverProject(path?: string): Promise<void> {
		const listed = await callProjectService('listLostProjects', {});
		const projects = listed.ok ? parseLostProjects(listed.value) : undefined;
		if (!projects) {
			showProjectError(listed.ok ? 'SERVICE_ERROR' : listed.code);
			return;
		}
		const nothing = l10n.t('Look in the Windows Recycle Bin, or in the backup or version history of your cloud drive.');
		if (!projects.length) {
			void window.showInformationMessage(l10n.t('CloudForge kept no history of a deleted project. {0}', nothing));
			return;
		}
		let project = path ? lostProjectAt(projects, path) : undefined;
		if (path && !project) {
			const others = l10n.t('Show What Can Be Recovered');
			if (await window.showInformationMessage(l10n.t('CloudForge found no history that belongs to {0}. {1}', path, nothing), others) !== others) {
				return;
			}
		}
		project ??= await this.pickLostProject(projects);
		const chosen = project && await this.pickLostArchitectures(project);
		if (!project || !chosen?.length) {
			return;
		}
		const typed = await window.showInputBox({
			title: l10n.t('Recover a Deleted Project'),
			prompt: l10n.t('Name of the recovered project. It gets a folder of its own.'),
			value: project.displayName ?? chosen[0].displayName ?? l10n.t('Recovered project'),
			validateInput: value => isValidArchitectureName(value.trim()) ? undefined : l10n.t('Use a valid Windows folder name.'),
			ignoreFocusOut: true,
		});
		const name = typed?.trim();
		if (!name) {
			return;
		}
		const documents = l10n.t('Recover in Documents\\CloudForge');
		const choose = l10n.t('Choose Folder...');
		const question = recoverQuestion(name, chosen.length, project.driveMissing);
		const where = await window.showInformationMessage(question.message, { modal: true, detail: question.detail }, documents, choose);
		if (!where) {
			return;
		}
		const result = await callProjectService('recoverLostProject', { name, historyIds: chosen.map(item => item.historyId), location: where === documents ? 'documents' : 'choose' });
		const created = result.ok ? parseCreatedProject(result.value) : undefined;
		if (!created) {
			showProjectError(result.ok ? 'SERVICE_ERROR' : result.code);
			return;
		}
		if (path) {
			await commands.executeCommand('vscode.removeFromRecentlyOpened', Uri.file(path)).then(undefined, () => undefined);
		}
		const pending: PendingRecovery = { workspaceFile: created.workspaceFile, createdAt: Date.now() };
		await this.context.globalState.update(PENDING_RECOVERY_KEY, pending);
		const forceNewWindow = await this.chooseForceNewWindow(l10n.t('Open {0}', created.folderName));
		if (forceNewWindow === undefined) {
			void window.showInformationMessage(l10n.t('{0} is recovered. Open it when you like.', created.folderName));
			return;
		}
		await commands.executeCommand('vscode.openFolder', Uri.parse(created.workspaceFile), { forceNewWindow });
	}

	private async pickLostProject(projects: readonly LostProject[]): Promise<LostProject | undefined> {
		const picked = await window.showQuickPick(projects.map(project => {
			const count = project.architectures.length;
			const when = l10n.t('last changed {0}', relativeTime(new Date(Math.max(...project.architectures.map(item => item.lastChangedMs))).toISOString(), Date.now()) ?? '');
			const where = project.path && project.driveMissing ? l10n.t('{0} (this drive is not connected)', project.path) : project.path;
			return {
				label: project.displayName ?? l10n.t('Architectures of an unknown project'),
				description: count === 1 ? l10n.t('1 architecture, {0}', when) : l10n.t('{0} architectures, {1}', count, when),
				detail: where ?? project.architectures.slice(0, 5).map(item => item.displayName ?? l10n.t('no name kept')).join(', '),
				project,
			};
		}), { title: l10n.t('Recover a Deleted Project'), placeHolder: l10n.t('Projects that are no longer on this computer, but still in the history of CloudForge'), matchOnDetail: true, ignoreFocusOut: true });
		return picked?.project;
	}

	private async pickLostArchitectures(project: LostProject): Promise<readonly LostArchitecture[] | undefined> {
		if (project.architectures.length === 1) {
			return project.architectures;
		}
		const picked = await window.showQuickPick(project.architectures.map(architecture => ({
			label: architecture.displayName ?? l10n.t('Architecture without a name'),
			description: l10n.t('last changed {0}', relativeTime(new Date(architecture.lastChangedMs).toISOString(), Date.now()) ?? ''),
			detail: describeLost(architecture),
			// Those of an unknown project need not belong together.
			picked: project.path !== undefined,
			architecture,
		})), { title: project.displayName ?? l10n.t('Recover a Deleted Project'), placeHolder: l10n.t('Choose the architectures to recover'), canPickMany: true, matchOnDetail: true, ignoreFocusOut: true });
		return picked?.map(item => item.architecture);
	}

	private async finishRecovery(project: ProjectResult): Promise<void> {
		if (!isPendingRecovery(this.context.globalState.get<unknown>(PENDING_RECOVERY_KEY), workspace.workspaceFile?.toString(), Date.now(), PENDING_CLONE_LIFETIME_MS)) {
			return;
		}
		await this.context.globalState.update(PENDING_RECOVERY_KEY, undefined);
		for (const architecture of project.architectures) {
			await this.graph.bringBackCanvas?.({ workspaceId: project.workspaceId, architectureId: architecture.architectureId }, architecture.displayName);
		}
	}

	/** Deletes the open project's folder: to the Recycle Bin, or for good with what CloudForge kept about it. */
	async deleteProject(): Promise<void> {
		const project = this.project;
		const folder = this.projectFolder();
		if (!project || !folder) {
			void window.showInformationMessage(l10n.t('Open the CloudForge project you want to delete first.'));
			return;
		}
		const checked = await callProjectService('previewProjectDelete', { workspaceId: project.workspaceId });
		const preview = checked.ok ? parseProjectDeletePreview(checked.value, project.workspaceId) : undefined;
		if (!preview) {
			showProjectError(checked.ok ? 'SERVICE_ERROR' : checked.code);
			return;
		}
		const recycle = l10n.t('Move to Recycle Bin');
		const permanent = l10n.t('Delete Permanently');
		const question = projectDeleteQuestion(preview);
		const choice = await this.confirmDelete(question, preview.displayName, [recycle, permanent], action => question.typeName || action === permanent);
		if (!choice) {
			return;
		}
		if (!await workspace.saveAll(false)) {
			void window.showErrorMessage(l10n.t('The project was not deleted, because some files could not be saved.'));
			return;
		}
		// The folder disappears under this window: no reconnect, and no offer to adopt what is left.
		this.deletingProject = true;
		try {
			if (choice === permanent) {
				const purged = await callProjectService('purgeProjectData', { workspaceId: project.workspaceId, force: preview.deployed.length > 0 });
				if (!purged.ok) {
					showProjectError(purged.code);
					return;
				}
				await this.graph.pictures?.clear();
			}
			await workspace.fs.delete(folder, { recursive: true, useTrash: choice === recycle });
		} catch {
			void window.showErrorMessage(l10n.t('Windows could not delete the whole project folder, because something is using it. Close terminals and programs that have it open, then delete what is left in File Explorer: {0}', folder.fsPath));
			return;
		} finally {
			this.deletingProject = false;
		}
		await this.graph.projectDeleted?.();
		for (const path of [workspace.workspaceFile, folder]) {
			if (path) {
				await commands.executeCommand('vscode.removeFromRecentlyOpened', path).then(undefined, () => undefined);
			}
		}
		await commands.executeCommand('workbench.action.closeFolder');
	}

	openArchitecture(architectureId: string, openTab = true): Promise<boolean> {
		const workspaceId = this.project?.workspaceId;
		const show = this.architectureOpening.then(async () => {
			const architecture = this.project?.architectures.find(item => item.architectureId === architectureId);
			if (!workspaceId || workspaceId !== this.project?.workspaceId || !architecture) {
				return false;
			}
			this.hasAutoOpenedArchitecture = true;
			this.activeArchitectureIdValue = architecture.architectureId;
			try {
				if (!await this.graph.show(workspaceId, architecture.architectureId, architecture.displayName, openTab)) {
					this.activeArchitectureIdValue = undefined;
					return false;
				}
				void this.context.workspaceState.update(LAST_ARCHITECTURE_NAME_KEY, architecture.displayName);
				return true;
			} finally {
				this.changeEmitter.fire();
			}
		});
		this.architectureOpening = show.catch(() => undefined);
		return show;
	}

	/**
	 * Renames an architecture in the project (Rust `renameArchitecture`). A local architecture's
	 * folder under `architectures/` moves with the name, so the Explorer matches CloudForge.
	 * Files inside the folder stay put. A linked repository folder is not moved.
	 * Without `name` it asks with an input box. Without `architectureId` it renames the active one.
	 */
	async renameArchitecture(architectureId?: string, name?: string): Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }> {
		const project = this.project;
		const id = architectureId ?? this.activeArchitectureIdValue;
		const architecture = project?.architectures.find(item => item.architectureId === id);
		if (!project || !architecture) {
			const message = l10n.t('Open a CloudForge project architecture before renaming it.');
			if (name === undefined) {
				void window.showInformationMessage(message);
			}
			return { ok: false, message };
		}
		const taken = new Set(project.architectures.filter(item => item.architectureId !== architecture.architectureId).map(item => item.displayName.toLowerCase()));
		const validate = (value: string) => {
			const trimmed = value.trim();
			if (!isValidArchitectureName(trimmed)) {
				return l10n.t('Use a valid Windows folder name.');
			}
			return taken.has(trimmed.toLowerCase()) ? l10n.t('Another architecture in this project already uses that name.') : undefined;
		};
		let next = name;
		if (next === undefined) {
			next = await window.showInputBox({
				title: l10n.t('Rename Architecture'),
				prompt: l10n.t('The new name shows everywhere in this project, including its folder in the Explorer. Files inside the folder stay where they are.'),
				value: architecture.displayName,
				valueSelection: [0, architecture.displayName.length],
				validateInput: validate,
			});
			if (next === undefined) {
				return { ok: false, message: l10n.t('Rename cancelled.') };
			}
		}
		next = next.trim();
		if (next === architecture.displayName) {
			return { ok: true };
		}
		const invalid = validate(next);
		if (invalid) {
			if (name === undefined) {
				void window.showErrorMessage(invalid);
			}
			return { ok: false, message: invalid };
		}
		const result = await callProjectService('renameArchitecture', { workspaceId: project.workspaceId, architectureId: architecture.architectureId, name: next });
		if (!result.ok) {
			if (result.code === 'STALE_SOURCE') {
				void this.refresh();
			}
			const message = projectErrorMessage(result.code);
			if (name === undefined) {
				void window.showErrorMessage(message);
			}
			return { ok: false, message };
		}
		if (!this.accept(result.value)) {
			return { ok: false, message: l10n.t('The CloudForge service returned an invalid project.') };
		}
		if (architecture.architectureId === this.activeArchitectureIdValue) {
			void this.context.workspaceState.update(LAST_ARCHITECTURE_NAME_KEY, next);
		}
		this.graph.architectureRenamed?.(architecture.architectureId, next, architecture.displayName);
		return { ok: true };
	}

	/** Opens an architecture and immediately reveals (or focuses full-screen) its Studio Canvas. */
	async openArchitectureCanvas(architectureId: string, focusMode = false): Promise<void> {
		const opened = await this.openArchitecture(architectureId);
		if (opened && this.activeArchitectureIdValue === architectureId) {
			await this.graph.openCanvas?.(focusMode);
		}
	}

	/** Opens an architecture and immediately starts validation. */
	async validateProjectArchitecture(architectureId: string): Promise<void> {
		const opened = await this.openArchitecture(architectureId);
		if (opened) {
			await this.graph.validateArchitecture?.();
		}
	}

	/** Opens an architecture and previews a local credential-free OpenTofu/Terraform plan. */
	async planProjectArchitecture(architectureId: string): Promise<void> {
		const opened = await this.openArchitecture(architectureId);
		if (opened) {
			await this.graph.planArchitecture?.();
		}
	}

	/** Opens a quick switcher across every architecture in the current project. */
	async switchArchitecture(): Promise<void> {
		const project = this.project;
		if (!project) {
			void window.showInformationMessage(l10n.t('Open a CloudForge project before switching architectures.'));
			return;
		}
		const items = buildArchitectureSwitchItems(project, this.activeArchitectureIdValue);
		type SwitchPick =
			| { readonly label: string; readonly description?: string; readonly detail?: string; readonly pickType: 'arch'; readonly architectureId: string; readonly available: boolean }
			| { readonly label: string; readonly description?: string; readonly pickType: 'action'; readonly action: 'create' | 'template' | 'clone' };
		const picks: SwitchPick[] = items.map(item => ({
			label: `${item.active ? '$(check) ' : '$(type-hierarchy) '}${item.displayName}`,
			description: item.active
				? l10n.t('{0} · active', item.sourceLabel)
				: item.available
					? item.sourceLabel
					: l10n.t('{0} · unavailable', item.sourceLabel),
			detail: !item.available && item.statusReason ? repositoryStatusDetail(item.statusReason) : undefined,
			pickType: 'arch',
			architectureId: item.architectureId,
			available: item.available,
		}));
		picks.push(
			{ label: `$(add) ${l10n.t('Add Architecture…')}`, description: l10n.t('Blank, template, folder or repo, clone, or project bundle'), pickType: 'action', action: 'create' },
		);
		const picked = await window.showQuickPick(picks, {
			title: l10n.t('Switch CloudForge Architecture ({0})', project.displayName),
			placeHolder: l10n.t('Choose an architecture to open in the Canvas'),
			matchOnDescription: true,
		});
		if (!picked) {
			return;
		}
		if (picked.pickType === 'action') {
			await this.addArchitecture();
			return;
		}
		if (!picked.available) {
			void window.showWarningMessage(l10n.t('That architecture is unavailable because its repository is not active in this window.'));
			return;
		}
		await this.openArchitectureCanvas(picked.architectureId, false);
	}

	/** Reveals a local architecture folder (`architectures/<name>/`) in the VS Code Explorer. */
	async revealArchitectureFolder(architectureId: string): Promise<void> {
		const folder = this.projectFolder();
		const architecture = this.project?.architectures.find(item => item.architectureId === architectureId);
		if (!folder || !architecture || architecture.source !== 'local' || !isPathComponent(architecture.displayName)) {
			return;
		}
		const target = Uri.joinPath(folder, ARCHITECTURES_FOLDER, architecture.displayName);
		if (await exists(target)) {
			await commands.executeCommand('revealInExplorer', target);
		}
	}

	/** Reveals an available repository folder in the VS Code Explorer. */
	async revealRepositoryFolder(repositoryId: string): Promise<void> {
		const repository = this.project?.repositories.find(item => item.repositoryId === repositoryId);
		const folder = repository?.workspaceFolderIndex === undefined ? undefined : workspace.workspaceFolders?.[repository.workspaceFolderIndex];
		if (folder) {
			await commands.executeCommand('revealInExplorer', folder.uri);
		}
	}

	/** Re-attaches a `notInWorkspace` repository folder back into the active window. */
	async reattachRepository(repositoryId: string): Promise<void> {
		const project = this.project;
		const repository = project?.repositories.find(item => item.repositoryId === repositoryId);
		if (!project || !repository || repository.status !== 'notInWorkspace') {
			return;
		}
		const folder = this.projectFolder();
		if (folder && repository.location === 'project' && isPathComponent(repository.displayName)) {
			const candidate = Uri.joinPath(folder, REPOSITORIES_FOLDER, repository.displayName);
			if (await exists(candidate)) {
				const added = await this.addFolderToWorkspace(candidate);
				if (added) {
					await this.connect();
					return;
				}
			}
		}
		await commands.executeCommand('workbench.action.addRootFolder');
	}

	/**
	 * A project opened on another computer, or moved: its architectures come from repositories that are not
	 * here. Says which ones once, and gets them in one step.
	 */
	private async offerMissingRepositories(project: ProjectResult): Promise<void> {
		const repositories = neededRepositories(project);
		if (!repositories.length || this.offered.has('repositories')) {
			return;
		}
		this.offered.add('repositories');
		const get = l10n.t('Get Them');
		const choice = await window.showInformationMessage(
			l10n.t('{0} also needs {1}. Open or download them?', project.displayName, repositories.map(item => item.status === 'missing' ? `${item.displayName} (${item.remote})` : item.displayName).join(', ')),
			get,
			l10n.t('Not Now'),
		);
		if (choice !== get) {
			return;
		}
		for (const wanted of repositories) {
			// Each one reloads the project, which gives everything new ids and can bring back the next one.
			const now = this.project && neededRepositories(this.project).find(item => item.displayName === wanted.displayName && item.remote === wanted.remote);
			if (now?.status === 'notInWorkspace') {
				await this.reattachRepository(now.repositoryId);
			} else if (now?.remote) {
				await this.cloneRepository('url', now.remote);
			}
		}
	}

	/** Resets dismissed import prompts (`Don't Ask for This Repo` / root `.tf` adoption) and re-scans. */
	async resetIgnoredImports(): Promise<void> {
		this.offered.clear();
		await this.context.workspaceState.update(IGNORED_FOLDERS_KEY, undefined);
		await this.context.workspaceState.update(IGNORED_ROOT_TERRAFORM_KEY, undefined);
		void window.showInformationMessage(l10n.t('Reset dismissed CloudForge import prompts for this window.'));
		await this.connect(true);
	}

	async removeRepository(repositoryId: string): Promise<void> {
		const project = this.project;
		const repository = project?.repositories.find(item => item.repositoryId === repositoryId);
		if (!project || !repository) {
			return;
		}
		const remove = l10n.t('Remove from Project');
		const choice = await window.showWarningMessage(
			l10n.t('Remove {0} and its architectures from this project?', repository.displayName),
			{ modal: true, detail: l10n.t('The repository folder and its files stay on disk.') },
			remove
		);
		if (choice !== remove) {
			return;
		}
		const folder = repository.workspaceFolderIndex === undefined ? undefined : workspace.workspaceFolders?.[repository.workspaceFolderIndex];
		const result = await callProjectService('removeRepository', { workspaceId: project.workspaceId, repositoryId });
		if (folder) {
			this.offered.delete(folder.uri.toString());
		}
		this.handleProjectChange(result);
	}

	/** D4: inspect a window folder, choose roots and names, and import them. */
	async importFolder(workspaceFolderIndex: number): Promise<void> {
		const project = this.project;
		const folder = workspace.workspaceFolders?.[workspaceFolderIndex];
		if (!project || !folder) {
			void window.showInformationMessage(l10n.t('Open a CloudForge project in this window before importing.'));
			return;
		}
		const inspected = await callProjectService('inspectRepository', { workspaceId: project.workspaceId, workspaceFolderIndex });
		if (!inspected.ok) {
			showProjectError(inspected.code);
			return;
		}
		const inspection = parseInspection(inspected.value);
		if (!inspection) {
			showProjectError('SERVICE_ERROR');
			return;
		}
		this.secrets.show(folder.uri, inspection.findings);
		if (inspection.findings.length > 0) {
			const proceed = l10n.t('Continue');
			const choice = await window.showWarningMessage(
				l10n.t('{0} may contain secrets in {1} place(s). See Problems for the files.', inspection.displayName, inspection.findings.length),
				{ modal: true, detail: l10n.t('CloudForge never shows the values and keeps these files out of its own AI features. Other agents in this window can still read workspace files, so remove secrets from the repository or add these files to .gitignore.') },
				proceed
			);
			if (choice !== proceed) {
				return;
			}
		}
		if (inspection.truncated) {
			void window.showWarningMessage(
				l10n.t('{0} reached the CloudForge inspection limit, so only the first {1} Terraform root(s) are shown.', inspection.displayName, inspection.terraformRoots.length)
			);
		}
		// Copy is the default (Dale's choice, 2026-11-25): the project owns the files, like a
		// Brainboard import. Link keeps the files in the repository and saves write there.
		const copyItem = {
			label: l10n.t('$(files) Copy into project'),
			description: l10n.t('Recommended'),
			detail: l10n.t('Copies the .tf files, notes, lock file and local modules into this project. Canvas saves change the copy, not the repository. State files are never copied.'),
			mode: 'copy' as const,
		};
		const linkItem = {
			label: l10n.t('$(link) Link in place'),
			detail: l10n.t('Reads the files where they are. Canvas saves write into the repository\'s .tf files after a preview, and you commit the changes.'),
			mode: 'link' as const,
		};
		const how = await window.showQuickPick([copyItem, linkItem], {
			title: l10n.t('Import Terraform from {0}', inspection.displayName),
			placeHolder: l10n.t('How should CloudForge bring this Terraform in?'),
		});
		if (!how) {
			return;
		}
		const mode = how.mode;
		const choices = mode === 'copy' ? inspection.terraformRoots : inspection.terraformRoots.filter(root => !root.imported);
		if (choices.length === 0) {
			void window.showInformationMessage(l10n.t('Every Terraform root in {0} is already linked. Choose Copy into project to make an editable copy.', inspection.displayName));
			return;
		}
		let includeTfvars = false;
		if (mode === 'copy' && inspection.findings.some(finding => finding.code === 'TFVARS_FILE')) {
			const leaveOut = { label: l10n.t('Leave .tfvars files out'), description: l10n.t('Recommended'), include: false };
			const include = { label: l10n.t('Copy .tfvars files too'), detail: l10n.t('They often hold secrets. Copy them only if they hold none.'), include: true };
			const vars = await window.showQuickPick([leaveOut, include], { title: l10n.t('Variable files'), placeHolder: l10n.t('{0} has .tfvars files', inspection.displayName) });
			if (!vars) {
				return;
			}
			includeTfvars = vars.include;
		}
		const picked = await window.showQuickPick(
			choices.map(root => ({ label: root.rootPath.length ? root.rootPath.join('/') : inspection.displayName, description: root.displayName, picked: choices.length === 1, root })),
			{
				canPickMany: true,
				title: l10n.t('Import Terraform from {0}', inspection.displayName),
				placeHolder: inspection.truncated
					? l10n.t('Choose Terraform roots to import (scan was truncated at service limits)')
					: l10n.t('Choose the Terraform roots to show as architectures')
			}
		);
		if (!picked || picked.length === 0) {
			return;
		}
		const existingNames = project.architectures.map(architecture => architecture.displayName);
		const taken = new Set(existingNames.map(name => name.toLowerCase()));
		const selections: ImportSelection[] = [];
		for (const item of picked) {
			const name = await window.showInputBox({
				title: l10n.t('Architecture name'),
				prompt: l10n.t('Name the architecture for {0}', item.label),
				value: suggestArchitectureName(item.root, inspection.displayName, taken),
				// The same rules the service applies to linked architecture names.
				validateInput: value => selectionMessage(validateImportSelections(
					choices,
					[...selections, { candidateId: item.root.candidateId, displayName: value.trim() }],
					existingNames
				))
			});
			if (name === undefined) {
				return;
			}
			taken.add(name.trim().toLowerCase());
			selections.push({ candidateId: item.root.candidateId, displayName: name.trim() });
		}
		const invalid = selectionMessage(validateImportSelections(inspection.terraformRoots, selections, existingNames));
		if (invalid) {
			void window.showErrorMessage(invalid);
			return;
		}
		const rawRemote = mode === 'link' ? await repositoryRemote(folder.uri) : undefined;
		const remote = rawRemote ? sanitizeRemoteUrl(rawRemote) : undefined;
		const imported = await callProjectService('importRepository', {
			workspaceId: project.workspaceId,
			inspectionId: inspection.inspectionId,
			selections,
			mode,
			...(includeTfvars ? { includeTfvars } : {}),
			...(remote ? { remote } : {})
		});
		const updated = this.handleProjectChange(imported);
		if (updated && imported.ok && mode === 'copy') {
			const outcome = describeImportCopies(parseImportCopies(imported.value));
			void window.showInformationMessage(outcome.info);
			if (outcome.warning) {
				void window.showWarningMessage(outcome.warning);
			}
		}
		if (updated && mode === 'copy') {
			for (const selection of selections) {
				const root = choices.find(item => item.candidateId === selection.candidateId);
				const copied = updated.architectures.find(item => updated.importedArchitectureIds.includes(item.architectureId) && item.displayName === selection.displayName);
				if (root && copied) {
					await this.graph.bringInSharedLayout?.(Uri.joinPath(folder.uri, ...root.rootPath), updated.workspaceId, copied.architectureId, copied.displayName);
				}
			}
		}
		const first = updated?.importedArchitectureIds[0];
		if (updated && first) {
			const architecture = updated.architectures.find(item => item.architectureId === first);
			this.hasAutoOpenedArchitecture = true;
			this.activeArchitectureIdValue = first;
			if (architecture) {
				void this.context.workspaceState.update(LAST_ARCHITECTURE_NAME_KEY, architecture.displayName);
			}
			try {
				await this.graph.show(updated.workspaceId, first, architecture?.displayName);
			} finally {
				this.changeEmitter.fire();
			}
		}
	}

	/** D5: clone a repository into this project's `repos` folder, then offer to import it. */
	async cloneRepository(provider?: CloneProvider, knownUrl?: string): Promise<void> {
		const chosen = knownUrl ? 'url' : provider ?? await pickProvider();
		if (!chosen || !(await ensureGit())) {
			return;
		}
		const folder = this.project ? this.projectFolder() : undefined;
		if (!folder) {
			await this.cloneWithoutProject(chosen);
			return;
		}
		let url = knownUrl && validateCloneUrl(knownUrl) === undefined ? knownUrl : undefined;
		if (!url && chosen !== 'github') {
			url = await window.showInputBox({
				title: l10n.t('Clone a repository'),
				prompt: l10n.t('Repository URL'),
				value: cloneUrlPrefix(chosen),
				valueSelection: [cloneUrlPrefix(chosen).length, cloneUrlPrefix(chosen).length],
				validateInput: value => validateCloneUrl(value) === undefined ? undefined : l10n.t('Enter an https://, ssh://, or user@host:path repository URL.')
			});
			if (url === undefined) {
				return;
			}
			url = url.trim();
		}
		const parent = Uri.joinPath(folder, REPOSITORIES_FOLDER);
		await workspace.fs.createDirectory(parent);
		// With no URL, git.clone shows its own picker, including GitHub repositories.
		const clonedPath = await commands.executeCommand<string | undefined>('git.clone', url, parent.fsPath, { postCloneAction: 'none', returnRepositoryPath: true });
		if (!clonedPath) {
			return;
		}
		const cloned = Uri.file(clonedPath);
		const folders = workspace.workspaceFolders ?? [];
		let index = folders.findIndex(item => item.uri.toString() === cloned.toString());
		if (index < 0) {
			index = folders.length;
			const added = await this.addFolderToWorkspace(cloned);
			if (!added) {
				void window.showErrorMessage(l10n.t('The repository was cloned but could not be added to this window.'));
				return;
			}
			const updatedFolders = workspace.workspaceFolders ?? [];
			const resolvedIndex = updatedFolders.findIndex(item => item.uri.toString() === cloned.toString());
			if (resolvedIndex >= 0) {
				index = resolvedIndex;
			}
		}
		await this.refresh();
		if (this.project?.repositories.some(item => item.status === 'available' && item.workspaceFolderIndex === index)) {
			return; // it was already part of the project, and is back
		}
		await this.offerImport(index, true);
	}

	/** Adds a folder to the current multi-root workspace and waits safely with disposal & timeout. */
	private async addFolderToWorkspace(uri: Uri): Promise<boolean> {
		const folders = workspace.workspaceFolders ?? [];
		if (folders.some(item => item.uri.toString() === uri.toString())) {
			return true;
		}
		let listener: Disposable | undefined;
		let timeout: ReturnType<typeof setTimeout> | undefined;
		const waitForChange = new Promise<void>(resolve => {
			listener = workspace.onDidChangeWorkspaceFolders(() => resolve());
			timeout = setTimeout(resolve, WORKSPACE_FOLDER_ADD_TIMEOUT_MS);
		});
		try {
			if (!workspace.updateWorkspaceFolders(folders.length, 0, { uri })) {
				return false;
			}
			await waitForChange;
			return true;
		} finally {
			listener?.dispose();
			if (timeout !== undefined) {
				clearTimeout(timeout);
			}
		}
	}

	private projectWindowAction(): ReturnType<typeof resolveProjectWindowOpenAction> {
		const hasOpenWorkspace = Boolean(workspace.workspaceFile) || (workspace.workspaceFolders?.length ?? 0) > 0;
		const configured = parseProjectWindowPreference(workspace.getConfiguration('cloudforge').get<string>('projects.openInNewWindow', 'ask'));
		return resolveProjectWindowOpenAction(configured, hasOpenWorkspace);
	}

	private async chooseForceNewWindow(actionTitle: string, explicitNewWindow?: boolean): Promise<boolean | undefined> {
		if (explicitNewWindow !== undefined) {
			return explicitNewWindow;
		}
		const action = this.projectWindowAction();
		if (action === 'newWindow') {
			return true;
		}
		if (action === 'currentWindow') {
			return false;
		}
		const picked = await window.showQuickPick(
			[
				{ label: `$(window) ${l10n.t('Open in New Window')}`, description: l10n.t('Keep the current project open in this window'), forceNewWindow: true },
				{ label: `$(folder-opened) ${l10n.t('Open in Current Window')}`, description: l10n.t('Replace the current window with the new project'), forceNewWindow: false },
			],
			{
				title: actionTitle,
				placeHolder: l10n.t('Choose where to open the CloudForge project'),
			}
		);
		return picked?.forceNewWindow;
	}

	/** Opens a project folder or `.code-workspace` file, in this window or a new one as the person prefers. */
	async openTarget(target: Uri, title: string): Promise<boolean> {
		const forceNewWindow = await this.chooseForceNewWindow(title);
		if (forceNewWindow === undefined) {
			return false;
		}
		await commands.executeCommand('vscode.openFolder', target, { forceNewWindow });
		return true;
	}

	/** Opens an existing CloudForge project folder or `.code-workspace` file in a new independent window. */
	async openProjectInNewWindow(): Promise<boolean> {
		const target = await this.pickProjectToOpen(l10n.t('Open CloudForge Project in New Window'), l10n.t('Open in New Window'));
		if (!target) {
			return false;
		}
		await commands.executeCommand('vscode.openFolder', target, { forceNewWindow: true });
		return true;
	}

	/**
	 * Save on a canvas drawn with no project open: one step that creates or opens the project in
	 * this window and saves the drawing into it as its first (or a new) architecture.
	 */
	private async saveCanvasIntoProject(files: readonly { readonly fileName: string; readonly contents: string }[], layout: TemplateLayoutSeed): Promise<boolean> {
		type Choice = 'create' | 'open';
		const picked = await window.showQuickPick<QuickPickItem & { readonly choice: Choice }>([
			{ label: `$(new-folder) ${l10n.t('Save in a new project')}`, description: l10n.t('Pick a name and folder; your drawing becomes its first architecture'), choice: 'create' },
			{ label: `$(folder-opened) ${l10n.t('Save in an existing project')}`, description: l10n.t('Add your drawing to a project as a new architecture'), choice: 'open' },
		], { title: l10n.t('Save your architecture'), placeHolder: l10n.t('Where should CloudForge save this drawing?') });
		if (!picked) {
			return false;
		}
		if (picked.choice === 'create') {
			return this.createProject(false, { files, layout });
		}
		const target = await this.pickProjectToOpen(l10n.t('Save in an existing CloudForge project'), l10n.t('Save Here'));
		if (!target) {
			return false;
		}
		if (!await this.storePendingCanvasDraft(files, layout)) {
			void window.showWarningMessage(l10n.t('This drawing is too large to carry into another project. Open the project first, then draw or paste it there.'));
			return false;
		}
		await commands.executeCommand('vscode.openFolder', target, { forceNewWindow: false });
		return true;
	}

	/** Asks for a project folder or `.code-workspace` file; returns the workspace file when the folder has one. */
	private async pickProjectToOpen(title: string, openLabel: string): Promise<Uri | undefined> {
		const picked = await window.showOpenDialog({
			title,
			openLabel,
			canSelectFiles: true,
			canSelectFolders: true,
			canSelectMany: false,
			filters: { [l10n.t('CloudForge Workspaces')]: ['code-workspace'] },
		});
		const target = picked?.[0];
		if (!target || target.scheme !== 'file') {
			return undefined;
		}
		try {
			const stat = await workspace.fs.stat(target);
			if (stat.type === FileType.Directory) {
				const workspaceFile = pickProjectWorkspaceEntry(await workspace.fs.readDirectory(target), FileType.File);
				if (workspaceFile) {
					return Uri.joinPath(target, workspaceFile);
				}
			}
		} catch {
			// Fall back to opening the picked URI directly.
		}
		return target;
	}

	/** Creates a project in a folder the user picks (the broker opens the picker) and opens it. */
	async createProject(explicitNewWindow?: boolean, draft?: CanvasDraft): Promise<boolean> {
		const name = await window.showInputBox({
			title: draft ? l10n.t('Save Your Drawing in a New CloudForge Project') : l10n.t('Create a CloudForge project'),
			prompt: l10n.t('Project name. You will choose the folder to create it in next.'),
			validateInput: value => isValidArchitectureName(value.trim()) ? undefined : l10n.t('Use a valid Windows folder name.')
		});
		if (name === undefined) {
			return false;
		}
		const result = await callProjectService('createProject', { name: name.trim() });
		if (!result.ok) {
			if (result.code === 'ALREADY_EXISTS') {
				const adoptLabel = l10n.t('Set up CloudForge Project in existing folder');
				const choice = await window.showWarningMessage(
					l10n.t('A folder named "{0}" already exists there. Set up a CloudForge Project in that existing folder instead?', name.trim()),
					adoptLabel,
					l10n.t('Cancel')
				);
				if (choice === adoptLabel) {
					return this.adoptProject({ pickFolder: true, openCanvas: true });
				}
				return false;
			}
			showProjectError(result.code);
			return false;
		}
		const created = parseCreatedProject(result.value);
		if (!created) {
			showProjectError('SERVICE_ERROR');
			return false;
		}
		const forceNewWindow = await this.chooseForceNewWindow(l10n.t('Open {0}', created.folderName), explicitNewWindow);
		if (forceNewWindow === undefined) {
			return false;
		}
		if (draft && !await this.storePendingCanvasDraft(draft.files, draft.layout, created.workspaceFile)) {
			void window.showWarningMessage(l10n.t('This drawing is too large to carry into the new project. The project opens empty; draw or paste it there.'));
		}
		const pending: PendingNewProject = { workspaceFile: created.workspaceFile, createdAt: Date.now() };
		await this.context.globalState.update(PENDING_NEW_PROJECT_KEY, pending);
		await commands.executeCommand('vscode.openFolder', Uri.parse(created.workspaceFile), { forceNewWindow });
		return true;
	}

	/**
	 * The New project setup page: creates the project in Documents\CloudForge (or a folder the person
	 * picks), then opens it. What it starts from is carried across the window reload and applied by
	 * `startNewProject`. The window choice is asked first, so nothing is created when it is cancelled.
	 */
	async createProjectFromSetup(setup: ProjectSetup): Promise<ProjectSetupResult> {
		const name = setup.name.trim();
		if (!isValidArchitectureName(name)) {
			return { ok: false, cancelled: false, message: l10n.t('Use a valid Windows folder name.') };
		}
		const forceNewWindow = await this.chooseForceNewWindow(l10n.t('Open {0}', name));
		if (forceNewWindow === undefined) {
			return { ok: false, cancelled: true, message: '' };
		}
		const result = await callProjectService('createProject', setup.location === 'documents' ? { name, location: 'documents' } : { name });
		if (!result.ok) {
			return { ok: false, cancelled: result.code === 'CANCELLED', message: result.code === 'CANCELLED' ? '' : projectErrorMessage(result.code) };
		}
		const created = parseCreatedProject(result.value);
		if (!created) {
			return { ok: false, cancelled: false, message: projectErrorMessage('SERVICE_ERROR') };
		}
		const files = setup.files?.length ? setup.files : undefined;
		let starterFiles: PendingNewProject['starterFiles'];
		if (setup.startFrom === 'sketch' && setup.layout) {
			// A sketch of drawings only has no Terraform yet: its layout still carries the boxes and notes.
			if (!await this.storePendingCanvasDraft(files ?? [], setup.layout, created.workspaceFile)) {
				void window.showWarningMessage(l10n.t('This sketch is too large to carry into the new project. The project opens empty; your sketch is still in Recent sketches.'));
			}
		} else if (setup.startFrom === 'blank' && files) {
			starterFiles = files;
		}
		const then = setup.startFrom === 'template' || setup.startFrom === 'existing' ? setup.startFrom : undefined;
		const pending: PendingNewProject = { workspaceFile: created.workspaceFile, createdAt: Date.now(), ...(then ? { then } : {}), ...(starterFiles ? { starterFiles } : {}) };
		await this.context.globalState.update(PENDING_NEW_PROJECT_KEY, pending);
		await commands.executeCommand('vscode.openFolder', Uri.parse(created.workspaceFile), { forceNewWindow });
		return { ok: true, projectName: created.folderName };
	}

	/** After the setup page: Terraform that already exists, without the Blank and Template choices. */
	private async addExistingTerraform(): Promise<void> {
		type Choice = 'folder' | 'clone' | 'bundle';
		const picked = await window.showQuickPick<QuickPickItem & { readonly choice: Choice }>([
			{ label: `$(folder-opened) ${l10n.t('From a folder on this computer')}`, description: l10n.t('Read in place; CloudForge does not change its files'), choice: 'folder' },
			{ label: `$(repo-clone) ${l10n.t('Clone a repository')}`, description: l10n.t('GitHub, GitLab, Bitbucket or a URL'), choice: 'clone' },
			{ label: `$(package) ${l10n.t('From a project bundle (.zip)')}`, description: l10n.t('A .cloudforge.zip exported from CloudForge Studio'), choice: 'bundle' },
		], { title: l10n.t('Bring Existing Terraform'), placeHolder: l10n.t('Where is your Terraform?'), ignoreFocusOut: true });
		switch (picked?.choice) {
			case 'folder': await commands.executeCommand('cloudforge.importRepository'); break;
			case 'clone': await this.cloneRepository(); break;
			case 'bundle': await this.createArchitectureFromBundle(); break;
		}
	}

	/** Once, in a project just created: where it lives and what is kept. */
	private showNewProjectWelcome(project: ProjectResult): void {
		const folder = this.projectFolder();
		const openFolder = l10n.t('Open Folder');
		void window.showInformationMessage(
			l10n.t('{0} is saved in {1}. Press Save to Terraform to write canvas changes into this folder; everything saved stays there when CloudForge closes.', project.displayName, folder?.fsPath ?? l10n.t('its project folder')),
			openFolder,
		).then(choice => {
			if (choice === openFolder && folder) {
				void commands.executeCommand('revealFileInOS', folder);
			}
		});
	}

	/**
	 * Sets up an existing Terraform folder as a CloudForge Project in place (`adoptProject`).
	 * When `pickFolder` is true (or no local folder is open), Electron main opens a native folder picker.
	 * When adopting the current window's folder, connects immediately and opens the Architecture Canvas.
	 */
	async adoptProject(options?: { readonly pickFolder?: boolean; readonly openCanvas?: boolean }): Promise<boolean> {
		const currentFolder = this.projectFolder();
		const pickFolder = options?.pickFolder ?? !currentFolder;
		const openCanvas = options?.openCanvas ?? true;
		const result = await callProjectService('adoptProject', pickFolder ? { pickFolder: true } : {});
		if (!result.ok) {
			showProjectError(result.code);
			return false;
		}
		if (pickFolder) {
			const payload = result.value as { workspaceFile?: unknown; projectFolderUri?: unknown } | undefined;
			const targetUriStr = typeof payload?.workspaceFile === 'string'
				? payload.workspaceFile
				: typeof payload?.projectFolderUri === 'string'
					? payload.projectFolderUri
					: undefined;
			if (targetUriStr) {
				const targetUri = Uri.parse(targetUriStr);
				const sameFolder = currentFolder && targetUri.fsPath.toLowerCase() === currentFolder.fsPath.toLowerCase();
				if (!sameFolder) {
					const forceNewWindow = await this.chooseForceNewWindow(l10n.t('Open Adopted CloudForge Project'));
					if (forceNewWindow === undefined) {
						return false;
					}
					await commands.executeCommand('vscode.openFolder', targetUri, { forceNewWindow });
					return true;
				}
			}
		}
		const adopted = parseProjectResult(result.value);
		if (adopted) {
			this.setProject(adopted);
		} else {
			await this.connect(true);
		}
		const project = this.project;
		if (project && openCanvas) {
			const lastName = this.context.workspaceState.get<string>(LAST_ARCHITECTURE_NAME_KEY);
			const initial = selectDefaultArchitecture(project, lastName) ?? project.architectures[0];
			if (initial) {
				await this.openArchitectureCanvas(initial.architectureId, false);
			} else {
				await this.graph.openCanvas?.(false);
			}
		}
		return !!project;
	}

	/** Non-blocking prompt when a plain folder with Terraform files is opened without `cloudforge.project.json`. */
	private async offerAdoptPlainFolder(folder: Uri): Promise<void> {
		const key = `adopt:${folder.toString()}`;
		if (this.offered.has(key)) {
			return;
		}
		const wsFolder = workspace.workspaceFolders?.find(item => item.uri.toString() === folder.toString());
		if (!wsFolder) {
			return;
		}
		const [candidate] = await findTerraformImportCandidates([wsFolder], new Set(), findFilesInFolder);
		if (!candidate) {
			const rootFiles = await this.readProjectRootTerraformFiles(folder);
			if (rootFiles.length === 0) {
				return;
			}
		}
		this.offered.add(key);
		const setupLabel = l10n.t('Set Up Project & Open Canvas');
		const notNowLabel = l10n.t('Not now');
		const choice = await window.showInformationMessage(
			l10n.t('Terraform files detected in {0}. Set up as a CloudForge Project here?', wsFolder.name),
			setupLabel,
			notNowLabel
		);
		if (choice === setupLabel) {
			await this.adoptProject({ pickFolder: false, openCanvas: true });
		}
	}

	/**
	 * A project created a moment ago opens straight onto a blank canvas: CloudForge makes its first
	 * architecture (named after the project, with the service's empty starter `main.tf`) and opens
	 * it, so there is nothing to set up before drawing. Returns true when it created one.
	 */
	private async startNewProject(project: ProjectResult): Promise<boolean> {
		const pending = this.context.globalState.get<PendingNewProject>(PENDING_NEW_PROJECT_KEY);
		const workspaceFile = workspace.workspaceFile;
		if (!pending || typeof pending.workspaceFile !== 'string' || !workspaceFile) {
			return false;
		}
		let pendingPath: string;
		try {
			pendingPath = Uri.parse(pending.workspaceFile).fsPath.toLowerCase();
		} catch {
			pendingPath = '';
		}
		if (pendingPath !== workspaceFile.fsPath.toLowerCase()) {
			// Another window's project; leave the note for it unless it has expired.
			if (Date.now() - pending.createdAt >= PENDING_CLONE_LIFETIME_MS) {
				await this.context.globalState.update(PENDING_NEW_PROJECT_KEY, undefined);
			}
			return false;
		}
		await this.context.globalState.update(PENDING_NEW_PROJECT_KEY, undefined);
		if (Date.now() - pending.createdAt >= PENDING_CLONE_LIFETIME_MS || project.architectures.length > 0) {
			return false;
		}
		this.showNewProjectWelcome(project);
		if (pending.then === 'template') {
			void commands.executeCommand('cloudforge.openTemplateLibrary', 'architecture');
			return false;
		}
		if (pending.then === 'existing') {
			void this.addExistingTerraform();
			return false;
		}
		const name = isValidArchitectureName(project.displayName) ? project.displayName : 'main';
		this.hasAutoOpenedArchitecture = true;
		const draft = await this.takePendingCanvasDraft();
		const starter = Array.isArray(pending.starterFiles) && pending.starterFiles.length ? pending.starterFiles : undefined;
		await this.createArchitectureInService(project.workspaceId, name, draft?.files.length ? draft.files : starter, undefined, draft ? architectureId => {
			this.graph.seedTemplateLayout?.(architectureId, draft.layout);
		} : undefined);
		return true;
	}

	/** Reads and clears a canvas draft waiting for this project, if there is one. */
	private async takePendingCanvasDraft(): Promise<PendingCanvasDraft | undefined> {
		const stored = this.context.globalState.get<unknown>(PENDING_CANVAS_DRAFT_KEY);
		if (stored === undefined) {
			return undefined;
		}
		const now = Date.now();
		if (!pendingDraftMatches(stored, workspace.workspaceFile?.fsPath, now, PENDING_CLONE_LIFETIME_MS, uri => Uri.parse(uri).fsPath)) {
			const createdAt = (stored as { createdAt?: unknown } | null)?.createdAt;
			// Leave another window's fresh draft alone; drop broken or expired ones.
			if (typeof createdAt !== 'number' || now - createdAt >= PENDING_CLONE_LIFETIME_MS) {
				await this.context.globalState.update(PENDING_CANVAS_DRAFT_KEY, undefined);
			}
			return undefined;
		}
		await this.context.globalState.update(PENDING_CANVAS_DRAFT_KEY, undefined);
		return stored;
	}

	/**
	 * An existing project opened to receive a canvas draft: asks for the architecture name and
	 * creates it from the draft. A new project takes its draft in `startNewProject` instead.
	 */
	private async savePendingCanvasDraft(project: ProjectResult): Promise<boolean> {
		const draft = await this.takePendingCanvasDraft();
		if (!draft) {
			return false;
		}
		const name = await this.promptArchitectureName(project);
		if (name === undefined) {
			void window.showInformationMessage(l10n.t('Your drawing was not saved into {0}. Draw it again or save it from a template.', project.displayName));
			return false;
		}
		this.hasAutoOpenedArchitecture = true;
		const created = await this.createArchitectureInService(project.workspaceId, name, draft.files, undefined, architectureId => {
			this.graph.seedTemplateLayout?.(architectureId, draft.layout);
		});
		return created !== undefined;
	}

	/** Keeps the drawing across the reload that opens a project in this window. */
	private async storePendingCanvasDraft(files: readonly { readonly fileName: string; readonly contents: string }[], layout: TemplateLayoutSeed, workspaceFile?: string): Promise<boolean> {
		const draft: PendingCanvasDraft = { files, layout, createdAt: Date.now(), ...(workspaceFile ? { workspaceFile } : {}) };
		if (JSON.stringify(draft).length > PENDING_CANVAS_DRAFT_MAX_CHARS) {
			return false;
		}
		await this.context.globalState.update(PENDING_CANVAS_DRAFT_KEY, draft);
		return true;
	}

	/** Creates a writable local architecture inside `architectures/<name>/`, optionally moving root `.tf` files into it. */
	async createArchitecture(adoptRootFiles?: boolean): Promise<void> {
		const project = this.project;
		const folder = project ? this.projectFolder() : undefined;
		if (!project || !folder) {
			void window.showInformationMessage(l10n.t('Open a CloudForge project before creating an architecture.'));
			return;
		}
		const rootFiles = await this.readProjectRootTerraformFiles(folder);
		let shouldAdopt = adoptRootFiles;
		if (shouldAdopt === undefined && rootFiles.length > 0) {
			const moveChoice = l10n.t('Move {0} Terraform file(s) from project root', rootFiles.length);
			const blankChoice = l10n.t('Create empty starter architecture');
			const picked = await window.showQuickPick(
				[
					{ label: moveChoice, adopt: true, description: rootFiles.slice(0, 4).join(', ') + (rootFiles.length > 4 ? '…' : '') },
					{ label: blankChoice, adopt: false, description: l10n.t('Creates a new starter main.tf') },
				],
				{ title: l10n.t('New local CloudForge architecture'), placeHolder: l10n.t('Choose how to initialize this architecture') }
			);
			if (!picked) {
				return;
			}
			shouldAdopt = picked.adopt;
		}

		const name = await this.promptArchitectureName(project);
		if (name === undefined) {
			return;
		}
		// The Rust service owns the write: it publishes the folder, marker, and starter files
		// atomically, and when adopting, moves the root files in and removes the originals.
		await this.createArchitectureInService(project.workspaceId, name, undefined, shouldAdopt && rootFiles.length > 0 ? rootFiles : undefined);
	}

	/**
	 * Save on a canvas with no architecture open: creates `architectures/<name>/` from what was drawn,
	 * keeps its layout and opens it, instead of failing and sending the user to the Projects view.
	 */
	async createArchitectureFromCanvas(files: readonly { readonly fileName: string; readonly contents: string }[], layout: TemplateLayoutSeed): Promise<boolean> {
		const project = this.project;
		if (!project || !this.projectFolder()) {
			return this.saveCanvasIntoProject(files, layout);
		}
		const name = await this.promptArchitectureName(project);
		if (name === undefined) {
			return false;
		}
		const created = await this.createArchitectureInService(project.workspaceId, name, files, undefined, architectureId => {
			this.graph.seedTemplateLayout?.(architectureId, layout);
		});
		if (!created) {
			return false;
		}
		await this.graph.openCanvas?.(false);
		return true;
	}

	/**
	 * Restore Center: a new architecture beside the others from the files of one revision. `beforeOpen` puts its
	 * canvas in place first, so it opens looking like that revision.
	 */
	async createArchitectureFromRevision(suggested: string, prompt: string, files: readonly { readonly relativePath: string; readonly contents: string }[], beforeOpen: (created: { readonly workspaceId: string; readonly architectureId: string }, name: string) => Promise<void>): Promise<string | undefined> {
		const project = this.project;
		if (!project || !this.projectFolder()) {
			void window.showInformationMessage(l10n.t('Open a CloudForge project before creating an architecture.'));
			return undefined;
		}
		const taken = new Set(project.architectures.map(item => item.displayName.toLowerCase()));
		const name = await this.promptArchitectureName(project, { title: l10n.t('New architecture from this revision'), prompt, value: bundleArchitectureName(suggested, taken) });
		if (name === undefined) {
			return undefined;
		}
		const imported = await callProjectService('importArchitectureFiles', { workspaceId: project.workspaceId, displayName: name, files });
		const updated = this.handleProjectChange(imported);
		// By name only: any other match would put this canvas on an architecture that was already there.
		const created = imported.ok ? updated?.architectures.find(item => item.displayName.toLowerCase() === name.toLowerCase()) : undefined;
		if (!updated || !created) {
			return undefined;
		}
		await beforeOpen({ workspaceId: updated.workspaceId, architectureId: created.architectureId }, created.displayName);
		await this.openArchitecture(created.architectureId);
		await this.graph.openCanvas?.(false);
		return created.displayName;
	}

	private async promptArchitectureName(project: ProjectResult, words?: { readonly title: string; readonly prompt: string; readonly value: string }): Promise<string | undefined> {
		const existingNames = new Set(project.architectures.map(a => a.displayName.toLowerCase()));
		const defaultName = words?.value ?? (existingNames.has(project.displayName.toLowerCase()) ? 'main' : project.displayName);
		const rawName = await window.showInputBox({
			title: words?.title ?? l10n.t('New CloudForge architecture'),
			prompt: words?.prompt ?? l10n.t('Architecture name (created under architectures/<name>/)'),
			value: isValidArchitectureName(defaultName) ? defaultName : 'main',
			validateInput: value => {
				const trimmed = value.trim();
				if (!isValidArchitectureName(trimmed)) {
					return l10n.t('Use a valid Windows folder name.');
				}
				if (existingNames.has(trimmed.toLowerCase())) {
					return l10n.t('An architecture with that name already exists.');
				}
				return undefined;
			}
		});
		return rawName?.trim();
	}

	/**
	 * Asks the Rust service to create `architectures/<name>/` with its marker and starter files, then
	 * opens the new architecture. The extension never writes the folder itself.
	 */
	private async createArchitectureInService(workspaceId: string, name: string, files?: readonly { readonly fileName: string; readonly contents: string }[], adoptRootFiles?: readonly string[], beforeOpen?: (architectureId: string) => void): Promise<string | undefined> {
		const result = await callProjectService('createArchitecture', {
			workspaceId,
			name,
			...(files ? { files } : {}),
			...(adoptRootFiles?.length ? { adoptRootFiles: adoptRootFiles.slice(0, 16) } : {}),
		});
		const project = this.handleProjectChange(result);
		if (!project || !result.ok) {
			return undefined;
		}
		const notRemoved = (result.value as { notRemoved?: unknown }).notRemoved;
		if (Array.isArray(notRemoved) && notRemoved.length > 0) {
			const names = notRemoved.filter((item): item is string => typeof item === 'string').slice(0, 8);
			void window.showWarningMessage(l10n.t('Copied into architectures/{0}, but these root files were left in place because they changed or could not be removed: {1}', name, names.join(', ')));
		}
		const createdId = (result.value as { createdArchitectureId?: unknown }).createdArchitectureId;
		const created = project.architectures.find(item => item.architectureId === createdId)
			?? project.architectures.find(item => item.displayName.toLowerCase() === name.toLowerCase());
		if (created) {
			beforeOpen?.(created.architectureId);
			await this.openArchitecture(created.architectureId);
		}
		return created?.architectureId;
	}

	/**
	 * One entry point for every way to add an architecture: start new, a template, a folder or repo
	 * already in the window, a clone, or a portable project bundle.
	 */
	async addArchitecture(): Promise<void> {
		type Choice = 'blank' | 'template' | 'folder' | 'clone' | 'bundle';
		const items: (QuickPickItem & { readonly choice?: Choice })[] = [
			{ label: l10n.t('Start'), kind: QuickPickItemKind.Separator },
			{ label: `$(add) ${l10n.t('Blank architecture')}`, description: l10n.t('A new folder under architectures/ with a starter main.tf'), choice: 'blank' },
			{ label: `$(library) ${l10n.t('From a template')}`, description: l10n.t('Azure, AWS and Google Cloud starting points, offline'), choice: 'template' },
			{ label: l10n.t('Bring existing Terraform'), kind: QuickPickItemKind.Separator },
			{ label: `$(folder-opened) ${l10n.t('From a folder or repo in this window')}`, description: l10n.t('Read in place; CloudForge does not change its files'), choice: 'folder' },
			{ label: `$(repo-clone) ${l10n.t('Clone a repository')}`, description: l10n.t('GitHub, GitLab, Azure DevOps, Bitbucket or any Git address'), choice: 'clone' },
			{ label: `$(package) ${l10n.t('From a ZIP archive (.zip)')}`, description: l10n.t('CloudForge bundle, Brainboard export, or any Terraform .zip'), choice: 'bundle' },
		];
		const picked = await window.showQuickPick(items, {
			title: l10n.t('Add Architecture'),
			placeHolder: this.project ? l10n.t('How do you want to start?') : l10n.t('Open or create a CloudForge project first'),
		});
		switch (picked?.choice) {
			case 'blank': await this.createArchitecture(); break;
			case 'template': await commands.executeCommand('cloudforge.openTemplateLibrary'); break;
			case 'folder': await commands.executeCommand('cloudforge.importRepository'); break;
			case 'clone': await this.cloneRepository(); break;
			case 'bundle': await this.createArchitectureFromBundle(); break;
		}
	}

	/**
	 * Creates a writable local architecture from a `.zip` archive:
	 * - CloudForge project bundle (`.cloudforge.zip`): writes Terraform and seeds Studio canvas layout.
	 * - Generic / Brainboard Terraform `.zip`: imports all `.tf`, modules, templates, and optional `.tfvars` via `importArchitectureFiles`.
	 */
	async createArchitectureFromBundle(bundleUri?: Uri): Promise<void> {
		const project = this.project;
		const folder = this.projectFolder();
		if (!project || !folder) {
			void window.showInformationMessage(l10n.t('Open a CloudForge project before adding an architecture from a ZIP archive.'));
			return;
		}
		const target = bundleUri ?? (await window.showOpenDialog({
			title: l10n.t('Open Terraform or CloudForge ZIP Archive'),
			canSelectMany: false,
			openLabel: l10n.t('Add Architecture'),
			filters: { [l10n.t('ZIP Archives')]: ['zip'] },
		}))?.[0];
		if (!target) {
			return;
		}
		const fileName = target.path.split('/').pop() ?? 'archive.zip';
		let parsed: ZipArchiveImportResult;
		try {
			const bytes = await workspace.fs.readFile(target);
			parsed = readTerraformZipArchive(bytes, fileName);
		} catch (error) {
			void window.showErrorMessage(error instanceof BundleReadError ? error.message : l10n.t('Unable to read that ZIP archive.'));
			return;
		}
		const existingNames = new Set(project.architectures.map(item => item.displayName.toLowerCase()));
		if (parsed.kind === 'cloudforge-bundle') {
			const { bundle, allTerraformFiles } = parsed;
			const rawName = await window.showInputBox({
				title: l10n.t('Add Architecture from Bundle'),
				prompt: l10n.t('{0} · {1} Terraform files. Name the new architecture (created under architectures/<name>/).', bundle.name, allTerraformFiles ? allTerraformFiles.length : bundle.terraformFiles.length),
				value: bundleArchitectureName(bundle.name, existingNames),
				validateInput: value => {
					const trimmed = value.trim();
					if (!isValidArchitectureName(trimmed)) {
						return l10n.t('Use a valid Windows folder name.');
					}
					return existingNames.has(trimmed.toLowerCase()) ? l10n.t('An architecture with that name already exists.') : undefined;
				}
			});
			if (rawName === undefined) {
				return;
			}
			const trimmedName = rawName.trim();
			let created: string | undefined;
			if (allTerraformFiles && allTerraformFiles.length > bundle.terraformFiles.length) {
				const imported = await callProjectService('importArchitectureFiles', {
					workspaceId: project.workspaceId,
					displayName: trimmedName,
					files: allTerraformFiles,
					includeTfvars: allTerraformFiles.some(f => /\.tfvars(\.json)?$/i.test(f.relativePath)),
				});
				const updated = this.handleProjectChange(imported);
				if (!updated || !imported.ok) {
					return;
				}
				const createdId = extractImportedArchitectureId(imported.value, updated, trimmedName);
				if (createdId) {
					this.graph.seedBundleLayout?.(createdId, bundle.architecture);
					await this.openArchitecture(createdId);
					created = createdId;
				}
			} else {
				created = await this.createArchitectureInService(project.workspaceId, trimmedName, bundle.terraformFiles, undefined, architectureId => {
					this.graph.seedBundleLayout?.(architectureId, bundle.architecture);
				});
			}
			if (!created) {
				return;
			}
			await this.graph.openCanvas?.(false);
			const notes = [
				...(!allTerraformFiles && bundle.skippedFiles.length ? [l10n.t('Not copied: {0}.', bundle.skippedFiles.slice(0, 6).join(', ') + (bundle.skippedFiles.length > 6 ? '…' : ''))] : []),
				...bundle.warnings,
			];
			const ready = l10n.t('Get Ready');
			const providers = l10n.t('Check Providers');
			void window.showInformationMessage(
				l10n.t('Added {0} from the bundle.', trimmedName) + (notes.length ? ' ' + notes.join(' ') : '') + ' ' + l10n.t('Get Ready downloads its providers, then runs init and plan offline.'),
				ready, providers
			).then(choice => {
				if (choice === ready) {
					void commands.executeCommand('cloudforge.getReady');
				} else if (choice === providers) {
					void commands.executeCommand('cloudforge.providers.focus');
				}
			});
			return;
		}

		// Generic / Brainboard Terraform ZIP import
		const rawName = await window.showInputBox({
			title: l10n.t('Import Terraform from ZIP Archive'),
			prompt: l10n.t('{0} · {1} files found{2}. Name the new architecture (created under architectures/<name>/).', parsed.suggestedName, parsed.files.length, parsed.skippedCount > 0 ? l10n.t(', {0} skipped', parsed.skippedCount) : ''),
			value: bundleArchitectureName(parsed.suggestedName, existingNames),
			validateInput: value => {
				const trimmed = value.trim();
				if (!isValidArchitectureName(trimmed)) {
					return l10n.t('Use a valid Windows folder name.');
				}
				return existingNames.has(trimmed.toLowerCase()) ? l10n.t('An architecture with that name already exists.') : undefined;
			}
		});
		if (rawName === undefined) {
			return;
		}
		const trimmedName = rawName.trim();
		let includeTfvars = false;
		if (parsed.tfvarsFiles.length > 0) {
			const leaveOut = { label: l10n.t('Leave .tfvars files out'), description: l10n.t('Recommended'), include: false };
			const include = { label: l10n.t('Include {0} .tfvars file(s)', parsed.tfvarsFiles.length), detail: l10n.t('They often hold secrets. Include them only if they hold none.'), include: true };
			const vars = await window.showQuickPick([leaveOut, include], {
				title: l10n.t('Variable files in {0}', fileName),
				placeHolder: l10n.t('This ZIP archive contains {0} .tfvars file(s)', parsed.tfvarsFiles.length),
			});
			if (!vars) {
				return;
			}
			includeTfvars = vars.include;
		}
		const filesToImport = includeTfvars ? [...parsed.files, ...parsed.tfvarsFiles] : [...parsed.files];
		const imported = await callProjectService('importArchitectureFiles', {
			workspaceId: project.workspaceId,
			displayName: trimmedName,
			files: filesToImport,
			...(includeTfvars ? { includeTfvars: true } : {}),
		});
		const updated = this.handleProjectChange(imported);
		if (!updated || !imported.ok) {
			return;
		}
		const findings = extractImportFindings(imported.value);
		if (findings.length > 0) {
			this.secrets.show(Uri.joinPath(folder, ARCHITECTURES_FOLDER, trimmedName), findings);
			void window.showWarningMessage(
				l10n.t('{0} may contain secrets in {1} place(s). See Problems for the files.', trimmedName, findings.length)
			);
		}
		if (parsed.work) {
			// The design is there without it, only what was done before is not known.
			const record = Uri.joinPath(folder, ARCHITECTURES_FOLDER, trimmedName, WORK_FILE);
			await Promise.resolve(workspace.fs.writeFile(record, new TextEncoder().encode(parsed.work))).catch(() => undefined);
		}
		const createdId = extractImportedArchitectureId(imported.value, updated, trimmedName);
		if (createdId) {
			await this.openArchitecture(createdId);
			await this.graph.openCanvas?.(false);
		}
		const skippedNote = parsed.skippedCount > 0 ? ' ' + l10n.t('Skipped {0} non-Terraform or state/secret file(s).', parsed.skippedCount) : '';
		const ready = l10n.t('Get Ready');
		const providers = l10n.t('Check Providers');
		void window.showInformationMessage(
			l10n.t('Imported {0} ({1} files) from {2}.', trimmedName, filesToImport.length, fileName) + skippedNote + ' ' + l10n.t('Get Ready downloads its providers, then runs init and plan offline.'),
			ready, providers
		).then(choice => {
			if (choice === ready) {
				void commands.executeCommand('cloudforge.getReady');
			} else if (choice === providers) {
				void commands.executeCommand('cloudforge.providers.focus');
			}
		});
	}

	/**
	 * Template Library: creates architectures/<name>/ from a template's files through the same
	 * create-new `createArchitecture` publish (it never writes into an existing folder), then opens
	 * the canvas. Nothing is run; Get Ready is offered as the next step.
	 */
	async createArchitectureFromTemplateFiles(name: string, files: readonly { readonly fileName: string; readonly contents: string }[], layout?: TemplateLayoutSeed): Promise<boolean> {
		const project = this.project;
		if (!project || !this.projectFolder()) {
			void window.showInformationMessage(l10n.t('Open a CloudForge project before creating an architecture from a template.'));
			return false;
		}
		const created = await this.createArchitectureInService(project.workspaceId, name, files, undefined, layout ? architectureId => {
			this.graph.seedTemplateLayout?.(architectureId, layout);
		} : undefined);
		if (!created) {
			return false;
		}
		await this.graph.openCanvas?.(false);
		const ready = l10n.t('Get Ready');
		const providers = l10n.t('Check Providers');
		void window.showInformationMessage(
			l10n.t('Created {0} from a template. Nothing was run. Get Ready downloads its providers, then runs init and plan offline.', name),
			ready, providers
		).then(choice => {
			if (choice === ready) {
				void commands.executeCommand('cloudforge.getReady');
			} else if (choice === providers) {
				void commands.executeCommand('cloudforge.providers.focus');
			}
		});
		return true;
	}

	private async readProjectRootTerraformFiles(folder: Uri): Promise<string[]> {
		try {
			const entries = await workspace.fs.readDirectory(folder);
			return findProjectRootTerraformFiles(entries, FileType.File);
		} catch {
			return [];
		}
	}

	private async offerAdoptRootTerraform(folder: Uri, project: ProjectResult): Promise<void> {
		const key = `root:${folder.toString()}`;
		if (this.offered.has(key) || this.context.workspaceState.get<boolean>(IGNORED_ROOT_TERRAFORM_KEY, false)) {
			return;
		}
		const rootFiles = await this.readProjectRootTerraformFiles(folder);
		if (rootFiles.length === 0) {
			return;
		}
		this.offered.add(key);
		const createLabel = l10n.t('Create Architecture…');
		const ignore = l10n.t("Don't Ask Again");
		const choice = await window.showInformationMessage(
			l10n.t('Terraform files found in the root of {0}. Move them into a CloudForge architecture?', project.displayName),
			{ detail: l10n.t('CloudForge loads project architectures from architectures/<name>/ or imported repos. Moving these {0} top-level Terraform file(s) into architectures/ lets you view, validate, and edit them in the Architecture Canvas.', rootFiles.length) },
			createLabel,
			l10n.t('Not Now'),
			ignore
		);
		if (choice === createLabel) {
			await this.createArchitecture(true);
		} else if (choice === ignore) {
			await this.context.workspaceState.update(IGNORED_ROOT_TERRAFORM_KEY, true);
		}
	}

	/** Offers imports for window folders that hold Terraform and are not part of the project. */
	async offerImports(): Promise<void> {
		for (const index of this.project?.unimportedFolders ?? []) {
			await this.offerImport(index, false);
		}
	}

	private async offerImport(index: number, afterClone: boolean): Promise<void> {
		const folder = workspace.workspaceFolders?.[index];
		if (!folder || (!afterClone && this.offered.has(folder.uri.toString()))) {
			return;
		}
		// Mark before any await so the debounced reconnect after a clone does not offer it twice.
		this.offered.add(folder.uri.toString());
		const [candidate] = await findTerraformImportCandidates([folder], this.importExclusions(), findFilesInFolder);
		if (!candidate) {
			return;
		}
		const importLabel = l10n.t('Import…');
		const ignore = l10n.t("Don't Ask for This Repo");
		const choice = await window.showInformationMessage(
			l10n.t('Terraform found in {0}. Import it into CloudForge?', folder.name),
			{ detail: l10n.t("CloudForge can read this repo and show its Terraform as architectures. It won't change any files.") },
			importLabel,
			l10n.t('Not Now'),
			ignore
		);
		if (choice === importLabel) {
			await this.importFolder(index);
		} else if (choice === ignore) {
			const ignored = new Set(this.context.workspaceState.get<string[]>(IGNORED_FOLDERS_KEY, []));
			ignored.add(folder.uri.toString());
			await this.context.workspaceState.update(IGNORED_FOLDERS_KEY, [...ignored]);
		}
	}

	/** Folders never offered for import: ignored ones, the project folder, and registered repos. */
	private importExclusions(): Set<string> {
		const excluded = new Set(this.context.workspaceState.get<string[]>(IGNORED_FOLDERS_KEY, []));
		const project = this.projectFolder();
		if (project) {
			excluded.add(project.toString());
		}
		const folders = workspace.workspaceFolders ?? [];
		for (const repository of this.project?.repositories ?? []) {
			const folder = repository.workspaceFolderIndex === undefined ? undefined : folders[repository.workspaceFolderIndex];
			if (folder) {
				excluded.add(folder.uri.toString());
			}
		}
		return excluded;
	}

	/** A project folder opened as a plain folder: offer its workspace file instead. */
	private async offerOpenAsProject(folder: Uri): Promise<boolean> {
		let files: [string, FileType][];
		try {
			files = await workspace.fs.readDirectory(folder);
		} catch {
			return false;
		}
		const workspaceFiles = files.filter(([name, type]) => type === FileType.File && name.toLowerCase().endsWith('.code-workspace'));
		if (workspaceFiles.length !== 1) {
			return false;
		}
		const open = l10n.t('Open as CloudForge Project');
		const choice = await window.showInformationMessage(
			l10n.t('This folder is a CloudForge project. Open its workspace to see all of its repositories?'),
			open
		);
		if (choice !== open) {
			return false;
		}
		await commands.executeCommand('vscode.openFolder', Uri.joinPath(folder, workspaceFiles[0][0]));
		return true;
	}

	private async offerWorkspaceFile(project: ProjectResult, folder: Uri): Promise<void> {
		const setUp = l10n.t('Set Up for Repos');
		const choice = await window.showInformationMessage(
			l10n.t('Set up {0} so you can add Git repositories to it?', project.displayName),
			{ detail: l10n.t('CloudForge creates a workspace file in the project folder and changes nothing else.') },
			setUp
		);
		if (choice !== setUp) {
			return;
		}
		const result = await callProjectService('createWorkspaceFile', { workspaceId: project.workspaceId });
		if (!result.ok) {
			showProjectError(result.code);
			return;
		}
		const name = (result.value as { workspaceFileName?: unknown } | undefined)?.workspaceFileName;
		if (isPathComponent(name) && name.toLowerCase().endsWith('.code-workspace')) {
			await commands.executeCommand('vscode.openFolder', Uri.joinPath(folder, name));
		}
	}

	/** Without a project, a clone needs one first: create or open it, then continue there. */
	private async cloneWithoutProject(provider: CloneProvider): Promise<void> {
		const create = l10n.t('Create Project…');
		const open = l10n.t('Open Project…');
		const choice = await window.showInformationMessage(
			l10n.t('Clone into a CloudForge project'),
			{ modal: true, detail: l10n.t('Repositories are cloned into a project so CloudForge can show their Terraform. Create a project or open an existing one; the clone continues there.') },
			create,
			open
		);
		if (choice === undefined) {
			return;
		}
		const pending: PendingClone = { provider, createdAt: Date.now() };
		await this.context.globalState.update(PENDING_CLONE_KEY, pending);
		const switched = choice === create
			? await this.createProject()
			: await commands.executeCommand('workbench.action.openWorkspace').then(() => true, () => false);
		if (!switched) {
			await this.context.globalState.update(PENDING_CLONE_KEY, undefined);
		}
	}

	private async resumePendingClone(): Promise<void> {
		const pending = this.context.globalState.get<PendingClone>(PENDING_CLONE_KEY);
		if (!pending) {
			return;
		}
		await this.context.globalState.update(PENDING_CLONE_KEY, undefined);
		if (Date.now() - pending.createdAt < PENDING_CLONE_LIFETIME_MS) {
			void this.cloneRepository(pending.provider);
		}
	}

	private handleProjectChange(result: Awaited<ReturnType<typeof callProjectService>>): ProjectResult | undefined {
		if (!result.ok) {
			if (result.code === 'STALE_SOURCE') {
				void this.refresh();
			}
			void window.showErrorMessage(projectErrorMessage(result.code));
			return undefined;
		}
		return this.accept(result.value);
	}

	private accept(value: unknown): ProjectResult | undefined {
		const project = parseProjectResult(value);
		if (!project) {
			this.setProject(undefined);
			showProjectError('SERVICE_ERROR');
			return undefined;
		}
		this.setProject(project);
		return project;
	}

	/**
	 * An architecture's folder went away outside CloudForge: close its tabs and say how to get it back.
	 * `replaced`: another one appeared at the same moment, which is what renaming a folder looks like.
	 */
	private reportGone(workspaceId: string, gone: ProjectResult['architectures'], replaced: boolean): void {
		for (const { architectureId, displayName, source } of gone) {
			if (this.handled.has(architectureId)) {
				continue;
			}
			const scope = { workspaceId, architectureId };
			// Unsaved canvas work exists nowhere else, so that tab stays until the person closes it.
			const kept = this.graph.hasUnsavedCanvas?.(scope) ?? false;
			if (!kept) {
				void this.graph.architectureDeleted?.(scope, displayName, undefined);
			}
			if (source === 'local') {
				void window.showWarningMessage(replaced && !kept
					? l10n.t('The folder of {0} was renamed or replaced outside CloudForge, so its old tabs were closed. Open it again from the project list.', displayName)
					: kept
					? l10n.t('The folder of {0} was deleted or moved. Its canvas stays open because it has unsaved changes, but it cannot be saved. To get the files back, restore the folder from the Windows Recycle Bin.', displayName)
					: l10n.t('{0} was deleted or moved outside CloudForge, so its tabs were closed. To get it back, restore its folder from the Windows Recycle Bin.', displayName));
			}
		}
	}

	private setProject(project: ProjectResult | undefined): void {
		const previous = this.project?.architectures ?? [];
		const previousWorkspaceId = this.project?.workspaceId;
		this.project = project;
		if (!project) {
			this.activeArchitectureIdValue = undefined;
			this.summaries = undefined;
			this.summaryWorkspaceId = undefined;
			this.summaryTicket++;
		} else {
			if (project.workspaceId !== previousWorkspaceId) {
				this.summaries = undefined;
				this.summaryWorkspaceId = undefined;
			}
			const open = this.graph.currentArchitecture?.();
			const openId = open && open.workspaceId === project.workspaceId ? open.architectureId : undefined;
			// A project refresh used to forget the open architecture. Keep the canvas the user is on,
			// following it by name when the reload gave the architectures new ids.
			const remembered = carryArchitectureId(previous, project.architectures, this.activeArchitectureIdValue);
			this.activeArchitectureIdValue = linkedArchitectureId(project.architectures, remembered, openId);
		}
		void commands.executeCommand('setContext', 'cloudforge.projectOpen', !!project);
		this.changeEmitter.fire();
		void this.refreshDeleted();
		if (project) {
			if (project.workspaceId === previousWorkspaceId) {
				const known = new Set(previous.map(item => item.architectureId));
				this.reportGone(project.workspaceId, goneArchitectures(previous, project.architectures), project.architectures.some(item => !known.has(item.architectureId)));
			}
			this.scheduleSummaries(project.workspaceId);
		}
	}

	/** Loads provider, counts and last-edit for every architecture. A later project wins. */
	private scheduleSummaries(workspaceId: string): void {
		const ticket = ++this.summaryTicket;
		void callProjectService('summarizeArchitectures', { workspaceId }).then(result => {
			if (ticket !== this.summaryTicket || this.project?.workspaceId !== workspaceId) {
				return;
			}
			const parsed = result.ok ? parseArchitectureSummaries(result.value, workspaceId) : undefined;
			this.summaries = parsed ?? new Map();
			this.summaryWorkspaceId = workspaceId;
			this.changeEmitter.fire();
		});
	}

	dispose(): void {
		this.diagnosticsSubscription?.dispose();
		this.focusSubscription.dispose();
		this.changeEmitter.dispose();
		this.secrets.dispose();
	}
}

async function exists(uri: Uri): Promise<boolean> {
	try {
		await workspace.fs.stat(uri);
		return true;
	} catch {
		return false;
	}
}

/** Detection by file name only: no file contents are read before the user agrees to import. */
function findFilesInFolder(folder: WorkspaceFolder, include: string, exclude: string, maxResults: number): Thenable<Uri[]> {
	return workspace.findFiles(new RelativePattern(folder, include), exclude, maxResults);
}

function selectionMessage(error: ImportSelectionError | undefined): string | undefined {
	switch (error) {
		case undefined:
			return undefined;
		case 'invalidName':
			return l10n.t('Use a valid Windows folder name.');
		case 'duplicateName':
			return l10n.t('An architecture with that name already exists.');
		case 'noSelection':
			return l10n.t('Choose at least one Terraform root to import.');
		case 'duplicateCandidate':
			return l10n.t('That Terraform root is already selected.');
		case 'candidateUnavailable':
			return l10n.t('That Terraform root is no longer available. Try the import again.');
	}
}

async function pickProvider(): Promise<CloneProvider | undefined> {
	const items: { label: string; provider: CloneProvider }[] = [
		{ label: '$(github) GitHub', provider: 'github' },
		{ label: '$(repo) GitLab', provider: 'gitlab' },
		{ label: '$(repo) Bitbucket', provider: 'bitbucket' },
		{ label: '$(link) ' + l10n.t('Any Git URL'), provider: 'url' }
	];
	const picked = await window.showQuickPick(items, { title: l10n.t('Clone into a CloudForge project'), placeHolder: l10n.t('Where is the repository?') });
	return picked?.provider;
}

function repositoryStatusDetail(status: 'available' | 'notInWorkspace' | 'missing' | 'changed'): string {
	switch (status) {
		case 'notInWorkspace': return l10n.t('Repository folder is not added to this workspace window.');
		case 'missing': return l10n.t('Repository folder is missing on disk. Use Clone Again or Remove from Project.');
		case 'changed': return l10n.t('Repository folder changed on disk. Import it again.');
		case 'available': return '';
	}
}

function extractImportedArchitectureId(value: unknown, project: ProjectResult, displayName: string): string | undefined {
	const raw = value as { createdArchitectureId?: unknown; importedArchitectureIds?: unknown } | undefined;
	const createdId = typeof raw?.createdArchitectureId === 'string'
		? raw.createdArchitectureId
		: project.importedArchitectureIds[0];
	const match = project.architectures.find(item => item.architectureId === createdId)
		?? project.architectures.find(item => item.displayName.toLowerCase() === displayName.toLowerCase());
	return match?.architectureId;
}

const VALID_FINDING_CODES: ReadonlySet<string> = new Set<FindingCode>(['TFVARS_FILE', 'STATE_FILE', 'PROVIDER_CACHE', 'SENSITIVE_LITERAL']);

function extractImportFindings(value: unknown): Finding[] {
	const raw = (value as { findings?: unknown } | undefined)?.findings;
	if (!Array.isArray(raw)) {
		return [];
	}
	const findings: Finding[] = [];
	for (const item of raw.slice(0, 256)) {
		if (!item || typeof item !== 'object') { continue; }
		const rec = item as { code?: unknown; file?: unknown; line?: unknown };
		if (typeof rec.code === 'string' && VALID_FINDING_CODES.has(rec.code) && typeof rec.file === 'string' && rec.file.length > 0 && rec.file.length <= 512) {
			findings.push({
				code: rec.code as FindingCode,
				file: rec.file,
				...(typeof rec.line === 'number' && Number.isSafeInteger(rec.line) && rec.line >= 1 ? { line: rec.line } : {}),
			});
		}
	}
	return findings;
}
