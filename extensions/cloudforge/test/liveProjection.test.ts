/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CoherentBufferSnapshot } from '../src/canvas/bufferSnapshot.ts';
import {
	MAX_EPHEMERAL_REQUEST_BYTES,
	buildEphemeralSnapshotRequest,
	parseEphemeralSnapshotResponse,
} from '../src/canvas/liveProjection.ts';

const WORKSPACE_ID = 'workspace-0123456789abcdef0123456789abcdef';
const ARCH_ID = `${WORKSPACE_ID}-architecture-1`;
const DISK_REV = 'a'.repeat(64);
const SNAP_KEY = 'b'.repeat(64);
const CLIENT_KEY = 'c'.repeat(64);

function makeSnapshot(entries: CoherentBufferSnapshot['entries'], omittedFiles: CoherentBufferSnapshot['omittedFiles'] = []): CoherentBufferSnapshot {
	return {
		workspaceId: WORKSPACE_ID,
		architectureId: ARCH_ID,
		diskSourceRevision: DISK_REV,
		generation: 5,
		snapshotKey: CLIENT_KEY,
		entries,
		omittedFiles,
		dirtyCount: entries.filter(entry => entry.dirty).length,
		totalBytes: entries.reduce((sum, entry) => sum + entry.byteLength, 0),
		incomplete: omittedFiles.length > 0,
	};
}

test('buildEphemeralSnapshotRequest sends dirty buffers plus redacted tfvars and lockfiles, omitting clean tf files', () => {
	const snapshot = makeSnapshot([
		{
			relativePath: 'clean.tf',
			kind: 'hcl',
			documentVersion: 1,
			dirty: false,
			byteLength: 20,
			text: 'resource "null_resource" "clean" {}',
			redacted: false,
		},
		{
			relativePath: 'main.tf',
			kind: 'hcl',
			documentVersion: 4,
			dirty: true,
			byteLength: 42,
			text: 'resource "azurerm_resource_group" "rg" {}',
			redacted: false,
		},
		{
			relativePath: 'prod.tfvars',
			kind: 'tfvars',
			documentVersion: 2,
			dirty: false,
			byteLength: 18,
			redacted: true,
		},
		{
			relativePath: '.terraform.lock.hcl',
			kind: 'lockfile',
			documentVersion: 1,
			dirty: false,
			byteLength: 120,
			text: '# lockfile',
			redacted: false,
		},
	]);

	const req = buildEphemeralSnapshotRequest(snapshot);
	assert.equal(req.workspaceId, WORKSPACE_ID);
	assert.equal(req.architectureId, ARCH_ID);
	assert.equal(req.expectedDiskSourceRevision, DISK_REV);
	assert.equal(req.generation, 5);
	assert.equal(req.clientSnapshotKey, CLIENT_KEY);
	assert.equal(req.incomplete, false);
	assert.deepEqual(req.omittedFiles, []);
	assert.equal(req.buffers.length, 3);
	assert.deepEqual(req.buffers.map(b => b.relativePath), ['main.tf', 'prod.tfvars', '.terraform.lock.hcl']);
	assert.equal(req.buffers[1].redacted, true);
	assert.equal('text' in req.buffers[1] && req.buffers[1].text !== undefined, false);
});

test('buildEphemeralSnapshotRequest caps payload at MAX_EPHEMERAL_REQUEST_BYTES and records overflow omissions', () => {
	const halfBudgetPlus = Math.floor(MAX_EPHEMERAL_REQUEST_BYTES / 2) + 10_000;
	const snapshot = makeSnapshot([
		{
			relativePath: 'a.tf',
			kind: 'hcl',
			documentVersion: 2,
			dirty: true,
			byteLength: halfBudgetPlus,
			text: 'x'.repeat(halfBudgetPlus),
			redacted: false,
		},
		{
			relativePath: 'b.tf',
			kind: 'hcl',
			documentVersion: 3,
			dirty: true,
			byteLength: halfBudgetPlus,
			text: 'y'.repeat(halfBudgetPlus),
			redacted: false,
		},
		{
			relativePath: 'prod.tfvars',
			kind: 'tfvars',
			documentVersion: 1,
			dirty: true,
			byteLength: 100,
			redacted: true,
		},
	]);

	const req = buildEphemeralSnapshotRequest(snapshot);
	assert.equal(req.incomplete, true);
	assert.deepEqual(req.buffers.map(b => b.relativePath), ['a.tf', 'prod.tfvars']);
	assert.deepEqual(req.omittedFiles, [{ relativePath: 'b.tf', reason: 'totalByteLimit' }]);
});

