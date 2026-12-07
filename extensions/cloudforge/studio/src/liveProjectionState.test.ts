/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import type { HostLiveProjectionPayload } from './webviewBridge.ts';
import {
	formatLiveProjectionBanner,
	formatLiveProjectionPillSuffix,
	initialLiveProjectionState,
	reduceLiveProjectionState,
} from './liveProjectionState.ts';

const WORKSPACE_ID = 'workspace-0123456789abcdef0123456789abcdef';
const ARCH_ID = `${WORKSPACE_ID}-architecture-1`;
const DISK_REV = 'a'.repeat(64);
const SNAP_KEY_1 = 'b'.repeat(64);
const SNAP_KEY_2 = 'c'.repeat(64);
const SNAP_KEY_3 = 'd'.repeat(64);

function makePayload(overrides: Partial<HostLiveProjectionPayload> = {}): HostLiveProjectionPayload {
	return {
		workspaceId: WORKSPACE_ID,
		architectureId: ARCH_ID,
		diskSourceRevision: DISK_REV,
		ephemeralSnapshotKey: SNAP_KEY_1,
		generation: 1,
		status: 'live',
		incomplete: false,
		hasDirtyBuffers: true,
		dirtyFiles: ['main.tf'],
		omittedFiles: [],
		fileStates: [
			{
				relativePath: 'main.tf',
				kind: 'hcl',
				origin: 'ephemeralBuffer',
				documentVersion: 4,
				dirty: true,
				parseStatus: 'valid',
				projectedInRootGraph: true,
				redacted: false,
			},
		],
		diagnostics: [],
		...overrides,
	};
}

test('transitions cleanly across saved, live, invalid-stale (preserving lastValidSnapshotKey), and valid recovery', () => {
	let state = initialLiveProjectionState(DISK_REV);
	assert.equal(state.status, 'saved');
	assert.equal(formatLiveProjectionPillSuffix(state), undefined);
	assert.equal(formatLiveProjectionBanner(state), undefined);

	// 1. Valid live unsaved projection
	state = reduceLiveProjectionState(state, { type: 'incoming', payload: makePayload({ generation: 2, ephemeralSnapshotKey: SNAP_KEY_1 }) });
	assert.equal(state.status, 'live');
	assert.equal(state.lastValidSnapshotKey, SNAP_KEY_1);
	assert.equal(formatLiveProjectionPillSuffix(state), 'Live unsaved');
	assert.equal(formatLiveProjectionBanner(state), undefined);

	// 2. Syntax error arrives -> invalid-stale preserves lastValidSnapshotKey and names offending file & version
	state = reduceLiveProjectionState(state, {
		type: 'incoming',
		payload: makePayload({
			generation: 3,
			ephemeralSnapshotKey: SNAP_KEY_2,
			status: 'invalid',
			fileStates: [
				{
					relativePath: 'main.tf',
					kind: 'hcl',
					origin: 'ephemeralBuffer',
					documentVersion: 8,
					dirty: true,
					parseStatus: 'invalid',
					projectedInRootGraph: false,
					redacted: false,
				},
			],
			diagnostics: [
				{
					code: 'INVALID_TERRAFORM',
					severity: 'error',
					message: 'A Terraform declaration could not be analyzed.',
					origin: 'ephemeralBuffer',
					documentVersion: 8,
					file: 'main.tf',
					line: 3,
				},
			],
		}),
	});
	assert.equal(state.status, 'invalid-stale');
	assert.equal(state.lastValidSnapshotKey, SNAP_KEY_1);
	assert.deepEqual(state.invalidFiles, [{ relativePath: 'main.tf', documentVersion: 8 }]);
	assert.equal(formatLiveProjectionPillSuffix(state), 'Stale · syntax error');
	const banner = formatLiveProjectionBanner(state);
	assert.ok(banner);
	assert.equal(banner.tone, 'error');
	assert.match(banner.text, /main\.tf \(v8\)/);
	assert.match(banner.text, /last valid projection/i);

	// 3. Subsequent valid edit recovers back to live and clears invalidFiles
	state = reduceLiveProjectionState(state, { type: 'incoming', payload: makePayload({ generation: 4, ephemeralSnapshotKey: SNAP_KEY_3, status: 'live' }) });
	assert.equal(state.status, 'live');
	assert.equal(state.lastValidSnapshotKey, SNAP_KEY_3);
	assert.deepEqual(state.invalidFiles, []);
	assert.equal(formatLiveProjectionBanner(state), undefined);
});

test('ignores out-of-order lower generation updates except saved resets', () => {
	let state = initialLiveProjectionState(DISK_REV);
	state = reduceLiveProjectionState(state, { type: 'incoming', payload: makePayload({ generation: 5, ephemeralSnapshotKey: SNAP_KEY_2 }) });

	const staleReply = reduceLiveProjectionState(state, {
		type: 'incoming',
		payload: makePayload({ generation: 3, ephemeralSnapshotKey: SNAP_KEY_1, status: 'invalid' }),
	});
	assert.equal(staleReply, state);

	const savedReset = reduceLiveProjectionState(state, {
		type: 'incoming',
		payload: makePayload({ generation: 1, status: 'saved', dirtyFiles: [], fileStates: [], hasDirtyBuffers: false, ephemeralSnapshotKey: undefined }),
	});
	assert.equal(savedReset.status, 'saved');
	assert.deepEqual(savedReset.dirtyFiles, []);
});

test('surfaces incomplete partial warning banner and stale/unavailable warnings cleanly', () => {
	const base = initialLiveProjectionState(DISK_REV);
	const partialClean = reduceLiveProjectionState(base, {
		type: 'incoming',
		payload: makePayload({ status: 'partial', incomplete: false }),
	});
	assert.equal(formatLiveProjectionPillSuffix(partialClean), 'Partial live');
	assert.equal(formatLiveProjectionBanner(partialClean), undefined);

	const partialIncomplete = reduceLiveProjectionState(base, {
		type: 'incoming',
		payload: makePayload({
			status: 'partial',
			incomplete: true,
			omittedFiles: [{ relativePath: 'huge.tf', reason: 'oversized' }],
		}),
	});
	assert.equal(formatLiveProjectionPillSuffix(partialIncomplete), 'Partial live (incomplete)');
	const incompleteBanner = formatLiveProjectionBanner(partialIncomplete);
	assert.ok(incompleteBanner);
	assert.equal(incompleteBanner.tone, 'warning');
	assert.match(incompleteBanner.text, /1 omitted file/);

	const stale = reduceLiveProjectionState(partialIncomplete, {
		type: 'incoming',
		payload: makePayload({ status: 'stale', reason: 'Disk files changed. Refreshing…' }),
	});
	assert.equal(formatLiveProjectionPillSuffix(stale), 'Stale · refreshing');
	assert.equal(stale.lastValidSnapshotKey, SNAP_KEY_1);
	assert.match(formatLiveProjectionBanner(stale)!.text, /Disk files changed/);
});
