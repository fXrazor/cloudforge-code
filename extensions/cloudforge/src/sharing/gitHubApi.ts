/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The few GitHub REST calls project sharing needs. No `vscode` import: the caller signs in and passes
// the token, and tests pass their own `fetch`.

import { isRepositoryName } from './shareModel.ts';

const API = 'https://api.github.com';
/** Marks repositories that hold a CloudForge project, so "Open from GitHub" can list them first. */
export const PROJECT_TOPIC = 'cloudforge-project';

export interface GitHubRepo {
	readonly fullName: string;
	readonly description: string;
	readonly isPrivate: boolean;
	readonly cloneUrl: string;
	readonly webUrl: string;
	readonly defaultBranch: string;
	readonly isProject: boolean;
	readonly pushedAt?: string;
}

export interface GitHubAccount {
	readonly login: string;
	readonly id: number;
	readonly name: string;
}

export type GitHubFailure = 'signIn' | 'denied' | 'notFound' | 'exists' | 'changed' | 'limited' | 'offline' | 'other';

export class GitHubError extends Error {
	readonly failure: GitHubFailure;
	constructor(failure: GitHubFailure, message: string) {
		super(message);
		this.failure = failure;
	}
}

export interface SharedFile {
	/** Repository-relative, `/` separated. */
	readonly path: string;
	readonly bytes: Uint8Array;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseRepo(value: unknown): GitHubRepo | undefined {
	if (!isRecord(value) || typeof value.full_name !== 'string' || typeof value.clone_url !== 'string' || typeof value.html_url !== 'string') {
		return undefined;
	}
	if (!value.clone_url.startsWith('https://github.com/') || !value.html_url.startsWith('https://github.com/')) {
		return undefined;
	}
	return {
		fullName: value.full_name,
		description: typeof value.description === 'string' ? value.description : '',
		isPrivate: value.private === true,
		cloneUrl: value.clone_url,
		webUrl: value.html_url,
		defaultBranch: typeof value.default_branch === 'string' ? value.default_branch : 'main',
		isProject: Array.isArray(value.topics) && value.topics.includes(PROJECT_TOPIC),
		pushedAt: typeof value.pushed_at === 'string' ? value.pushed_at : undefined,
	};
}

/** Text when the bytes are plain UTF-8, so small files go up in one request. */
function asText(bytes: Uint8Array): string | undefined {
	try {
		const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
		return text.includes('\u0000') ? undefined : text;
	} catch {
		return undefined;
	}
}

export class GitHubApi {
	private readonly token: string;
	private readonly send: typeof fetch;
	private readonly wait: (ms: number) => Promise<void>;

