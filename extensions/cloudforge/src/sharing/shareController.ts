/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import {
	authentication, commands, env, extensions, FileType, l10n, StatusBarAlignment, Uri, ViewColumn, window, workspace,
	type AuthenticationSession, type Disposable, type ExtensionContext, type StatusBarItem, type WebviewPanel,
} from 'vscode';
import { relativeTime } from '../project/gallery';
import { ensureGit } from '../project/git';
import { pickProjectWorkspaceEntry, sanitizeRemoteUrl, validateCloneUrl, type ProjectResult } from '../project/model';
import { GitHubApi, GitHubError, type GitHubRepo, type SharedFile } from './gitHubApi';
import { ProjectRepository, relativeTo, type GitRepository } from './projectRepository';
import type { LayoutTarget, SharedLayouts } from './sharedLayout';
import { LAYOUT_FILE, LAYOUT_FOLDER } from './sharedLayoutModel';
import {
	adoptedArchitectures, architectureOf, branchName, defaultVersionNote, describeFile, describeSync, explainGitError, findSecrets, GIT_HOSTS, gitHubRepository, hasLocalPath, hostOfRemote,
	inviteText, isRepositoryName, keepLocalReason, mergeGitignore, newRepositoryPage, openLink, outsideModules, peoplePage, projectReadme, proposePage, repositoryName, webPageOf,
	type ArchitectureFolder, type SecretWarning,
} from './shareModel';
import { buildSharePage, parseSharePageMessage, type SharedView, type SharePageMessage, type SharePageState, type ShareSetupView } from './sharePage';

const PROJECT_MARKER = 'cloudforge.project.json';
const ARCHITECTURE_MARKER = 'cloudforge.architecture.json';
/** The same permissions the built-in GitHub features ask for, so people sign in once. */
const GITHUB_SCOPES = ['repo', 'workflow', 'user:email', 'read:user'];
const MAX_FILES = 5000;
const MAX_SCANNED_BYTES = 1024 * 1024;
const MAX_SHARED_FILES = 500;
const MAX_SHARED_BYTES = 20 * 1024 * 1024;
const ARCHITECTURE_REPOS_KEY = 'cloudforge.sharing.architectures';
const SUGGESTION_KEY = 'cloudforge.sharing.suggestionFrom';
const SKIPPED_FOLDERS: ReadonlySet<string> = new Set(['.git', '.terraform', 'node_modules', '.cloudforge-mirror']);

interface GitApi {
	readonly repositories: readonly (GitRepository & { readonly rootUri: Uri; readonly state: GitRepository['state'] & { readonly onDidChange: (listener: () => void) => Disposable } })[];
	getRepository(uri: Uri): GitApi['repositories'][number] | null;
	getRepositoryRoot(uri: Uri): Promise<Uri | null>;
	init(root: Uri, options?: { defaultBranch?: string }): Promise<GitApi['repositories'][number] | null>;
	openRepository(root: Uri): Promise<GitApi['repositories'][number] | null>;
}

export interface SharingHost {
	project(): ProjectResult | undefined;
	projectFolder(): Uri | undefined;
	/** Opens a project folder or workspace file, asking for this window or a new one. */
	openTarget(target: Uri, title: string): Promise<boolean>;
	refreshProject(): Promise<void>;
	reopenCanvas(architectureId: string): Promise<void>;
	hasUnsavedCanvas(target: LayoutTarget): boolean;
	/** The project's own files are about to be shared at this address. */
	beforeShare(address: string): Promise<void>;
	readonly layouts: SharedLayouts;
}

interface FoundFile {
	readonly file: string;
	readonly uri: Uri;
	readonly size: number;
}

/** A plain message for the page; anything else is a Git failure to be explained. */
class ShareError extends Error { }

export class ShareController implements Disposable {
	private panel: WebviewPanel | undefined;
	private readonly disposables: Disposable[] = [];
	private readonly status: StatusBarItem;
	private repository: ProjectRepository | undefined;
	private repositoryListener: Disposable | undefined;
	private commit: string | undefined;
	private stateTimer: ReturnType<typeof setTimeout> | undefined;

	private tab: 'project' | 'open' = 'project';
	private busy: string | undefined;
	private error: string | undefined;
	private notice: string | undefined;
	private checked: number | undefined;
	private login: string | undefined;
	private owners: readonly string[] = [];
	private repositories: readonly GitHubRepo[] | undefined;
	private setup: ShareSetupView | undefined;
	/** The project folder the page last looked at. */
	private prepared: string | undefined;
	/** The project was shared (or came from a shared copy): layouts are written beside its Terraform. */
	private shared = false;

	constructor(private readonly context: ExtensionContext, private readonly host: SharingHost) {
		this.status = window.createStatusBarItem('cloudforge.sharing', StatusBarAlignment.Left, 40);
		this.status.name = l10n.t('CloudForge Sharing');
		this.status.command = 'cloudforge.shareProject';
		this.disposables.push(this.status);
	}

	get isShared(): boolean {
		return this.shared;
	}

	// ----- The project and its repository -----

	/** Where the open project is shared, when it is. */
	get address(): string | undefined {
		const url = this.repository?.remote()?.url;
		return url && sanitizeRemoteUrl(url);
	}

	private async git(): Promise<GitApi | undefined> {
		const extension = extensions.getExtension<{ readonly enabled: boolean; getAPI(version: 1): GitApi }>('vscode.git');
		try {
			const exports = extension && (extension.isActive ? extension.exports : await extension.activate());
			return exports?.enabled ? exports.getAPI(1) : undefined;
		} catch {
			return undefined;
		}
	}

	private isMissingGit(): boolean {
		return workspace.isTrusted && workspace.getConfiguration('git').get<boolean>('enabled') !== false && !!extensions.getExtension('vscode.git');
	}

	/** Follows the open project: finds its repository and whether it is shared. */
	async projectChanged(): Promise<void> {
		const folder = this.host.projectFolder();
		if (!this.host.project() || !folder) {
			this.follow(undefined);
			this.shared = false;
			this.setup = undefined;
			this.prepared = undefined;
			this.post();
			return;
		}
		const shared = await readText(Uri.joinPath(folder, '.gitignore')).then(text => !!text?.includes('# >>> CloudForge'));
		const git = await this.git();
		const found = git && await this.findRepository(git, folder);
		if (this.host.projectFolder()?.toString() !== folder.toString()) {
			// Another project was opened meanwhile, and its own call follows it.
			return;
		}
		this.shared = shared;
		this.follow(found ? new ProjectRepository(found, folder.fsPath) : undefined);
		this.post();
		// The page can be open before the project has loaded, or stay open while another one is opened.
		if (this.panel && this.prepared !== folder.toString()) {
			await this.prepare();
		}
	}

