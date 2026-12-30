/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { neededRepositories } from '../src/project/model.ts';
import { findProjectFile, isInGit, parseProjectFile, projectTarget, readProjectFile, serializeProjectFile, writeProjectFile, type ProjectFile } from '../src/projectFile/projectFile.ts';
import { describeWindow, isInsidePath, parseWindowLayout, type OpenTab, type WindowLayout } from '../src/projectFile/windowLayout.ts';

const layout: WindowLayout = {
	window: { sideBar: { visible: true, size: 300, view: 'workbench.view.extension.cloudforge' }, panel: { visible: false } },
	grid: { orientation: 0, groups: [{ size: 0.6 }, { size: 0.4 }] },
	groups: [{ tabs: [{ architecture: 'network' }], active: 0 }, { tabs: [{ file: 'architectures/network/main.tf' }, { page: 'documents' }], active: 1 }],
	activeGroup: 0,
	architecture: 'network',
};
const shop: ProjectFile = { id: '0f8fad5b-d9cb-469f-a165-70867728950e', name: 'Shop', workspace: 'Shop.code-workspace', repository: 'https://github.com/someone/shop.git', layout };

async function projectFolder(...files: string[]): Promise<string> {
	const folder = await mkdtemp(join(tmpdir(), 'cf-project-file-'));
	for (const file of files) {
		await writeFile(join(folder, file), '{}');
	}
	return folder;
}

test('a project file round-trips, and other files are refused with the reason', () => {
	const text = serializeProjectFile(shop);
	assert.deepEqual(parseProjectFile(text, 'x'), shop);
	assert.deepEqual(parseProjectFile('\uFEFF' + text, 'x'), shop);
	assert.equal(parseProjectFile('not json', 'x'), 'invalid');
	assert.equal(parseProjectFile('null', 'x'), 'invalid');
	assert.equal(parseProjectFile('{"format":"cloudforge.sketch","version":1}', 'x'), 'invalid');
	assert.equal(parseProjectFile('{"format":"cloudforge.project","version":2}', 'x'), 'newer');
});

test('a project file from someone else cannot point outside its folder or carry a password', () => {
	const read = parseProjectFile(JSON.stringify({
		format: 'cloudforge.project', version: 1, id: shop.id, name: '..\\evil', workspace: '..\\other\\x.code-workspace', repository: 'https://me:token@github.com/a/b.git',
		layout: { groups: [{ tabs: [{ file: '../../secret.txt' }, { file: 'C:/Windows/win.ini' }, { file: 'a\\b.tf' }, { page: 'toString' }, { file: 'main.tf', editor: 'some.other.editor' }], active: 4 }] },
	}), 'Shop') as ProjectFile;
	assert.deepEqual(read, { id: shop.id, name: 'Shop', repository: 'https://github.com/a/b.git', layout: { groups: [{ tabs: [{ file: 'main.tf' }], active: 0 }] } });
	assert.equal(isInsidePath('a/./b'), false);
	assert.equal(isInsidePath('/a'), false);
	assert.equal(isInsidePath('a/b c.tf'), true);
});

test('writing keeps one file, and leaves it alone when nothing changed', async () => {
	const folder = await projectFolder();
	const path = join(folder, 'Shop.cfproject');
	const first = await writeProjectFile(path, shop);
	assert.ok(typeof first !== 'string');
	assert.deepEqual(await writeProjectFile(path, shop), first);
	assert.deepEqual(await readProjectFile(path), { project: shop, hash: first.hash });
	assert.deepEqual(await readdir(folder), ['Shop.cfproject']);
	assert.equal(await writeProjectFile(join(folder, 'gone', 'Shop.cfproject'), shop), 'io');
	assert.equal(await readProjectFile(join(folder, 'other.cfproject')), 'missing');
	assert.match(await readFile(path, 'utf8'), /"format": "cloudforge.project"/);
});

test('a project file opens the workspace beside it, and only in a project folder', async () => {
	const folder = await projectFolder('cloudforge.project.json', 'Shop.code-workspace', 'Other.code-workspace');
	assert.equal(await projectTarget(folder, 'Shop.code-workspace'), join(folder, 'Shop.code-workspace'));
	assert.equal(await projectTarget(folder, 'Gone.code-workspace'), folder);
	const renamed = await projectFolder('cloudforge.project.json', 'New name.code-workspace');
	assert.equal(await projectTarget(renamed, 'Shop.code-workspace'), join(renamed, 'New name.code-workspace'));
	assert.equal(await projectTarget(await projectFolder('Shop.code-workspace'), 'Shop.code-workspace'), undefined);
});