	constructor(token: string, send: typeof fetch = fetch, wait: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms))) {
		this.token = token;
		this.send = send;
		this.wait = wait;
	}

	private async call(method: string, path: string, body?: unknown): Promise<unknown> {
		let response: Response;
		try {
			response = await this.send(`${API}${path}`, {
				method,
				headers: {
					accept: 'application/vnd.github+json',
					authorization: `Bearer ${this.token}`,
					'x-github-api-version': '2022-11-28',
					'user-agent': 'CloudForge',
					...(body === undefined ? {} : { 'content-type': 'application/json' }),
				},
				...(body === undefined ? {} : { body: JSON.stringify(body) }),
				signal: AbortSignal.timeout(60_000),
			});
		} catch {
			throw new GitHubError('offline', 'GitHub could not be reached. Check your connection and try again.');
		}
		const value: unknown = response.status === 204 ? undefined : await response.json().catch(() => undefined);
		if (response.ok) {
			return value;
		}
		const reason = isRecord(value) && typeof value.message === 'string' ? value.message.slice(0, 200) : `GitHub answered ${response.status}`;
		const details = isRecord(value) ? JSON.stringify(value.errors ?? '') : '';
		if (response.status === 401) {
			throw new GitHubError('signIn', 'Your GitHub sign-in has expired. Sign in again.');
		}
		if (response.status === 429 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')) {
			throw new GitHubError('limited', 'GitHub is limiting requests from your account. Try again in a few minutes.');
		}
		if (response.status === 403) {
			throw new GitHubError('denied', `GitHub did not allow that: ${reason}`);
		}
		if (response.status === 404) {
			throw new GitHubError('notFound', 'GitHub could not find that, or your account may not open it.');
		}
		if (response.status === 422 && /already exists/i.test(`${reason} ${details}`)) {
			throw new GitHubError('exists', 'You already have a repository with that name. Choose another name.');
		}
		if (response.status === 409 || response.status === 422 && /fast forward/i.test(reason)) {
			throw new GitHubError('changed', `The repository is not ready or has just changed: ${reason}`);
		}
		throw new GitHubError('other', `GitHub could not finish: ${reason}`);
	}

	async account(): Promise<GitHubAccount> {
		const value = await this.call('GET', '/user');
		if (!isRecord(value) || typeof value.login !== 'string' || typeof value.id !== 'number') {
			throw new GitHubError('other', 'GitHub sent an answer CloudForge does not understand.');
		}
		return { login: value.login, id: value.id, name: typeof value.name === 'string' && value.name ? value.name : value.login };
	}

	/** Organisations the person can choose as owner. An account that hides them just offers itself. */
	async organisations(): Promise<string[]> {
		try {
			const value = await this.call('GET', '/user/orgs?per_page=100');
			return Array.isArray(value) ? value.map(item => isRecord(item) ? item.login : undefined).filter((login): login is string => typeof login === 'string') : [];
		} catch (error) {
			if (error instanceof GitHubError && (error.failure === 'denied' || error.failure === 'notFound')) {
				return [];
			}
			throw error;
		}
	}

	/** Repositories the account can open, CloudForge projects first, then the most recently used. */
	async repositories(): Promise<GitHubRepo[]> {
		const all: GitHubRepo[] = [];
		for (let page = 1; page <= 3; page++) {
			const value = await this.call('GET', `/user/repos?sort=pushed&per_page=100&page=${page}`);
			const items = Array.isArray(value) ? value : [];
			all.push(...items.map(parseRepo).filter((repo): repo is GitHubRepo => !!repo));
			if (items.length < 100) {
				break;
			}
		}
		return [...all.filter(repo => repo.isProject), ...all.filter(repo => !repo.isProject)];
	}

	/** Creates a repository. `starter` makes GitHub add a first commit, which its file API needs. */
	async createRepository(options: { readonly owner: string; readonly login: string; readonly name: string; readonly description: string; readonly isPrivate: boolean; readonly starter?: boolean }): Promise<GitHubRepo> {
		if (!isRepositoryName(options.name)) {
			throw new GitHubError('other', 'Use letters, numbers, dots, dashes and underscores in the repository name.');
		}
		const own = options.owner.toLowerCase() === options.login.toLowerCase();
		const value = await this.call('POST', own ? '/user/repos' : `/orgs/${encodeURIComponent(options.owner)}/repos`, {
			name: options.name,
			description: options.description.replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, 300),
			private: options.isPrivate,
			auto_init: options.starter === true,
		});
		const repo = parseRepo(value);
		if (!repo) {
			throw new GitHubError('other', 'GitHub sent an answer CloudForge does not understand.');
		}
		// The label only helps people find the project again, so a refusal does not stop sharing.
		await this.call('PUT', `/repos/${repo.fullName}/topics`, { names: [PROJECT_TOPIC, 'terraform'] }).catch(() => undefined);
		return repo;
	}

	async repository(fullName: string): Promise<GitHubRepo> {
		const repo = parseRepo(await this.call('GET', `/repos/${fullName}`));
		if (!repo) {
			throw new GitHubError('other', 'GitHub sent an answer CloudForge does not understand.');
		}
		return repo;
	}

	/** Emails the person an invitation from GitHub. On a personal repository GitHub always grants write access. */
	async invite(fullName: string, login: string, canEdit: boolean): Promise<void> {
		await this.call('PUT', `/repos/${fullName}/collaborators/${encodeURIComponent(login)}`, { permission: canEdit ? 'push' : 'pull' });
	}

	/** The commit a branch points at. A repository made a moment ago can take a few seconds to have one. */
	async head(repo: GitHubRepo): Promise<string> {
		for (let attempt = 0; ; attempt++) {
			try {
				const value = await this.call('GET', `/repos/${repo.fullName}/git/ref/heads/${encodeURI(repo.defaultBranch)}`);
				const sha = isRecord(value) && isRecord(value.object) ? value.object.sha : undefined;
				if (typeof sha === 'string') {
					return sha;
				}
				throw new GitHubError('other', 'GitHub sent an answer CloudForge does not understand.');
			} catch (error) {
				if (attempt >= 4 || !(error instanceof GitHubError) || (error.failure !== 'notFound' && error.failure !== 'changed')) {
					throw error;
				}
				await this.wait(500 * 2 ** attempt);
			}
		}
	}

	/** Makes the repository hold exactly these files, as one new version on top of `parent`. Returns the new commit. */
	async replaceFiles(repo: GitHubRepo, parent: string, files: readonly SharedFile[], message: string): Promise<string> {
		const tree: unknown[] = [];
		for (const file of files) {
			const content = asText(file.bytes);
			if (content !== undefined) {
				tree.push({ path: file.path, mode: '100644', type: 'blob', content });
				continue;
			}
			const blob = await this.call('POST', `/repos/${repo.fullName}/git/blobs`, { content: Buffer.from(file.bytes).toString('base64'), encoding: 'base64' });
			tree.push({ path: file.path, mode: '100644', type: 'blob', sha: isRecord(blob) ? blob.sha : undefined });
		}
		const made = await this.call('POST', `/repos/${repo.fullName}/git/trees`, { tree });
		const commit = await this.call('POST', `/repos/${repo.fullName}/git/commits`, { message, tree: isRecord(made) ? made.sha : undefined, parents: [parent] });
		const sha = isRecord(commit) ? commit.sha : undefined;
		if (typeof sha !== 'string') {
			throw new GitHubError('other', 'GitHub sent an answer CloudForge does not understand.');
		}
		await this.call('PATCH', `/repos/${repo.fullName}/git/refs/heads/${encodeURI(repo.defaultBranch)}`, { sha, force: false });
		return sha;
	}
}
