/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pure rules for sharing a CloudForge project through Git: which hosts are offered, which files may
// leave this computer, the .gitignore CloudForge keeps, and the links people pass on.
// No runtime `vscode` import, so `node --test` can load it directly.

import { sanitizeRemoteUrl, validateCloneUrl } from '../project/model.ts';

export type GitHostId = 'github' | 'gitlab' | 'azure' | 'bitbucket' | 'other';

export interface GitHost {
	readonly id: GitHostId;
	readonly label: string;
	readonly note: string;
	/** Shown in the address box. */
	readonly example: string;
}

export const GIT_HOSTS: readonly GitHost[] = [
	{ id: 'github', label: 'GitHub', note: 'CloudForge creates the repository for you', example: 'https://github.com/you/project.git' },
	{ id: 'gitlab', label: 'GitLab', note: 'GitLab.com or your own server', example: 'https://gitlab.com/you/project.git' },
	{ id: 'azure', label: 'Azure DevOps', note: 'Azure Repos', example: 'https://dev.azure.com/organisation/project/_git/repository' },
	{ id: 'bitbucket', label: 'Bitbucket', note: 'Bitbucket Cloud or Data Center', example: 'https://bitbucket.org/you/project.git' },
	{ id: 'other', label: 'Other Git server', note: 'Gitea, Forgejo, Codeberg or any Git address', example: 'https://git.example.com/you/project.git' },
];

export function isGitHostId(value: unknown): value is GitHostId {
	return typeof value === 'string' && GIT_HOSTS.some(host => host.id === value);
}

/** A repository name every host accepts, made from the project's name. */
export function repositoryName(projectName: string): string {
	const name = projectName.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
		.replace(/[^a-z0-9._-]+/g, '-').replace(/-{2,}/g, '-').replace(/^[-._]+|[-._]+$/g, '').replace(/\.git$/, '').slice(0, 90);
	return name || 'cloudforge-project';
}

export function isRepositoryName(value: unknown): value is string {
	return typeof value === 'string' && /^[A-Za-z0-9._-]{1,100}$/.test(value) && value !== '.' && value !== '..' && !/\.git$/i.test(value);
}

/** The page where a person makes an empty repository. Hosts without a fixed address have none. */
export function newRepositoryPage(host: GitHostId, name: string): string | undefined {
	switch (host) {
		case 'github': return `https://github.com/new?name=${encodeURIComponent(name)}&visibility=private`;
		case 'gitlab': return 'https://gitlab.com/projects/new#blank_project';
		case 'azure': return 'https://dev.azure.com/';
		case 'bitbucket': return 'https://bitbucket.org/repo/create';
		default: return undefined;
	}
}

interface RemoteParts {
	readonly host: string;
	/** Path without a leading slash or a trailing `.git`. */
	readonly path: string;
}

function remoteParts(remote: string): RemoteParts | undefined {
	const clean = sanitizeRemoteUrl(remote);
	if (!clean) {
		return undefined;
	}
	const url = /^(?:https?|ssh):\/\/(?:[^@/]+@)?([^/:]+)(?::(\d+))?\/(.+)$/i.exec(clean);
	const scp = url ? undefined : /^[^@]+@([^:]+):(.+)$/.exec(clean);
	const host = (url?.[1] ?? scp?.[1])?.toLowerCase();
	const path = (url?.[3] ?? scp?.[2])?.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '');
	if (!host || !path) {
		return undefined;
	}
	const port = url?.[2] && /^https?:/i.test(clean) ? `:${url[2]}` : '';
	return { host: `${host}${port}`, path };
}

export function hostOfRemote(remote: string): GitHostId {
	const host = remoteParts(remote)?.host ?? '';
	if (host === 'github.com' || host.startsWith('github.')) { return 'github'; }
	if (host === 'gitlab.com' || host.startsWith('gitlab.')) { return 'gitlab'; }
	if (host === 'dev.azure.com' || host === 'ssh.dev.azure.com' || host.endsWith('.visualstudio.com')) { return 'azure'; }
	if (host === 'bitbucket.org' || host.startsWith('bitbucket.')) { return 'bitbucket'; }
	return 'other';
}

