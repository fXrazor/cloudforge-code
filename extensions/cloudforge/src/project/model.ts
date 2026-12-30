/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pure Stage 2 project logic: parsers for service results, clone URL rules, and naming.
// No runtime `vscode` import, so `node --test` can load it directly.
// Contract: CloudForge docs/protocol/cloudforge-service-v1.md, "Stage 2: projects with repositories".

export type RepositoryStatus = 'available' | 'notInWorkspace' | 'missing' | 'changed';

export interface ProjectRepository {
	readonly repositoryId: string;
	readonly displayName: string;
	readonly location: 'project' | 'external';
	readonly status: RepositoryStatus;
	readonly workspaceFolderIndex?: number;
	readonly remote?: string;
}

export interface ProjectArchitecture {
	readonly architectureId: string;
	readonly displayName: string;
	readonly source: 'local' | 'repository';
	readonly adoptedRoot?: readonly string[];
	readonly repositoryId?: string;
}

export interface ProjectResult {
	readonly workspaceId: string;
	readonly displayName: string;
	readonly hasWorkspaceFile: boolean;
	readonly repositories: readonly ProjectRepository[];
	readonly architectures: readonly ProjectArchitecture[];
	readonly unimportedFolders: readonly number[];
	readonly importedArchitectureIds: readonly string[];
}

/**
 * The architecture a file on disk belongs to: the one whose folder under `<project>/architectures/`
 * holds it, or the only architecture linked to the repository that holds it. Undefined when the
 * file is in neither place, or when a repository has several architectures and the path cannot
 * tell them apart. `repositoryFolder` gives the open folder of a repository, by workspace index.
 */
export function architectureForFile(
	filePath: string,
	project: Pick<ProjectResult, 'architectures' | 'repositories'>,
	projectFolder: string | undefined,
	repositoryFolder: (workspaceFolderIndex: number) => string | undefined
): ProjectArchitecture | undefined {
	const parts = (value: string) => value.split(/[\\/]/).filter(Boolean);
	const file = parts(filePath);
	/** The file's path below `folder`, or undefined when it is not inside. Case is ignored, as on Windows. */
	const below = (folder: string): readonly string[] | undefined => {
		const base = parts(folder);
		return base.length < file.length && base.every((part, index) => part.toLowerCase() === file[index].toLowerCase())
			? file.slice(base.length) : undefined;
	};
	const inProject = projectFolder === undefined ? undefined : below(projectFolder);
	if (inProject) {
		const adopted = project.architectures.filter(item => item.source === 'local' && item.adoptedRoot
			&& item.adoptedRoot.length === inProject.length - 1
			&& item.adoptedRoot.every((part, i) => part.toLowerCase() === inProject[i].toLowerCase()));
		if (adopted.length) {
			return adopted.length === 1 ? adopted[0] : undefined;
		}
	}
	if (inProject && inProject.length > 2 && inProject[0].toLowerCase() === 'architectures') {
		const local = project.architectures.filter(item => item.source === 'local' && !item.adoptedRoot);
		return local.find(item => item.displayName === inProject[1])
			?? local.find(item => item.displayName.toLowerCase() === inProject[1].toLowerCase());
	}
	for (const repository of project.repositories) {
		const folder = repository.workspaceFolderIndex === undefined ? undefined : repositoryFolder(repository.workspaceFolderIndex);
		if (folder !== undefined && below(folder)) {
			const linked = project.architectures.filter(item => item.source === 'repository' && item.repositoryId === repository.repositoryId);
			if (linked.length > 0) {
				return linked.length === 1 ? linked[0] : undefined;
			}
		}
	}
	return undefined;
}

/** Repositories the project uses that this window cannot read yet, and that CloudForge can open or download. */
export function neededRepositories(project: Pick<ProjectResult, 'repositories'>): readonly ProjectRepository[] {
	return project.repositories.filter(item => item.status === 'notInWorkspace' || item.status === 'missing' && item.remote !== undefined);
}

