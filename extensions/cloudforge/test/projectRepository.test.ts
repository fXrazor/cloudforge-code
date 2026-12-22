/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Runs sharing against real Git, with a bare repository standing in for the Git host.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { ProjectRepository, relativeTo, type GitRepository } from '../src/sharing/projectRepository.ts';
import { mergeGitignore } from '../src/sharing/shareModel.ts';

const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' };
const run = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** The Git extension's repository, on the command line. */
function repositoryAt(root: string): GitRepository {
	const quiet = (...args: string[]): string => { try { return run(root, ...args).trim(); } catch { return ''; } };
	const uri = (file: string) => ({ fsPath: join(root, file) });
	const state = { HEAD: undefined, remotes: [], mergeChanges: [], indexChanges: [], workingTreeChanges: [], untrackedChanges: [] } as {
		-readonly [K in keyof GitRepository['state']]: GitRepository['state'][K] extends readonly (infer T)[] ? T[] : GitRepository['state'][K];
	};
	const status = async (): Promise<void> => {
		state.mergeChanges = []; state.indexChanges = []; state.workingTreeChanges = []; state.untrackedChanges = [];
		for (const line of run(root, 'status', '--porcelain', '-uall', '--no-renames').split('\n').filter(Boolean)) {
			const [x, y, file] = [line[0], line[1], line.slice(3).replace(/^"|"$/g, '')];
			const change = { uri: uri(file), originalUri: uri(file) };
			if (x === '?') { state.untrackedChanges.push(change); }
			else if (x === 'U' || y === 'U' || (x === y && 'AD'.includes(x))) { state.mergeChanges.push(change); }
			else {
				if (x !== ' ') { state.indexChanges.push(change); }
				if (y !== ' ') { state.workingTreeChanges.push(change); }
			}
		}
		const upstream = quiet('rev-parse', '--abbrev-ref', '@{u}');
		const [behind, ahead] = upstream ? run(root, 'rev-list', '--left-right', '--count', '@{u}...HEAD').trim().split('\t').map(Number) : [];
		state.HEAD = { name: quiet('symbolic-ref', '--short', 'HEAD'), commit: quiet('rev-parse', '--verify', 'HEAD') || undefined, ahead, behind, upstream: upstream ? { remote: upstream.split('/')[0], name: upstream.split('/').slice(1).join('/') } : undefined };
		state.remotes = quiet('remote').split('\n').filter(Boolean).map(name => ({ name, fetchUrl: quiet('remote', 'get-url', name) }));
	};
	const act = (...args: string[]) => async (): Promise<void> => { run(root, ...args); await status(); };
	return {
		rootUri: { fsPath: root }, state, status,
		getConfig: async key => run(root, 'config', key), getGlobalConfig: async key => run(root, 'config', '--global', key), setConfig: async (key, value) => run(root, 'config', key, value),
		add: paths => act('add', '-A', '--', ...paths)(), revert: paths => act('reset', '-q', '--', ...paths)(), commit: message => act('commit', '-q', '-m', message)(),
		createBranch: name => act('checkout', '-q', '-b', name)(), checkout: ref => act('checkout', '-q', ref)(),
		addRemote: (name, url) => act('remote', 'add', name, url)(), removeRemote: name => act('remote', 'remove', name)(),
		fetch: options => act('fetch', '-q', options?.remote ?? 'origin')(), merge: ref => act('merge', '-q', '--no-edit', ref)(), mergeAbort: act('merge', '--abort'),
		push: (remote, branch, setUpstream) => act('push', '-q', ...(setUpstream ? ['-u'] : []), remote!, branch!)(),
		deleteBranch: name => act('branch', '-q', '-D', name)(),
		buffer: async (ref, path) => execFileSync('git', ['show', `${ref}:${relativeTo(root, path)}`], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] }),
		getCommit: async ref => ({ hash: run(root, 'rev-parse', '--verify', '-q', `${ref}^{commit}`).trim() }), log: async () => [],
	};
}

function put(root: string, file: string, text: string): void {
	mkdirSync(dirname(join(root, file)), { recursive: true });
	writeFileSync(join(root, file), text);
}

async function sharedPair(work: (mine: ProjectRepository, theirs: ProjectRepository) => Promise<void>): Promise<void> {
	const base = mkdtempSync(join(tmpdir(), 'cf-share-'));
	try {
		run(base, 'init', '-q', '--bare', '-b', 'main', 'host.git');
		const a = join(base, 'mine');
		mkdirSync(a);
		run(a, 'init', '-q', '-b', 'main');
		put(a, 'architectures/net/main.tf', 'one\ntwo\nthree\n');
		put(a, 'architectures/net/terraform.tfstate', '{"secret":1}');
		put(a, 'architectures/net/prod.tfvars', 'password = "x"');
		put(a, '.gitignore', mergeGitignore(undefined));
		const mine = new ProjectRepository(repositoryAt(a), a);
		await mine.git.addRemote('origin', join(base, 'host.git'));
		assert.equal(await mine.saveVersion('First'), true);
		await mine.send();
		run(base, 'clone', '-q', 'host.git', 'theirs');
		const theirs = new ProjectRepository(repositoryAt(join(base, 'theirs')), join(base, 'theirs'));
		await theirs.git.status();
		await work(mine, theirs);
	} finally {
		rmSync(base, { recursive: true, force: true });
	}
}

