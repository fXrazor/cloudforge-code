/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHistory, historyReducer, type Architecture, type Resource } from './model.ts';
import { rebaseHistory, rebaseSnapshot } from './historyRebase.ts';
import {
	applyConflictResolutions,
	detectRebaseConflicts,
	formatConflictValue,
	isSensitiveConflictField,
	reconcilePendingConflicts,
} from './sourceConflicts.ts';

function storageResource(overrides: Partial<Resource> = {}): Resource {
	return {
		id: 'node-1',
		kind: 'storage',
		provider: 'azure',
		name: 'logs',
		label: 'Logs storage',
		region: 'eastus',
		blocks: [],
		positions: { visual: { x: 100, y: 120 }, technical: { x: 100, y: 120 } },
		settings: {
			account_tier: 'Standard',
			account_replication_type: 'LRS',
		},
		...overrides,
	};
}

function makeArch(resources: Resource[]): Architecture {
	return {
		name: 'prod-stack',
		resources,
		items: [],
		connections: [],
	};
}

test('non-overlapping edits and convergent edits produce zero conflicts', () => {
	const base = makeArch([storageResource()]);
	const studio = makeArch([storageResource({
		settings: { account_tier: 'Premium', account_replication_type: 'LRS' },
	})]);
	const incoming = makeArch([storageResource({
		settings: { account_tier: 'Standard', account_replication_type: 'GRS' },
	})]);

	const conflicts = detectRebaseConflicts(studio, base, incoming, 'rev-1111');
	assert.equal(conflicts.length, 0);

	const merged = rebaseSnapshot(studio, base, incoming, { preserveConflicts: true });
	assert.equal(merged.resources[0].settings.account_tier, 'Premium');
	assert.equal(merged.resources[0].settings.account_replication_type, 'GRS');

	// Convergent same-value edit produces zero conflicts.
	const convergentIncoming = makeArch([storageResource({
		settings: { account_tier: 'Premium', account_replication_type: 'LRS' },
	})]);
	assert.equal(detectRebaseConflicts(studio, base, convergentIncoming, 'rev-2222').length, 0);
});

test('same-field conflict is detected and preserveConflicts keeps Studio value on canvas', () => {
	const base = makeArch([storageResource()]);
	const studio = makeArch([storageResource({
		region: 'westus2',
		settings: { account_tier: 'Premium', account_replication_type: 'LRS' },
	})]);
	const incoming = makeArch([storageResource({
		region: 'northeurope',
		settings: { account_tier: 'Standard', account_replication_type: 'GRS' },
	})]);

	const conflicts = detectRebaseConflicts(studio, base, incoming, 'rev-aaaa1111');
	assert.equal(conflicts.length, 1);
	assert.equal(conflicts[0].resourceId, 'node-1');
	assert.equal(conflicts[0].fieldPath, 'region');
	assert.equal(conflicts[0].baseValue, 'eastus');
	assert.equal(conflicts[0].studioValue, 'westus2');
	assert.equal(conflicts[0].sourceValue, 'northeurope');
	assert.equal(conflicts[0].sourceRevision, 'rev-aaaa1111');

	const rebased = rebaseHistory(createHistory(studio), incoming, base, { preserveConflicts: true });
	// Conflicted field preserves Studio's value; non-overlapping source edit still merges cleanly!
	assert.equal(rebased.present.resources[0].region, 'westus2');
	assert.equal(rebased.present.resources[0].settings.account_tier, 'Premium');
	assert.equal(rebased.present.resources[0].settings.account_replication_type, 'GRS');
});

test('detectRebaseConflicts aligns opaque Rust node ID shifts by canonical Terraform address', () => {
	const base = makeArch([storageResource({ id: 'node-1' })]);
	const studio = makeArch([storageResource({ id: 'node-1', settings: { account_tier: 'Premium', account_replication_type: 'LRS' } })]);
	const incoming = makeArch([storageResource({ id: 'node-9', settings: { account_tier: 'Cool', account_replication_type: 'LRS' } })]);

	const conflicts = detectRebaseConflicts(studio, base, incoming, 'rev-idshift');
	assert.equal(conflicts.length, 1);
	assert.equal(conflicts[0].resourceId, 'node-9');
	assert.equal(conflicts[0].fieldPath, 'settings.account_tier');
	assert.equal(conflicts[0].studioValue, 'Premium');
	assert.equal(conflicts[0].sourceValue, 'Cool');
});