export type FindingCode = 'TFVARS_FILE' | 'STATE_FILE' | 'PROVIDER_CACHE' | 'SENSITIVE_LITERAL';

export interface Finding {
	readonly code: FindingCode;
	/** Repository-relative path with `/` separators. */
	readonly file: string;
	readonly line?: number;
}

export interface RootCandidate {
	readonly candidateId: string;
	readonly displayName: string;
	readonly rootPath: readonly string[];
	readonly imported: boolean;
}

export interface Inspection {
	readonly inspectionId: string;
	readonly displayName: string;
	readonly terraformRoots: readonly RootCandidate[];
	readonly findings: readonly Finding[];
	readonly truncated: boolean;
}

export interface CreatedProject {
	readonly folderName: string;
	readonly workspaceFileName: string;
	/** A `file:` URI string added by the broker. */
	readonly workspaceFile: string;
}

export type GitInstallStatus = 'installed' | 'wingetMissing' | 'failed' | 'cancelled';

export type CloneProvider = 'github' | 'gitlab' | 'bitbucket' | 'url';

export type ProjectWindowPreference = 'ask' | 'newWindow' | 'currentWindow';

export function parseProjectWindowPreference(value: unknown): ProjectWindowPreference {
	if (value === 'newWindow' || value === 'currentWindow' || value === 'ask') {
		return value;
	}
	return 'ask';
}

/**
 * Decides whether opening or creating a project should reuse the current window, open a new window,
 * or ask the user. An empty window is always reused directly.
 */
export function resolveProjectWindowOpenAction(
	preference: ProjectWindowPreference,
	hasOpenWorkspace: boolean
): 'newWindow' | 'currentWindow' | 'ask' {
	if (!hasOpenWorkspace) {
		return 'currentWindow';
	}
	return preference;
}

/**
 * When a user selects a CloudForge project directory containing a single `.code-workspace` file,
 * returns that file name so the new window opens the full multi-repo workspace immediately.
 */
export function pickProjectWorkspaceEntry(
	entries: readonly (readonly [string, number])[],
	fileTypeFile: number
): string | undefined {
	const matches = entries.filter(([name, type]) => type === fileTypeFile && name.toLowerCase().endsWith('.code-workspace'));
	return matches.length === 1 ? matches[0][0] : undefined;
}

const MAX_ITEMS = 1024;
const findingCodes: ReadonlySet<string> = new Set<FindingCode>(['TFVARS_FILE', 'STATE_FILE', 'PROVIDER_CACHE', 'SENSITIVE_LITERAL']);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isOpaqueId(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value);
}

function isText(value: unknown, limit = 256): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= limit && !/[\u0000-\u001f\u007f]/.test(value);
}

function isIndex(value: unknown): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < MAX_ITEMS;
}

/** A single Windows path component, as the service validates it. */
export function isPathComponent(value: unknown): value is string {
	return isText(value, 255) && value.trim() === value && !value.endsWith('.') && !/[<>:"/\\|?*]/.test(value);
}

/** Strict folder/architecture name matching the Rust service's Windows reserved-name & staging rules. */
export function isSafeFolderName(value: unknown): value is string {
	if (!isPathComponent(value)) {
		return false;
	}
	const stem = value.split('.', 1)[0];
	return !value.toLowerCase().startsWith('.cloudforge-staging-')
		&& !/^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9\u00B9\u00B2\u00B3])$/i.test(stem);
}

/**
 * Folder name under `architectures/` from a `readArchitecture` `sourceRoot`.
 * The service reports `["architectures", folder]` for a local architecture. Anything else,
 * including a linked repository root, is not a folder this desktop may join onto the project.
 */
export function localArchitectureFolder(sourceRoot: unknown): string | undefined {
	if (!Array.isArray(sourceRoot) || sourceRoot.length !== 2 || sourceRoot[0] !== 'architectures' || !isSafeFolderName(sourceRoot[1])) {
		return undefined;
	}
	return sourceRoot[1];
}

