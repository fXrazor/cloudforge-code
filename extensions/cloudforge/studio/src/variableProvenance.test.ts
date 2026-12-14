/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import type { Architecture } from './model.ts';
import type { FileOutput } from './outputs.ts';
import type { FileVariable, FileVariableSource } from './resourceValues.ts';
import { initialLiveProjectionState, type LiveProjectionState } from './liveProjectionState.ts';
import type { HostEnginePlanReport } from './webviewBridge.ts';
import {
	buildOutputsProvenance,
	buildVariableProvenance,
	runtimeVariablePrecedence,
} from './variableProvenance.ts';

const REV_DISK = '1111111111111111111111111111111111111111111111111111111111111111';
const REV_OLD = '2222222222222222222222222222222222222222222222222222222222222222';

function makeArchitecture(): Architecture {
	return {
		name: 'Platform',
		resources: [],
		connections: [],
		items: [],
		variables: [
			{
				id: 'file-variable:region',
				name: 'region',
				type: 'string',
				description: 'Azure region',
				sensitive: false,
				defaultValue: 'uksouth',
			},
			{
				id: 'file-variable:db_password',
				name: 'db_password',
				type: 'string',
				description: 'Admin password',
				sensitive: true,
				defaultValue: 'never-leak-secret-123',
			},
			{
				id: 'studio-only',
				name: 'draft_tag',
				type: 'string',
				description: 'Draft only',
				sensitive: false,
				value: 'dev',
			},
		],
		outputs: [
			{
				id: 'output.vnet_id',
				name: 'vnet_id',
				value: 'azurerm_virtual_network.hub.id',
				description: 'Hub VNet ID',
				file: 'outputs.tf',
			},
			{
				id: 'output.admin_secret',
				name: 'admin_secret',
				value: '"super-secret-output-literal"',
				sensitive: true,
				file: 'outputs.tf',
			},
		],
	};
}

test('T20: keeps Terraform and OpenTofu variable precedence tables distinct and refuses to guess unknown runtime', () => {
	const tf = runtimeVariablePrecedence('terraform');
	const tofu = runtimeVariablePrecedence('opentofu');
	const unknown = runtimeVariablePrecedence(undefined);

	assert.equal(tf.runtime, 'terraform');
	assert.match(tf.tiers[0], /HCP Terraform|CLI/i);
	assert.equal(tofu.runtime, 'opentofu');
	assert.ok(!tofu.tiers[0].includes('HCP Terraform'));
	assert.match(tofu.runtimeNote, /override|OpenTofu/i);
	assert.equal(unknown.runtime, 'unknown');
	assert.match(unknown.runtimeNote, /unknown|not established/i);
});

test('T20: classifies source-declared, studio-draft, sensitive/ephemeral redaction, observed .tfvars, and unknown effective values', () => {
	const fileVariables: FileVariable[] = [
		{
			name: 'region',
			file: 'variables.tf',
			type: 'string',
			sensitive: false,
			nullable: false,
			default: { kind: 'literal', value: 'uksouth' },
		},
		{
			name: 'db_password',
			file: 'variables.tf',
			type: 'string',
			sensitive: true,
			ephemeral: true,
			default: { kind: 'redacted' },
		},
	];
	const variableFiles: FileVariableSource[] = [
		{ file: '10-prod.auto.tfvars', kind: 'auto-tfvars', autoLoaded: true, redacted: true },
		{ file: 'terraform.tfvars', kind: 'terraform-tfvars', autoLoaded: true, redacted: true },
	];
	const liveProjection: LiveProjectionState = {
		status: 'live',
		diskSourceRevision: REV_DISK,
		generation: 2,
		dirtyFiles: ['override.tfvars'],
		invalidFiles: [],
		omittedFiles: [],
		diagnostics: [],
		incomplete: false,
	};

	const summary = buildVariableProvenance({
		architecture: makeArchitecture(),
		fileVariables,
		variableFiles,
		diskSourceRevision: REV_DISK,
		liveProjection,
		engine: 'opentofu',
	});

	assert.equal(summary.precedence.runtime, 'opentofu');
	assert.equal(summary.observedVariableFiles.length, 2);
	assert.deepEqual(summary.unsavedVariableFileCandidates, ['override.tfvars']);
	assert.match(summary.sensitiveBoundaryNote, /state|plan/i);

	const region = summary.entries.find(e => e.name === 'region')!;
	assert.equal(region.origin, 'source-declared');
	assert.equal(region.file, 'variables.tf');
	assert.equal(region.nullable, false);
	assert.equal(region.defaultStatus, 'defaulted');
	assert.equal(region.effectiveStatus, 'unknown');

	const password = summary.entries.find(e => e.name === 'db_password')!;
	assert.equal(password.sensitive, true);
	assert.equal(password.ephemeral, true);
	assert.equal(password.defaultStatus, 'redacted-default');
	assert.equal(password.effectiveStatus, 'unknown');

	const draft = summary.entries.find(e => e.name === 'draft_tag')!;
	assert.equal(draft.origin, 'studio-draft-only');
	assert.equal(draft.effectiveStatus, 'unknown');

	// Never leak secret defaults into provenance output
	assert.ok(!JSON.stringify(summary).includes('never-leak-secret-123'));
});

