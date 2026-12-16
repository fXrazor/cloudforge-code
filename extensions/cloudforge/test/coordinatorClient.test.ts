/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	createCoordinatorRequestKey,
	hasNewerWorkspaceEdits,
	isCoordinatorBatchActive,
	isCoordinatorBatchTerminal,
	isCoordinatorRunActive,
	isCoordinatorRunTerminal,
	MAX_COORDINATOR_BATCH_CHILDREN,
	MAX_COORDINATOR_BATCH_DEPENDENCIES,
	MAX_COORDINATOR_OPERATIONS,
	MAX_COORDINATOR_POLL_EVENTS,
	MAX_COORDINATOR_RETAINED_EVENTS,
	MAX_COORDINATOR_RUN_ENTRIES,
	parseCoordinatorBatchEnvelope,
	parseCoordinatorBatchSnapshot,
	parseCoordinatorBatchSummary,
	parseCoordinatorGetRun,
	parseCoordinatorListRuns,
	parseCoordinatorOperation,
	parseCoordinatorPollBatch,
	parseCoordinatorPollRun,
	parseCoordinatorRunEnvelope,
	parseCoordinatorRunSnapshot,
	parseCoordinatorRunSummary,
	parseCoordinatorStartBatch,
	parseCoordinatorStartRun,
	reconcileCoordinatorBatchPoll,
	reconcileCoordinatorPoll,
	type CoordinatorBatchStatus,
	type CoordinatorRunStatus,
} from '../src/deploy/coordinatorClient.ts';

const REV_A = 'a'.repeat(64);
const REV_B = 'b'.repeat(64);
const PLAN_DIGEST = 'c'.repeat(64);

const BASE_RUN = {
	runId: 'deployment-run-1',
	architectureId: 'architecture-1',
	displayName: 'sandbox',
	sourceRevision: REV_A,
	status: 'queued',
	cancelRequested: false,
	target: {
		terraformWorkspace: 'default',
		variableFiles: ['environments/dev.tfvars'],
		cloudProviders: [{ provider: 'azure' }],
	},
	engine: {
		name: 'terraform',
		version: '1.10.0',
	},
	createdAt: '2026-12-01T10:00:00Z',
	updatedAt: '2026-12-01T10:00:00Z',
};

const AWAITING_APPROVAL_RUN = {
	...BASE_RUN,
	capturedInputDigest: REV_B,
	status: 'awaitingApproval',
	stage: 'planning',
	updatedAt: '2026-12-01T10:00:05Z',
	plan: {
		planDigest: PLAN_DIGEST,
		capturedInputDigest: REV_B,
		summary: {
			create: 2,
			update: 0,
			replace: 0,
			delete: 0,
			read: 0,
			noOp: 0,
			total: 2,
		},
	},
};

const SAMPLE_OPERATION = {
	resourceRef: 'resource-ref-1',
	type: 'azurerm_resource_group',
	label: 'sandbox',
	action: 'create',
	changedAttributePaths: ['location', 'name'],
	hasSensitiveAttributes: false,
	status: 'planned',
};