test('a first share sends the project and keeps state and values here', () => sharedPair(async (mine, theirs) => {
	assert.deepEqual(run(theirs.folder, 'ls-files').trim().split('\n'), ['.gitignore', 'architectures/net/main.tf']);
	assert.deepEqual(mine.sync(), { changes: 0, ahead: 0, behind: 0, conflicts: 0, hasRemote: true });
}));

test('state forced into the index by hand is still not shared', () => sharedPair(async mine => {
	run(mine.folder, 'add', '-f', 'architectures/net/terraform.tfstate');
	put(mine.folder, 'architectures/net/main.tf', 'changed\n');
	assert.equal(await mine.saveVersion('Change'), true);
	assert.ok(!run(mine.folder, 'ls-files').includes('tfstate'));
	assert.equal(await mine.saveVersion('Nothing'), false);
}));

test('deleting and adding files travels to the other person', () => sharedPair(async (mine, theirs) => {
	rmSync(join(theirs.folder, 'architectures/net/main.tf'));
	put(theirs.folder, 'architectures/net/network.tf', 'new\n');
	await theirs.saveVersion('Rename');
	await theirs.send();
	await mine.check();
	assert.equal(mine.sync().behind, 1);
	assert.equal(await mine.getLatest(), 'updated');
	assert.deepEqual(run(mine.folder, 'ls-files').trim().split('\n'), ['.gitignore', 'architectures/net/network.tf']);
	assert.equal(await mine.getLatest(), 'upToDate');
	assert.ok(readFileSync(join(mine.folder, 'architectures/net/terraform.tfstate'), 'utf8'));
}));

test('a clash shows both sides, and choosing one finishes and shares', () => sharedPair(async (mine, theirs) => {
	put(theirs.folder, 'architectures/net/main.tf', 'theirs\n');
	await theirs.saveVersion('Theirs');
	await theirs.send();
	put(mine.folder, 'architectures/net/main.tf', 'mine\n');
	await mine.saveVersion('Mine');
	await assert.rejects(mine.send());
	assert.equal(await mine.getLatest(), 'conflicts');
	const [clash] = mine.changes().filter(change => change.conflict);
	assert.equal(clash.file, 'architectures/net/main.tf');
	assert.equal(await mine.isMerging(), true);
	await assert.rejects(mine.saveVersion('Too early'));
	// A newer version fetched in the background is not part of what is being combined.
	put(theirs.folder, 'architectures/net/main.tf', 'later\n');
	await theirs.saveVersion('Later');
	await theirs.send();
	await mine.check();
	const sides = await mine.sides(clash);
	assert.deepEqual([sides.mine, sides.theirs].map(String), ['mine\n', 'theirs\n']);
	assert.equal(await mine.finishMerge(), false);
	writeFileSync(clash.fsPath, 'theirs\n');
	await mine.git.add([clash.fsPath]);
	assert.equal(await mine.finishMerge(), true);
	assert.equal(await mine.isMerging(), false);
	assert.equal(await mine.getLatest(), 'updated');
	await mine.send();
	assert.equal(await theirs.getLatest(), 'updated');
}));

test('a branch that is not linked to the shared one still gets newer versions', () => sharedPair(async (mine, theirs) => {
	put(theirs.folder, 'architectures/net/new.tf', 'new\n');
	await theirs.saveVersion('New');
	await theirs.send();
	run(mine.folder, 'branch', '--unset-upstream');
	assert.equal(await mine.getLatest(), 'updated');
	assert.equal(await mine.getLatest(), 'upToDate');
	await mine.send();
	assert.equal(mine.git.state.HEAD?.upstream?.name, 'main');
}));

test('a suggestion goes to its own branch and leaves the shared one alone', () => sharedPair(async (mine, theirs) => {
	await mine.git.createBranch('suggest/firewall', true);
	put(mine.folder, 'architectures/net/fw.tf', 'fw\n');
	await mine.saveVersion('Firewall');
	await mine.send();
	assert.equal(await theirs.getLatest(), 'upToDate');
	assert.ok(run(theirs.folder, 'branch', '-r').includes('origin/suggest/firewall'));
	await mine.git.checkout('main');
	assert.ok(!run(mine.folder, 'ls-files').includes('fw.tf'));
}));

test('a project inside a larger repository leaves other files alone', () => sharedPair(async mine => {
	const inside = new ProjectRepository(mine.git, join(mine.folder, 'architectures/net'));
	put(mine.folder, 'outside.txt', 'x');
	put(mine.folder, 'architectures/net/in.tf', 'x');
	await mine.git.status();
	assert.equal(inside.isInsideLarger, true);
	assert.deepEqual(inside.changes().map(change => change.file), ['in.tf']);
}));