/** Display name stored in `cloudforge.architecture.json`. Other fields are ignored. */
export function architectureMarkerName(value: unknown): string | undefined {
	if (!isRecord(value) || value.formatVersion !== 1 || !isSafeFolderName(value.name)) {
		return undefined;
	}
	return value.name;
}

export interface ArchitectureFolderMarker {
	readonly folder: string;
	readonly markerName: string | undefined;
}

/**
 * Picks the `architectures/` child whose marker name is the architecture's display name.
 * Rename moves the folder onto that name. This still finds a folder an older rename left
 * behind, until the service moves it. The folder from `readArchitecture` wins when its
 * marker matches. Several matches and no preferred folder return undefined rather than guessing.
 */
export function matchingArchitectureFolder(
	displayName: string,
	preferredFolder: string | undefined,
	candidates: readonly ArchitectureFolderMarker[],
): string | undefined {
	const matches = candidates.filter(item => isSafeFolderName(item.folder) && item.markerName === displayName);
	if (preferredFolder && matches.some(item => item.folder === preferredFolder)) {
		return preferredFolder;
	}
	return matches.length === 1 ? matches[0].folder : undefined;
}

function parseRepository(value: unknown): ProjectRepository | undefined {
	if (!isRecord(value) || !isOpaqueId(value.repositoryId) || !isText(value.displayName) || (value.location !== 'project' && value.location !== 'external')) {
		return undefined;
	}
	const status = value.status;
	if (status !== 'available' && status !== 'notInWorkspace' && status !== 'missing' && status !== 'changed') {
		return undefined;
	}
	if ((status === 'available') !== isIndex(value.workspaceFolderIndex) || (value.workspaceFolderIndex !== undefined && !isIndex(value.workspaceFolderIndex))) {
		return undefined;
	}
	if (value.remote !== undefined && (!isText(value.remote, 2048) || /\/\/[^/]*@/.test(value.remote))) {
		return undefined;
	}
	return {
		repositoryId: value.repositoryId,
		displayName: value.displayName,
		location: value.location,
		status,
		...(isIndex(value.workspaceFolderIndex) ? { workspaceFolderIndex: value.workspaceFolderIndex } : {}),
		...(typeof value.remote === 'string' ? { remote: value.remote } : {}),
	};
}

/** Parses `openProject`, `grantProject`, `importRepository`, and `removeRepository` results. */
export function parseProjectResult(value: unknown): ProjectResult | undefined {
	if (!isRecord(value) || !isOpaqueId(value.workspaceId) || value.kind !== 'project' || !isText(value.displayName) || typeof value.hasWorkspaceFile !== 'boolean') {
		return undefined;
	}
	if (!Array.isArray(value.repositories) || value.repositories.length > MAX_ITEMS || !Array.isArray(value.architectures) || value.architectures.length > MAX_ITEMS || !Array.isArray(value.unimportedFolders) || value.unimportedFolders.length > MAX_ITEMS) {
		return undefined;
	}
	const repositories: ProjectRepository[] = [];
	for (const item of value.repositories) {
		const repository = parseRepository(item);
		if (!repository || repositories.some(known => known.repositoryId === repository.repositoryId)) {
			return undefined;
		}
		repositories.push(repository);
	}
	const architectures: ProjectArchitecture[] = [];
	for (const item of value.architectures) {
		if (!isRecord(item) || !isOpaqueId(item.architectureId) || !isText(item.displayName) || architectures.some(known => known.architectureId === item.architectureId)) {
			return undefined;
		}
		if (item.source === 'local' && item.repositoryId === undefined) {
			const root = item.adoptedRoot;
			if (root !== undefined && (!Array.isArray(root) || !root.every(isPathComponent))) {
				return undefined;
			}
			architectures.push({ architectureId: item.architectureId, displayName: item.displayName, source: 'local', ...(root ? { adoptedRoot: root } : {}) });
		} else if (item.source === 'repository' && repositories.some(repository => repository.repositoryId === item.repositoryId)) {
			architectures.push({ architectureId: item.architectureId, displayName: item.displayName, source: 'repository', repositoryId: item.repositoryId as string });
		} else {
			return undefined;
		}
	}
	const unimportedFolders: number[] = [];
	for (const item of value.unimportedFolders) {
		if (!isRecord(item) || !isIndex(item.workspaceFolderIndex)) {
			return undefined;
		}
		unimportedFolders.push(item.workspaceFolderIndex);
	}
	let importedArchitectureIds: string[] = [];
	if (value.importedArchitectureIds !== undefined) {
		if (!Array.isArray(value.importedArchitectureIds) || !value.importedArchitectureIds.every(id => architectures.some(architecture => architecture.architectureId === id))) {
			return undefined;
		}
		importedArchitectureIds = value.importedArchitectureIds as string[];
	}
	return {
		workspaceId: value.workspaceId,
		displayName: value.displayName,
		hasWorkspaceFile: value.hasWorkspaceFile,
		repositories,
		architectures,
		unimportedFolders,
		importedArchitectureIds,
	};
}