test('parses exact Stage 13 lifecycle payloads (start, get, approve, poll, list)', () => {
	const started = parseCoordinatorStartRun({
		runId: 'deployment-run-1',
		status: 'queued',
		reusedActive: false,
		run: BASE_RUN,
	});
	assert.ok(started);
	assert.equal(started.runId, 'deployment-run-1');
	assert.equal(started.reusedActive, false);
	assert.equal(started.run.target.terraformWorkspace, 'default');
	assert.deepEqual(started.run.target.variableFiles, ['environments/dev.tfvars']);
	assert.deepEqual(started.run.target.cloudProviders, [{ provider: 'azure' }]);

	const reused = parseCoordinatorStartRun({
		runId: 'deployment-run-1',
		status: 'queued',
		reusedActive: true,
		run: BASE_RUN,
	});
	assert.ok(reused);
	assert.equal(reused.reusedActive, true);

	const getPlan = parseCoordinatorGetRun({
		run: AWAITING_APPROVAL_RUN,
		operations: [SAMPLE_OPERATION],
		nextOperationCursor: 'operation-cursor-1',
	});
	assert.ok(getPlan);
	assert.equal(getPlan.run.status, 'awaitingApproval');
	assert.equal(getPlan.run.plan?.planDigest, PLAN_DIGEST);
	assert.equal(getPlan.run.plan?.summary?.create, 2);
	assert.equal(getPlan.operations.length, 1);
	assert.equal(getPlan.operations[0].resourceRef, 'resource-ref-1');
	assert.equal(getPlan.nextOperationCursor, 'operation-cursor-1');

	const approved = parseCoordinatorRunEnvelope({
		run: {
			...AWAITING_APPROVAL_RUN,
			status: 'applying',
			stage: 'applying',
			updatedAt: '2026-12-01T10:00:06Z',
		},
	});
	assert.ok(approved);
	assert.equal(approved.run.status, 'applying');

	const polled = parseCoordinatorPollRun({
		events: [
			{
				sequence: 1,
				kind: 'stageChanged',
				stage: 'applying',
				status: 'applying',
				at: '2026-12-01T10:00:06Z',
			},
			{
				sequence: 2,
				kind: 'operationChanged',
				resourceRef: 'resource-ref-1',
				operationStatus: 'applied',
				at: '2026-12-01T10:00:09Z',
			},
		],
		nextSeq: 2,
		cursorGap: false,
	});
	assert.ok(polled);
	assert.equal(polled.events.length, 2);
	assert.equal(polled.nextSeq, 2);
	assert.equal(polled.cursorGap, false);

	const listed = parseCoordinatorListRuns({
		entries: [
			{
				type: 'run',
				runId: 'deployment-run-1',
				architectureId: 'architecture-1',
				displayName: 'sandbox',
				status: 'succeeded',
				createdAt: '2026-12-01T10:00:00Z',
				updatedAt: '2026-12-01T10:00:10Z',
			},
		],
		nextCursor: 'cursor-next',
	});
	assert.ok(listed);
	assert.equal(listed.entries.length, 1);
	assert.equal(listed.entries[0].status, 'succeeded');
	assert.equal(listed.nextCursor, 'cursor-next');
});

test('rejects malformed, oversized, bad-digest, bad-enum, and path-leaking payloads', () => {
	// Invalid digests and status enums
	assert.equal(parseCoordinatorRunSnapshot({ ...BASE_RUN, sourceRevision: 'not-hex' }), undefined);
	assert.equal(parseCoordinatorRunSnapshot({ ...BASE_RUN, status: 'invented' }), undefined);
	assert.equal(parseCoordinatorRunSnapshot({ ...AWAITING_APPROVAL_RUN, plan: { planDigest: 'A'.repeat(64) } }), undefined);
	assert.equal(parseCoordinatorStartRun({ runId: 'other-id', status: 'queued', reusedActive: false, run: BASE_RUN }), undefined);
	assert.equal(parseCoordinatorOperation({ ...SAMPLE_OPERATION, action: 'destroy' }), undefined);
	assert.equal(parseCoordinatorOperation({ ...SAMPLE_OPERATION, status: 'deployed' }), undefined);

	// Path-leaking and forbidden-key payloads
	assert.equal(parseCoordinatorRunSnapshot({ ...BASE_RUN, displayName: 'C:\\Fixtures\\sandbox' }), undefined);
	assert.equal(parseCoordinatorRunSnapshot({ ...BASE_RUN, rootPath: 'C:\\Fixtures\\project' }), undefined);
	assert.equal(parseCoordinatorRunSnapshot({ ...BASE_RUN, target: { ...BASE_RUN.target, variableFiles: ['../secret.tfvars'] } }), undefined);
	assert.equal(parseCoordinatorRunSnapshot({ ...BASE_RUN, target: { ...BASE_RUN.target, variableFiles: ['environments\\dev.tfvars'] } }), undefined);
	assert.equal(parseCoordinatorOperation({ ...SAMPLE_OPERATION, label: '\\\\server\\share\\file' }), undefined);
	assert.equal(parseCoordinatorRunSummary({
		type: 'run',
		runId: 'deployment-run-1',
		architectureId: 'architecture-1',
		displayName: '/etc/passwd',
		status: 'queued',
		createdAt: '2026-12-01T10:00:00Z',
		updatedAt: '2026-12-01T10:00:00Z',
	}), undefined);
	assert.equal(parseCoordinatorGetRun({
		run: AWAITING_APPROVAL_RUN,
		operations: [SAMPLE_OPERATION],
		rawPlanJson: '{}',
	}), undefined);

	// Oversized collections
	const summaryEntry = {
		type: 'run',
		runId: 'deployment-run-1',
		architectureId: 'architecture-1',
		displayName: 'sandbox',
		status: 'succeeded',
		createdAt: '2026-12-01T10:00:00Z',
		updatedAt: '2026-12-01T10:00:10Z',
	};
	assert.equal(parseCoordinatorListRuns({ entries: Array.from({ length: MAX_COORDINATOR_RUN_ENTRIES + 1 }, () => summaryEntry) }), undefined);
	assert.equal(parseCoordinatorGetRun({
		run: AWAITING_APPROVAL_RUN,
		operations: Array.from({ length: MAX_COORDINATOR_OPERATIONS + 1 }, () => SAMPLE_OPERATION),
	}), undefined);
	const sampleEvent = { sequence: 1, kind: 'stageChanged', stage: 'applying', status: 'applying', at: '2026-12-01T10:00:06Z' };
	assert.equal(parseCoordinatorPollRun({
		events: Array.from({ length: MAX_COORDINATOR_POLL_EVENTS + 1 }, (_, i) => ({ ...sampleEvent, sequence: i + 1 })),
		nextSeq: MAX_COORDINATOR_POLL_EVENTS + 1,
		cursorGap: false,
	}), undefined);
});