	private async findRepository(git: GitApi, folder: Uri): Promise<GitApi['repositories'][number] | undefined> {
		const root = await git.getRepositoryRoot(folder).catch(() => null);
		return root ? git.getRepository(root) ?? await git.openRepository(root) ?? undefined : undefined;
	}

	private follow(repository: ProjectRepository | undefined): void {
		if (this.repository?.git === repository?.git && this.repository?.folder === repository?.folder) {
			this.updateStatus();
			return;
		}
		this.repositoryListener?.dispose();
		this.repository = repository;
		this.commit = repository?.git.state.HEAD?.commit;
		this.repositoryListener = (repository?.git as GitApi['repositories'][number] | undefined)?.state.onDidChange(() => {
			clearTimeout(this.stateTimer);
			this.stateTimer = setTimeout(() => void this.repositoryChanged(), 300);
		});
		this.updateStatus();
	}

	private async repositoryChanged(): Promise<void> {
		const commit = this.repository?.git.state.HEAD?.commit;
		this.updateStatus();
		// A version arrived by any route (this page, Source Control, a terminal): bring its layouts in.
		if (commit !== this.commit && !this.busy) {
			this.commit = commit;
			await this.bringInLayouts();
		}
		this.post();
	}

	private updateStatus(): void {
		const repository = this.shared ? this.repository : undefined;
		if (!repository?.remote()) {
			this.status.hide();
			return;
		}
		const sync = repository.sync();
		const { text } = describeSync(sync);
		const parts = [...(sync.behind ? [`$(arrow-down)${sync.behind}`] : []), ...(sync.changes + sync.ahead ? [`$(arrow-up)${sync.changes + sync.ahead}`] : [])];
		this.status.text = sync.conflicts ? `$(warning) ${l10n.t('Choose changes')}` : `$(repo) ${parts.length ? parts.join(' ') : l10n.t('Shared')}`;
		this.status.tooltip = l10n.t('Shared project: {0}', text);
		this.status.accessibilityInformation = { label: l10n.t('Shared project: {0}', text) };
		this.status.show();
	}

	private targets(): LayoutTarget[] {
		const project = this.host.project();
		return project ? project.architectures.filter(item => item.source === 'local').map(item => ({ workspaceId: project.workspaceId, architectureId: item.architectureId, name: item.displayName })) : [];
	}

	private async bringInLayouts(): Promise<void> {
		for (const target of this.targets()) {
			if (await this.host.layouts.bringIn(target)) {
				await this.host.reopenCanvas(target.architectureId);
			}
		}
	}

	/** Local architectures and their folders inside the project. */
	async architectures(folder: Uri): Promise<ArchitectureFolder[]> {
		const found: ArchitectureFolder[] = [];
		const parent = Uri.joinPath(folder, 'architectures');
		for (const [name, type] of await listFolder(parent)) {
			if (type === FileType.Directory) {
				const marker = parseJson(await readText(Uri.joinPath(parent, name, ARCHITECTURE_MARKER))) as { name?: unknown } | undefined;
				if (marker && typeof marker.name === 'string') {
					found.push({ name: marker.name, path: `architectures/${name}` });
				}
			}
		}
		for (const item of adoptedArchitectures(parseJson(await readText(Uri.joinPath(folder, PROJECT_MARKER))))) {
			if (!found.some(known => known.name === item.name)) {
				found.push(item);
			}
		}
		return found;
	}

	async architectureFolder(name: string): Promise<Uri | undefined> {
		const folder = this.host.projectFolder();
		const item = folder && (await this.architectures(folder)).find(candidate => candidate.name === name);
		return folder && item ? item.path ? Uri.joinPath(folder, ...item.path.split('/')) : folder : undefined;
	}

	/** Every file under a folder, with links and tool folders left out. */
	private async files(folder: Uri): Promise<FoundFile[]> {
		const found: FoundFile[] = [];
		const visit = async (directory: Uri, prefix: string): Promise<void> => {
			for (const [name, type] of await listFolder(directory)) {
				const file = prefix ? `${prefix}/${name}` : name;
				if (type === FileType.Directory) {
					if (!SKIPPED_FOLDERS.has(name) && file !== 'repos') {
						await visit(Uri.joinPath(directory, name), file);
					}
				} else if (type === FileType.File) {
					if (found.length >= MAX_FILES) {
						throw new ShareError(l10n.t('This project has more than {0} files, which is more than CloudForge can check for secrets.', MAX_FILES));
					}
					const uri = Uri.joinPath(directory, name);
					found.push({ file, uri, size: (await workspace.fs.stat(uri)).size });
				}
			}
		};
		await visit(folder, '');
		return found;
	}

	private async warningsIn(files: readonly FoundFile[]): Promise<SecretWarning[]> {
		const warnings: SecretWarning[] = [];
		for (const item of files) {
			if (item.size <= MAX_SCANNED_BYTES && !item.file.endsWith(`${LAYOUT_FOLDER}/${LAYOUT_FILE}`)) {
				const text = await readText(item.uri);
				if (text !== undefined && !text.includes('\u0000')) {
					warnings.push(...findSecrets(item.file, text));
				}
			}
		}
		return warnings.slice(0, 200);
	}