test('sensitive fields are flagged and redacted in formatted conflict previews', () => {
	assert.equal(isSensitiveConflictField('settings.admin_password'), true);
	assert.equal(isSensitiveConflictField('settings.client_secret'), true);
	assert.equal(isSensitiveConflictField('settings.sas_token'), true);
	assert.equal(isSensitiveConflictField('settings.api_key'), true);
	assert.equal(isSensitiveConflictField('settings.connection_string'), true);
	assert.equal(isSensitiveConflictField('settings.account_tier'), false);

	const secretStudio = 'studio-super-secret-123';
	const secretSource = 'source-super-secret-456';
	const base = makeArch([storageResource({ settings: { admin_password: 'old' } })]);
	const studio = makeArch([storageResource({ settings: { admin_password: secretStudio } })]);
	const incoming = makeArch([storageResource({ settings: { admin_password: secretSource } })]);

	const [conflict] = detectRebaseConflicts(studio, base, incoming, 'rev-sec');
	assert.equal(conflict.sensitive, true);
	assert.equal(formatConflictValue(conflict.studioValue, conflict.sensitive), '[Redacted sensitive value]');
	assert.equal(formatConflictValue(conflict.sourceValue, conflict.sensitive), '[Redacted sensitive value]');
	assert.equal(formatConflictValue('Premium', false), 'Premium');
	assert.equal(formatConflictValue(undefined, false), '(unset)');
});

test('Use Source resolution applies cleanly as one undoable semantic action in historyReducer', () => {
	const base = makeArch([storageResource()]);
	const studio = makeArch([storageResource({
		region: 'westus2',
		settings: { account_tier: 'Premium', account_replication_type: 'LRS' },
	})]);
	const incoming = makeArch([storageResource({
		region: 'northeurope',
		settings: { account_tier: 'Cool', account_replication_type: 'LRS' },
	})]);

	const conflicts = detectRebaseConflicts(studio, base, incoming, 'rev-undo');
	assert.equal(conflicts.length, 2);

	const applied = applyConflictResolutions(studio, conflicts);
	assert.equal(applied.resources[0].region, 'northeurope');
	assert.equal(applied.resources[0].settings.account_tier, 'Cool');

	const startHistory = createHistory(studio);
	const resolvedHistory = historyReducer(startHistory, { type: 'resolveSourceConflicts', conflicts });
	assert.equal(resolvedHistory.past.length, 1);
	assert.equal(resolvedHistory.present.resources[0].region, 'northeurope');
	assert.equal(resolvedHistory.present.resources[0].settings.account_tier, 'Cool');

	const undone = historyReducer(resolvedHistory, { type: 'undo' });
	assert.equal(undone.present.resources[0].region, 'westus2');
	assert.equal(undone.present.resources[0].settings.account_tier, 'Premium');
});

test('reconcilePendingConflicts updates stale conflicts on newer refreshes and clears matched ones', () => {
	const base1 = makeArch([storageResource()]);
	const studio = makeArch([storageResource({
		region: 'westus2',
		settings: { account_tier: 'Premium', account_replication_type: 'LRS' },
	})]);
	const incoming1 = makeArch([storageResource({
		region: 'northeurope',
		settings: { account_tier: 'Cool', account_replication_type: 'LRS' },
	})]);
	const initial = detectRebaseConflicts(studio, base1, incoming1, 'rev-1');
	assert.equal(initial.length, 2);

	// Newer refresh: region now matches Studio ('westus2'), while account_tier moved to 'Archive'.
	const incoming2 = makeArch([storageResource({
		region: 'westus2',
		settings: { account_tier: 'Archive', account_replication_type: 'LRS' },
	})]);
	const next = reconcilePendingConflicts(initial, studio, incoming1, incoming2, 'rev-2');
	assert.equal(next.length, 1);
	assert.equal(next[0].fieldPath, 'settings.account_tier');
	assert.equal(next[0].sourceValue, 'Archive');
	assert.equal(next[0].sourceRevision, 'rev-2');
});