test('active and terminal run status predicates partition all 10 Stage 13 statuses', () => {
	const active: CoordinatorRunStatus[] = ['queued', 'capturing', 'planning', 'awaitingApproval', 'applying'];
	const terminal: CoordinatorRunStatus[] = ['succeeded', 'failed', 'cancelled', 'interrupted', 'blocked'];
	for (const status of active) {
		assert.equal(isCoordinatorRunActive(status), true, status);
		assert.equal(isCoordinatorRunTerminal(status), false, status);
	}
	for (const status of terminal) {
		assert.equal(isCoordinatorRunActive(status), false, status);
		assert.equal(isCoordinatorRunTerminal(status), true, status);
	}
});

test('reconcileCoordinatorPoll applies monotonic events, recovers cursorGap snapshots, and never rewrites terminal status', () => {
	const initialRun = parseCoordinatorRunSnapshot({
		...AWAITING_APPROVAL_RUN,
		status: 'applying',
		stage: 'applying',
	})!;
	const initialOps = [
		parseCoordinatorOperation({ ...SAMPLE_OPERATION, status: 'queued' })!,
		parseCoordinatorOperation({ ...SAMPLE_OPERATION, resourceRef: 'resource-ref-2', label: 'storage', status: 'queued' })!,
	];

	// Monotonic events update stage and operation status; out-of-order / duplicate sequence is ignored.
	const poll1 = parseCoordinatorPollRun({
		events: [
			{ sequence: 2, kind: 'operationChanged', resourceRef: 'resource-ref-1', operationStatus: 'applied', at: '2026-12-01T10:00:09Z' },
			{ sequence: 1, kind: 'operationChanged', resourceRef: 'resource-ref-1', operationStatus: 'active', at: '2026-12-01T10:00:07Z' },
		],
		nextSeq: 2,
		cursorGap: false,
	})!;
	const state1 = reconcileCoordinatorPoll({ run: initialRun, operations: initialOps, events: [], lastSeq: 0 }, poll1);
	assert.equal(state1.lastSeq, 2);
	assert.equal(state1.operations[0].status, 'applied', 'ascending sequence application ends at seq 2');
	assert.equal(state1.operations[1].status, 'queued');
	assert.deepEqual(state1.events.map(e => e.sequence), [1, 2]);

	// Duplicate/stale sequence <= lastSeq does not regress operation status.
	const stalePoll = parseCoordinatorPollRun({
		events: [
			{ sequence: 1, kind: 'operationChanged', resourceRef: 'resource-ref-1', operationStatus: 'failed', at: '2026-12-01T10:00:07Z' },
		],
		nextSeq: 2,
		cursorGap: false,
	})!;
	const state1b = reconcileCoordinatorPoll(state1, stalePoll);
	assert.equal(state1b.operations[0].status, 'applied');

	// cursorGap === true replaces run authoritatively from poll.snapshot.
	const gapSnapshot = {
		...AWAITING_APPROVAL_RUN,
		status: 'succeeded',
		stage: 'complete',
		updatedAt: '2026-12-01T10:00:15Z',
	};
	const gapPoll = parseCoordinatorPollRun({
		events: [],
		nextSeq: 40,
		cursorGap: true,
		snapshot: gapSnapshot,
	})!;
	const state2 = reconcileCoordinatorPoll(state1b, gapPoll);
	assert.equal(state2.cursorGap, true);
	assert.equal(state2.lastSeq, 40);
	assert.equal(state2.run.status, 'succeeded');
	assert.equal(state2.run.stage, 'complete');

	// Terminal status immutability: late events and late snapshots CANNOT rewrite a terminal run!
	const latePoll = parseCoordinatorPollRun({
		events: [
			{ sequence: 41, kind: 'stageChanged', stage: 'applying', status: 'applying', at: '2026-12-01T10:00:16Z' },
			{ sequence: 42, kind: 'stageChanged', stage: 'failed', status: 'failed', at: '2026-12-01T10:00:17Z' },
		],
		nextSeq: 42,
		cursorGap: true,
		snapshot: { ...AWAITING_APPROVAL_RUN, status: 'failed', stage: 'applying' },
	})!;
	const state3 = reconcileCoordinatorPoll(state2, latePoll);
	assert.equal(state3.run.status, 'succeeded', 'terminal status must never be rewritten by late events or snapshots');
	assert.equal(state3.run.stage, 'complete');

	// Bounded event retention
	const manyEvents = Array.from({ length: 300 }, (_, i) => ({
		sequence: 50 + i,
		kind: 'diagnostic' as const,
		diagnosticCode: 'INFO_EVENT',
		at: '2026-12-01T10:01:00Z',
	}));
	const state4 = reconcileCoordinatorPoll(state3, { events: manyEvents, nextSeq: 349, cursorGap: false });
	assert.equal(state4.events.length, MAX_COORDINATOR_RETAINED_EVENTS);
	assert.equal(state4.events[state4.events.length - 1].sequence, 349);
});