	private async scan(folder: Uri): Promise<ShareSetupView> {
		const project = this.host.project()!;
		const architectures = await this.architectures(folder);
		const all = await this.files(folder);
		const kept = all.flatMap(item => { const reason = keepLocalReason(item.file); return reason ? [{ file: item.file, reason }] : []; });
		const shared = all.filter(item => !keepLocalReason(item.file));
		const counts = new Map<string, number>();
		let otherFiles = 0;
		for (const item of shared) {
			const name = architectureOf(item.file, architectures);
			if (name) { counts.set(name, (counts.get(name) ?? 0) + 1); } else { otherFiles++; }
		}
		const warnings = await this.warningsIn(shared);
		const notes: string[] = [];
		const linked = project.architectures.filter(item => item.source === 'repository').length;
		if (linked) {
			notes.push(l10n.t('{0} linked from other repositories stay in those repositories. Others can clone them again from the Projects view.', linked === 1 ? l10n.t('1 architecture') : l10n.t('{0} architectures', linked)));
		}
		for (const item of shared.filter(candidate => candidate.file.endsWith('.code-workspace'))) {
			if (hasLocalPath(await readText(item.uri) ?? '')) {
				notes.push(l10n.t('{0} lists folders by their path on this computer. Others will see those paths, and the folders will not open for them.', item.file));
			}
		}
		let blocked: string | undefined;
		const repository = this.repository;
		if (repository?.isInsideLarger) {
			blocked = l10n.t('This project is one folder of a larger Git repository ({0}). Sharing it from here would publish everything in that repository, so use Source Control for the first share.', repository.git.rootUri.fsPath);
		} else if (repository?.git.state.HEAD?.commit) {
			// Sharing sends old versions too, where a deleted secret is still readable.
			for (const [pattern, what] of [['*.tfstate', l10n.t('Terraform state in earlier versions')], ['*.tfvars', l10n.t('variable values in earlier versions')], ['*.pem', l10n.t('a key in earlier versions')], ['*.pfx', l10n.t('a key in earlier versions')], ['*.key', l10n.t('a key in earlier versions')]] as const) {
				if ((await repository.git.log({ maxEntries: 1, path: pattern }).catch(() => [])).length) {
					warnings.push({ file: pattern, line: 0, what });
				}
			}
		}
		return {
			suggestedName: repositoryName(project.displayName),
			architectures: architectures.map(item => ({ name: item.name, files: counts.get(item.name) ?? 0 })),
			otherFiles, kept: kept.slice(0, 200), warnings, notes, blocked,
		};
	}

	// ----- GitHub -----

	private async gitHub(interactive: boolean): Promise<{ readonly api: GitHubApi; readonly login: string; readonly id: number; readonly name: string } | undefined> {
		let session: AuthenticationSession | undefined;
		try {
			session = await authentication.getSession('github', GITHUB_SCOPES, interactive ? { createIfNone: true } : { silent: true });
		} catch {
			if (interactive) {
				throw new ShareError(l10n.t('GitHub sign-in was not completed.'));
			}
		}
		if (!session) {
			this.login = undefined;
			return undefined;
		}
		const api = new GitHubApi(session.accessToken);
		const account = await api.account();
		if (this.login !== account.login) {
			this.login = account.login;
			this.owners = await api.organisations().catch(() => []);
			this.repositories = undefined;
		}
		return { api, ...account };
	}

	// ----- Actions -----

	private async run(label: string, work: () => Promise<string | void>): Promise<void> {
		if (this.busy) {
			return;
		}
		this.busy = label;
		this.error = this.notice = undefined;
		this.post();
		try {
			this.notice = await work() || undefined;
		} catch (error) {
			this.error = error instanceof ShareError || error instanceof GitHubError ? error.message : explainGitError(error);
			if (!this.panel) {
				void window.showErrorMessage(this.error);
			}
		} finally {
			this.busy = undefined;
			this.commit = this.repository?.git.state.HEAD?.commit;
			this.updateStatus();
			this.post();
		}
	}

	/** Before the project folder is read as a whole: open files, canvases and layouts are in it. */
	async savedToDisk(): Promise<boolean> {
		const folder = this.host.projectFolder();
		if (!folder || !await this.confirmUnsaved(folder)) {
			return false;
		}
		await this.writeLayouts();
		return true;
	}

	/** Unsaved text is not on disk, so it cannot be part of a version. Returns false to stop. */
	private async confirmUnsaved(folder: Uri): Promise<boolean> {
		const inProject = () => workspace.textDocuments.filter(document => document.isDirty && document.uri.scheme === 'file' && relativeTo(folder.fsPath, document.uri.fsPath) !== undefined);
		const canvases = this.targets().filter(target => this.host.hasUnsavedCanvas(target)).map(target => target.name);
		if (canvases.length) {
			throw new ShareError(l10n.t('{0} has canvas changes that are not saved yet. Press Save to Terraform on the canvas first, then try again.', canvases.join(', ')));
		}
		const dirty = inProject();
		if (!dirty.length) {
			return true;
		}
		const save = l10n.t('Save All');
		const choice = await window.showWarningMessage(dirty.length === 1 ? l10n.t('One open file has unsaved changes.') : l10n.t('{0} open files have unsaved changes.', dirty.length), { modal: true, detail: l10n.t('Only saved files can be shared.') }, save);
		if (choice !== save) {
			return false;
		}
		for (const document of dirty) {
			await document.save();
		}
		return inProject().length === 0;
	}

	private async ensureIdentity(repository: ProjectRepository): Promise<void> {
		const known = await repository.identity();
		if (known.name && known.email) {
			return;
		}
		const account = await this.gitHub(false).catch(() => undefined);
		const name = known.name || account?.name || await window.showInputBox({ title: l10n.t('Your name'), prompt: l10n.t('Shown beside the versions you share'), ignoreFocusOut: true, validateInput: value => value.trim() ? undefined : l10n.t('Enter a name.') });
		// GitHub's own private address: links versions to the account without publishing an email.
		const email = known.email || (account ? `${account.id}+${account.login}@users.noreply.github.com` : name && await window.showInputBox({ title: l10n.t('Your email'), prompt: l10n.t('Saved with your versions. Everyone who can open the project can see it.'), ignoreFocusOut: true, validateInput: value => /^\S+@\S+$/.test(value.trim()) ? undefined : l10n.t('Enter an email address.') }));
		if (!name || !email) {
			throw new ShareError(l10n.t('Git needs a name and email before it can save a version.'));
		}
		await repository.git.setConfig('user.name', name.trim());
		await repository.git.setConfig('user.email', email.trim());
	}

	/** The .gitignore block keeps secrets here, and marks the project as shared from CloudForge. */
	private async markShared(folder: Uri): Promise<void> {
		const gitignore = Uri.joinPath(folder, '.gitignore');
		await writeText(gitignore, mergeGitignore(await readText(gitignore)));
		this.shared = true;
	}

	private async writeLayouts(): Promise<void> {
		for (const target of this.targets()) {
			await this.host.layouts.write(target);
		}
	}

