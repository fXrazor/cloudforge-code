/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	adoptedArchitectures, architectureOf, defaultVersionNote, describeSync, explainGitError, findSecrets, gitHubRepository, hasLocalPath, hostOfRemote,
	isRepositoryName, keepLocalReason, mergeGitignore, openLink, outsideModules, projectReadme, proposePage, repositoryFromLink, repositoryName, webPageOf,
} from '../src/sharing/shareModel.ts';
import { restoredViewState, sanitizeViewState } from '../src/canvas/protocol.ts';
import { canvasHistoryDocument } from '../src/history/revisionModel.ts';
import { layoutAction, layoutFileText, layoutHash, parseLayoutFile } from '../src/sharing/sharedLayoutModel.ts';
import { GitHubApi, GitHubError } from '../src/sharing/gitHubApi.ts';
import { buildSharePage, parseSharePageMessage } from '../src/sharing/sharePage.ts';

test('repository names come out valid for every host', () => {
	assert.equal(repositoryName('Café Platform (Prod)!'), 'cafe-platform-prod');
	assert.equal(repositoryName('???'), 'cloudforge-project');
	assert.ok(isRepositoryName(repositoryName('x'.repeat(300))));
	assert.equal(isRepositoryName('..'), false);
	assert.equal(isRepositoryName('a/b'), false);
});

test('each host is recognised and gets its own web pages', () => {
	assert.equal(hostOfRemote('git@github.com:me/net.git'), 'github');
	assert.equal(hostOfRemote('https://gitlab.example.com/a/b/c.git'), 'gitlab');
	assert.equal(hostOfRemote('git@ssh.dev.azure.com:v3/org/proj/repo'), 'azure');
	assert.equal(hostOfRemote('https://bitbucket.org/me/net.git'), 'bitbucket');
	assert.equal(hostOfRemote('https://codeberg.org/me/net.git'), 'other');
	assert.deepEqual(gitHubRepository('https://github.com/me/net.git'), { owner: 'me', name: 'net' });
	assert.equal(webPageOf('git@ssh.dev.azure.com:v3/org/proj/repo'), 'https://dev.azure.com/org/proj/_git/repo');
	assert.equal(proposePage('git@github.com:me/net.git', 'suggest/a', 'main'), 'https://github.com/me/net/compare/main...suggest%2Fa?expand=1');
	assert.match(proposePage('https://gitlab.com/g/p.git', 'suggest/a', 'main')!, /merge_requests\/new\?/);
});

test('state, variable values and keys never leave this computer', () => {
	for (const file of ['architectures/net/terraform.tfstate', 'a/terraform.tfstate.backup', 'a/prod.tfvars', 'a/prod.auto.tfvars.json', 'a/plan.tfplan', '.env', 'a/.env.local', 'keys/id.pem', 'a/.terraform/x', 'repos/other/main.tf', 'A/PROD.TFVARS']) {
		assert.ok(keepLocalReason(file), file);
	}
	for (const file of ['architectures/net/main.tf', 'a/variables.tf', 'a/prod.tfvars.example', '.env.example', 'a/.terraform.lock.hcl', 'a/.cloudforge/canvas.json', 'cloudforge.project.json']) {
		assert.equal(keepLocalReason(file), undefined, file);
	}
});

test('the ignore block is added once and leaves the person\'s own lines alone', () => {
	const first = mergeGitignore('node_modules/\r\n');
	assert.ok(first.startsWith('node_modules/\n\n# >>> CloudForge'));
	assert.equal(mergeGitignore(first), first);
	assert.equal(mergeGitignore(`${first}mine\n`), `${first}mine\n`);
});

test('typed-in secrets are found and references are not', () => {
	const text = ['administrator_password = "hunter2"', 'admin_password = var.admin_password', 'key_vault_secret_id = "abc"', 'password = "${random_password.db.result}"', 'x = "AKIAABCDEFGHIJKLMNOP"', '-----BEGIN RSA PRIVATE KEY-----'].join('\n');
	const found = findSecrets('main.tf', text);
	assert.deepEqual(found.map(item => item.line), [1, 5, 6]);
	assert.ok(!JSON.stringify(found).includes('hunter2'));
});

test('project contents are described from the marker and folders', () => {
	const list = adoptedArchitectures({ architectures: [{ name: 'Root', path: '.' }, { name: 'Net', path: 'infra/net' }, { name: 'Bad', path: '../x' }] });
	assert.deepEqual(list.map(item => item.name), ['Root', 'Net']);
	assert.equal(architectureOf('infra/net/main.tf', list), 'Net');
	assert.equal(architectureOf('infra/other.tf', list), 'Root');
	assert.equal(defaultVersionNote(['infra/net/.cloudforge/canvas.json'], list), 'Rearrange Net');
	assert.equal(hasLocalPath('{"path":"C:\\\\Users\\\\x"}'), true);
	assert.deepEqual(outsideModules('module "a" {\n  source = "../shared"\n}\nmodule "b" {\n  source = "./in"\n}'), ['../shared']);
	assert.ok(!projectReadme('P', list, 'https://user:token@github.com/me/net.git').includes('token'));
});