test('hasNewerWorkspaceEdits and createCoordinatorRequestKey validate revision drift and safe ASCII tokens', () => {
	const run = parseCoordinatorRunSnapshot(BASE_RUN)!;
	assert.equal(hasNewerWorkspaceEdits(run, undefined), false);
	assert.equal(hasNewerWorkspaceEdits(run, ''), false);
	assert.equal(hasNewerWorkspaceEdits(run, REV_A), false);
	assert.equal(hasNewerWorkspaceEdits(run, REV_B), true);

	const keys = new Set<string>();
	for (let i = 0; i < 20; i++) {
		const key = createCoordinatorRequestKey();
		assert.match(key, /^[A-Za-z0-9._:-]{1,128}$/);
		keys.add(key);
	}
	assert.equal(keys.size, 20);
});

// ---- Stage 13 Batch Coordinator Lifecycle --------------------------------------------------

const STAGE13_BATCH_START = {
	batchId: 'deployment-batch-1',
	status: 'running',
	children: [
		{
			childKey: 'network',
			runId: 'deployment-run-network',
			status: 'awaitingApproval',
			dependsOn: [],
		},
		{
			childKey: 'application',
			runId: 'deployment-run-application',
			status: 'queued',
			dependsOn: ['network'],
		},
	],
};

const STAGE13_BATCH_GET = {
	batch: {
		batchId: 'deployment-batch-1',
		status: 'running',
		cancelRequested: false,
		createdAt: '2026-12-01T11:00:00Z',
		updatedAt: '2026-12-01T11:00:05Z',
		children: [
			{
				childKey: 'network',
				runId: 'deployment-run-network',
				architectureId: 'architecture-network',
				displayName: 'network',
				status: 'succeeded',
				dependsOn: [],
				blockers: [],
			},
			{
				childKey: 'application',
				runId: 'deployment-run-application',
				architectureId: 'architecture-app',
				displayName: 'application',
				status: 'awaitingApproval',
				dependsOn: ['network'],
				blockers: [],
			},
		],
	},
};

