/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeTargets, formatDeploymentResult, formatPreparedDeployment, isStateSummaryBlocked, parseDeploymentProgress, parsePreparedDeployment, parseStateSummary, parseStudioInputInventory, parseTargetVerification, viewForPlan, viewForProgress, type DeploymentView } from '../src/deploy/deployment.ts';

const id = 'a'.repeat(32);

test('parses a ready deployment plan and drops any confirmation token', () => {
	const prepared = parsePreparedDeployment({
		status: 'ready', deploymentId: id, planDigest: 'b'.repeat(64), confirmationToken: 'c'.repeat(32),
		engine: 'terraform', engineVersion: '1.9.0', destroy: false,
		summary: { create: 2, update: 0, replace: 0, delete: 0 },
		resourceChanges: [{ address: 'azurerm_resource_group.rg', actionKind: 'create' }, { address: 'x', actionKind: 'bogus' }],
		cloudTargets: [{ provider: 'azure', targetName: 'Dev subscription', signedInAs: 'dev@example.com' }],
		diagnostics: [],
	});
	assert.ok(prepared);
	assert.equal(prepared.deploymentId, id);
	assert.equal(prepared.changes.length, 1);
	assert.ok(!JSON.stringify(prepared).includes('c'.repeat(32)));
	const textOut = formatPreparedDeployment(prepared, 'demo');
	assert.match(textOut, /azure: Dev subscription, signed in as dev@example.com/);
	assert.match(textOut, /2 to create/);
});

test('rejects a ready plan without a valid deployment id', () => {
	assert.equal(parsePreparedDeployment({ status: 'ready', deploymentId: '../x' }), undefined);
	assert.equal(parsePreparedDeployment({ status: 'weird' }), undefined);
	assert.equal(parsePreparedDeployment({ status: 'noChanges' })?.status, 'noChanges');
});

test('parses progress and words an interrupted outcome as unknown', () => {
	const progress = parseDeploymentProgress({
		deploymentId: id, state: 'interrupted', destroy: false, durationMs: 4200,
		resources: [{ address: 'azurerm_resource_group.rg', action: 'create', status: 'complete' }, { address: 'y', action: 'create', status: 'nope' }],
		outputs: [{ name: 'ip', sensitive: false }],
		diagnostics: [{ severity: 'error', summary: 'timed out' }],
	});
	assert.ok(progress);
	assert.equal(progress.resources.length, 1);
	const textOut = formatDeploymentResult(progress);
	assert.match(textOut, /outcome is unknown/);
	assert.match(textOut, /Outputs \(values stay in local state\): ip/);
	assert.equal(parseDeploymentProgress({ deploymentId: id, state: 'done' }), undefined);
});

test('keeps live resource times and normalised events, drops malformed ones', () => {
	const progress = parseDeploymentProgress({
		deploymentId: id, state: 'running', destroy: false, durationMs: 9000,
		resources: [{ address: 'azurerm_subnet.app', action: 'create', status: 'complete', startedAt: '2026-12-13T10:49:02.000000Z', finishedAt: 'yesterday', elapsedSeconds: 135 }],
		events: [
			{ seq: 1, kind: 'resource', status: 'running', engineAt: '2026-12-13T10:49:02.000000Z', address: 'azurerm_subnet.app', action: 'create' },
			{ seq: 2, kind: 'mystery' },
			{ seq: 3, kind: 'diagnostic', diagnostic: { severity: 'error', summary: 'Quota exceeded', address: 'azurerm_linux_web_app.api' } },
		],
		outputs: [], diagnostics: [], truncated: true,
	});
	const base: DeploymentView = { architectureId: 'arch', architectureName: 'demo', destroy: false, stage: 'applying', targets: [], changes: [], planDiagnostics: [], times: { planStarted: 1 } };
	const projected = viewForProgress(base, progress, 2).progress;
	assert.deepEqual(projected && { resources: projected.resources, events: projected.events, truncated: projected.truncated }, {
		resources: [{ address: 'azurerm_subnet.app', action: 'create', status: 'complete', startedAt: '2026-12-13T10:49:02.000000Z', elapsedSeconds: 135 }],
		events: [
			{ seq: 1, kind: 'running', at: '2026-12-13T10:49:02.000000Z', address: 'azurerm_subnet.app', action: 'create' },
			{ seq: 3, kind: 'diagnostic', severity: 'error', summary: 'Quota exceeded', address: 'azurerm_linux_web_app.api' },
		],
		truncated: true,
	});
});