/** `owner/name` of a github.com remote. */
export function gitHubRepository(remote: string): { readonly owner: string; readonly name: string } | undefined {
	const parts = remoteParts(remote);
	const match = parts?.host === 'github.com' ? /^([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})$/.exec(parts.path) : undefined;
	return match ? { owner: match[1], name: match[2] } : undefined;
}

/** The web page of a repository, for "Open on …". Always https. */
export function webPageOf(remote: string): string | undefined {
	const parts = remoteParts(remote);
	if (!parts) {
		return undefined;
	}
	if (parts.host === 'ssh.dev.azure.com') {
		// v3/organisation/project/repository
		const [, organisation, project, repository] = parts.path.split('/');
		return repository ? `https://dev.azure.com/${organisation}/${project}/_git/${repository}` : undefined;
	}
	return `https://${parts.host}/${parts.path}`;
}

/** The page that opens a pull (or merge) request for a branch that was just sent. */
export function proposePage(remote: string, branch: string, target: string): string | undefined {
	const page = webPageOf(remote);
	if (!page) {
		return undefined;
	}
	const from = encodeURIComponent(branch);
	const to = encodeURIComponent(target);
	switch (hostOfRemote(remote)) {
		case 'github': return `${page}/compare/${to}...${from}?expand=1`;
		case 'gitlab': return `${page}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${from}&merge_request%5Btarget_branch%5D=${to}`;
		case 'azure': return `${page}/pullrequestcreate?sourceRef=${from}&targetRef=${to}`;
		case 'bitbucket': return `${page}/pull-requests/new?source=${from}&dest=${to}`;
		default: return page;
	}
}

/** Where a host manages who may see the repository. */
export function peoplePage(remote: string): string | undefined {
	const page = webPageOf(remote);
	switch (hostOfRemote(remote)) {
		case 'github': return page && `${page}/settings/access`;
		case 'gitlab': return page && `${page}/-/project_members`;
		case 'bitbucket': return page && `${page}/admin/permissions`;
		default: return page;
	}
}

/** A Git branch name from what the person typed for their suggestion. */
export function branchName(title: string): string {
	return `suggest/${repositoryName(title).slice(0, 60)}`;
}

// ----- Which files may be shared -----

const IGNORE_START = '# >>> CloudForge: files that stay on this computer';
const IGNORE_END = '# <<< CloudForge';
const IGNORE_RULES = [
	'# Terraform state holds passwords and keys in plain text.',
	'*.tfstate',
	'*.tfstate.*',
	'# Variable values often hold secrets. Share an example file instead.',
	'*.tfvars',
	'*.tfvars.json',
	'*.tfplan',
	'.terraform/',
	'.terraformrc',
	'terraform.rc',
	'crash.log',
	'crash.*.log',
	'.env',
	'.env.*',
	'*.pem',
	'*.pfx',
	'*.p12',
	'*.key',
	'# Protected packages can hold secrets, and a weak password can be guessed.',
	'*.cfpackage',
	'# Repositories cloned into this project are shared from their own address.',
	'/repos/',
	'.cloudforge-staging-*',
	'.cloudforge-save-*',
	'.cloudforge-mirror/',
];

/** The .gitignore with CloudForge's block added or brought up to date. The person's own lines stay. */
export function mergeGitignore(existing: string | undefined): string {
	const block = [IGNORE_START, ...IGNORE_RULES, IGNORE_END].join('\n');
	const text = (existing ?? '').replace(/\r\n/g, '\n');
	const start = text.indexOf(IGNORE_START);
	const end = start >= 0 ? text.indexOf(IGNORE_END, start) : -1;
	if (start >= 0 && end >= 0) {
		return text.slice(0, start) + block + text.slice(end + IGNORE_END.length);
	}
	const own = text.trimEnd();
	return own ? `${own}\n\n${block}\n` : `${block}\n`;
}

