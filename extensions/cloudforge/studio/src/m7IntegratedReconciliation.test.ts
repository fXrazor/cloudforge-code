/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Milestone M7 Integrated Verification (T23 & T24 Studio Reconciliation):
// Proves the full Studio single-model lifecycle across live buffer projection, stale retention,
// out-of-order rejection, simultaneous same-field conflict preservation, one-step undoable
// resolution, T11 structured expressions, preserved unsupported HCL, fail-closed change review,
// and M6 T20-T21 runtime-specific variable provenance & metadata-only outputs.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHistory, historyReducer, type Architecture, type Resource } from './model.ts';
import { rebaseHistory } from './historyRebase.ts';
import {
	applyConflictResolutions,
	formatConflictValue,
	reconcilePendingConflicts,
} from './sourceConflicts.ts';
import {
	initialLiveProjectionState,
	reduceLiveProjectionState,
} from './liveProjectionState.ts';
import { buildChangeReviewSummary } from './changeReview.ts';
import { parseResourceValues } from './resourceValues.ts';
import { buildOutputsProvenance, buildVariableProvenance } from './variableProvenance.ts';

const REV_DISK = 'a'.repeat(64);
const SNAP_GEN1 = '1'.repeat(64);
const SNAP_GEN2 = '2'.repeat(64);

function makeResource(overrides: Partial<Resource> = {}): Resource {
	return {
		id: 'res-st',
		provider: 'azure',
		kind: 'storage',
		name: 'core_storage',
		terraformName: 'core_storage',
		sourceFile: 'main.tf',
		region: 'uksouth',
		positions: {
			visual: { x: 100, y: 120 },
			technical: { x: 100, y: 120 },
		},
		settings: {
			account_tier: 'Standard',
			account_replication_type: 'GRS',
			admin_password: 'initial-secret-value',
		},
		terraformExtras: {
			attrs: {
				custom_tags: { $expr: 'merge(var.base_tags, { env = "prod" })' },
			},
			blocks: [],
		},
		blocks: [],
		...overrides,
	};
}

function makeArchitecture(resource: Resource = makeResource()): Architecture {
	return {
		name: 'Core Platform',
		resources: [resource],
		items: [],
		connections: [],
		variables: [
			{ id: 'var-env', name: 'environment', type: 'string', defaultValue: 'prod', description: 'Environment name', sensitive: false },
		],
		outputs: [
			{ id: 'out-id', name: 'storage_id', value: 'azurerm_storage_account.core_storage.id', description: 'Storage ID', sensitive: false },
			{ id: 'out-key', name: 'db_password', value: 'azurerm_mssql_server.sql.administrator_login_password', sensitive: true },
		],
	};
}