test('deployment view moves through plan, apply and an unknown end without the signed-in name', () => {
	const base: DeploymentView = { architectureId: 'arch', architectureName: 'demo', destroy: false, stage: 'planning', targets: [], changes: [], planDiagnostics: [], times: { planStarted: 1 } };
	const prepared = parsePreparedDeployment({ status: 'ready', deploymentId: id, engine: 'openTofu', engineVersion: '1.10.5', summary: { create: 1 }, resourceChanges: [{ address: 'a.b', actionKind: 'create' }], cloudTargets: [{ provider: 'azure', targetName: 'Dev', signedInAs: 'dev@example.com' }], diagnostics: [] });
	assert.ok(prepared);
	const planned = viewForPlan(base, prepared, 2);
	assert.equal(planned.stage, 'awaitingApproval');
	assert.ok(!JSON.stringify(planned).includes('dev@example.com'));
	const running = viewForProgress({ ...planned, stage: 'applying', times: { ...planned.times, applyStarted: 3 } }, parseDeploymentProgress({ deploymentId: id, state: 'running', durationMs: 5, resources: [], outputs: [], diagnostics: [] }), 4);
	assert.deepEqual([running.stage, running.times.finished], ['applying', undefined]);
	const lost = viewForProgress(running, undefined, 9);
	assert.deepEqual([lost.stage, lost.times.finished], ['lost', 9]);
});

test('never labels an empty or unverified target list as local-only unless targetVerification.status is localOnly', () => {
	assert.equal(describeTargets([]), 'Unverified destination');
	assert.doesNotMatch(describeTargets([]), /local/i);
	const unresolved = parseTargetVerification({
		status: 'unresolved',
		destinations: [{ family: 'azure', providerType: 'azurerm', alias: 'west', linked: false, locations: ['westus2'], blockers: [{ code: 'missingLink', message: 'Not linked', sourceFile: 'providers.tf', sourceLine: 3 }] }],
		blockers: [{ code: 'missingLink', message: 'Not linked', sourceFile: 'providers.tf', sourceLine: 3 }],
	})!;
	assert.equal(unresolved.status, 'unresolved');
	assert.match(describeTargets([], unresolved), /^Unverified destination/);
	assert.doesNotMatch(describeTargets([], unresolved), /local/i);

	const localOnly = parseTargetVerification({
		status: 'localOnly',
		destinations: [{ family: 'local', providerType: 'random', locations: [], resourceCount: 1 }],
		blockers: [],
	})!;
	assert.equal(localOnly.status, 'localOnly');
	assert.equal(describeTargets([], localOnly), 'Local-only (no cloud providers)');
});

test('parses >8 targets without silent truncation, plus targetVerification and inputSummary', () => {
	const manyTargets = Array.from({ length: 12 }, (_, idx) => ({
		provider: 'azure', alias: `spoke${idx}`, targetName: `Sub ${idx}`, signedInAs: `op${idx}@contoso.com`, directoryOrRole: `tenant …${String(idx).padStart(4, '0')}`,
	}));
	const prepared = parsePreparedDeployment({
		status: 'ready', deploymentId: id, engine: 'openTofu', engineVersion: '1.10.5',
		summary: { create: 12, update: 0, replace: 0, delete: 0 },
		resourceChanges: [{ address: 'azurerm_resource_group.west', actionKind: 'create' }],
		cloudTargets: manyTargets,
		inputSummary: { environment: 'prod', selectedFile: 'west.tfvars', autoFiles: ['terraform.tfvars', 'shared.auto.tfvars'] },
		targetVerification: {
			status: 'verified',
			destinations: [
				{
					family: 'azure', providerType: 'azurerm', alias: 'west', classification: 'explicitAlias',
					targetName: 'West DR', signedInAs: 'op@contoso.com', directoryOrRole: 'tenant …5555',
					locations: ['westus2'], operations: { create: 2, update: 0, replace: 0, delete: 0, read: 1, noOp: 0 },
					sourceFile: 'providers.tf', sourceLine: 5,
				},
			],
			blockers: [],
		},
		diagnostics: [],
	})!;
	assert.equal(prepared.targets.length, 12, 'parseTargets does not truncate at 8');
	assert.equal(prepared.targetVerification?.status, 'verified');
	assert.equal(prepared.targetVerification?.destinations[0].operationCount, 3);
	assert.equal(prepared.inputSummary?.environment, 'prod');
	assert.equal(prepared.inputSummary?.selectedFile, 'west.tfvars');
	assert.deepEqual(prepared.inputSummary?.autoFiles, ['terraform.tfvars', 'shared.auto.tfvars']);
	const formatted = formatPreparedDeployment(prepared, 'hub');
	assert.match(formatted, /Workspace: prod/);
	assert.match(formatted, /selected: west\.tfvars/);
	assert.match(formatted, /auto-loaded: terraform\.tfvars, shared\.auto\.tfvars/);
	assert.match(formatted, /azure \(west\): West DR · tenant …5555, signed in as op@contoso\.com \[westus2\]/);

	const view = viewForPlan(
		{ architectureId: 'arch', architectureName: 'hub', destroy: false, stage: 'planning', targets: [], changes: [], planDiagnostics: [], times: { planStarted: 1 } },
		prepared,
		2,
	);
	assert.ok(!JSON.stringify(view).includes('op@contoso.com'), 'signedInAs stripped from view targetVerification');
});

