/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
	architectureDeleteQuestion,
	discardQuestion,
	goneArchitectures,
	parseArchitectureDeletePreview,
	parseDeletedArchitectures,
	parseProjectDeletePreview,
	projectDeleteQuestion,
	restoredName
} from '../src/project/deletion.ts';

const preview = { displayName: 'linux-vm', removes: 'files' as const, fileCount: 6, deployments: [], remoteState: false };

test('deleting an undeployed architecture needs one click and says where it goes', () => {
	const question = architectureDeleteQuestion(preview, false);
	assert.equal(question.message, 'Delete linux-vm?');
	assert.match(question.detail, /^Its 6 files move to Deleted architectures/);
	assert.equal(question.typeName, false);
});

test('something still deployed must be confirmed by name, and the environments are listed', () => {
	const question = architectureDeleteQuestion({ ...preview, deployments: [{ name: 'dev', resources: 3 }, { name: 'prod', resources: 1 }] }, true);
	assert.equal(question.typeName, true);
	assert.match(question.detail, /^4 resources are still deployed \(dev: 3, prod: 1\)/);
	assert.match(question.detail, /not saved to the Terraform files/);
	assert.match(architectureDeleteQuestion({ ...preview, deployments: [{ name: '', resources: 1 }] }, false).detail, /^1 resource is still deployed\. /);
});

test('remote state is reported as unknown, never as not deployed', () => {
	const question = architectureDeleteQuestion({ ...preview, remoteState: true }, false);
	assert.match(question.detail, /cannot tell whether anything is still deployed/);
	assert.equal(question.typeName, false);
});

test('a linked architecture only leaves the project', () => {
	const question = architectureDeleteQuestion({ ...preview, removes: 'link' }, false);
	assert.equal(question.message, 'Remove linux-vm from this project?');
	assert.match(question.detail, /files stay where they are/);
});

test('a permanent delete always says it cannot be undone', () => {
	const item = { deletedId: 'deleted-0123456789abcdef', displayName: 'linux-vm', deletedMs: 1, fileCount: 1, deployedResources: 0 };
	assert.match(discardQuestion(item).detail, /1 file, .*cannot be undone/);
	assert.equal(discardQuestion(item).typeName, false);
	assert.equal(discardQuestion({ ...item, deployedResources: 2 }).typeName, true);
	const project = projectDeleteQuestion({ displayName: 'shop', architectureCount: 2, fileCount: 9, deployed: [{ displayName: 'web', resources: 2 }], remoteState: false });
	assert.equal(project.typeName, true);
	assert.match(project.detail, /web: 2 resources[\s\S]*2 architectures[\s\S]*cannot be undone/);
});

test('service results are read strictly', () => {
	assert.deepEqual(parseArchitectureDeletePreview({ workspaceId: 'w', architectureId: 'a', ...preview }, 'a'), preview);
	assert.equal(parseArchitectureDeletePreview({ workspaceId: 'w', architectureId: 'b', ...preview }, 'a'), undefined);
	assert.equal(parseArchitectureDeletePreview({ architectureId: 'a', ...preview, deployments: [{ name: 'dev' }] }, 'a'), undefined);
	const item = { deletedId: 'deleted-0123456789abcdef', displayName: 'x', deletedMs: 5, fileCount: 1, deployedResources: 0 };
	assert.deepEqual(parseDeletedArchitectures({ workspaceId: 'w', deleted: [item, { ...item, deletedId: '../x' }] }, 'w'), [item]);
	assert.equal(parseDeletedArchitectures({ workspaceId: 'other', deleted: [item] }, 'w'), undefined);
	const project = { displayName: 'p', architectureCount: 1, fileCount: 2, deployed: [], remoteState: true };
	assert.deepEqual(parseProjectDeletePreview({ workspaceId: 'w', ...project }, 'w'), project);
	assert.equal(parseProjectDeletePreview({ workspaceId: 'w', ...project, fileCount: -1 }, 'w'), undefined);
});

test('a restored architecture gets a free name', () => {
	assert.equal(restoredName('web', ['api']), 'web');
	assert.equal(restoredName('web', ['WEB']), 'web restored');
	assert.equal(restoredName('web', ['web', 'Web Restored']), 'web restored 2');
});

test('an architecture that came back under the same name is not gone', () => {
	const before = [{ architectureId: '1', displayName: 'web' }, { architectureId: '2', displayName: 'api' }, { architectureId: '3', displayName: 'db' }];
	assert.deepEqual(goneArchitectures(before, [{ architectureId: '1', displayName: 'site' }, { architectureId: '9', displayName: 'API' }]), [before[2]]);
});

test('deleting a whole architecture folder reaches the project list', () => {
	const source = readFileSync(new URL('../src/project/index.ts', import.meta.url), 'utf8');
	assert.match(source, /createFileSystemWatcher\('\*\*\/architectures\/\*', true, true, false\)/);
	const explorer = readFileSync(new URL('../../../src/vs/workbench/contrib/files/browser/fileActions.ts', import.meta.url), 'utf8');
	assert.match(explorer, /_cloudforge\.deleteArchitectureFolder/);
	assert.match(source, /_cloudforge\.deleteArchitectureFolder/);
});

test('the question counts the notes on the canvas and says that project pages stay', () => {
	assert.match(architectureDeleteQuestion(preview, false).detail, /Its project pages stay in Documents\.$/);
	assert.match(architectureDeleteQuestion(preview, false, 1).detail, /1 note is written on its canvas and goes with it\. Keep it to make it a project page first\./);
	assert.match(architectureDeleteQuestion(preview, false, 3).detail, /3 notes are written on its canvas and go with it\. Keep them to make them project pages first\./);
});
