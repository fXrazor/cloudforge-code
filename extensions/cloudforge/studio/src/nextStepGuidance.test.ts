/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import type { Architecture, Resource } from './model.ts';
import type { Diagnostic } from './diagnostics.ts';
import type { SourceFieldConflict } from './sourceConflicts.ts';
import { initialLiveProjectionState, type LiveProjectionState } from './liveProjectionState.ts';
import {
	evaluateArchitectureGuidance,
	evaluateResourceGuidance,
} from './nextStepGuidance.ts';

const REV_DISK = '1111111111111111111111111111111111111111111111111111111111111111';
const REV_OLD = '2222222222222222222222222222222222222222222222222222222222222222';

function makeResource(overrides: Partial<Resource> = {}): Resource {
	return {
		id: 'res-1',
		provider: 'azure',
		kind: 'storage',
		name: 'app_storage',
		terraformName: 'app_storage',
		sourceFile: 'main.tf',
		region: 'uksouth',
		positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } },
		settings: {
			account_tier: 'Standard',
			admin_password: 'top-secret-password-do-not-leak',
		},
		blocks: [],
		...overrides,
	};
}

function makeArchitecture(resources: Resource[]): Architecture {
	return {
		name: 'Core',
		resources,
		connections: [],
		items: [],
	};
}

test('T17: prioritizes unresolved same-field conflicts over other guidance and never leaks secrets', () => {
	const conflict: SourceFieldConflict = {
		id: 'res-1:setting:admin_password',
		resourceId: 'res-1',
		resourceLabel: 'app_storage',
		resourceType: 'azurerm_storage_account',
		fieldPath: 'admin_password',
		scope: 'setting',
		key: 'admin_password',
		baseValue: 'old-secret',
		studioValue: 'studio-secret-999',
		sourceValue: 'disk-secret-888',
		sensitive: true,
	};

	const guidance = evaluateArchitectureGuidance({
		isHosted: true,
		architecture: makeArchitecture([makeResource()]),
		diskSourceRevision: REV_DISK,
		canvasDirty: true,
		liveProjection: initialLiveProjectionState(REV_DISK),
		pendingConflicts: [conflict],
		diagnostics: [],
	});

	assert.equal(guidance.evidenceClass, 'source-fact');
	assert.equal(guidance.freshness, 'stale');
	assert.equal(guidance.action?.kind, 'review-conflicts');
	assert.ok(guidance.doesNotEstablish.length > 0);
	const serialized = JSON.stringify(guidance);
	assert.ok(!serialized.includes('studio-secret-999'));
	assert.ok(!serialized.includes('disk-secret-888'));
	assert.ok(!serialized.includes('top-secret-password-do-not-leak'));
});

test('T17: surfaces invalid-stale unsaved buffer with stale freshness and file provenance', () => {
	const liveProjection: LiveProjectionState = {
		status: 'invalid-stale',
		diskSourceRevision: REV_DISK,
		generation: 3,
		dirtyFiles: ['main.tf'],
		invalidFiles: [{ relativePath: 'main.tf', documentVersion: 7 }],
		omittedFiles: [],
		diagnostics: [{ code: 'HCL_SYNTAX', origin: 'ephemeralBuffer', file: 'main.tf', line: 5, message: 'Syntax error', severity: 'error' }],
		incomplete: false,
	};

	const guidance = evaluateArchitectureGuidance({
		isHosted: true,
		architecture: makeArchitecture([makeResource()]),
		diskSourceRevision: REV_DISK,
		canvasDirty: false,
		liveProjection,
		pendingConflicts: [],
		diagnostics: [],
	});

	assert.equal(guidance.evidenceClass, 'source-fact');
	assert.equal(guidance.freshness, 'stale');
	assert.match(guidance.why, /main\.tf/);
	assert.match(guidance.doesNotEstablish, /disk|saved/i);
	assert.equal(guidance.action?.kind, 'refresh-source');
});