test('T23+T24: single Architecture & semantic undo survive live projection, invalid-stale, conflicts, undo, and guarded review', () => {
	const baseline = makeArchitecture();
	let history = createHistory(baseline);
	let liveState = initialLiveProjectionState(REV_DISK);

	// 1. Live valid unsaved buffer projection (gen 1) — non-overlapping edit to `account_tier` rebases with 0 new undo entries
	liveState = reduceLiveProjectionState(liveState, {
		type: 'incoming',
		payload: {
			status: 'live',
			workspaceId: 'ws-1',
			architectureId: 'arch-core',
			diskSourceRevision: REV_DISK,
			ephemeralSnapshotKey: SNAP_GEN1,
			generation: 1,
			incomplete: false,
			hasDirtyBuffers: true,
			dirtyFiles: ['main.tf'],
			omittedFiles: [],
			fileStates: [{ relativePath: 'main.tf', kind: 'hcl', origin: 'ephemeralBuffer', documentVersion: 2, dirty: true, parseStatus: 'valid', projectedInRootGraph: true, redacted: false }],
			diagnostics: [],
		},
	});
	assert.equal(liveState.status, 'live');
	assert.equal(liveState.lastValidSnapshotKey, SNAP_GEN1);

	const incomingGen1 = makeArchitecture(makeResource({
		settings: {
			account_tier: 'Premium',
			account_replication_type: 'GRS',
			admin_password: 'initial-secret-value',
		},
	}));
	history = rebaseHistory(history, incomingGen1, baseline, { preserveConflicts: true });
	assert.equal(history.past.length, 0, 'live buffer projection must not create per-keystroke Studio undo entries');
	assert.equal(history.present.resources[0].settings.account_tier, 'Premium');

	// 2. Buffer becomes syntax-invalid (gen 2) -> retains lastValidSnapshotKey as invalid-stale
	liveState = reduceLiveProjectionState(liveState, {
		type: 'incoming',
		payload: {
			status: 'invalid',
			workspaceId: 'ws-1',
			architectureId: 'arch-core',
			diskSourceRevision: REV_DISK,
			ephemeralSnapshotKey: SNAP_GEN2,
			generation: 2,
			incomplete: false,
			hasDirtyBuffers: true,
			dirtyFiles: ['main.tf'],
			omittedFiles: [],
			fileStates: [{ relativePath: 'main.tf', kind: 'hcl', origin: 'ephemeralBuffer', documentVersion: 3, dirty: true, parseStatus: 'invalid', projectedInRootGraph: false, redacted: false }],
			diagnostics: [{ code: 'INVALID_TERRAFORM', severity: 'error', message: 'Syntax error', origin: 'ephemeralBuffer', file: 'main.tf', line: 4, documentVersion: 3 }],
		},
	});
	assert.equal(liveState.status, 'invalid-stale');
	assert.equal(liveState.lastValidSnapshotKey, SNAP_GEN1, 'last-valid snapshot identity must remain preserved');

	// Out-of-order late reply from generation 1 is ignored
	const afterOutOfOrder = reduceLiveProjectionState(liveState, {
		type: 'incoming',
		payload: {
			status: 'live',
			workspaceId: 'ws-1',
			architectureId: 'arch-core',
			diskSourceRevision: REV_DISK,
			ephemeralSnapshotKey: SNAP_GEN1,
			generation: 1,
			incomplete: false,
			hasDirtyBuffers: true,
			dirtyFiles: ['main.tf'],
			omittedFiles: [],
			fileStates: [],
			diagnostics: [],
		},
	});
	assert.equal(afterOutOfOrder, liveState, 'superseded generation must be rejected');

	// 3. Simultaneous Studio edit (account_replication_type + sensitive admin_password + T11 varRef in terraformExtras)
	history = historyReducer(history, {
		type: 'update',
		id: 'res-st',
		patch: {
			settings: {
				account_tier: 'Premium',
				account_replication_type: 'ZRS',
				admin_password: 'studio-secret-password',
			},
			terraformExtras: {
				attrs: {
					env_label: { $expr: 'var.environment' },
					custom_tags: { $expr: 'merge(var.base_tags, { env = "prod" })' },
				},
				blocks: [],
			},
		},
	});
	assert.equal(history.past.length, 1);

	const conflictingSource = makeArchitecture(makeResource({
		settings: {
			account_tier: 'Premium',
			account_replication_type: 'LRS',
			admin_password: 'source-secret-password',
		},
	}));
	const conflicts = reconcilePendingConflicts([], history.present, incomingGen1, conflictingSource, REV_DISK);
	history = rebaseHistory(history, conflictingSource, incomingGen1, { preserveConflicts: true });

	assert.equal(conflicts.length, 2, 'both account_replication_type and admin_password same-field conflicts must be detected');
	assert.equal(history.present.resources[0].settings.account_replication_type, 'ZRS', 'Studio value survives conflict until user chooses');
	const pwConflict = conflicts.find(c => c.key === 'admin_password')!;
	assert.equal(pwConflict.sensitive, true);
	assert.equal(formatConflictValue(pwConflict.sourceValue, pwConflict.sensitive), '[Redacted sensitive value]');

	// 4. Guarded change review blocks save while conflicts are unresolved AND preserves unsupported HCL
	const blockedReview = buildChangeReviewSummary({
		targetFiles: ['main.tf'],
		architecture: history.present,
		baseline: incomingGen1,
		diskSourceRevision: REV_DISK,
		previewSourceRevision: REV_DISK,
		hasPreview: true,
		busy: false,
		liveProjection: liveState,
		pendingConflicts: conflicts,
		diagnostics: [],
		engineReport: undefined,
		validationRun: undefined,
		enginePlanReport: undefined,
	});
	assert.equal(blockedReview.readiness.canSave, false);
	assert.equal(blockedReview.readiness.blockCode, 'UNRESOLVED_CONFLICTS');
	assert.equal(blockedReview.hasSensitiveChanges, true);
	assert.ok(blockedReview.changes.some(item => item.origin === 'structured-expression' && item.expressionKind === 'varRef'));
	assert.ok(blockedReview.preservedUnsupported.some(item => item.construct.includes('custom_tags')));
	const reviewJson = JSON.stringify(blockedReview);
	assert.equal(reviewJson.includes('studio-secret-password'), false, 'sensitive values must never leak in change review');
	assert.equal(reviewJson.includes('source-secret-password'), false);

	// 5. Explicit user conflict resolution applies in ONE undoable semantic step; Undo restores prior Studio model
	const resolvedArch = applyConflictResolutions(history.present, conflicts);
	history = { past: [...history.past, history.present], present: resolvedArch, future: [] };
	assert.equal(history.present.resources[0].settings.account_replication_type, 'LRS');
	assert.deepEqual(history.present.resources[0].terraformExtras?.attrs.custom_tags, { $expr: 'merge(var.base_tags, { env = "prod" })' });

	const undone = historyReducer(history, { type: 'undo' });
	assert.equal(undone.present.resources[0].settings.account_replication_type, 'ZRS', 'one undo restores pre-resolution Studio draft');
	assert.deepEqual(undone.present.resources[0].terraformExtras?.attrs.env_label, { $expr: 'var.environment' });

	// 6. Dirty target editor buffer still blocks save even with 0 conflicts
	const dirtyBlockedReview = buildChangeReviewSummary({
		targetFiles: ['main.tf'],
		architecture: history.present,
		baseline: incomingGen1,
		diskSourceRevision: REV_DISK,
		previewSourceRevision: REV_DISK,
		hasPreview: true,
		busy: false,
		liveProjection: liveState,
		pendingConflicts: [],
		diagnostics: [],
		engineReport: undefined,
		validationRun: undefined,
		enginePlanReport: undefined,
	});
	assert.equal(dirtyBlockedReview.readiness.canSave, false);
	assert.equal(dirtyBlockedReview.readiness.blockCode, 'DIRTY_EDITOR_BUFFER');
});

