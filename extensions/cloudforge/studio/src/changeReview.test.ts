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
	buildChangeReviewSummary,
	evaluateSaveReadiness,
	summarizeReviewDiagnostics,
	summarizeTargetFileChanges,
} from './changeReview.ts';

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
			account_replication_type: 'GRS',
		},
		blocks: [],
		...overrides,
	};
}

function makeArchitecture(resources: Resource[], extra: Partial<Architecture> = {}): Architecture {
	return {
		name: 'Core Platform',
		resources,
		connections: [],
		items: [],
		...extra,
	};
}

const REV_DISK = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const REV_OLD = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

test('T12: attributes structured T11 expression edits separately from preserved unsupported HCL', () => {
	const base = makeArchitecture([
		makeResource({
			terraformExtras: {
				attrs: {
					name: { $expr: 'var.old_storage_name' },
					custom_rule: { $expr: 'cidrsubnet(var.cidr, 8, 1)' },
				},
				blocks: [
					{
						type: 'lifecycle',
						labels: [],
						body: {
							attrs: { prevent_destroy: true },
							blocks: [],
						},
					},
				],
			},
		}),
	]);

	const edited = makeArchitecture([
		makeResource({
			settings: {
				account_tier: 'Premium',
				account_replication_type: 'GRS',
			},
			terraformExtras: {
				attrs: {
					name: { $expr: '"st-${var.env}-${azurerm_resource_group.core.name}"' },
					custom_rule: { $expr: 'cidrsubnet(var.cidr, 8, 1)' },
				},
				blocks: [
					{
						type: 'lifecycle',
						labels: [],
						body: {
							attrs: { prevent_destroy: true },
							blocks: [],
						},
					},
				],
			},
		}),
	]);

	const summary = summarizeTargetFileChanges(edited, base, ['main.tf']);

	// Structured expression edit detected with T11 expressionKind
	const exprChange = summary.changes.find(c => c.fieldPath === 'name');
	assert.ok(exprChange, 'Expected structured expression edit for name');
	assert.equal(exprChange.origin, 'structured-expression');
	assert.equal(exprChange.expressionKind, 'stringTemplate');
	assert.equal(exprChange.fileName, 'main.tf');
	assert.equal(exprChange.sensitive, false);

	// Guided form setting edit detected separately
	const tierChange = summary.changes.find(c => c.fieldPath === 'account_tier');
	assert.ok(tierChange, 'Expected guided field edit for account_tier');
	assert.equal(tierChange.origin, 'guided-field');
	assert.equal(tierChange.before, 'Standard');
	assert.equal(tierChange.after, 'Premium');

	// Unsupported HCL expression and extra block explicitly listed as preserved untouched
	assert.equal(summary.preservedUnsupported.length, 2);
	const rawExpr = summary.preservedUnsupported.find(p => p.construct === 'custom_rule');
	assert.ok(rawExpr);
	assert.equal(rawExpr.kind, 'expression');
	assert.equal(rawExpr.fileName, 'main.tf');
	const rawBlock = summary.preservedUnsupported.find(p => p.construct === 'lifecycle');
	assert.ok(rawBlock);
	assert.equal(rawBlock.kind, 'block');
	assert.equal(summary.hasSensitiveChanges, false);
});

test('T12/T22: redacts sensitive field values in change summaries and flags hasSensitiveChanges', () => {
	const base = makeArchitecture([
		makeResource({
			settings: {
				admin_password: 'old-secret-value-123',
				account_tier: 'Standard',
			},
		}),
	]);
	const edited = makeArchitecture([
		makeResource({
			settings: {
				admin_password: 'super-secret-new-value-999',
				account_tier: 'Standard',
			},
		}),
	]);

	const summary = summarizeTargetFileChanges(edited, base, ['main.tf']);
	assert.equal(summary.hasSensitiveChanges, true);
	assert.equal(summary.changes.length, 1);
	assert.equal(summary.changes[0].sensitive, true);
	assert.equal(summary.changes[0].before, '[Redacted sensitive value]');
	assert.equal(summary.changes[0].after, '[Redacted sensitive value]');
	assert.ok(!JSON.stringify(summary).includes('super-secret-new-value-999'));
	assert.ok(!JSON.stringify(summary).includes('old-secret-value-123'));
});