test('T21: separates declared HCL outputs, sanitized plan output changes, and unavailable runtime state with secret redaction', () => {
	const fileOutputs: FileOutput[] = [
		{ name: 'vnet_id', file: 'outputs.tf', value: 'azurerm_virtual_network.hub.id', description: 'Hub VNet ID', sensitive: false },
		{ name: 'admin_secret', file: 'outputs.tf', sensitive: true },
	];
	const plan: HostEnginePlanReport = {
		sourceRevision: REV_OLD,
		engine: 'openTofu',
		engineVersion: '1.9.0',
		engineInferred: false,
		status: 'planned',
		errored: false,
		durationMs: 110,
		summary: { create: 1, update: 0, replace: 0, delete: 0, read: 0, noOp: 0, total: 1 },
		resourceChanges: [],
		outputChanges: [
			{ name: 'vnet_id', actions: ['create'], sensitive: false },
			{ name: 'admin_secret', actions: ['create'], sensitive: true },
		],
		diagnostics: [],
		truncated: false,
	};

	const summary = buildOutputsProvenance({
		architecture: makeArchitecture(),
		fileOutputs,
		diskSourceRevision: REV_DISK,
		liveProjection: initialLiveProjectionState(REV_DISK),
		enginePlanReport: plan,
	});

	// 1. Declared HCL outputs — metadata only, sensitive redacted
	assert.equal(summary.declared.length, 2);
	const vnet = summary.declared.find(o => o.name === 'vnet_id')!;
	assert.equal(vnet.origin, 'source-declared');
	assert.equal(vnet.file, 'outputs.tf');
	assert.equal(vnet.expression, 'azurerm_virtual_network.hub.id');
	assert.match(summary.declaredBoundaryNote, /not an evaluated runtime/i);

	const secretOut = summary.declared.find(o => o.name === 'admin_secret')!;
	assert.equal(secretOut.sensitive, true);
	assert.equal(secretOut.expression, '[Redacted sensitive expression]');
	assert.ok(!JSON.stringify(summary).includes('super-secret-output-literal'));

	// 2. Plan output changes — stale vs disk revision, non-applied boundary
	assert.ok(summary.planChanges);
	assert.equal(summary.planChanges.stale, true);
	assert.equal(summary.planChanges.items.length, 2);
	assert.match(summary.planChanges.boundaryNote, /not applied/i);
	assert.match(summary.planChanges.boundaryNote, /input completeness/i);

	// 3. Runtime / state outputs explicitly unavailable
	assert.equal(summary.runtimeState.status, 'unavailable');
	assert.match(summary.runtimeState.message, /unavailable|no apply/i);
});

test('SSH public keys validate their wire format and reject private or multiple keys', async () => {
	const { publicKeyFingerprint } = await import('./inputFiles.ts');
	const key = 'ssh-ed25519 ' + btoa('\0\0\0\x0bssh-ed25519\0\0\0 ' + 'a'.repeat(32));
	assert.match(await publicKeyFingerprint(key), /^ssh-ed25519 SHA256:/);
	for (const bad of [key + '\n' + key, '-----BEGIN PRIVATE KEY-----', 'ssh-ed25519 AAAA']) {
		await assert.rejects(publicKeyFingerprint(bad));
	}
});