test('open links carry only a plain network address', () => {
	const link = new URL(openLink('cloudforge', 'cloudforge.cloudforge', 'https://user:tok@github.com/me/net.git')!);
	assert.ok(!link.href.includes('tok%'));
	assert.equal(repositoryFromLink(link.pathname, link.search.slice(1)), 'https://github.com/me/net.git');
	for (const repo of ['file:///c/x', 'ext::sh -c id', '--upload-pack=x', 'C:\\x', 'http://a/b', 'ssh://-oProxyCommand=x/y']) {
		assert.equal(repositoryFromLink('/open-project', `repo=${encodeURIComponent(repo)}`), undefined, repo);
	}
});

test('sync state gives one next step', () => {
	const base = { changes: 0, ahead: 0, behind: 0, conflicts: 0, hasRemote: true };
	assert.equal(describeSync(base).next, 'none');
	assert.equal(describeSync({ ...base, changes: 2 }).next, 'share');
	assert.equal(describeSync({ ...base, changes: 2, behind: 1 }).next, 'getLatest');
	assert.equal(describeSync({ ...base, behind: 1, conflicts: 1 }).next, 'resolve');
	assert.equal(describeSync({ ...base, hasRemote: false }).next, 'connect');
});

test('Git failures become a next step without leaking credentials', () => {
	assert.match(explainGitError({ gitErrorCode: 'PushRejected', stderr: 'remote: error: GH006: Protected branch update failed' }), /Suggest changes/);
	assert.match(explainGitError({ gitErrorCode: 'PushRejected', stderr: '! [rejected] main -> main (fetch first)' }), /Get latest/);
	assert.match(explainGitError({ stderr: 'fatal: Authentication failed' }), /sign-in/);
	assert.ok(!explainGitError({ stderr: 'fatal: odd https://me:tok@host/x' }).includes('tok'));
});

test('the layout file names resources by Terraform address and is the same on every computer', () => {
	const one = { addresses: { 'node-1': 'azurerm_vnet.a', 'node-2': 'azurerm_subnet.b' }, positions: { 'node-1': { x: 1, y: 2 } }, containers: { 'node-2': 'node-1' } };
	const two = { containers: { 'node-1': 'node-9' }, positions: { 'node-9': { y: 2, x: 1 } }, addresses: { 'node-9': 'azurerm_vnet.a', 'node-1': 'azurerm_subnet.b' } };
	assert.equal(layoutFileText(one), layoutFileText(two));
	assert.equal(layoutHash(one), layoutHash(parseLayoutFile(layoutFileText(one))!));
	assert.equal(parseLayoutFile('<<<<<<< HEAD'), undefined);
	assert.equal(parseLayoutFile(JSON.stringify({ format: 'cloudforge.canvas', formatVersion: 2, layout: {} })), undefined);
});

test('a layout someone else brings in reads as unchanged, with their own view of the graph kept out', () => {
	const pins = { 'node-1': { x: 5, y: 6 } };
	const mine = sanitizeViewState({
		addresses: { 'node-1': 'azurerm_vnet.a', 'node-2': 'azurerm_subnet.b' }, nodePositions: { visual: { 'node-1': { x: 1, y: 2 }, 'node-2': { x: 3, y: 4 } } },
		appearance: { 'node-2': { visualParent: 'azurerm_vnet.a', containerSize: { width: 300, height: 200 } } }, frames: [{ id: 'f1', title: 'node-1', color: 'blue', x: 0, y: 0, width: 400, height: 300 }],
		graph: { lens: 'security', pins }, layoutOrigin: 'user',
	});
	const saved = JSON.parse(canvasHistoryDocument(mine as unknown as Record<string, unknown>)!);
	const file = parseLayoutFile(layoutFileText(saved))!;
	assert.equal((file.frames as { title: string }[])[0].title, 'node-1');
	const theirs = JSON.parse(canvasHistoryDocument(restoredViewState({}, file) as unknown as Record<string, unknown>)!);
	assert.equal(theirs.nodePositions.visual['azurerm_vnet.a'].x, 1);
	assert.equal(layoutHash(theirs), layoutHash(file));
	assert.equal(layoutHash({ ...saved, graph: { lens: 'all', pins } }), layoutHash(saved));
	assert.notEqual(layoutHash({ ...saved, graph: { lens: 'all', pins: {} } }), layoutHash(saved));
	assert.equal(layoutHash({ ...saved, collapsedGroups: undefined }), layoutHash(saved));
});

test('a layout is never replaced silently when both sides moved', () => {
	assert.equal(layoutAction('a', 'a', undefined), 'none');
	assert.equal(layoutAction('b', 'a', 'a'), 'write');
	assert.equal(layoutAction('a', 'b', 'a'), 'apply');
	assert.equal(layoutAction('b', 'c', 'a'), 'ask');
	assert.equal(layoutAction(undefined, 'c', undefined), 'apply');
	assert.equal(layoutAction('b', undefined, undefined), 'write');
});

