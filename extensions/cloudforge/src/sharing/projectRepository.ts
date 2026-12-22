/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Saving, sending and getting versions of a project. Works on the small part of the Git extension's
// repository it needs, so tests can run it against real Git. No `vscode` import.

import { keepLocalReason, type SyncState } from './shareModel.ts';

interface GitPath { readonly fsPath: string }
interface GitChange { readonly uri: GitPath; readonly renameUri?: GitPath | undefined; readonly originalUri: GitPath }
interface GitBranch {
	readonly name?: string;
	readonly commit?: string;
	readonly ahead?: number;
	readonly behind?: number;
	readonly upstream?: { readonly remote: string; readonly name: string };
}

export interface GitCommitInfo {
	readonly hash: string;
	readonly message: string;
	readonly authorName?: string;
	readonly authorDate?: Date;
}

/** The members of the Git extension API's `Repository` that sharing uses. */
export interface GitRepository {
	readonly rootUri: GitPath;
	readonly state: {
		readonly HEAD: GitBranch | undefined;
		readonly remotes: readonly { readonly name: string; readonly fetchUrl?: string; readonly pushUrl?: string }[];
		readonly mergeChanges: readonly GitChange[];
		readonly indexChanges: readonly GitChange[];
		readonly workingTreeChanges: readonly GitChange[];
		readonly untrackedChanges: readonly GitChange[];
	};
	status(): Promise<void>;
	getConfig(key: string): Promise<string>;
	getGlobalConfig(key: string): Promise<string>;
	setConfig(key: string, value: string): Promise<string>;
	add(paths: string[]): Promise<void>;
	revert(paths: string[]): Promise<void>;
	commit(message: string, options?: { postCommitCommand?: string | null }): Promise<void>;
	createBranch(name: string, checkout: boolean, ref?: string): Promise<void>;
	deleteBranch(name: string, force?: boolean): Promise<void>;
	checkout(ref: string): Promise<void>;
	addRemote(name: string, url: string): Promise<void>;
	removeRemote(name: string): Promise<void>;
	fetch(options?: { remote?: string }): Promise<void>;
	merge(ref: string): Promise<void>;
	mergeAbort(): Promise<void>;
	push(remote?: string, branch?: string, setUpstream?: boolean): Promise<void>;
	buffer(ref: string, path: string): Promise<Uint8Array>;
	getCommit(ref: string): Promise<{ readonly hash: string }>;
	log(options?: { maxEntries?: number; path?: string }): Promise<GitCommitInfo[]>;
}

export interface ProjectChange {
	/** Relative to the project folder, `/` separated. */
	readonly file: string;
	readonly fsPath: string;
	readonly conflict: boolean;
}

const slashes = (path: string): string => path.replace(/\\/g, '/').replace(/\/+$/, '');

/** `path` relative to `folder`, or `undefined` when it is outside. Drive letters can differ in case. */
export function relativeTo(folder: string, path: string, caseInsensitive = process.platform === 'win32'): string | undefined {
	const base = slashes(folder);
	const target = slashes(path);
	const fold = (value: string): string => caseInsensitive ? value.toLowerCase() : value;
	return fold(target).startsWith(`${fold(base)}/`) ? target.slice(base.length + 1) : undefined;
}

export class ProjectRepository {
	readonly git: GitRepository;
	readonly folder: string;

	constructor(git: GitRepository, folder: string) {
		this.git = git;
		this.folder = folder;
	}

	/** The project is one folder of a larger repository, whose other files CloudForge leaves alone. */
	get isInsideLarger(): boolean {
		return relativeTo(this.git.rootUri.fsPath, this.folder) !== undefined;
	}

	remote(): { readonly name: string; readonly url: string } | undefined {
		const { HEAD, remotes } = this.git.state;
		const chosen = remotes.find(item => item.name === HEAD?.upstream?.remote) ?? remotes.find(item => item.name === 'origin') ?? remotes[0];
		const url = chosen?.fetchUrl ?? chosen?.pushUrl;
		return chosen && url ? { name: chosen.name, url } : undefined;
	}

	/** Changed project files that may be shared. */
	changes(): ProjectChange[] {
		const { mergeChanges, indexChanges, workingTreeChanges, untrackedChanges } = this.git.state;
		const found = new Map<string, ProjectChange>();
		const collect = (items: readonly GitChange[], conflict: boolean) => {
			for (const item of items) {
				// A rename is two paths to stage: the old one gone and the new one added.
				for (const uri of [item.uri, item.originalUri, item.renameUri]) {
					const file = uri && relativeTo(this.folder, uri.fsPath);
					if (uri && file && !keepLocalReason(file) && !found.has(file)) {
						found.set(file, { file, fsPath: uri.fsPath, conflict });
					}
				}
			}
		};
		collect(mergeChanges, true);
		collect(indexChanges, false);
		collect(workingTreeChanges, false);
		collect(untrackedChanges, false);
		return [...found.values()].sort((a, b) => a.file.localeCompare(b.file));
	}