	private async share(message: Extract<SharePageMessage, { type: 'share' }>): Promise<string | void> {
		const project = this.host.project();
		const folder = this.host.projectFolder();
		const git = await this.git();
		if (!project || !folder || !git) {
			throw new ShareError(l10n.t('Open a CloudForge project first.'));
		}
		if (message.host !== 'github' && validateCloneUrl(message.address) !== undefined) {
			throw new ShareError(l10n.t('Paste the repository address, such as {0}.', GIT_HOSTS.find(host => host.id === message.host)?.example ?? 'https://…'));
		}
		if (message.host === 'github' && !isRepositoryName(message.name)) {
			throw new ShareError(l10n.t('Use letters, numbers, dots, dashes and underscores in the repository name.'));
		}
		if (!await this.confirmUnsaved(folder)) {
			return;
		}
		// Look again now: files may have changed since the page listed them.
		this.setup = await this.scan(folder);
		if (this.setup.blocked) {
			throw new ShareError(this.setup.blocked);
		}
		if (this.setup.warnings.length && !message.confirmed) {
			throw new ShareError(l10n.t('Check the lines that look like secrets first.'));
		}
		const account = message.host === 'github' ? await this.gitHub(true) : undefined;

		await this.markShared(folder);
		await this.writeLayouts();

		if (!this.repository) {
			const created = await git.init(folder, { defaultBranch: 'main' });
			if (!created) {
				throw new ShareError(l10n.t('Git could not start in this folder.'));
			}
			this.follow(new ProjectRepository(created, folder.fsPath));
		}
		const repository = this.repository!;
		await this.ensureIdentity(repository);

		// The repository is made last, so a problem on this computer never leaves an empty one behind.
		const planned = message.host === 'github' ? `https://github.com/${message.owner || account!.login}/${message.name}.git` : message.address;
		const readme = Uri.joinPath(folder, 'README.md');
		if (await readText(readme) === undefined) {
			await writeText(readme, projectReadme(project.displayName, await this.architectures(folder), planned));
		}
		await this.host.beforeShare(planned);
		await repository.saveVersion(l10n.t('Share {0} from CloudForge', project.displayName));
		const address = account
			? (await account.api.createRepository({ owner: message.owner || account.login, login: account.login, name: message.name, description: l10n.t('{0}: cloud architecture designed in CloudForge', project.displayName), isPrivate: message.isPrivate })).cloneUrl
			: message.address;
		await repository.git.addRemote('origin', address);
		try {
			await repository.send();
		} catch (error) {
			if (account) {
				// The new repository is there and connected; sending again from the page finishes the job.
				throw error;
			}
			await repository.git.removeRemote('origin').catch(() => undefined);
			await repository.git.status();
			throw /rejected|fetch first/i.test(`${(error as { stderr?: unknown }).stderr ?? ''}${(error as Error).message}`) ? new ShareError(l10n.t('That repository already has files in it. Make an empty one, without a README, and paste its address.')) : error;
		}
		this.checked = Date.now();
		return l10n.t('{0} is shared. Send people the invite text below so they can open it.', project.displayName);
	}

	private requireRepository(): { readonly repository: ProjectRepository; readonly folder: Uri; readonly remote: { readonly name: string; readonly url: string } } {
		const folder = this.host.projectFolder();
		const remote = this.repository?.remote();
		if (!this.repository || !folder || !remote) {
			throw new ShareError(l10n.t('Share this project first.'));
		}
		return { repository: this.repository, folder, remote };
	}

	/** Saves changed files as a version after the same secret check the first share had. */
	private async saveVersion(note: string): Promise<'saved' | 'nothing' | 'cancelled'> {
		const { repository, folder } = this.requireRepository();
		if (!await this.confirmUnsaved(folder)) {
			return 'cancelled';
		}
		if (!this.shared) {
			// Connected to a Git host outside CloudForge: from the first version sent here, diagrams travel too.
			await this.markShared(folder);
		}
		await this.writeLayouts();
		await repository.git.status();
		if (repository.sync().conflicts) {
			throw new ShareError(l10n.t('Choose which version to keep for each file first.'));
		}
		const changes = repository.changes();
		const found: FoundFile[] = [];
		for (const change of changes) {
			const uri = Uri.file(change.fsPath);
			const size = await workspace.fs.stat(uri).then(stat => stat.size, () => undefined);
			if (size !== undefined) {
				found.push({ file: change.file, uri, size });
			}
		}
		const warnings = await this.warningsIn(found);
		if (warnings.length) {
			const go = l10n.t('Share Anyway');
			const look = l10n.t('Show Me');
			const choice = await window.showWarningMessage(l10n.t('These changes look like they hold secrets.'), { modal: true, detail: warnings.slice(0, 8).map(item => l10n.t('{0}, line {1}: {2}', item.file, item.line, item.what)).join('\n') }, look, go);
			if (choice === look) {
				await this.openFile(folder, warnings[0].file, warnings[0].line);
			}
			if (choice !== go) {
				return 'cancelled';
			}
		}
		await this.ensureIdentity(repository);
		return await repository.saveVersion(note || defaultVersionNote(changes.map(change => change.file), await this.architectures(folder))) ? 'saved' : 'nothing';
	}

	private async getLatest(): Promise<string | void> {
		const { repository, folder } = this.requireRepository();
		if (repository.git.state.mergeChanges.length === 0 && !await this.confirmUnsaved(folder)) {
			return;
		}
		if (this.shared && !await repository.isMerging()) {
			// A move made a moment ago is still waiting to be written; it belongs to this side.
			await this.writeLayouts();
		}
		await repository.git.status();
		if (repository.sync().conflicts) {
			throw new ShareError(l10n.t('Choose which version to keep for each file first.'));
		}
		if (repository.sync().changes && !await repository.isMerging()) {
			const save = l10n.t('Save Mine and Get Latest');
			const choice = await window.showInformationMessage(l10n.t('You have changes that are not in a version yet.'), { modal: true, detail: l10n.t('CloudForge saves them as a version on this computer first, so nothing is lost. They are not shared until you choose Share version.') }, save);
			if (choice !== save || await this.saveVersion('') === 'cancelled') {
				return;
			}
		}
		if (await repository.isMerging()) {
			if (!await repository.finishMerge()) {
				throw new ShareError(l10n.t('Choose which version to keep for each file first.'));
			}
			await this.afterUpdate();
			return l10n.t('Both sets of changes are combined. Choose Share version to send the result.');
		}
		await this.ensureIdentity(repository);
		const result = await repository.getLatest();
		this.checked = Date.now();
		if (result === 'updated') {
			await this.afterUpdate();
			return l10n.t('You now have the latest version.');
		}
		return result === 'upToDate' ? l10n.t('You already have the latest version.') : undefined;
	}