test('parses studioInput inventory with azurerm.west alias-only satisfaction and competing override conflicts', () => {
	const aliasOnly = parseStudioInputInventory({
		environment: 'default',
		reviewRevision: 'a'.repeat(64),
		files: [{ file: 'terraform.tfvars', autoLoaded: true, selected: false, names: ['location'] }],
		stored: [],
		projectBindings: [],
		review: {
			missing: [],
			conflicts: [],
			conflictDetails: [],
			rows: [
				{ name: 'west_subscription_id', sources: ['Linked cloud account (azure.west)'], winningSource: 'Linked cloud account (azure.west)' },
				{ name: 'location', sources: ['Declaration default', 'terraform.tfvars'], winningSource: 'terraform.tfvars' },
			],
		},
		targetSummary: {
			status: 'verified',
			destinations: [
				{ family: 'azure', providerType: 'azurerm', alias: 'west', classification: 'explicitAlias', linked: true, binding: { label: 'West DR', subscriptionId: '…eeee', tenantId: '…5555' }, locations: ['westus2'], resourceCount: 1, sourceFile: 'providers.tf', sourceLine: 1 },
			],
			blockers: [],
		},
	})!;
	assert.equal(aliasOnly.targetSummary?.status, 'verified');
	assert.equal(aliasOnly.targetSummary?.destinations.length, 1);
	assert.equal(aliasOnly.targetSummary?.destinations[0].alias, 'west');
	assert.equal(aliasOnly.targetSummary?.destinations[0].directoryOrRole, 'tenant …5555');
	assert.equal(aliasOnly.review.rows[0].winningSource, 'Linked cloud account (azure.west)');

	const competing = parseStudioInputInventory({
		environment: 'default',
		reviewRevision: 'b'.repeat(64),
		files: [{ file: 'west.tfvars', autoLoaded: false, selected: true, names: ['west_subscription_id'] }],
		stored: [],
		projectBindings: [],
		review: {
			missing: [],
			conflicts: ['west_subscription_id: Linked cloud account (azure.west) conflicts with west.tfvars'],
			conflictDetails: [{ name: 'west_subscription_id', sources: ['Linked cloud account (azure.west)', 'west.tfvars'], code: 'identityInputConflict' }],
			rows: [{ name: 'west_subscription_id', sources: ['Linked cloud account (azure.west)', 'west.tfvars'] }],
		},
		targetSummary: {
			status: 'unresolved',
			destinations: [
				{ family: 'azure', providerType: 'azurerm', alias: 'west', linked: true, locations: ['westus2'], blockers: [{ code: 'identityInputConflict', message: 'Managed identity input `west_subscription_id` is assigned by both Linked cloud account (azure.west) and west.tfvars.', sourceFile: 'west.tfvars', provider: 'azure', alias: 'west' }] },
			],
			blockers: [{ code: 'identityInputConflict', message: 'Managed identity input `west_subscription_id` is assigned by both Linked cloud account (azure.west) and west.tfvars.', sourceFile: 'west.tfvars', provider: 'azure', alias: 'west' }],
		},
	})!;
	assert.equal(competing.targetSummary?.status, 'unresolved');
	assert.equal(competing.review.conflictDetails.length, 1);
	assert.deepEqual(competing.review.conflictDetails[0].sources, ['Linked cloud account (azure.west)', 'west.tfvars']);
});