test('T22: blocks save when preview revision is stale compared to current disk revision', () => {
	const readiness = evaluateSaveReadiness({
		busy: false,
		hasPreview: true,
		previewSourceRevision: REV_OLD,
		diskSourceRevision: REV_DISK,
		targetFiles: ['main.tf'],
		liveProjection: initialLiveProjectionState(REV_DISK),
		pendingConflicts: [],
	});

	assert.equal(readiness.canSave, false);
	assert.equal(readiness.blockCode, 'STALE_PREVIEW');
	assert.equal(readiness.recoveryAction, 'refresh-preview');
	assert.match(readiness.blockMessage ?? '', /stale|changed/i);
});

test('T22: blocks save when a target file has unsaved or invalid native editor buffer, but allows unrelated dirty files', () => {
	const dirtyLive: LiveProjectionState = {
		status: 'invalid-stale',
		diskSourceRevision: REV_DISK,
		generation: 4,
		dirtyFiles: ['main.tf'],
		invalidFiles: [{ relativePath: 'main.tf', documentVersion: 9 }],
		omittedFiles: [],
		diagnostics: [{ code: 'HCL_SYNTAX', origin: 'ephemeralBuffer', file: 'main.tf', line: 12, message: 'Unclosed block', severity: 'error' }],
		incomplete: false,
	};

	const blocked = evaluateSaveReadiness({
		busy: false,
		hasPreview: true,
		previewSourceRevision: REV_DISK,
		diskSourceRevision: REV_DISK,
		targetFiles: ['main.tf'],
		liveProjection: dirtyLive,
		pendingConflicts: [],
	});

	assert.equal(blocked.canSave, false);
	assert.equal(blocked.blockCode, 'DIRTY_EDITOR_BUFFER');
	assert.equal(blocked.recoveryAction, 'save-editor');
	assert.deepEqual(blocked.blockingFiles, ['main.tf']);

	// Saving an unrelated clean file (variables.tf) while main.tf is dirty should not be blocked by main.tf
	const unrelated = evaluateSaveReadiness({
		busy: false,
		hasPreview: true,
		previewSourceRevision: REV_DISK,
		diskSourceRevision: REV_DISK,
		targetFiles: ['variables.tf'],
		liveProjection: dirtyLive,
		pendingConflicts: [],
	});
	assert.equal(unrelated.canSave, true);
	assert.equal(unrelated.blockCode, undefined);
});

test('T22: blocks save when unresolved same-field conflicts exist and routes to conflict review', () => {
	const conflict: SourceFieldConflict = {
		id: 'res-1:settings:account_tier',
		resourceId: 'res-1',
		resourceLabel: 'app_storage',
		resourceType: 'azurerm_storage_account',
		fieldPath: 'account_tier',
		scope: 'setting',
		key: 'account_tier',
		baseValue: 'Standard',
		studioValue: 'Premium',
		sourceValue: 'Standard',
		sensitive: false,
	};

	const readiness = evaluateSaveReadiness({
		busy: false,
		hasPreview: true,
		previewSourceRevision: REV_DISK,
		diskSourceRevision: REV_DISK,
		targetFiles: ['main.tf'],
		liveProjection: initialLiveProjectionState(REV_DISK),
		pendingConflicts: [conflict],
	});

	assert.equal(readiness.canSave, false);
	assert.equal(readiness.blockCode, 'UNRESOLVED_CONFLICTS');
	assert.equal(readiness.recoveryAction, 'review-conflicts');
});