	sync(): SyncState {
		const { HEAD } = this.git.state;
		const changes = this.changes();
		const hasRemote = this.remote() !== undefined;
		return {
			changes: changes.filter(change => !change.conflict).length,
			// A branch that was never sent has no counts; its versions are all still to share.
			ahead: HEAD?.upstream ? HEAD.ahead ?? 0 : hasRemote && HEAD?.commit ? 1 : 0,
			behind: HEAD?.behind ?? 0,
			conflicts: changes.filter(change => change.conflict).length,
			hasRemote,
		};
	}

	async identity(): Promise<{ readonly name: string; readonly email: string }> {
		const read = async (key: string): Promise<string> => {
			const own = await this.git.getConfig(key).catch(() => '');
			return (own || await this.git.getGlobalConfig(key).catch(() => '')).trim();
		};
		return { name: await read('user.name'), email: await read('user.email') };
	}

	/** Saves the shareable changes as one version. Returns false when there was nothing to save. */
	async saveVersion(note: string): Promise<boolean> {
		await this.git.status();
		if (this.git.state.mergeChanges.length) {
			// Staging these would save Git's conflict markers as if they were the chosen text.
			throw new Error('Choose which version to keep for each file first.');
		}
		// Something staged by hand that must stay here (state, variable values) is taken out again.
		const mustStay = this.git.state.indexChanges
			.map(change => change.uri.fsPath)
			.filter(path => { const file = relativeTo(this.folder, path); return file === undefined || keepLocalReason(file) !== undefined; });
		if (mustStay.length) {
			await this.git.revert(mustStay);
		}
		const files = this.changes().map(change => change.fsPath);
		if (!files.length) {
			return false;
		}
		await this.git.add(files);
		await this.git.commit(note, { postCommitCommand: null });
		return true;
	}

	/** Sends saved versions. The first time, this links the branch to the shared one. */
	async send(): Promise<void> {
		await this.git.status();
		const branch = this.git.state.HEAD;
		const remote = this.remote();
		if (!branch?.name || !remote) {
			throw new Error('Connect this project to a repository first.');
		}
		await this.git.push(branch.upstream?.remote ?? remote.name, branch.upstream && branch.upstream.name !== branch.name ? `${branch.name}:${branch.upstream.name}` : branch.name, !branch.upstream);
		await this.git.status();
	}

	/** Looks for newer versions without changing any file. */
	async check(): Promise<void> {
		const remote = this.remote();
		if (remote) {
			await this.git.fetch({ remote: remote.name });
		}
		await this.git.status();
	}

	/**
	 * Gets newer versions and combines them with the ones here. Returns `conflicts` when both sides
	 * changed the same lines. Changes must be in a version first, so nothing can be lost.
	 */
	async getLatest(): Promise<'upToDate' | 'updated' | 'conflicts'> {
		await this.check();
		const head = this.git.state.HEAD;
		const shared = await this.sharedBranch();
		// A branch that is not linked yet has no count of newer versions, so Git is asked to look.
		if (!shared || (head?.upstream && !head.behind)) {
			return 'upToDate';
		}
		try {
			await this.git.merge(shared);
		} catch (error) {
			await this.git.status();
			if (this.git.state.mergeChanges.length) {
				return 'conflicts';
			}
			throw error;
		}
		await this.git.status();
		return this.git.state.HEAD?.commit === head?.commit ? 'upToDate' : 'updated';
	}

	/** The branch on the host that this one follows, or one there with the same name. */
	private async sharedBranch(): Promise<string | undefined> {
		const { HEAD } = this.git.state;
		if (HEAD?.upstream) {
			return `${HEAD.upstream.remote}/${HEAD.upstream.name}`;
		}
		const ref = `${this.remote()?.name}/${HEAD?.name}`;
		return await this.git.getCommit(ref).then(() => true, () => false) ? ref : undefined;
	}

	/** Two versions are being combined. Asking Git also covers worktrees and projects inside a larger repository. */
	isMerging(): Promise<boolean> {
		return this.git.getCommit('MERGE_HEAD').then(() => true, () => false);
	}

	/** Both sides of a conflicted file, byte for byte. A side that deleted the file has no content. */
	async sides(change: ProjectChange): Promise<{ readonly mine?: Uint8Array; readonly theirs?: Uint8Array }> {
		const read = (ref: string) => this.git.buffer(ref, change.fsPath).then(bytes => bytes, () => undefined);
		// MERGE_HEAD, not the shared branch: that one moves on when Git fetches in the background.
		const sides = { mine: await read('HEAD'), theirs: await read('MERGE_HEAD') };
		if (!sides.mine && !sides.theirs) {
			throw new Error(`Git could not read either version of ${change.file}.`);
		}
		return sides;
	}

	/** Finishes combining once every conflict is decided. */
	async finishMerge(): Promise<boolean> {
		await this.git.status();
		if (this.git.state.mergeChanges.length) {
			return false;
		}
		await this.git.commit('Combine shared changes', { postCommitCommand: null });
		await this.git.status();
		return true;
	}
}