	private async afterUpdate(): Promise<void> {
		await this.host.refreshProject();
		await this.bringInLayouts();
	}

	private async shareVersion(note: string): Promise<string | void> {
		const { repository } = this.requireRepository();
		await repository.git.status();
		if (await repository.isMerging()) {
			// Combined in the merge editor or Source Control: finish that first, whole, as its own version.
			if (!await repository.finishMerge()) {
				throw new ShareError(l10n.t('Choose which version to keep for each file first.'));
			}
			await this.afterUpdate();
		}
		if (await this.saveVersion(note) === 'cancelled') {
			return;
		}
		await repository.check();
		if (repository.sync().behind || !repository.git.state.HEAD?.upstream) {
			const result = await repository.getLatest();
			if (result === 'conflicts') {
				return l10n.t('Your version is saved here. Someone changed the same files, so choose which to keep and then share.');
			}
			if (result === 'updated') {
				await this.afterUpdate();
			}
		}
		await repository.send();
		this.checked = Date.now();
		void this.panel?.webview.postMessage({ type: 'clear', keys: ['note'] });
		return l10n.t('Your version is shared.');
	}

	private async propose(note: string): Promise<string | void> {
		const { repository, remote } = this.requireRepository();
		const from = repository.git.state.HEAD?.name;
		if (!from) {
			throw new ShareError(l10n.t('Go back to a named branch in Source Control first.'));
		}
		if (await repository.isMerging()) {
			throw new ShareError(l10n.t('Finish combining the two versions first, then suggest your changes.'));
		}
		const target = repository.git.state.HEAD?.upstream?.name ?? from;
		const unsent = repository.sync().ahead > 0;
		const title = note.split('\n')[0].trim() || await window.showInputBox({ title: l10n.t('Suggest changes'), prompt: l10n.t('A short title for your suggestion'), ignoreFocusOut: true });
		if (!title?.trim()) {
			return;
		}
		const branch = `${branchName(title)}-${randomBytes(2).toString('hex')}`;
		await repository.git.createBranch(branch, true);
		await repository.git.status();
		let saved: 'saved' | 'nothing' | 'cancelled' = 'cancelled';
		try {
			saved = await this.saveVersion(note || title);
		} finally {
			// Nothing to suggest, or it could not be saved: leave no empty branch, and nobody standing on it.
			if (saved === 'cancelled' || (saved === 'nothing' && !unsent)) {
				await repository.git.checkout(from);
				await repository.git.deleteBranch(branch, true).catch(() => undefined);
				await repository.git.status();
			}
		}
		if (saved === 'cancelled') {
			return;
		}
		if (saved === 'nothing' && !unsent) {
			throw new ShareError(l10n.t('There are no changes to suggest yet.'));
		}
		await this.context.workspaceState.update(SUGGESTION_KEY, { branch, from });
		await repository.send();
		void this.panel?.webview.postMessage({ type: 'clear', keys: ['note'] });
		const page = proposePage(remote.url, branch, target);
		// The suggestion is already sent, so a browser that stays closed is not a failure.
		const opened = !!page && await env.openExternal(Uri.parse(page, true)).then(value => value, () => false);
		return opened
			? l10n.t('Your suggestion is sent. Finish it in the browser page that opened. You are looking at your suggestion until you go back to {0}.', from)
			: l10n.t('Your suggestion is sent as {0}. Open the repository page to ask for it to be added. You are looking at your suggestion until you go back to {1}.', branch, from);
	}

	private suggestionFrom(): string | undefined {
		const saved = this.context.workspaceState.get<{ branch: string; from: string }>(SUGGESTION_KEY);
		return saved && saved.branch === this.repository?.git.state.HEAD?.name ? saved.from : undefined;
	}

	private async backToMain(): Promise<string | void> {
		const { repository, folder } = this.requireRepository();
		const from = this.suggestionFrom();
		if (!from || !await this.confirmUnsaved(folder)) {
			return;
		}
		await this.writeLayouts();
		await repository.git.status();
		if (repository.sync().changes) {
			throw new ShareError(l10n.t('Share the changes in this suggestion first, so they are not lost.'));
		}
		const { name: branch, upstream } = repository.git.state.HEAD ?? {};
		const sent = !!upstream && repository.sync().ahead === 0;
		await repository.git.checkout(from);
		await repository.git.status();
		await this.afterUpdate();
		return sent
			? l10n.t('You are back on {0}. Your suggestion is still on the Git host.', from)
			: l10n.t('You are back on {0}. Your suggestion was not sent; it is kept on this computer in the branch {1}.', from, branch ?? '');
	}

	private async resolve(file: string, choice: 'mine' | 'theirs' | 'editor'): Promise<string | void> {
		const { repository } = this.requireRepository();
		const change = repository.changes().find(item => item.conflict && item.file === file);
		if (!change) {
			return;
		}
		const uri = Uri.file(change.fsPath);
		if (choice === 'editor') {
			await commands.executeCommand('git.openMergeEditor', uri);
			return l10n.t('Combine the two versions in the editor, choose Complete Merge, then come back and choose Continue.');
		}
		const content = (await repository.sides(change))[choice];
		if (!content) {
			await workspace.fs.delete(uri).then(undefined, () => undefined);
		} else {
			await workspace.fs.writeFile(uri, content);
		}
		await repository.git.add([change.fsPath]);
		await repository.git.status();
		if (!repository.sync().conflicts && await repository.isMerging()) {
			return this.getLatest();
		}
	}

	private async openFile(folder: Uri, file: string, line?: number): Promise<void> {
		const editor = await window.showTextDocument(Uri.joinPath(folder, ...file.split('/')), { preview: true, viewColumn: ViewColumn.Beside });
		if (line) {
			const range = editor.document.lineAt(Math.min(line, editor.document.lineCount) - 1).range;
			editor.revealRange(range);
		}
	}

	// ----- Opening shared projects -----