interface Sent { method: string; path: string; body?: Record<string, unknown> }
function fakeGitHub(answer: (sent: Sent) => [number, unknown]): { api: GitHubApi; sent: Sent[] } {
	const sent: Sent[] = [];
	const send = async (url: string | URL | Request, init?: RequestInit) => {
		const item: Sent = { method: init!.method!, path: String(url).replace('https://api.github.com', ''), body: init?.body ? JSON.parse(String(init.body)) : undefined };
		sent.push(item);
		const [status, body] = answer(item);
		return new Response(status === 204 ? null : JSON.stringify(body), { status });
	};
	return { api: new GitHubApi('t', send as typeof fetch, async () => { }), sent };
}
const repo = (name: string, extra: object = {}) => ({ full_name: `me/${name}`, clone_url: `https://github.com/me/${name}.git`, html_url: `https://github.com/me/${name}`, private: true, default_branch: 'main', ...extra });

test('a repository goes to the chosen owner, and a refused label does not stop sharing', async () => {
	const { api, sent } = fakeGitHub(item => item.method === 'PUT' ? [403, { message: 'no' }] : [201, repo('net')]);
	const made = await api.createRepository({ owner: 'Acme', login: 'me', name: 'net', description: 'a\nb', isPrivate: true });
	assert.equal(made.cloneUrl, 'https://github.com/me/net.git');
	assert.equal(sent[0].path, '/orgs/Acme/repos');
	assert.equal(sent[0].body?.private, true);
	assert.equal(sent[0].body?.description, 'a b');
});

test('GitHub failures say what to do', async () => {
	const failure = async (status: number, body: unknown) => {
		const { api } = fakeGitHub(() => [status, body]);
		return api.createRepository({ owner: 'me', login: 'me', name: 'net', description: '', isPrivate: true }).then(() => '', error => (error as GitHubError).failure);
	};
	assert.equal(await failure(401, {}), 'signIn');
	assert.equal(await failure(422, { message: 'Repository creation failed.', errors: [{ message: 'name already exists on this account' }] }), 'exists');
	assert.equal(await failure(403, { message: 'x' }), 'denied');
});

test('CloudForge projects are listed first and foreign addresses are dropped', async () => {
	const { api } = fakeGitHub(() => [200, [repo('a'), repo('b', { topics: ['cloudforge-project'] }), repo('c', { clone_url: 'https://evil.example/c.git' })]]);
	assert.deepEqual((await api.repositories()).map(item => item.fullName), ['me/b', 'me/a']);
});

test('one architecture is sent as one version, waiting for a new repository', async () => {
	let tries = 0;
	const { api, sent } = fakeGitHub(item => item.path.includes('/git/ref/') ? (++tries < 3 ? [409, { message: 'Git Repository is empty.' }] : [200, { object: { sha: 'p' } }]) : [201, { sha: 's' }]);
	const target = { fullName: 'me/a', description: '', isPrivate: true, cloneUrl: '', webUrl: '', defaultBranch: 'main', isProject: true };
	const parent = await api.head(target);
	await api.replaceFiles(target, parent, [{ path: 'main.tf', bytes: Buffer.from('é') }, { path: 'x.png', bytes: Uint8Array.of(0xff, 0) }], 'note');
	const tree = sent.find(item => item.path.endsWith('/git/trees'))!.body!.tree as { path: string; content?: string; sha?: string }[];
	assert.deepEqual(tree.map(item => [item.path, item.content ?? item.sha]), [['main.tf', 'é'], ['x.png', 's']]);
	assert.deepEqual(sent.at(-1)!.body, { sha: 's', force: false });
});

test('page messages are checked before anything acts on them', () => {
	assert.deepEqual(parseSharePageMessage({ type: 'share', host: 'github', owner: 'me', name: 'n', address: '' }), { type: 'share', host: 'github', owner: 'me', name: 'n', isPrivate: true, address: '', confirmed: false });
	for (const bad of [null, { type: 'x' }, { type: 'openFile', file: '../../a' }, { type: 'openFile', file: 'C:\\a' }, { type: 'resolve', file: 'a', choice: 'all' }, { type: 'invite', login: 'a/b' }, { type: 'openVersion', id: '--x' }]) {
		assert.equal(parseSharePageMessage(bad), undefined);
	}
});

test('the page script parses and its policy blocks everything else', () => {
	const html = buildSharePage({ nonce: 'n', cspSource: 'vscode-resource:' });
	assert.match(html, /default-src 'none'/);
	assert.doesNotThrow(() => new Function(/<script nonce="n">([\s\S]*)<\/script>/.exec(html)![1]));
	assert.ok(!html.includes('--vscode-button-secondary'));
});