/** Why a file never leaves this computer through CloudForge, or `undefined` when it may be shared. */
export function keepLocalReason(relativePath: string): string | undefined {
	const parts = relativePath.replace(/\\/g, '/').toLowerCase().split('/');
	const name = parts[parts.length - 1];
	if (parts.includes('.terraform') || parts.includes('.cloudforge-mirror')) { return 'Downloaded provider files'; }
	if (parts.length > 1 && parts[0] === 'repos') { return 'Shared from its own repository'; }
	if (parts.includes('.git')) { return 'Git data'; }
	if (/\.tfstate(\..*)?$/.test(name)) { return 'Terraform state holds passwords and keys'; }
	if (/\.tfvars(\.json)?$/.test(name)) { return 'Variable values may hold secrets'; }
	if (name.endsWith('.tfplan')) { return 'Plan files may hold secrets'; }
	if (name === '.env' || (name.startsWith('.env.') && !/\.(example|sample|template)$/.test(name))) { return 'Environment values may hold secrets'; }
	if (/\.(pem|pfx|p12|key)$/.test(name)) { return 'Private key or certificate'; }
	if (name.endsWith('.cfpackage')) { return 'Protected package'; }
	if (name === '.terraformrc' || name === 'terraform.rc') { return 'Terraform sign-in settings'; }
	if (/^crash(\..*)?\.log$/.test(name)) { return 'Crash log'; }
	if (name.startsWith('.cloudforge-staging-') || name.startsWith('.cloudforge-save-')) { return 'Unfinished save'; }
	return undefined;
}

export interface SecretWarning {
	readonly file: string;
	readonly line: number;
	readonly what: string;
}

const KEY_SHAPES: readonly (readonly [RegExp, string])[] = [
	[/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
	[/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/, 'an AWS access key'],
	[/\bAIza[0-9A-Za-z_-]{35}\b/, 'a Google API key'],
	[/\b(?:gh[pousr]_[0-9A-Za-z]{36,}|github_pat_[0-9A-Za-z_]{40,})\b/, 'a GitHub token'],
	[/\bglpat-[0-9A-Za-z_-]{20,}/, 'a GitLab token'],
	[/\bAccountKey=[0-9A-Za-z+/]{40,}={0,2}/, 'a storage account key'],
	[/[?&]sig=[0-9A-Za-z%+/]{30,}/, 'a storage access signature'],
];
const SECRET_NAME = /(?:password|passwd|passphrase|secret|api_key|access_key|private_key|shared_key|account_key|connection_string|token)$/i;
/** Attributes whose names end like a secret but hold a name, an id or a setting. */
const NOT_SECRET_NAME = /(?:_id|_name|_url|_uri|_type|_version|_enabled|_length)$/i;

/** Lines that look like they hold a secret. The value itself is never returned. */
export function findSecrets(file: string, text: string): SecretWarning[] {
	const found: SecretWarning[] = [];
	const lines = text.split(/\r?\n/);
	for (let index = 0; index < lines.length && found.length < 50; index++) {
		const line = lines[index];
		const shape = line.length < 20_000 ? KEY_SHAPES.find(([pattern]) => pattern.test(line)) : undefined;
		if (shape) {
			found.push({ file, line: index + 1, what: shape[1] });
			continue;
		}
		if (!/\.(tf|tofu)$/i.test(file)) {
			continue;
		}
		const assigned = /^\s*"?([A-Za-z_][A-Za-z0-9_-]*)"?\s*[=:]\s*"((?:[^"\\]|\\.)*)"/.exec(line);
		if (assigned && SECRET_NAME.test(assigned[1]) && !NOT_SECRET_NAME.test(assigned[1]) && assigned[2].length > 0 && !assigned[2].includes('${')) {
			found.push({ file, line: index + 1, what: `a typed-in ${assigned[1]}` });
		}
	}
	return found;
}

/** Folder paths of someone's computer inside a file others will open. */
export function hasLocalPath(text: string): boolean {
	return /"(?:[A-Za-z]:(?:\\\\|\/)|\/(?:Users|home)\/)/.test(text);
}

/** `source = "../…"` modules that live outside an architecture's own folder. */
export function outsideModules(text: string): string[] {
	return [...text.matchAll(/^\s*source\s*=\s*"(\.\.\/[^"]*)"/gm)].map(match => match[1]);
}

// ----- What a project holds -----