	async openRepository(address?: string): Promise<void> {
		if (!address) {
			this.show('open');
			return;
		}
		await this.run(l10n.t('Getting the project…'), async () => {
			const url = sanitizeRemoteUrl(address) ?? sanitizeRemoteUrl(`https://${address}`);
			if (!url) {
				throw new ShareError(l10n.t('Paste a repository address, such as https://github.com/someone/project.'));
			}
			if (!await ensureGit()) {
				return;
			}
			const parent = await this.projectsFolder();
			const picked = (await window.showOpenDialog({ title: l10n.t('Where should CloudForge keep this project?'), openLabel: l10n.t('Keep It Here'), canSelectFiles: false, canSelectFolders: true, canSelectMany: false, defaultUri: parent }))?.[0];
			if (!picked) {
				return;
			}
			const cloned = await commands.executeCommand<string | undefined>('git.clone', url, picked.fsPath, { postCloneAction: 'none', returnRepositoryPath: true });
			if (!cloned) {
				throw new ShareError(l10n.t('The project was not downloaded. Check the address, and that your account may open it.'));
			}
			const target = await this.projectIn(Uri.file(cloned));
			if (target) {
				await this.host.openTarget(target, l10n.t('Open shared project'));
			}
		});
	}

	private async projectsFolder(): Promise<Uri> {
		const documents = Uri.joinPath(Uri.file(homedir()), 'Documents');
		const projects = Uri.joinPath(documents, 'CloudForge');
		for (const candidate of [projects, documents]) {
			if (await workspace.fs.stat(candidate).then(() => true, () => false)) {
				return candidate;
			}
		}
		return Uri.file(homedir());
	}

	/** What to open in a downloaded repository: its project, one of several, or the folder itself. */
	private async projectIn(folder: Uri): Promise<Uri | undefined> {
		const found: Uri[] = [];
		const visit = async (directory: Uri, depth: number): Promise<void> => {
			const entries = await listFolder(directory);
			if (entries.some(([name]) => name === PROJECT_MARKER)) {
				found.push(directory);
				return;
			}
			if (depth < 3) {
				for (const [name, type] of entries.slice(0, 500)) {
					if (type === FileType.Directory && !name.startsWith('.') && !SKIPPED_FOLDERS.has(name) && found.length < 50) {
						await visit(Uri.joinPath(directory, name), depth + 1);
					}
				}
			}
		};
		await visit(folder, 0);
		let chosen = found[0] ?? folder;
		if (found.length > 1) {
			const picked = await window.showQuickPick(found.map(uri => ({ label: uri.path.split('/').pop() ?? uri.fsPath, description: relativeTo(folder.fsPath, uri.fsPath), uri })), { title: l10n.t('This repository holds several projects'), placeHolder: l10n.t('Which one do you want to open?'), ignoreFocusOut: true });
			if (!picked) {
				return undefined;
			}
			chosen = picked.uri;
		}
		const workspaceFile = pickProjectWorkspaceEntry(await listFolder(chosen), FileType.File);
		return workspaceFile && found.length ? Uri.joinPath(chosen, workspaceFile) : chosen;
	}

	// ----- Sharing one architecture -----

	/** Puts one architecture in its own GitHub repository, as a small project others can open. */
	async shareArchitecture(name: string): Promise<void> {
		const root = this.host.projectFolder();
		const folder = await this.architectureFolder(name);
		const target = this.targets().find(item => item.name === name);
		if (!root || !folder || !target) {
			void window.showInformationMessage(l10n.t('This architecture lives in another repository. Share it from there.'));
			return;
		}
		await this.run(l10n.t('Sharing {0}…', name), async () => {
			if (!await this.confirmUnsaved(root)) {
				return;
			}
			// An architecture kept in the project's own folder has the others below it. Those stay out.
			const siblings = folder.toString() === root.toString() ? await this.architectures(root) : [];
			const all = (await this.files(folder)).filter(item => !siblings.length || architectureOf(item.file, siblings) === name);
			const files = all.filter(item => !keepLocalReason(item.file) && item.file !== `${LAYOUT_FOLDER}/${LAYOUT_FILE}`);
			const warnings = await this.warningsIn(files);
			const outside = [...new Set((await Promise.all(files.filter(item => /\.(tf|tofu)$/i.test(item.file)).map(async item => outsideModules(await readText(item.uri) ?? '')))).flat())];
			if (warnings.length || outside.length) {
				const go = l10n.t('Share Anyway');
				const detail = [
					...warnings.slice(0, 8).map(item => l10n.t('{0}, line {1}: {2}', item.file, item.line, item.what)),
					...outside.slice(0, 4).map(source => l10n.t('Uses a module outside this architecture, which will be missing: {0}', source)),
				].join('\n');
				if (await window.showWarningMessage(warnings.length ? l10n.t('{0} looks like it holds secrets.', name) : l10n.t('{0} uses files from elsewhere in this project.', name), { modal: true, detail }, go) !== go) {
					return;
				}
			}
			if (files.length > MAX_SHARED_FILES || files.reduce((sum, item) => sum + item.size, 0) > MAX_SHARED_BYTES) {
				throw new ShareError(l10n.t('This architecture is too large to share on its own. Share the whole project instead.'));
			}
			const account = (await this.gitHub(true))!;
			const known = this.context.workspaceState.get<Record<string, { fullName: string; commit: string }>>(ARCHITECTURE_REPOS_KEY, {});
			const earlier = known[name];
			let repo: GitHubRepo | undefined;
			let isNew = false;
			if (earlier) {
				const update = { label: `$(repo-push) ${l10n.t('Update {0}', earlier.fullName)}`, detail: l10n.t('Adds a new version. Earlier versions are kept.'), fresh: false };
				const fresh = { label: `$(add) ${l10n.t('Share to a new repository')}`, fresh: true };
				const picked = await window.showQuickPick([update, fresh], { title: l10n.t('Share {0}', name), ignoreFocusOut: true });
				if (!picked) {
					return;
				}
				repo = picked.fresh ? undefined : await account.api.repository(earlier.fullName);
			}
			if (!repo) {
				const repoName = await window.showInputBox({ title: l10n.t('Share {0} on GitHub', name), prompt: l10n.t('Repository name, created under {0}', account.login), value: repositoryName(name), ignoreFocusOut: true, validateInput: value => isRepositoryName(value.trim()) ? undefined : l10n.t('Use letters, numbers, dots, dashes and underscores.') });
				const who = repoName && await window.showQuickPick([
					{ label: `$(lock) ${l10n.t('Private')}`, description: l10n.t('Only you and people you invite'), isPrivate: true },
					{ label: `$(globe) ${l10n.t('Public')}`, description: l10n.t('Anyone on the internet'), isPrivate: false },
				], { title: l10n.t('Who can see it?'), ignoreFocusOut: true });
				if (!repoName || !who) {
					return;
				}
				repo = await account.api.createRepository({ owner: account.login, login: account.login, name: repoName.trim(), description: l10n.t('{0}: cloud architecture designed in CloudForge', name), isPrivate: who.isPrivate, starter: true });
				isNew = true;
			}
			const parent = await account.api.head(repo);
			if (!isNew && parent !== earlier?.commit) {
				const replace = l10n.t('Replace With Mine');
				if (await window.showWarningMessage(l10n.t('{0} was changed on GitHub since you last shared it.', repo.fullName), { modal: true, detail: l10n.t('Your version becomes the latest one. The other changes stay in its history.') }, replace) !== replace) {
					return;
				}
			}
			const base = `architectures/${repositorySafeFolder(name)}`;
			const upload = new Map<string, Uint8Array>();
			for (const item of files) {
				// A project whose own folder is the architecture has project files here too; new ones are written below.
				if (item.file !== PROJECT_MARKER && item.file !== '.gitignore' && !item.file.endsWith('.code-workspace')) {
					upload.set(`${base}/${item.file}`, await workspace.fs.readFile(item.uri));
				}
			}
			const encode = (text: string) => new TextEncoder().encode(text);
			const marker = `${JSON.stringify({ formatVersion: 1, name }, null, 2)}\n`;
			if (!upload.has(`${base}/${ARCHITECTURE_MARKER}`)) {
				upload.set(`${base}/${ARCHITECTURE_MARKER}`, encode(marker));
			}
			const layout = this.host.layouts.fileFor(target);
			if (layout) {
				upload.set(`${base}/${LAYOUT_FOLDER}/${LAYOUT_FILE}`, encode(layout));
			}
			upload.set(PROJECT_MARKER, encode(marker));
			upload.set(`${repositorySafeFolder(name)}.code-workspace`, encode(`${JSON.stringify({ folders: [{ path: '.' }] }, null, '\t')}\n`));
			upload.set('.gitignore', encode(mergeGitignore(undefined)));
			upload.set('README.md', encode(projectReadme(name, [{ name, path: base }], repo.cloneUrl)));
			const shared: SharedFile[] = [...upload].map(([path, bytes]) => ({ path, bytes }));
			const commit = await account.api.replaceFiles(repo, parent, shared, isNew ? l10n.t('Share {0} from CloudForge', name) : l10n.t('Update {0} from CloudForge', name));
			await this.context.workspaceState.update(ARCHITECTURE_REPOS_KEY, { ...known, [name]: { fullName: repo.fullName, commit } });
			const { webUrl, cloneUrl } = repo;
			const copy = l10n.t('Copy Invite Text');
			const open = l10n.t('Open on GitHub');
			void window.showInformationMessage(l10n.t('{0} is shared in {1}.', name, repo.fullName), copy, open).then(async choice => {
				if (choice === copy) {
					await this.copyInvite(name, cloneUrl);
				} else if (choice === open) {
					await env.openExternal(Uri.parse(webUrl, true));
				}
			});
		});
	}