/** Parses an `inspectRepository` result. Findings never carry values. */
export function parseInspection(value: unknown): Inspection | undefined {
	if (!isRecord(value) || !isOpaqueId(value.inspectionId) || !isText(value.displayName) || typeof value.truncated !== 'boolean') {
		return undefined;
	}
	if (!Array.isArray(value.terraformRoots) || value.terraformRoots.length === 0 || value.terraformRoots.length > 64 || !Array.isArray(value.findings) || value.findings.length > 200) {
		return undefined;
	}
	const terraformRoots: RootCandidate[] = [];
	for (const item of value.terraformRoots) {
		if (!isRecord(item) || !isOpaqueId(item.candidateId) || !isText(item.displayName) || typeof item.imported !== 'boolean' || !Array.isArray(item.rootPath) || item.rootPath.length > 8 || !item.rootPath.every(isPathComponent)) {
			return undefined;
		}
		terraformRoots.push({ candidateId: item.candidateId, displayName: item.displayName, rootPath: item.rootPath as string[], imported: item.imported });
	}
	const findings: Finding[] = [];
	for (const item of value.findings) {
		const keys = isRecord(item) ? Object.keys(item) : [];
		if (!isRecord(item) || !findingCodes.has(item.code as string) || !isText(item.file, 1024) || item.file.split('/').some(part => !isPathComponent(part)) || keys.some(key => key !== 'code' && key !== 'file' && key !== 'line') || (item.line !== undefined && !(typeof item.line === 'number' && Number.isSafeInteger(item.line) && item.line > 0))) {
			return undefined;
		}
		findings.push({ code: item.code as FindingCode, file: item.file, ...(typeof item.line === 'number' ? { line: item.line } : {}) });
	}
	return { inspectionId: value.inspectionId, displayName: value.displayName, terraformRoots, findings, truncated: value.truncated };
}

export function parseCreatedProject(value: unknown): CreatedProject | undefined {
	if (!isRecord(value) || !isPathComponent(value.folderName) || !isPathComponent(value.workspaceFileName) || !value.workspaceFileName.toLowerCase().endsWith('.code-workspace') || typeof value.workspaceFile !== 'string' || !value.workspaceFile.startsWith('file:///')) {
		return undefined;
	}
	return { folderName: value.folderName, workspaceFileName: value.workspaceFileName, workspaceFile: value.workspaceFile };
}

export function parseGitInstall(value: unknown): { readonly status: GitInstallStatus; readonly gitVersion?: string } | undefined {
	if (!isRecord(value)) {
		return undefined;
	}
	const status = value.status;
	if (status !== 'installed' && status !== 'wingetMissing' && status !== 'failed' && status !== 'cancelled') {
		return undefined;
	}
	if (value.gitVersion !== undefined && !(isText(value.gitVersion, 200) && value.gitVersion.startsWith('git version '))) {
		return undefined;
	}
	return { status, ...(typeof value.gitVersion === 'string' ? { gitVersion: value.gitVersion } : {}) };
}