test('parses stateSummary strictly, detects blocked states, and attaches stateSummary to inventory, plan, and view', () => {
	assert.equal(parseStateSummary(null), undefined);
	assert.equal(parseStateSummary({ ownershipStatus: 'bogus', stateLabel: 'x', workspace: 'default', stateRevision: 'absent', blockers: [] }), undefined);
	assert.equal(parseStateSummary({ ownershipStatus: 'new', workspace: 'default', stateRevision: 'absent', blockers: [] }), undefined);

	const owned = parseStateSummary({
		stateLabel: 'local · workspace prod · terraform.tfstate · #1234abcd',
		workspace: 'prod',
		ownershipStatus: 'owned',
		stateRevision: 'd'.repeat(64),
		blockers: [],
	});
	assert.ok(owned);
	assert.equal(isStateSummaryBlocked(owned), false);

	const fresh = parseStateSummary({
		stateLabel: 'local · workspace default · terraform.tfstate · #99887766',
		workspace: 'default',
		ownershipStatus: 'new',
		stateRevision: 'absent',
		blockers: [],
	});
	assert.ok(fresh);
	assert.equal(isStateSummaryBlocked(fresh), false);

	for (const status of ['unattributed', 'conflict', 'reconciliationRequired', 'blocked'] as const) {
		const blocked = parseStateSummary({
			stateLabel: status === 'blocked' ? 'unavailable' : 'local · workspace default · terraform.tfstate · #11223344',
			workspace: status === 'blocked' ? 'unresolved' : 'default',
			ownershipStatus: status,
			stateRevision: status === 'blocked' ? 'unavailable' : 'e'.repeat(64),
			blockers: [{ code: 'stateCheck', message: `Blocked (${status})` }],
		});
		assert.ok(blocked);
		assert.equal(isStateSummaryBlocked(blocked), true, `ownershipStatus=${status} must be blocked`);
	}

	const ownedWithBlocker = parseStateSummary({
		stateLabel: 'local · workspace prod · terraform.tfstate · #1234abcd',
		workspace: 'prod',
		ownershipStatus: 'owned',
		stateRevision: 'd'.repeat(64),
		blockers: [{ code: 'lockContention', message: 'State is locked.' }],
	});
	assert.equal(isStateSummaryBlocked(ownedWithBlocker), true, 'any blocker blocks even when ownershipStatus is owned');

	const inventory = parseStudioInputInventory({
		environment: 'default',
		reviewRevision: 'a'.repeat(64),
		files: [],
		stored: [],
		projectBindings: [],
		review: { missing: [], conflicts: [], conflictDetails: [], rows: [] },
		stateSummary: owned,
	})!;
	assert.deepEqual(inventory.stateSummary, owned);

	const prepared = parsePreparedDeployment({
		status: 'ready',
		deploymentId: id,
		engine: 'openTofu',
		engineVersion: '1.13.9',
		summary: { create: 1, update: 0, replace: 0, delete: 0 },
		resourceChanges: [{ address: 'azurerm_resource_group.rg', actionKind: 'create' }],
		cloudTargets: [{ provider: 'azure', targetName: 'Prod' }],
		inputSummary: { environment: 'default', selectedFile: 'prod.tfvars', autoFiles: [] },
		stateSummary: owned,
		diagnostics: [],
	})!;
	assert.deepEqual(prepared.stateSummary, owned);
	const formatted = formatPreparedDeployment(prepared, 'hub');
	assert.match(formatted, /Workspace: prod/);
	assert.match(formatted, /State: local · workspace prod · terraform\.tfstate · #1234abcd \(reuses existing state\)/);

	const view = viewForPlan(
		{ architectureId: 'arch', architectureName: 'hub', destroy: false, stage: 'planning', targets: [], changes: [], planDiagnostics: [], times: { planStarted: 1 } },
		prepared,
		2,
	);
	assert.deepEqual(view.stateSummary, owned);
});
