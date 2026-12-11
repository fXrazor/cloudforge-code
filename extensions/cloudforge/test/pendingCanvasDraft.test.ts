/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pendingDraftMatches } from '../src/project/pendingCanvasDraft.ts';

const LIFETIME = 15 * 60 * 1000;
const toFsPath = (uri: string) => uri.replace(/^file:\/\/\//, '').replace(/\//g, '\\');
const draft = (extra: Record<string, unknown> = {}) => ({ files: [{ fileName: 'main.tf', contents: '' }], layout: { resources: {} }, createdAt: 1_000, ...extra });

test('a draft for the next project opened matches any project while it is fresh', () => {
	assert.equal(pendingDraftMatches(draft(), 'C:\\Projects\\Hub\\Hub.code-workspace', 2_000, LIFETIME, toFsPath), true);
	assert.equal(pendingDraftMatches(draft(), undefined, 2_000, LIFETIME, toFsPath), true);
});

test('a draft for a new project matches only that project, ignoring case', () => {
	const forHub = draft({ workspaceFile: 'file:///C:/Projects/Hub/Hub.code-workspace' });
	assert.equal(pendingDraftMatches(forHub, 'c:\\projects\\hub\\hub.code-workspace', 2_000, LIFETIME, toFsPath), true);
	assert.equal(pendingDraftMatches(forHub, 'C:\\Projects\\Other\\Other.code-workspace', 2_000, LIFETIME, toFsPath), false);
	assert.equal(pendingDraftMatches(forHub, undefined, 2_000, LIFETIME, toFsPath), false);
});

test('expired, future-dated or malformed drafts never match', () => {
	assert.equal(pendingDraftMatches(draft(), undefined, 1_000 + LIFETIME, LIFETIME, toFsPath), false);
	assert.equal(pendingDraftMatches(draft(), undefined, 500, LIFETIME, toFsPath), false);
	assert.equal(pendingDraftMatches({ files: 'x', layout: {}, createdAt: 1_000 }, undefined, 2_000, LIFETIME, toFsPath), false);
	assert.equal(pendingDraftMatches(undefined, undefined, 2_000, LIFETIME, toFsPath), false);
});