const STAGE13_BATCH_POLL_GAP = {
	events: [
		{
			sequence: 41,
			kind: 'childStateChanged',
			runId: 'deployment-run-application',
			status: 'applying',
			at: '2026-12-01T11:00:05Z',
		},
	],
	nextSeq: 41,
	cursorGap: true,
	snapshot: {
		batchId: 'deployment-batch-1',
		status: 'running',
		cancelRequested: false,
		children: [
			{
				childKey: 'network',
				runId: 'deployment-run-network',
				status: 'succeeded',
				dependsOn: [],
				blockers: [],
			},
			{
				childKey: 'application',
				runId: 'deployment-run-application',
				status: 'applying',
				dependsOn: ['network'],
				blockers: [],
			},
		],
	},
};

const STAGE13_BATCH_CANCEL = {
	batch: {
		batchId: 'deployment-batch-1',
		status: 'partiallyCompleted',
		cancelRequested: true,
		createdAt: '2026-12-01T11:00:00Z',
		updatedAt: '2026-12-01T11:00:10Z',
		children: [
			{
				childKey: 'network',
				runId: 'deployment-run-network',
				status: 'succeeded',
				dependsOn: [],
				blockers: [],
			},
			{
				childKey: 'application',
				runId: 'deployment-run-application',
				status: 'interrupted',
				dependsOn: ['network'],
				blockers: [],
			},
		],
	},
};

test('parses exact Stage 13 deployment-batch-lifecycle payloads and mixed listDeploymentRuns', () => {
	const started = parseCoordinatorStartBatch(STAGE13_BATCH_START);
	assert.ok(started);
	assert.equal(started.batchId, 'deployment-batch-1');
	assert.equal(started.status, 'running');
	assert.equal(started.children.length, 2);
	assert.deepEqual(started.children[1].dependsOn, ['network']);

	const fetched = parseCoordinatorBatchEnvelope(STAGE13_BATCH_GET);
	assert.ok(fetched);
	assert.equal(fetched.batch.children[0].status, 'succeeded');
	assert.equal(fetched.batch.children[1].status, 'awaitingApproval');
	assert.equal(fetched.batch.children[1].displayName, 'application');

	const polled = parseCoordinatorPollBatch(STAGE13_BATCH_POLL_GAP);
	assert.ok(polled);
	assert.equal(polled.cursorGap, true);
	assert.equal(polled.nextSeq, 41);
	assert.equal(polled.events.length, 1);
	assert.equal(polled.events[0].kind, 'childStateChanged');
	assert.equal(polled.events[0].runId, 'deployment-run-application');
	assert.equal(polled.events[0].status, 'applying');
	assert.equal(polled.snapshot?.children[1].status, 'applying');

	const cancelled = parseCoordinatorBatchEnvelope(STAGE13_BATCH_CANCEL);
	assert.ok(cancelled);
	assert.equal(cancelled.batch.status, 'partiallyCompleted');
	assert.equal(cancelled.batch.cancelRequested, true);
	assert.equal(cancelled.batch.children[0].status, 'succeeded');
	assert.equal(cancelled.batch.children[1].status, 'interrupted');

	const listed = parseCoordinatorListRuns({
		entries: [
			{
				type: 'run',
				runId: 'deployment-run-1',
				architectureId: 'architecture-1',
				displayName: 'sandbox',
				status: 'succeeded',
				createdAt: '2026-12-01T10:00:00Z',
				updatedAt: '2026-12-01T10:00:10Z',
			},
			{
				type: 'batch',
				batchId: 'deployment-batch-1',
				status: 'partiallyCompleted',
				createdAt: '2026-12-01T11:00:00Z',
				updatedAt: '2026-12-01T11:00:10Z',
				children: [
					{
						childKey: 'network',
						runId: 'deployment-run-network',
						architectureId: 'architecture-network',
						displayName: 'network',
						status: 'succeeded',
					},
					{
						childKey: 'application',
						runId: 'deployment-run-application',
						architectureId: 'architecture-app',
						displayName: 'application',
						status: 'interrupted',
					},
				],
			},
		],
	});
	assert.ok(listed);
	assert.equal(listed.entries.length, 2);
	assert.equal(listed.entries[0].type, 'run');
	assert.equal(listed.entries[1].type, 'batch');
	if (listed.entries[1].type === 'batch') {
		assert.equal(listed.entries[1].batchId, 'deployment-batch-1');
		assert.equal(listed.entries[1].children.length, 2);
	}
});