test('the project file of a folder is found after the project or the file was renamed', async () => {
	const folder = await projectFolder('Old.cfproject');
	assert.equal(await findProjectFile(folder, 'Shop'), join(folder, 'Old.cfproject'));
	await writeFile(join(folder, 'shop.cfproject'), '{}');
	assert.equal(await findProjectFile(folder, 'Shop'), join(folder, 'shop.cfproject'));
	assert.equal(await findProjectFile(folder, 'Third'), undefined);
});

test('a project inside a larger repository counts as kept in Git', async () => {
	const folder = await projectFolder();
	const inner = join(folder, 'infra', 'Shop');
	await mkdir(inner, { recursive: true });
	assert.equal(await isInGit(inner), false);
	await mkdir(join(folder, '.git'));
	assert.equal(await isInGit(inner), true);
});

const tab = (over: Partial<OpenTab>): OpenTab => ({ kind: 'file', label: '', active: false, ...over });

test('the open window is described by names that work on another computer', () => {
	const described = describeWindow({
		parts: { sideBar: { visible: true, size: 301.4, view: 'workbench.view.explorer' }, panel: { visible: false }, other: 1 },
		grid: { orientation: 0, groups: [{ size: 900 }, { size: 300 }] },
		canvasNames: new Set(['network', 'app']),
		architecture: 'app',
		groups: [
			{ active: false, tabs: [
				tab({ kind: 'webview', viewType: 'mainThreadWebview-cloudforge.architectureCanvas', label: '\u25CF network' }),
				tab({ kind: 'webview', viewType: 'mainThreadWebview-cloudforge.architectureCanvas', label: 'CloudForge Canvas' }),
				tab({ kind: 'webview', viewType: 'mainThreadWebview-cloudforge.architectureCanvas', label: 'app', active: true }),
			] },
			{ active: true, tabs: [tab({ path: 'docs/runbook.md', viewType: 'cloudforge.page' }), tab({ path: undefined }), tab({ kind: 'webview', viewType: 'mainThreadWebview-cloudforge.projectGallery', active: true })] },
			// A detached window: its tabs come back in the last group of the main one.
			{ active: false, tabs: [tab({ path: 'architectures/app/main.tf', active: true })] },
		],
	});
	assert.deepEqual(described, {
		window: { sideBar: { visible: true, size: 301, view: 'workbench.view.explorer' }, panel: { visible: false } },
		grid: { orientation: 0, groups: [{ size: 0.75 }, { size: 0.25 }] },
		groups: [
			{ tabs: [{ architecture: 'network' }, { architecture: 'app' }], active: 1 },
			{ tabs: [{ file: 'docs/runbook.md', editor: 'cloudforge.page' }, { page: 'architectures' }, { file: 'architectures/app/main.tf' }], active: 1 },
		],
		activeGroup: 1,
		architecture: 'app',
	});
	assert.deepEqual(parseWindowLayout(JSON.parse(JSON.stringify(described))), described);
});

test('a layout is limited, and a grid that does not match its groups is dropped', () => {
	const many = parseWindowLayout({ grid: { orientation: 0, groups: [{}, {}] }, groups: [{ tabs: Array.from({ length: 200 }, (_item, index) => ({ architecture: `a${index}` })), active: 100 }] });
	assert.equal(many?.grid, undefined);
	assert.equal(many?.groups[0].tabs.length, 8);
	assert.equal(many?.groups[0].active, undefined);
	assert.equal(parseWindowLayout({ groups: Array.from({ length: 13 }, () => ({ tabs: [] })) }), undefined);
	assert.equal(parseWindowLayout('x'), undefined);
});

test('only repositories that can be opened or downloaded are offered', () => {
	const repository = (displayName: string, status: 'available' | 'notInWorkspace' | 'missing' | 'changed', remote?: string) => ({ repositoryId: displayName, displayName, location: 'project' as const, status, ...(remote ? { remote } : {}) });
	assert.deepEqual(neededRepositories({ repositories: [
		repository('here', 'available', 'https://a/b'), repository('closed', 'notInWorkspace'), repository('gone', 'missing', 'https://a/c'), repository('lost', 'missing'), repository('other', 'changed', 'https://a/d'),
	] }).map(item => item.displayName), ['closed', 'gone']);
});