test('T17: labels live unsaved editor buffers as provisional-buffer, not saved source', () => {
	const liveProjection: LiveProjectionState = {
		status: 'live',
		diskSourceRevision: REV_DISK,
		ephemeralSnapshotKey: 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
		lastValidSnapshotKey: 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
		generation: 2,
		dirtyFiles: ['network.tf'],
		invalidFiles: [],
		omittedFiles: [],
		diagnostics: [],
		incomplete: false,
	};

	const guidance = evaluateArchitectureGuidance({
		isHosted: true,
		architecture: makeArchitecture([makeResource()]),
		diskSourceRevision: REV_DISK,
		canvasDirty: false,
		liveProjection,
		pendingConflicts: [],
		diagnostics: [],
	});

	assert.equal(guidance.evidenceClass, 'source-fact');
	assert.equal(guidance.freshness, 'provisional-buffer');
	assert.match(guidance.why, /network\.tf/);
	assert.match(guidance.doesNotEstablish, /not saved|disk/i);
});

test('T17: flags stale CLI errors distinctly from current local checks', () => {
	const staleCli: Diagnostic = {
		id: 'cli-1',
		resourceId: 'res-1',
		severity: 'error',
		message: 'Missing required argument',
		source: 'cli',
		sourceRevision: REV_OLD,
		location: { fileName: 'main.tf', line: 10 },
	};

	const guidance = evaluateArchitectureGuidance({
		isHosted: true,
		architecture: makeArchitecture([makeResource()]),
		diskSourceRevision: REV_DISK,
		canvasDirty: false,
		liveProjection: initialLiveProjectionState(REV_DISK),
		pendingConflicts: [],
		diagnostics: [staleCli],
	});

	assert.equal(guidance.evidenceClass, 'engine-result');
	assert.equal(guidance.freshness, 'stale');
	assert.match(guidance.sourceIdentity, /22222222/);
	assert.equal(guidance.action?.kind, 'reveal-issue');
});

test('T17: never emits a success-shaped recommendation when workspace evidence is unavailable', () => {
	const guidance = evaluateArchitectureGuidance({
		isHosted: true,
		architecture: makeArchitecture([makeResource()]),
		diskSourceRevision: undefined,
		canvasDirty: false,
		liveProjection: initialLiveProjectionState(undefined),
		pendingConflicts: [],
		diagnostics: [],
	});

	assert.equal(guidance.evidenceClass, 'unavailable');
	assert.equal(guidance.freshness, 'unavailable');
	assert.match(guidance.title, /unavailable|open/i);
});

test('T17: clean hosted baseline explicitly states what checks did NOT establish', () => {
	const guidance = evaluateArchitectureGuidance({
		isHosted: true,
		architecture: makeArchitecture([makeResource()]),
		diskSourceRevision: REV_DISK,
		canvasDirty: false,
		liveProjection: initialLiveProjectionState(REV_DISK),
		pendingConflicts: [],
		diagnostics: [],
	});

	assert.equal(guidance.evidenceClass, 'local-check');
	assert.equal(guidance.freshness, 'current');
	assert.match(guidance.sourceIdentity, /11111111/);
	assert.match(guidance.doesNotEstablish, /cloud|apply|Terraform/i);
});

test('T17: resource guidance explains preserved unsupported HCL without forcing code-only edits for supported fields', () => {
	const resource = makeResource({
		terraformExtras: {
			attrs: { custom_rule: { $expr: 'cidrsubnet(var.cidr, 8, 1)' } },
			blocks: [],
		},
	});

	const guidance = evaluateResourceGuidance({
		resource,
		architecture: makeArchitecture([resource]),
		diskSourceRevision: REV_DISK,
		liveProjection: initialLiveProjectionState(REV_DISK),
		pendingConflicts: [],
		diagnostics: [],
		hasSource: true,
	});

	assert.equal(guidance.evidenceClass, 'source-fact');
	assert.equal(guidance.freshness, 'current');
	assert.match(guidance.why, /preserved|untouched|additional Terraform/i);
	assert.equal(guidance.action?.kind, 'focus-code');
	assert.ok(!JSON.stringify(guidance).includes('top-secret-password-do-not-leak'));
});