test('parseEphemeralSnapshotResponse orients edges and stamps diskSourceRevision on graph and resourceValues', () => {
	const parsed = parseEphemeralSnapshotResponse({
		workspaceId: WORKSPACE_ID,
		architectureId: ARCH_ID,
		diskSourceRevision: DISK_REV,
		ephemeralSnapshotKey: SNAP_KEY,
		clientSnapshotKey: CLIENT_KEY,
		generation: 7,
		status: 'complete',
		incomplete: false,
		hasDirtyBuffers: true,
		omittedFiles: [],
		fileStates: [
			{
				relativePath: 'main.tofu',
				kind: 'hcl',
				origin: 'ephemeralBuffer',
				documentVersion: 4,
				dirty: true,
				parseStatus: 'valid',
				projectedInRootGraph: true,
				redacted: false,
			},
			{
				relativePath: 'prod.tfvars',
				kind: 'tfvars',
				origin: 'ephemeralBuffer',
				documentVersion: 2,
				dirty: false,
				parseStatus: 'metadataOnly',
				projectedInRootGraph: false,
				redacted: true,
			},
		],
		diagnostics: [],
		graph: {
			sourceRoot: [],
			status: 'complete',
			nodes: [
				{
					id: 'node-1',
					kind: 'resource',
					resourceType: 'azurerm_resource_group',
					name: 'core',
					label: 'azurerm_resource_group.core',
					source: { file: 'main.tofu', line: 1, column: 1, endLine: 4, endColumn: 2 },
				},
				{
					id: 'node-2',
					kind: 'resource',
					resourceType: 'azurerm_storage_account',
					name: 'logs',
					label: 'azurerm_storage_account.logs',
					source: { file: 'main.tofu', line: 6, column: 1, endLine: 9, endColumn: 2 },
				},
			],
			edges: [
				{ from: 'node-2', to: 'node-1', kind: 'reference' },
			],
			diagnostics: [],
		},
		resourceValues: {
			resources: [
				{
					address: 'azurerm_resource_group.core',
					file: 'main.tofu',
					attributes: { name: { kind: 'literal', value: 'rg-live' } },
					blocks: [],
				},
			],
			variables: [],
			outputs: [],
			truncated: false,
		},
	}, 'Production');

	assert.ok(parsed);
	assert.equal(parsed.status, 'live');
	assert.equal(parsed.generation, 7);
	assert.equal(parsed.ephemeralSnapshotKey, SNAP_KEY);
	assert.deepEqual(parsed.dirtyFiles, ['main.tofu']);
	assert.ok(parsed.graph);
	assert.equal(parsed.graph.architectureName, 'Production');
	assert.equal(parsed.graph.sourceRevision, DISK_REV);
	assert.equal(parsed.graph.nodes[0].sourceFile, 'main.tofu');
	// Edge from node-2 -> node-1 ('reference') is oriented to prerequisite node-1 -> dependent node-2
	assert.deepEqual(parsed.graph.edges, [{ fromId: 'node-1', toId: 'node-2', kind: 'reference' }]);
	assert.equal((parsed.resourceValues as { sourceRevision?: string }).sourceRevision, DISK_REV);
});

test('parseEphemeralSnapshotResponse fails closed on invalid syntax even if payload carries graph or resourceValues', () => {
	const parsed = parseEphemeralSnapshotResponse({
		workspaceId: WORKSPACE_ID,
		architectureId: ARCH_ID,
		diskSourceRevision: DISK_REV,
		ephemeralSnapshotKey: SNAP_KEY,
		generation: 8,
		status: 'invalid',
		incomplete: false,
		hasDirtyBuffers: true,
		omittedFiles: [],
		fileStates: [
			{
				relativePath: 'main.tf',
				kind: 'hcl',
				origin: 'ephemeralBuffer',
				documentVersion: 11,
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
				documentVersion: 11,
				source: { file: 'main.tf', line: 3, column: 1, endLine: 3, endColumn: 1 },
			},
		],
		graph: { nodes: [], edges: [], diagnostics: [] },
		resourceValues: { resources: [] },
	}, 'Production');

	assert.ok(parsed);
	assert.equal(parsed.status, 'invalid');
	assert.equal(parsed.graph, undefined);
	assert.equal(parsed.resourceValues, undefined);
	assert.equal(parsed.diagnostics.length, 1);
	assert.equal(parsed.diagnostics[0].documentVersion, 11);
	assert.equal(parsed.diagnostics[0].file, 'main.tf');
	assert.equal(parsed.diagnostics[0].line, 3);
});