test('active and terminal batch status predicates partition all 8 Stage 13 batch statuses', () => {
	const active: CoordinatorBatchStatus[] = ['queued', 'running'];
	const terminal: CoordinatorBatchStatus[] = ['succeeded', 'failed', 'cancelled', 'interrupted', 'blocked', 'partiallyCompleted'];
	for (const status of active) {
		assert.equal(isCoordinatorBatchActive(status), true, status);
		assert.equal(isCoordinatorBatchTerminal(status), false, status);
	}
	for (const status of terminal) {
		assert.equal(isCoordinatorBatchActive(status), false, status);
		assert.equal(isCoordinatorBatchTerminal(status), true, status);
	}
});

test('reconcileCoordinatorBatchPoll handles monotonic child updates, cursorGap recovery, terminal immutability, and bounded events', () => {
	const initial = parseCoordinatorBatchEnvelope(STAGE13_BATCH_GET)!.batch;
	const gapPoll = parseCoordinatorPollBatch(STAGE13_BATCH_POLL_GAP)!;

	// cursorGap snapshot recovery preserves displayName/architectureId and updates application to applying.
	const state1 = reconcileCoordinatorBatchPoll({ batch: initial, events: [], lastSeq: 0 }, gapPoll);
	assert.equal(state1.cursorGap, true);
	assert.equal(state1.lastSeq, 41);
	assert.equal(state1.batch.children[0].status, 'succeeded');
	assert.equal(state1.batch.children[0].displayName, 'network');
	assert.equal(state1.batch.children[1].status, 'applying');
	assert.equal(state1.batch.children[1].displayName, 'application');
	assert.equal(state1.events.length, 1);

	// Stale seq <= 41 is ignored, and already-terminal child (network: succeeded) cannot be rewritten by late events or snapshots!
	const lateChildPoll = parseCoordinatorPollBatch({
		events: [
			{ sequence: 40, kind: 'childStateChanged', runId: 'deployment-run-application', status: 'queued', at: '2026-12-01T11:00:04Z' },
			{ sequence: 42, kind: 'childStateChanged', runId: 'deployment-run-network', status: 'failed', at: '2026-12-01T11:00:06Z' },
			{ sequence: 43, kind: 'childStateChanged', runId: 'deployment-run-application', status: 'interrupted', at: '2026-12-01T11:00:08Z' },
		],
		nextSeq: 43,
		cursorGap: true,
		snapshot: {
			batchId: 'deployment-batch-1',
			status: 'running',
			cancelRequested: false,
			children: [
				{ childKey: 'network', runId: 'deployment-run-network', status: 'failed', dependsOn: [], blockers: [] },
				{ childKey: 'application', runId: 'deployment-run-application', status: 'applying', dependsOn: ['network'], blockers: [] },
			],
		},
	})!;
	const state2 = reconcileCoordinatorBatchPoll(state1, lateChildPoll);
	assert.equal(state2.lastSeq, 43);
	assert.equal(state2.batch.children[0].status, 'succeeded', 'terminal child status must never be rewritten');
	assert.equal(state2.batch.children[1].status, 'interrupted');
	assert.deepEqual(state2.events.map(e => e.sequence), [41, 42, 43]);

	// Transition batch to terminal partiallyCompleted via statusChanged, then verify late events/snapshots cannot rewrite it.
	const finishPoll = parseCoordinatorPollBatch({
		events: [
			{ sequence: 44, kind: 'statusChanged', status: 'partiallyCompleted', at: '2026-12-01T11:00:10Z' },
		],
		nextSeq: 44,
		cursorGap: false,
	})!;
	const state3 = reconcileCoordinatorBatchPoll(state2, finishPoll);
	assert.equal(state3.batch.status, 'partiallyCompleted');

	const afterTerminalPoll = parseCoordinatorPollBatch({
		events: [
			{ sequence: 45, kind: 'statusChanged', status: 'succeeded', at: '2026-12-01T11:00:12Z' },
		],
		nextSeq: 45,
		cursorGap: true,
		snapshot: {
			batchId: 'deployment-batch-1',
			status: 'running',
			cancelRequested: false,
			children: [
				{ childKey: 'network', runId: 'deployment-run-network', status: 'queued', dependsOn: [], blockers: [] },
				{ childKey: 'application', runId: 'deployment-run-application', status: 'queued', dependsOn: ['network'], blockers: [] },
			],
		},
	})!;
	const state4 = reconcileCoordinatorBatchPoll(state3, afterTerminalPoll);
	assert.equal(state4.batch.status, 'partiallyCompleted', 'terminal batch must never be rewritten');
	assert.equal(state4.batch.children[0].status, 'succeeded');
	assert.equal(state4.batch.children[1].status, 'interrupted');

	// Bounded retained events
	const manyEvents = Array.from({ length: 300 }, (_, i) => ({
		sequence: 50 + i,
		kind: 'diagnostic' as const,
		diagnosticCode: 'BATCH_INFO',
		at: '2026-12-01T11:01:00Z',
	}));
	const state5 = reconcileCoordinatorBatchPoll(state4, { events: manyEvents, nextSeq: 349, cursorGap: false });
	assert.equal(state5.events.length, MAX_COORDINATOR_RETAINED_EVENTS);
	assert.equal(state5.events[state5.events.length - 1].sequence, 349);
});