test('T24+M6: variable provenance separates Terraform vs OpenTofu and outputs stay metadata-only', () => {
	const parsedValues = parseResourceValues({
		sourceRevision: REV_DISK,
		resources: [],
		variables: [
			{
				name: 'api_token',
				file: 'variables.tf',
				type: 'string',
				sensitive: true,
				nullable: false,
				ephemeral: true,
				default: { kind: 'redacted' },
			},
		],
		outputs: [
			{ name: 'db_password', file: 'outputs.tf', sensitive: true, value: 'azurerm_mssql_server.sql.password' },
			{ name: 'storage_id', file: 'outputs.tf', sensitive: false, value: 'azurerm_storage_account.core_storage.id' },
		],
		variableFiles: [
			{ file: 'prod.auto.tfvars', kind: 'auto-tfvars', autoLoaded: true, redacted: true },
		],
		truncated: false,
	});
	assert.ok(parsedValues);

	const arch = makeArchitecture();
	const tfProv = buildVariableProvenance({
		architecture: arch,
		fileVariables: parsedValues.variables,
		variableFiles: parsedValues.variableFiles,
		liveProjection: initialLiveProjectionState(REV_DISK),
		engine: 'terraform',
	});
	const tofuProv = buildVariableProvenance({
		architecture: arch,
		fileVariables: parsedValues.variables,
		variableFiles: parsedValues.variableFiles,
		liveProjection: initialLiveProjectionState(REV_DISK),
		engine: 'opentofu',
	});
	assert.equal(tfProv.precedence.runtime, 'terraform');
	assert.equal(tofuProv.precedence.runtime, 'opentofu');
	assert.notEqual(tfProv.precedence.runtimeNote, tofuProv.precedence.runtimeNote);
	const tokenVar = tfProv.entries.find(e => e.name === 'api_token')!;
	assert.equal(tokenVar.ephemeral, true);
	assert.equal(tokenVar.nullable, false);
	assert.equal(tokenVar.defaultStatus, 'redacted-default');
	assert.equal(tokenVar.effectiveStatus, 'unknown');

	const outputsProv = buildOutputsProvenance({
		architecture: arch,
		fileOutputs: parsedValues.outputs,
		diskSourceRevision: REV_DISK,
		liveProjection: initialLiveProjectionState(REV_DISK),
		enginePlanReport: undefined,
	});
	assert.equal(outputsProv.runtimeState.status, 'unavailable');
	const secretOut = outputsProv.declared.find(o => o.name === 'db_password')!;
	assert.equal(secretOut.sensitive, true);
	assert.equal(secretOut.expression, '[Redacted sensitive expression]');
});
