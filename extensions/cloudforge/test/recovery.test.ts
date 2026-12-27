/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeLost, isPendingRecovery, lostProjectAt, parseLostProjects, recoverQuestion } from '../src/project/recovery.ts';

const architecture = { historyId: 'a'.repeat(32), displayName: 'Shop', lastChangedMs: 1_700_000_000_000, resourceCount: 1, fileCount: 2, hasCanvas: true, resourceTypes: ['azurerm_resource_group'] };

test('lost projects are parsed, and entries that make no sense are left out', () => {
	const parsed = parseLostProjects({
		projects: [
			{ displayName: 'NEXT Project', path: 'Z:\\Tests\\NEXT Project', driveMissing: true, architectures: [architecture, { ...architecture, historyId: '../x' }] },
			{ displayName: null, path: null, driveMissing: false, architectures: [{ ...architecture, displayName: null }] },
			{ displayName: 'Empty', path: 'C:\\Empty', driveMissing: false, architectures: [] },
		]
	});
	const { displayName: _name, ...unnamed } = architecture;
	assert.deepEqual(parsed, [
		{ displayName: 'NEXT Project', path: 'Z:\\Tests\\NEXT Project', driveMissing: true, architectures: [architecture] },
		{ driveMissing: false, architectures: [unnamed] },
	]);
	assert.equal(parseLostProjects({}), undefined);
});

test('a recent entry finds its project by folder or workspace file', () => {
	const projects = parseLostProjects({ projects: [{ displayName: 'NEXT Project', path: 'Z:\\Tests\\NEXT Project', driveMissing: false, architectures: [architecture] }] })!;
	assert.equal(lostProjectAt(projects, 'z:\\tests\\NEXT Project\\NEXT Project.code-workspace'), projects[0]);
	assert.equal(lostProjectAt(projects, 'z:\\tests\\next project'), projects[0]);
	assert.equal(lostProjectAt(projects, 'z:\\tests\\other'), undefined);
});

test('the question says what does not come back', () => {
	assert.equal(describeLost(architecture), '1 resource (azurerm_resource_group), 2 files, with its canvas');
	assert.match(recoverQuestion('Shop', 2, false).detail, /^2 architectures come back[^]*Terraform state[^]*Recycle Bin/);
	assert.match(recoverQuestion('Shop', 1, true).detail, /^1 architecture comes back[^]*drive of this project is not connected/);
});

test('only the recovered project, and only just after, gets its canvas put back', () => {
	const pending = { workspaceFile: 'file:///c%3A/P/P.code-workspace', createdAt: 1000 };
	assert.equal(isPendingRecovery(pending, pending.workspaceFile, 2000, 5000), true);
	assert.equal(isPendingRecovery(pending, pending.workspaceFile, 7000, 5000), false);
	assert.equal(isPendingRecovery(pending, 'file:///c%3A/Q/Q.code-workspace', 2000, 5000), false);
	assert.equal(isPendingRecovery(undefined, pending.workspaceFile, 2000, 5000), false);
});