test('rejects malformed, oversized, forbidden-key, invalid-dependency, and path-leaking batch payloads', () => {
	// Invalid status / empty children / self-dependency / unknown dependency
	assert.equal(parseCoordinatorBatchSnapshot({ ...STAGE13_BATCH_GET.batch, status: 'bogus' }), undefined);
	assert.equal(parseCoordinatorBatchSnapshot({ ...STAGE13_BATCH_GET.batch, children: [] }), undefined);
	assert.equal(parseCoordinatorStartBatch({
		...STAGE13_BATCH_START,
		children: [{ childKey: 'network', runId: 'r1', status: 'queued', dependsOn: ['network'] }],
	}), undefined);
	assert.equal(parseCoordinatorStartBatch({
		...STAGE13_BATCH_START,
		children: [{ childKey: 'application', runId: 'r2', status: 'queued', dependsOn: ['missing'] }],
	}), undefined);

	// Forbidden keys & path leaks
	assert.equal(parseCoordinatorBatchSnapshot({ ...STAGE13_BATCH_GET.batch, rootPath: 'C:\\Fixtures' }), undefined);
	assert.equal(parseCoordinatorBatchSnapshot({
		...STAGE13_BATCH_GET.batch,
		children: [{ ...STAGE13_BATCH_GET.batch.children[0], displayName: 'C:\\Fixtures\\network' }],
	}), undefined);
	assert.equal(parseCoordinatorBatchSummary({
		type: 'batch',
		batchId: 'deployment-batch-1',
		status: 'running',
		createdAt: '2026-12-01T11:00:00Z',
		updatedAt: '2026-12-01T11:00:05Z',
		children: [{ childKey: '../escape', runId: 'r1', architectureId: 'a1', displayName: 'net', status: 'queued' }],
	}), undefined);

	// Oversized children (> 32) and oversized edges (> 64)
	const tooManyChildren = Array.from({ length: MAX_COORDINATOR_BATCH_CHILDREN + 1 }, (_, i) => ({
		childKey: `c${i}`,
		runId: `r${i}`,
		status: 'queued',
		dependsOn: [],
		blockers: [],
	}));
	assert.equal(parseCoordinatorBatchSnapshot({ ...STAGE13_BATCH_GET.batch, children: tooManyChildren }), undefined);

	const edgeHeavyChildren = Array.from({ length: 16 }, (_, i) => ({
		childKey: `c${i}`,
		runId: `r${i}`,
		status: 'queued',
		dependsOn: Array.from({ length: Math.min(i, 6) }, (_, j) => `c${j}`),
		blockers: [],
	}));
	const totalEdges = edgeHeavyChildren.reduce((sum, c) => sum + c.dependsOn.length, 0);
	assert.ok(totalEdges > MAX_COORDINATOR_BATCH_DEPENDENCIES);
	assert.equal(parseCoordinatorBatchSnapshot({ ...STAGE13_BATCH_GET.batch, children: edgeHeavyChildren }), undefined);

	// childStateChanged missing runId or status
	assert.equal(parseCoordinatorPollBatch({
		events: [{ sequence: 1, kind: 'childStateChanged', status: 'applying', at: '2026-12-01T11:00:05Z' }],
		nextSeq: 1,
		cursorGap: false,
	}), undefined);
	assert.equal(parseCoordinatorPollBatch({
		events: [{ sequence: 1, kind: 'childStateChanged', runId: 'r1', at: '2026-12-01T11:00:05Z' }],
		nextSeq: 1,
		cursorGap: false,
	}), undefined);
});