/** The prefilled host for each clone provider (GitHub uses the built-in picker instead). */
export function cloneUrlPrefix(provider: CloneProvider): string {
	switch (provider) {
		case 'gitlab': return 'https://gitlab.com/';
		case 'bitbucket': return 'https://bitbucket.org/';
		default: return 'https://';
	}
}

/**
 * Checks a clone URL typed by the user. Returns `undefined` when it is acceptable, or a short
 * reason. Accepts `https://`, `http://`, `ssh://`, and scp-like `user@host:path` forms; refuses
 * local paths and `file://`. Self-managed hosts are allowed for every provider.
 */
export function validateCloneUrl(input: string): string | undefined {
	const url = input.trim();
	if (url.length === 0) {
		return 'empty';
	}
	if (url.length > 2048 || /[\s\u0000-\u001f\u007f]/.test(url)) {
		return 'invalid';
	}
	const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(url)?.[1]?.toLowerCase();
	if (scheme !== undefined) {
		if (scheme !== 'https' && scheme !== 'http' && scheme !== 'ssh') {
			return 'scheme';
		}
		const rest = url.slice(scheme.length + 3);
		const authority = rest.split('/')[0];
		const host = authority.slice(authority.lastIndexOf('@') + 1).split(':')[0];
		const path = rest.slice(authority.length);
		return host.length > 0 && /^[a-z0-9.-]+$/i.test(host) && path.length > 1 ? undefined : 'invalid';
	}
	// scp-like: user@host:path. A drive letter such as C:\repo is not a remote.
	return /^[a-z0-9._-]+@[a-z0-9.-]{2,}:[^\\]+$/i.test(url) ? undefined : 'invalid';
}

/** The folder name `git clone` would create for a URL, used to show where it will land. */
export function repositoryFolderName(url: string): string | undefined {
	const last = url.trim().replace(/\/+$/, '').split(/[/:]/).pop() ?? '';
	const name = last.replace(/\.git$/i, '');
	return isPathComponent(name) ? name : undefined;
}

/** A default architecture name for a root that does not clash with existing names. */
export function suggestArchitectureName(candidate: RootCandidate, repositoryName: string, taken: ReadonlySet<string>): string {
	const rawBase = candidate.rootPath.length === 0 ? repositoryName : candidate.rootPath.join(' ');
	const base = isSafeFolderName(rawBase)
		? rawBase
		: isSafeFolderName(candidate.displayName)
			? candidate.displayName
			: 'architecture';
	let name = base;
	for (let suffix = 2; taken.has(name.toLowerCase()); suffix++) {
		name = `${base} ${suffix}`;
	}
	return name;
}

/**
 * Strips embedded credentials (`user:token@`) from HTTP(S) Git remote URLs before storing or
 * forwarding them to the CloudForge service. Preserves SSH (`git@host:path`, `ssh://git@host/...`).
 * Returns `undefined` if the resulting URL is not a valid remote clone URL.
 */