	private async copyInvite(name: string, address: string): Promise<void> {
		await env.clipboard.writeText(inviteText(name, address, openLink(env.uriScheme, this.context.extension.id, address)));
	}

	// ----- The page -----

	show(tab: 'project' | 'open' = 'project'): void {
		this.tab = tab;
		if (this.panel) {
			this.panel.reveal();
			this.post();
			return;
		}
		const panel = window.createWebviewPanel('cloudforge.share', l10n.t('Share Project'), ViewColumn.Active, { enableScripts: true, localResourceRoots: [] });
		panel.iconPath = Uri.joinPath(this.context.extensionUri, 'resources', 'share', 'share-mark-purple.svg');
		this.panel = panel;
		panel.webview.html = buildSharePage({ nonce: randomBytes(16).toString('base64'), cspSource: panel.webview.cspSource });
		const messages = panel.webview.onDidReceiveMessage(value => {
			const message = parseSharePageMessage(value);
			if (message) {
				void this.handle(message);
			}
		});
		const visible = panel.onDidChangeViewState(() => { if (panel.visible) { this.post(); } });
		panel.onDidDispose(() => {
			messages.dispose();
			visible.dispose();
			this.panel = undefined;
			this.error = this.notice = undefined;
		});
	}

	private async handle(message: SharePageMessage): Promise<void> {
		const folder = this.host.projectFolder();
		switch (message.type) {
			case 'ready':
				this.prepared = undefined;
				await this.projectChanged();
				if (!this.prepared) { await this.prepare(); }
				break;
			case 'rescan':
				this.setup = undefined;
				await this.prepare();
				break;
			case 'tab': this.tab = message.tab; this.error = this.notice = undefined; this.post(); break;
			case 'installGit': await ensureGit(); await this.projectChanged(); break;
			case 'signIn': await this.run(l10n.t('Waiting for GitHub sign-in…'), async () => { await this.gitHub(true); }); break;
			case 'listRepositories':
				await this.run(l10n.t('Reading your repositories…'), async () => { this.repositories = await (await this.gitHub(true))!.api.repositories(); });
				break;
			case 'newRepositoryPage': {
				const page = newRepositoryPage(message.host, message.name);
				if (page) { await env.openExternal(Uri.parse(page, true)); }
				break;
			}
			case 'share': await this.run(l10n.t('Sharing the project…'), () => this.share(message)); break;
			case 'shareVersion': await this.run(l10n.t('Sharing your version…'), () => this.shareVersion(message.note)); break;
			case 'propose': await this.run(l10n.t('Sending your suggestion…'), () => this.propose(message.note)); break;
			case 'getLatest': await this.run(l10n.t('Getting the latest version…'), () => this.getLatest()); break;
			case 'check':
				await this.run(l10n.t('Checking for newer versions…'), async () => { await this.requireRepository().repository.check(); this.checked = Date.now(); });
				break;
			case 'backToMain': await this.run(l10n.t('Going back…'), () => this.backToMain()); break;
			case 'resolve': await this.run(l10n.t('Keeping your choice…'), () => this.resolve(message.file, message.choice)); break;
			case 'cancelMerge':
				await this.run(l10n.t('Going back…'), async () => { const { repository } = this.requireRepository(); await repository.git.mergeAbort(); await repository.git.status(); await this.afterUpdate(); return l10n.t('Your version is as it was before.'); });
				break;
			case 'openFile': if (folder) { await this.openFile(folder, message.file, message.line); } break;
			case 'openChange': if (folder) { await commands.executeCommand('git.openChange', Uri.joinPath(folder, ...message.file.split('/'))); } break;
			case 'openVersion':
				if (this.repository) { await this.showVersion(message.id); }
				break;
			case 'showHistory': await commands.executeCommand('cloudforge.showGitHistory'); break;
			case 'invite':
				await this.run(l10n.t('Sending the invite…'), async () => {
					const repo = gitHubRepository(this.requireRepository().remote.url);
					if (!repo) { throw new ShareError(l10n.t('Invite people from the repository page.')); }
					await (await this.gitHub(true))!.api.invite(`${repo.owner}/${repo.name}`, message.login, message.canEdit);
					void this.panel?.webview.postMessage({ type: 'clear', keys: ['login'] });
					return l10n.t('GitHub sent {0} an invitation. They accept it, then open the project with the invite text.', message.login);
				});
				break;
			case 'copyInvite':
				await this.run(l10n.t('Copying…'), async () => { await this.copyInvite(this.host.project()?.displayName ?? '', this.requireRepository().remote.url); return l10n.t('The invite text is on your clipboard.'); });
				break;
			case 'openWeb': case 'openPeople': {
				const remote = this.repository?.remote();
				const page = remote && (message.type === 'openWeb' ? webPageOf(remote.url) : peoplePage(remote.url));
				if (page) { await env.openExternal(Uri.parse(page, true)); }
				break;
			}
			case 'openRepository': await this.openRepository(message.address); break;
			case 'newProject': await commands.executeCommand('cloudforge.createProject'); break;
		}
	}