export interface ArchitectureFolder {
	readonly name: string;
	/** Relative to the project folder, `/` separated; empty for a project whose own folder is the architecture. */
	readonly path: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Architectures set up in place, from `cloudforge.project.json`. Paths that leave the project are dropped. */
export function adoptedArchitectures(marker: unknown): ArchitectureFolder[] {
	if (!isRecord(marker) || !Array.isArray(marker.architectures)) {
		return [];
	}
	const result: ArchitectureFolder[] = [];
	for (const item of marker.architectures.slice(0, 1024)) {
		if (!isRecord(item) || typeof item.name !== 'string' || typeof item.path !== 'string') {
			continue;
		}
		const path = item.path === '.' ? '' : item.path;
		if (path !== '' && (/[\\:\u0000-\u001f]/.test(path) || path.split('/').some(part => part === '' || part === '.' || part === '..'))) {
			continue;
		}
		result.push({ name: item.name, path });
	}
	return result;
}

/** The architecture a changed file belongs to: the deepest folder that holds it. */
export function architectureOf(file: string, architectures: readonly ArchitectureFolder[]): string | undefined {
	return architectures
		.filter(item => item.path === '' || file.startsWith(`${item.path}/`))
		.sort((a, b) => b.path.length - a.path.length)[0]?.name;
}

/** Everyday words for a changed file. */
export function describeFile(file: string): string {
	return /(^|\/)\.cloudforge\/canvas\.json$/.test(file) ? 'Diagram layout' : file.split('/').pop() ?? file;
}

/** A version note when the person leaves the box empty. */
export function defaultVersionNote(files: readonly string[], architectures: readonly ArchitectureFolder[]): string {
	const names = [...new Set(files.map(file => architectureOf(file, architectures)).filter((name): name is string => !!name))];
	if (names.length === 0) {
		return 'Update project files';
	}
	const layoutOnly = files.every(file => describeFile(file) === 'Diagram layout');
	const subject = names.length <= 3 ? names.join(', ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
	return `${layoutOnly ? 'Rearrange' : 'Update'} ${subject}`;
}

/** Markdown special characters in names would otherwise format the README. */
function plain(text: string): string {
	return text.replace(/[\\`*_{}[\]<>|#]/g, '\\$&').replace(/[\r\n]+/g, ' ');
}

const README_NOTE = '<!-- Written by CloudForge when this project was first shared. Edit it freely: CloudForge will not overwrite it. -->';

/** The page people see first on the Git host. */
export function projectReadme(projectName: string, architectures: readonly ArchitectureFolder[], remote: string): string {
	const list = architectures.map(item => `- [${plain(item.name)}](${item.path ? encodeURI(item.path).replace(/[()]/g, char => `\\${char}`) : '.'})`);
	return [
		README_NOTE,
		`# ${plain(projectName)}`,
		'',
		'Cloud architecture designed in CloudForge. The diagrams and the Terraform behind them are both in this repository.',
		'',
		...(list.length ? ['## Architectures', '', ...list, ''] : []),
		'## Open it in CloudForge',
		'',
		'1. In CloudForge, choose **Open from GitHub or Git**.',
		`2. Paste this address: \`${sanitizeRemoteUrl(remote) ?? remote}\``,
		'',
		'Terraform state, variable values (`.tfvars`) and keys are never shared here. Ask the owner for the values you need.',
		'',
	].join('\n');
}

// ----- Links people pass on -----

export const OPEN_LINK_PATH = '/open-project';

export function openLink(scheme: string, extensionId: string, remote: string): string | undefined {
	const clean = sanitizeRemoteUrl(remote);
	return clean ? `${scheme}://${extensionId}${OPEN_LINK_PATH}?repo=${encodeURIComponent(clean)}` : undefined;
}

/** The repository in an open link. Only network addresses without credentials are accepted. */
export function repositoryFromLink(path: string, query: string): string | undefined {
	if (path !== OPEN_LINK_PATH) {
		return undefined;
	}
	const repo = new URLSearchParams(query).get('repo') ?? '';
	return validateCloneUrl(repo) === undefined && /^(?:https:\/\/|ssh:\/\/|[^:/]+@)/i.test(repo) && !/[?&]|^-|:\/\/-/.test(repo) ? sanitizeRemoteUrl(repo) : undefined;
}

export function inviteText(projectName: string, remote: string, link: string | undefined): string {
	const address = sanitizeRemoteUrl(remote) ?? remote;
	return [
		`I shared the "${projectName}" architecture project with you.`,
		'',
		...(link ? [`Open it in CloudForge: ${link}`, ''] : []),
		`Or in CloudForge choose "Open from GitHub or Git" and paste: ${address}`,
	].join('\n');
}

// ----- Where the project stands -----

export interface SyncState {
	readonly changes: number;
	/** Versions saved here and not sent yet. */
	readonly ahead: number;
	/** Versions others shared that are not here yet. */
	readonly behind: number;
	readonly conflicts: number;
	readonly hasRemote: boolean;
}

export type SyncStep = 'resolve' | 'getLatest' | 'share' | 'connect' | 'none';

const count = (n: number, one: string, many: string): string => n === 1 ? `1 ${one}` : `${n} ${many}`;

/** One sentence on where things stand, and the step that comes next. */
export function describeSync(state: SyncState): { readonly text: string; readonly next: SyncStep } {
	if (state.conflicts > 0) {
		return { text: `You and someone else changed the same ${state.conflicts === 1 ? 'file' : `${state.conflicts} files`}. Choose which to keep.`, next: 'resolve' };
	}
	if (!state.hasRemote) {
		return { text: 'This project has Git history on this computer but is not shared yet.', next: 'connect' };
	}
	const mine = [
		...(state.changes ? [count(state.changes, 'changed file', 'changed files')] : []),
		...(state.ahead ? [count(state.ahead, 'saved version', 'saved versions')] : []),
	].join(' and ');
	if (state.behind > 0) {
		return { text: `${count(state.behind, 'newer version is', 'newer versions are')} ready to get.${mine ? ` You also have ${mine} to share.` : ''}`, next: 'getLatest' };
	}
	return mine ? { text: `You have ${mine} to share.`, next: 'share' } : { text: 'Everything is shared and up to date.', next: 'none' };
}

/** Turns Git's own failures into a next step. */
export function explainGitError(error: unknown): string {
	const details = error as { gitErrorCode?: unknown; stderr?: unknown; message?: unknown } | undefined;
	const code = typeof details?.gitErrorCode === 'string' ? details.gitErrorCode : '';
	const text = `${typeof details?.stderr === 'string' ? details.stderr : ''}\n${typeof details?.message === 'string' ? details.message : ''}`;
	// Before the push-rejected case: Git reports a protected branch as a rejected push too.
	if (/protected branch|GH006|GH013|pre-receive hook declined/i.test(text)) {
		return 'This repository does not take changes directly. Use Suggest changes instead.';
	}
	if (code === 'AuthenticationFailed' || /authentication failed|could not read username|permission denied \(publickey|access denied|(?:error|code):? 403/i.test(text)) {
		return 'The Git host did not accept your sign-in. Sign in again, and check that your account may change this repository.';
	}
	if (code === 'PushRejected' || code === 'ForcePushWithLeaseRejected' || /\[rejected\]|non-fast-forward|fetch first/i.test(text)) {
		return 'Someone shared a newer version first. Choose Get latest, then share again.';
	}
	if (code === 'RepositoryNotFound' || code === 'CantAccessRemote' || /repository .*not found|does not exist|not appear to be a git repository/i.test(text)) {
		return 'CloudForge could not find that repository, or your account may not open it. Check the address.';
	}
	if (code === 'RemoteConnectionError' || /could not resolve host|unable to access|timed out|connection (?:refused|reset)/i.test(text)) {
		return 'The Git host could not be reached. Check your connection and try again.';
	}
	if (code === 'NoUserNameConfigured' || code === 'NoUserEmailConfigured' || /user\.name|user\.email|tell me who you are/i.test(text)) {
		return 'Git needs your name and email before it can save a version.';
	}
	if (code === 'DirtyWorkTree' || /would be overwritten/i.test(text)) {
		return 'Some changes here are not in a version yet. Share or save them first.';
	}
	if (/unrelated histories/i.test(text)) {
		return 'That repository already holds something else. Use an empty repository.';
	}
	const first = (typeof details?.stderr === 'string' && details.stderr.trim() || typeof details?.message === 'string' && details.message || '').split(/\r?\n/).find(line => line.trim());
	return first ? `Git could not finish: ${first.replace(/\/\/[^/@\s]+@/g, '//').slice(0, 240)}` : 'Git could not finish. See the Git output for details.';
}