test('T22: separates diagnostics strictly by origin with staleness and non-applied plan boundaries', () => {
	const arch = makeArchitecture([makeResource()]);
	const findings: Diagnostic[] = [
		{ id: 'loc-1', resourceId: 'res-1', severity: 'warning', message: 'Check replication tier', source: 'local', path: 'account_replication_type' },
		{ id: 'val-1', resourceId: 'res-1', severity: 'error', message: 'Missing required tag', source: 'validation', sourceRevision: REV_OLD },
		{ id: 'cli-1', resourceId: 'res-1', severity: 'error', message: 'Unsupported argument', source: 'cli', sourceRevision: REV_DISK, location: { fileName: 'main.tf', line: 7 } },
	];
	const liveProjection: LiveProjectionState = {
		status: 'invalid-stale',
		diskSourceRevision: REV_DISK,
		generation: 2,
		dirtyFiles: ['main.tf'],
		invalidFiles: [{ relativePath: 'main.tf', documentVersion: 5 }],
		omittedFiles: [],
		diagnostics: [{ code: 'HCL_SYNTAX', origin: 'ephemeralBuffer', file: 'main.tf', line: 3, message: 'Unexpected token', severity: 'error' }],
		incomplete: false,
	};

	const groups = summarizeReviewDiagnostics({
		architecture: arch,
		targetFiles: ['main.tf'],
		diskSourceRevision: REV_DISK,
		liveProjection,
		diagnostics: findings,
		validationRun: {
			runId: 'run-1',
			scope: 'architecture',
			targetNodeId: null,
			capturedRevision: REV_OLD,
			stale: true,
			outcome: 'failed',
			coverage: 'partial',
			coverageNotes: [],
			nodeResults: {},
		},
		engineReport: {
			sourceRevision: REV_DISK,
			engine: 'openTofu',
			engineVersion: '1.9.0',
			engineInferred: false,
			valid: false,
			errorCount: 1,
			warningCount: 0,
			durationMs: 42,
			diagnostics: [],
			truncated: false,
		},
		enginePlanReport: {
			sourceRevision: REV_DISK,
			engine: 'openTofu',
			engineVersion: '1.9.0',
			engineInferred: false,
			status: 'planned',
			errored: false,
			durationMs: 120,
			summary: { create: 1, update: 0, replace: 0, delete: 0, read: 0, noOp: 0, total: 1 },
			resourceChanges: [],
			outputChanges: [],
			diagnostics: [],
			truncated: false,
		},
	});

	assert.deepEqual(groups.map(g => g.origin), ['buffer-parse', 'local', 'validation', 'cli', 'plan']);

	const localGroup = groups.find(g => g.origin === 'local')!;
	assert.match(localGroup.boundaryNote, /not Terraform/i);

	const validationGroup = groups.find(g => g.origin === 'validation')!;
	assert.equal(validationGroup.stale, true);
	assert.equal(validationGroup.sourceRevision, REV_OLD);

	const cliGroup = groups.find(g => g.origin === 'cli')!;
	assert.equal(cliGroup.stale, false);
	assert.match(cliGroup.label, /OpenTofu 1\.9\.0/i);

	const planGroup = groups.find(g => g.origin === 'plan')!;
	assert.match(planGroup.boundaryNote, /not applied/i);
	assert.match(planGroup.boundaryNote, /input completeness/i);
});

test('T12/T22: buildChangeReviewSummary reports clean save-ready state with explicit non-execution boundary', () => {
	const base = makeArchitecture([makeResource()]);
	const edited = makeArchitecture([
		makeResource({
			terraformExtras: {
				attrs: {
					name: { $expr: 'var.storage_name' },
				},
				blocks: [],
			},
		}),
	]);

	const review = buildChangeReviewSummary({
		architecture: edited,
		baseline: base,
		targetFiles: ['main.tf'],
		diskSourceRevision: REV_DISK,
		previewSourceRevision: REV_DISK,
		previewFileName: 'main.tf',
		expectedFileName: 'main.tf',
		hasPreview: true,
		busy: false,
		liveProjection: initialLiveProjectionState(REV_DISK),
		pendingConflicts: [],
		diagnostics: [],
	});

	assert.equal(review.readiness.canSave, true);
	assert.equal(review.diskRevisionShort, 'aaaaaaaa');
	assert.equal(review.previewRevisionShort, 'aaaaaaaa');
	assert.equal(review.previewMatchesDisk, true);
	assert.equal(review.changes.length, 1);
	assert.equal(review.changes[0].origin, 'structured-expression');
	assert.equal(review.changes[0].expressionKind, 'varRef');
	assert.match(review.nonExecutionNote, /does not run/i);
});