export function sanitizeRemoteUrl(input: string): string | undefined {
	const trimmed = input.trim();
	if (validateCloneUrl(trimmed) !== undefined) {
		return undefined;
	}
	const httpMatch = /^(https?:\/\/)([^/?#]+)([/?#].*)$/i.exec(trimmed);
	if (httpMatch) {
		const [, scheme, authority, rest] = httpMatch;
		const atIndex = authority.lastIndexOf('@');
		const cleaned = atIndex >= 0 ? `${scheme}${authority.slice(atIndex + 1)}${rest}` : trimmed;
		return validateCloneUrl(cleaned) === undefined ? cleaned : undefined;
	}
	return trimmed;
}

/**
 * Normalizes local filesystem paths for cross-API equality checks (e.g., matching a VS Code
 * WorkspaceFolder against `vscode.git` repository `rootUri.fsPath` on Windows where drive casing
 * or trailing slashes can differ).
 */
export function normalizeFsPathForMatch(fsPath: string, caseInsensitive = true): string {
	const unified = fsPath.replace(/\\/g, '/').replace(/\/+$/, '');
	return caseInsensitive ? unified.toLowerCase() : unified;
}

export interface ArchitectureSwitchItem {
	readonly architectureId: string;
	readonly displayName: string;
	readonly sourceLabel: string;
	readonly source: 'local' | 'repository';
	readonly available: boolean;
	readonly active: boolean;
	readonly statusReason?: RepositoryStatus;
}

/** Builds sorted quick-switch descriptors for every architecture in a project (active first, then available, then unavailable). */
export function buildArchitectureSwitchItems(
	project: ProjectResult,
	activeArchitectureId?: string
): ArchitectureSwitchItem[] {
	const reposById = new Map(project.repositories.map(repo => [repo.repositoryId, repo]));
	const items: ArchitectureSwitchItem[] = project.architectures.map(arch => {
		if (arch.source === 'local') {
			return {
				architectureId: arch.architectureId,
				displayName: arch.displayName,
				sourceLabel: 'Project architecture',
				source: 'local',
				available: true,
				active: arch.architectureId === activeArchitectureId,
			};
		}
		const repo = arch.repositoryId ? reposById.get(arch.repositoryId) : undefined;
		const available = repo?.status === 'available';
		return {
			architectureId: arch.architectureId,
			displayName: arch.displayName,
			sourceLabel: repo ? repo.displayName : 'Repository',
			source: 'repository',
			available,
			active: arch.architectureId === activeArchitectureId,
			...(!available && repo ? { statusReason: repo.status } : {}),
		};
	});
	return items.sort((a, b) => {
		if (a.active !== b.active) {
			return a.active ? -1 : 1;
		}
		if (a.available !== b.available) {
			return a.available ? -1 : 1;
		}
		return a.displayName.localeCompare(b.displayName);
	});
}

/** What the canvas start screen offers when no architecture is open. */
export interface StartScreenContext {
	readonly projectOpen: boolean;
	readonly projectName?: string;
	readonly architectures: readonly { readonly architectureId: string; readonly name: string }[];
	readonly moreArchitectures: number;
}

/**
 * The start screen's view of the window: no project (offer to create or open one), or the
 * project's openable architectures, the last one opened first, at most `limit` of them.
 */
export function buildStartScreenContext(project: ProjectResult | undefined, activeArchitectureId?: string, limit = 8): StartScreenContext {
	if (!project) {
		return { projectOpen: false, architectures: [], moreArchitectures: 0 };
	}
	const available = buildArchitectureSwitchItems(project, activeArchitectureId).filter(item => item.available);
	return {
		projectOpen: true,
		projectName: project.displayName,
		architectures: available.slice(0, limit).map(item => ({ architectureId: item.architectureId, name: item.displayName })),
		moreArchitectures: Math.max(0, available.length - limit),
	};
}

/** Describes a finding's kind without ever showing a value. */
export function findingDescription(code: FindingCode): string {
	switch (code) {
		case 'TFVARS_FILE': return 'variable values file that may contain secrets';
		case 'STATE_FILE': return 'Terraform state file, which can contain secrets';
		case 'PROVIDER_CACHE': return 'provider cache folder that should not be committed';
		case 'SENSITIVE_LITERAL': return 'a secret-like attribute is set to a literal value';
	}
}

/** One line per finding: where it is and what it is, never a value. */
export function findingSummary(finding: Finding): string {
	const where = finding.line === undefined ? finding.file : `${finding.file}:${finding.line}`;
	return `${where}: ${findingDescription(finding.code)}`;
}

/**
 * The service gives a project new architecture ids each time it reconnects. Finds `id` from the
 * previous load in the new one: by id, or else by its name when exactly one architecture has it.
 */
export function carryArchitectureId(
	previous: readonly { readonly architectureId: string; readonly displayName: string }[],
	next: readonly { readonly architectureId: string; readonly displayName: string }[],
	id: string | undefined,
): string | undefined {
	if (!id || next.some(item => item.architectureId === id)) {
		return id;
	}
	const name = previous.find(item => item.architectureId === id)?.displayName;
	const matches = next.filter(item => item.displayName === name);
	return matches.length === 1 ? matches[0].architectureId : undefined;
}

/**
 * The architecture "Add to current" writes into. The canvas the user is looking at wins when it
 * belongs to this project. Otherwise the architecture the project last opened is used.
 */
export function linkedArchitectureId(
	architectures: readonly { readonly architectureId: string }[],
	rememberedId: string | undefined,
	openCanvasId: string | undefined,
): string | undefined {
	if (openCanvasId && architectures.some(item => item.architectureId === openCanvasId)) {
		return openCanvasId;
	}
	if (rememberedId && architectures.some(item => item.architectureId === rememberedId)) {
		return rememberedId;
	}
	return undefined;
}

/**
 * Picks which architecture to open automatically when a CloudForge project connects.
 * Considers only architectures whose backing repository (if linked) is `available`, preferring
 * the previously opened architecture by display name before falling back to the first available.
 */
export function selectDefaultArchitecture(project: ProjectResult, lastArchitectureName?: string): ProjectArchitecture | undefined {
	const availableRepos = new Set(
		project.repositories.filter(repo => repo.status === 'available').map(repo => repo.repositoryId)
	);
	const available = project.architectures.filter(arch =>
		arch.source === 'local' || (arch.repositoryId !== undefined && availableRepos.has(arch.repositoryId))
	);
	if (available.length === 0) {
		return undefined;
	}
	if (lastArchitectureName) {
		const remembered = available.find(arch => arch.displayName.toLowerCase() === lastArchitectureName.toLowerCase());
		if (remembered) {
			return remembered;
		}
	}
	return available[0];
}

/** What `importRepository` with `mode: 'copy'` reports for one copied root. */
export interface ImportCopyReport {
	readonly architectureId: string;
	readonly copiedFiles: number;
	/** Reasons the service left entries behind: state, tfvars, hidden, notTerraform, link, tooDeep. */
	readonly skippedReasons: readonly string[];
	readonly outsideModuleSources: readonly string[];
}

const COPY_SKIP_REASONS = ['state', 'tfvars', 'hidden', 'notTerraform', 'link', 'tooDeep'];

export function parseImportCopies(value: unknown): ImportCopyReport[] {
	if (!isRecord(value) || !Array.isArray(value.copies)) {
		return [];
	}
	const reports: ImportCopyReport[] = [];
	for (const item of value.copies.slice(0, MAX_ITEMS)) {
		if (!isRecord(item) || !isOpaqueId(item.architectureId) || typeof item.copiedFiles !== 'number' || !Number.isInteger(item.copiedFiles) || item.copiedFiles < 0) {
			continue;
		}
		const reasons = new Set<string>();
		for (const skipped of Array.isArray(item.skipped) ? item.skipped.slice(0, 64) : []) {
			if (isRecord(skipped) && typeof skipped.reason === 'string' && COPY_SKIP_REASONS.includes(skipped.reason)) {
				reasons.add(skipped.reason);
			}
		}
		const outside = (Array.isArray(item.outsideModuleSources) ? item.outsideModuleSources.slice(0, 32) : [])
			.filter((path): path is string => typeof path === 'string' && path.length > 0 && path.length <= 512 && !/[\u0000-\u001f]/.test(path));
		reports.push({ architectureId: item.architectureId, copiedFiles: item.copiedFiles, skippedReasons: [...reasons], outsideModuleSources: outside });
	}
	return reports;
}

/** One line per notable outcome of an import copy, for a notification. */
export function describeImportCopies(reports: readonly ImportCopyReport[]): { readonly info: string; readonly warning?: string } {
	const files = reports.reduce((sum, report) => sum + report.copiedFiles, 0);
	const reasons = new Set(reports.flatMap(report => report.skippedReasons));
	const notes: string[] = [];
	if (reasons.has('state')) {
		notes.push('State files stayed in the repository and were not copied.');
	}
	if (reasons.has('tfvars')) {
		notes.push('.tfvars files were left out.');
	}
	const info = `Copied ${files} file${files === 1 ? '' : 's'} into the project.${notes.length ? ` ${notes.join(' ')}` : ''}`;
	const outside = reports.flatMap(report => report.outsideModuleSources);
	return outside.length
		? { info, warning: `Module sources in ${outside.slice(0, 3).join(', ')}${outside.length > 3 ? ` and ${outside.length - 3} more` : ''} point outside the copied folder, so those modules are missing. Copy them into the architecture or use a registry or Git source.` }
		: { info };
}

export interface ArchitectureDiagnosticCounts {
	readonly errors: number;
	readonly warnings: number;
}

export interface ArchitectureMarker {
	readonly icon: 'circle-filled' | 'warning' | 'type-hierarchy';
	readonly color?: 'problemsErrorIcon.foreground' | 'problemsWarningIcon.foreground' | 'charts.purple';
	readonly description?: string;
	readonly tooltip: string;
}

/**
 * Pure presentation descriptor for an architecture row in Project panels.
 * Errors always surface a red dot (`circle-filled` + `problemsErrorIcon.foreground`) even when
 * active, keeping errors visibly distinct from warnings.
 */
export function describeArchitectureMarker(
	counts: ArchitectureDiagnosticCounts | undefined,
	active: boolean,
	readable: boolean,
	displayName: string,
): ArchitectureMarker {
	if (!readable) {
		return {
			icon: 'type-hierarchy',
			description: 'unavailable',
			tooltip: `${displayName} (unavailable)`,
		};
	}

	const errors = counts?.errors ?? 0;
	const warnings = counts?.warnings ?? 0;
	const countParts: string[] = [];
	if (errors > 0) {
		countParts.push(`${errors} ${errors === 1 ? 'error' : 'errors'}`);
	}
	if (warnings > 0) {
		countParts.push(`${warnings} ${warnings === 1 ? 'warning' : 'warnings'}`);
	}

	const descParts: string[] = [];
	if (active) {
		descParts.push('active');
	}
	descParts.push(...countParts);
	const description = descParts.length > 0 ? descParts.join(' · ') : undefined;

	if (errors > 0) {
		return {
			icon: 'circle-filled',
			color: 'problemsErrorIcon.foreground',
			description,
			tooltip: `${displayName}${active ? ' (active)' : ''} · ${countParts.join(' · ')}`,
		};
	}

	if (warnings > 0) {
		return {
			icon: 'warning',
			color: 'problemsWarningIcon.foreground',
			description,
			tooltip: `${displayName}${active ? ' (active)' : ''} · ${countParts.join(' · ')}`,
		};
	}

	return {
		icon: 'type-hierarchy',
		...(active ? { color: 'charts.purple' as const } : {}),
		description,
		tooltip: active ? `${displayName} (active architecture)` : displayName,
	};
}

/**
 * One tree-row description: the marker (active, errors, warnings), up to two providers, then last edit.
 * Further providers are counted so a long list does not push the row off the panel.
 */
export function architectureBoardDescription(
	markerDescription: string | undefined,
	providers: readonly string[],
	edited: string | undefined,
): string | undefined {
	const parts: string[] = [];
	if (markerDescription) {
		parts.push(markerDescription);
	}
	if (providers.length > 0) {
		const shown = providers.slice(0, 2);
		const extra = providers.length - shown.length;
		parts.push(extra > 0 ? `${shown.join(', ')} +${extra}` : shown.join(', '));
	}
	if (edited) {
		parts.push(`edited ${edited}`);
	}
	return parts.length > 0 ? parts.join(' · ') : undefined;
}