	private async showVersion(id: string): Promise<void> {
		const root = Uri.file(this.repository!.git.rootUri.fsPath);
		// The built-in Git history opens the same commit when it is on; Source Control's view is the fallback.
		await commands.executeCommand('git.viewCommit', root, id).then(undefined, () => commands.executeCommand('workbench.view.scm'));
	}

	/** First look when the page opens: sign-in already there, what would be shared, or newer versions. */
	private async prepare(): Promise<void> {
		const folder = this.host.projectFolder();
		// Set before the first wait: a project loads in several steps, and each one would look again.
		this.prepared = folder?.toString();
		await this.gitHub(false).catch(() => undefined);
		this.post();
		if (!folder || !this.host.project() || !await this.git()) {
			this.prepared = undefined;
			return;
		}
		if (this.repository?.remote()) {
			await this.run(l10n.t('Checking for newer versions…'), async () => { await this.repository!.check(); this.checked = Date.now(); });
		} else {
			try {
				this.setup = await this.scan(folder);
			} catch (error) {
				this.error = error instanceof ShareError ? error.message : l10n.t('CloudForge could not read this project.');
			}
			this.post();
		}
	}

	private post(): void {
		if (this.panel?.visible) {
			void this.pageState().then(state => this.panel?.webview.postMessage(state));
		}
	}

	private async pageState(): Promise<SharePageState> {
		const git = await this.git();
		return {
			type: 'state', tab: this.tab, hosts: GIT_HOSTS, owners: this.owners, login: this.login, repositories: this.repositories,
			projectName: this.host.project()?.displayName,
			git: git ? 'ready' : this.isMissingGit() ? 'missing' : 'off',
			setup: this.setup, shared: await this.sharedView(),
			busy: this.busy, error: this.error, notice: this.notice,
		};
	}

	private async sharedView(): Promise<SharedView | undefined> {
		const repository = this.repository;
		const remote = repository?.remote();
		const folder = this.host.projectFolder();
		if (!repository || !remote || !folder) {
			return undefined;
		}
		const architectures = await this.architectures(folder);
		const { text, next } = describeSync(repository.sync());
		const host = hostOfRemote(remote.url);
		const log = repository.git.state.HEAD?.commit ? await repository.git.log({ maxEntries: 8, ...(repository.isInsideLarger ? { path: folder.fsPath } : {}) }).catch(() => []) : [];
		return {
			address: webPageOf(remote.url) ?? sanitizeRemoteUrl(remote.url) ?? '',
			hostLabel: host === 'other' ? l10n.t('your Git server') : GIT_HOSTS.find(item => item.id === host)!.label,
			isGitHub: gitHubRepository(remote.url) !== undefined,
			branch: repository.git.state.HEAD?.name ?? '', mainBranch: this.suggestionFrom(),
			status: text, next,
			changes: repository.changes().slice(0, 200).map(change => ({ file: change.file, label: describeFile(change.file), architecture: architectureOf(change.file, architectures), conflict: change.conflict })),
			versions: log.map(item => ({ id: item.hash, note: item.message.split('\n')[0].slice(0, 200), by: item.authorName ?? '', when: item.authorDate ? relativeTime(item.authorDate.toISOString(), Date.now()) ?? '' : '' })),
			checked: this.checked ? l10n.t('Checked {0}', relativeTime(new Date(this.checked).toISOString(), Date.now()) ?? '') : undefined,
		};
	}

	dispose(): void {
		clearTimeout(this.stateTimer);
		this.repositoryListener?.dispose();
		this.panel?.dispose();
		for (const item of this.disposables) {
			item.dispose();
		}
	}
}

/** The architecture's display name is already a safe folder name; this guards names set up in place. */
function repositorySafeFolder(name: string): string {
	return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/[. ]+$/, '') || 'architecture';
}

async function listFolder(folder: Uri): Promise<[string, FileType][]> {
	return workspace.fs.readDirectory(folder).then(entries => entries.sort(([a], [b]) => a.localeCompare(b)), () => []);
}

async function readText(uri: Uri): Promise<string | undefined> {
	return workspace.fs.readFile(uri).then(bytes => new TextDecoder().decode(bytes), () => undefined);
}

async function writeText(uri: Uri, text: string): Promise<void> {
	await workspace.fs.writeFile(uri, new TextEncoder().encode(text));
}

function parseJson(text: string | undefined): unknown {
	try {
		return text === undefined ? undefined : JSON.parse(text);
	} catch {
		return undefined;
	}
}
