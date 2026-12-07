/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import type { GraphEdge, GraphNode, TechnicalGraphSnapshot } from './technicalGraph.ts';
import {
	classifyEdgeProvenance,
	nodeRelationshipEvidenceList,
	sanitizeEvidenceExpression,
	summarizeEdgeProvenance,
} from './graphProvenance.ts';

function makeNode(id: string, label: string): GraphNode {
	return {
		id,
		label,
		name: id,
		address: `azurerm_resource.${id}`,
		type: 'azurerm_resource',
		typeLabel: 'Resource',
		icon: 'azure/resource.svg',
		provider: 'azure',
		layer: 'compute',
		reviewStatus: 'documented',
		region: { value: 'uksouth', known: true },
		scopePath: [],
		isScope: false,
		costCategory: 'compute',
		blastRadiusCategory: 'application',
		ports: [],
		inDegree: 0,
		outDegree: 0,
		inCycle: false,
	};
}

function makeEdge(overrides: Partial<GraphEdge> = {}): GraphEdge {
	return {
		id: 'edge-1',
		source: 'vnet',
		target: 'app',
		category: 'attachment',
		ordering: true,
		confidence: 'configured',
		membership: false,
		targetPort: 'subnet_id',
		evidence: [{
			origin: 'binding',
			field: 'subnet_id',
			expression: 'azurerm_subnet.app.id',
			meaning: 'Attaches app to subnet',
		}],
		...overrides,
	};
}

function makeSnapshot(nodes: GraphNode[], edges: GraphEdge[]): TechnicalGraphSnapshot {
	return {
		revision: 'rev-local',
		nodes,
		edges,
		inputs: [],
		hubSpokes: [],
		cycles: [],
		patterns: [],
		coverage: { documented: nodes.length, unreviewed: 0, unknownRegion: 0 },
		boundaries: {
			providers: ['azure'],
			mixedProviders: false,
			knownRegions: ['uksouth'],
			multiRegion: false,
			unknownRegionCount: 0,
			moduleCallIds: [],
			hasModules: false,
			kubernetesManifestNodeIds: [],
			kubernetesAdapterStatus: 'none',
		},
	};
}

test('classifies model-authored, source-backed, mixed, and unclassified edges accurately', () => {
	const modelEdge = makeEdge({
		confidence: 'configured',
		evidence: [{ origin: 'inherited', field: 'resource_group_name', meaning: 'Inherited from parent resource group' }],
	});
	assert.deepEqual(classifyEdgeProvenance(modelEdge), {
		provenanceClass: 'model-authored',
		provenanceLabel: 'Configured in Studio draft',
	});

	const sourceEdge = makeEdge({
		confidence: 'source-graph',
		category: 'reference',
		evidence: [{ origin: 'service', field: 'key_vault_id', expression: 'azurerm_key_vault.main.id', meaning: 'References Key Vault', sourceKey: 'main.tf:14' }],
	});
	assert.deepEqual(classifyEdgeProvenance(sourceEdge), {
		provenanceClass: 'source-backed',
		provenanceLabel: 'Source-backed Terraform',
	});

	const mixedEdge = makeEdge({
		confidence: 'configured',
		category: 'attachment',
		evidence: [
			{ origin: 'binding', field: 'subnet_id', expression: 'azurerm_subnet.app.id', meaning: 'Configured binding' },
			{ origin: 'service', field: 'subnet_id', expression: 'azurerm_subnet.app.id', meaning: 'Parsed from main.tf' },
		],
	});
	assert.deepEqual(classifyEdgeProvenance(mixedEdge), {
		provenanceClass: 'mixed',
		provenanceLabel: 'Studio + source',
	});

	const unclassifiedEdge = makeEdge({
		confidence: 'unclassified',
		category: 'unclassified',
		evidence: [{ origin: 'service', field: 'custom_ref', meaning: 'Unclassified Terraform reference' }],
	});
	assert.deepEqual(classifyEdgeProvenance(unclassifiedEdge), {
		provenanceClass: 'unclassified',
		provenanceLabel: 'Unclassified source link',
	});

	// Never upgrades an unclassified category edge to source-backed even if confidence says source-graph
	const unclassifiedCategoryEdge = makeEdge({
		confidence: 'source-graph',
		category: 'unclassified',
		evidence: [{ origin: 'service', field: 'opaque_attr', meaning: 'Unclassified link' }],
	});
	assert.equal(classifyEdgeProvenance(unclassifiedCategoryEdge).provenanceClass, 'unclassified');
});

test('qualifies current, draft-modified, and preview freshness with short sourceRevision', () => {
	const sourceEdge = makeEdge({
		confidence: 'source-graph',
		category: 'reference',
		evidence: [{ origin: 'service', field: 'storage_account_id', expression: 'azurerm_storage_account.logs.id', meaning: 'Sends logs to storage' }],
	});

	const current = summarizeEdgeProvenance(sourceEdge, {
		sourceRevision: 'a1b2c3d4e5f67890',
		draftModified: false,
	});
	assert.equal(current.freshness, 'current');
	assert.equal(current.sourceRevisionShort, 'a1b2c3d4');
	assert.match(current.freshnessNote, /rev a1b2c3d4/);

	const modified = summarizeEdgeProvenance(sourceEdge, {
		sourceRevision: 'a1b2c3d4e5f67890',
		draftModified: true,
	});
	assert.equal(modified.freshness, 'draft-modified');
	assert.equal(modified.sourceRevisionShort, 'a1b2c3d4');
	assert.match(modified.freshnessNote, /last saved revision/i);

	const preview = summarizeEdgeProvenance(sourceEdge);
	assert.equal(preview.freshness, 'preview');
	assert.equal(preview.sourceRevisionShort, undefined);
	assert.match(preview.freshnessNote, /preview/i);

	const provisional = summarizeEdgeProvenance(sourceEdge, {
		sourceRevision: 'a1b2c3d4e5f67890',
		ephemeralSnapshotKey: 'deadbeef99887766',
		liveBufferState: 'live',
	});
	assert.equal(provisional.freshness, 'provisional-buffer');
	assert.match(provisional.freshnessNote, /snapshot deadbeef over rev a1b2c3d4/);
	assert.match(provisional.freshnessNote, /not saved to disk/i);

	const staleBuffer = summarizeEdgeProvenance(sourceEdge, {
		sourceRevision: 'a1b2c3d4e5f67890',
		liveBufferState: 'invalid-stale',
	});
	assert.equal(staleBuffer.freshness, 'stale-buffer');
	assert.match(staleBuffer.freshnessNote, /last valid projection/i);
});

test('redacts expressions on sensitive field names while preserving safe references', () => {
	assert.deepEqual(
		sanitizeEvidenceExpression('admin_password', 'azurerm_key_vault_secret.db_pass.value'),
		{ text: '[Redacted sensitive expression]', redacted: true },
	);
	assert.deepEqual(
		sanitizeEvidenceExpression('auth.client_secret', 'var.sp_secret'),
		{ text: '[Redacted sensitive expression]', redacted: true },
	);
	assert.deepEqual(
		sanitizeEvidenceExpression('primary_connection_string', 'azurerm_servicebus_namespace.bus.default_primary_connection_string'),
		{ text: '[Redacted sensitive expression]', redacted: true },
	);
	assert.deepEqual(
		sanitizeEvidenceExpression('sas_token', 'data.azurerm_storage_account_sas.token.sas'),
		{ text: '[Redacted sensitive expression]', redacted: true },
	);

	assert.deepEqual(
		sanitizeEvidenceExpression('subnet_id', 'azurerm_subnet.app.id'),
		{ text: 'azurerm_subnet.app.id', redacted: false },
	);
	assert.deepEqual(
		sanitizeEvidenceExpression('resource_group_name', undefined),
		{ text: undefined, redacted: false },
	);

	const edgeWithSecret = makeEdge({
		evidence: [{
			origin: 'service',
			field: 'administrator_login_password',
			expression: 'random_password.sql.result',
			meaning: 'References generated password',
		}],
	});
	const summary = summarizeEdgeProvenance(edgeWithSecret, { sourceRevision: 'deadbeef1234' });
	assert.equal(summary.evidence[0].expression, '[Redacted sensitive expression]');
	assert.equal(summary.evidence[0].redacted, true);
});

test('distinguishes explicit depends_on ordering from value references with narrow boundary copy', () => {
	const dependsOnEdge = makeEdge({
		category: 'execution',
		evidence: [{
			origin: 'service',
			field: 'depends_on',
			expression: '[azurerm_role_assignment.acr_pull]',
			meaning: 'Explicit Terraform depends_on ordering',
		}],
	});
	const depSummary = summarizeEdgeProvenance(dependsOnEdge, { sourceRevision: '1234567890' });
	assert.equal(depSummary.hasExplicitDependsOn, true);
	assert.equal(depSummary.evidence[0].explicitDependsOn, true);
	assert.match(depSummary.boundaryNote, /depends_on ordering/i);
	assert.match(depSummary.boundaryNote, /not.*network traffic/i);

	const valueRefEdge = makeEdge({
		category: 'attachment',
		evidence: [{
			origin: 'binding',
			field: 'subnet_id',
			expression: 'azurerm_subnet.app.id',
			meaning: 'Attaches to subnet',
		}],
	});
	const refSummary = summarizeEdgeProvenance(valueRefEdge, { sourceRevision: '1234567890' });
	assert.equal(refSummary.hasExplicitDependsOn, false);
	assert.doesNotMatch(refSummary.boundaryNote, /depends_on/i);
	assert.match(refSummary.boundaryNote, /configured dependency evidence only/i);
	assert.match(refSummary.boundaryNote, /not observed network traffic/i);
});

test('builds deterministic sorted node relationship evidence lists and respects includeMembership', () => {
	const snapshot = makeSnapshot(
		[
			makeNode('rg', 'Core RG'),
			makeNode('app', 'Web App'),
			makeNode('subnet', 'App Subnet'),
			makeNode('kv', 'Key Vault'),
			makeNode('monitor', 'App Insights'),
			makeNode('diag', 'Diagnostics'),
		],
		[
			makeEdge({
				id: 'e-rg',
				source: 'rg',
				target: 'app',
				category: 'ownership',
				membership: true,
				targetPort: 'resource_group_name',
				evidence: [{ origin: 'inherited', field: 'resource_group_name', meaning: 'In Core RG' }],
			}),
			makeEdge({
				id: 'e-sub',
				source: 'subnet',
				target: 'app',
				category: 'attachment',
				membership: false,
				targetPort: 'subnet_id',
				evidence: [{ origin: 'binding', field: 'subnet_id', expression: 'azurerm_subnet.app.id', meaning: 'Subnet attachment' }],
			}),
			makeEdge({
				id: 'e-kv',
				source: 'kv',
				target: 'app',
				category: 'reference',
				confidence: 'source-graph',
				membership: false,
				targetPort: 'client_secret',
				evidence: [{ origin: 'service', field: 'client_secret', expression: 'azurerm_key_vault_secret.app.value', meaning: 'Secret reference' }],
			}),
			makeEdge({
				id: 'e-diag',
				source: 'app',
				target: 'diag',
				category: 'observability',
				confidence: 'source-graph',
				membership: false,
				targetPort: 'target_resource_id',
				evidence: [{ origin: 'service', field: 'target_resource_id', meaning: 'Diagnostic target' }],
			}),
			makeEdge({
				id: 'e-mon',
				source: 'app',
				target: 'monitor',
				category: 'observability',
				confidence: 'configured',
				membership: false,
				targetPort: 'app_id',
				evidence: [{ origin: 'binding', field: 'app_id', meaning: 'Monitors app' }],
			}),
		],
	);

	const withoutMembership = nodeRelationshipEvidenceList(snapshot, 'app');
	assert.equal(withoutMembership.total, 4);
	assert.deepEqual(withoutMembership.uses.map(item => [item.peerLabel, item.primaryField, item.provenanceClass, item.redacted]), [
		['App Subnet', 'subnet_id', 'model-authored', false],
		['Key Vault', 'client_secret', 'source-backed', true],
	]);
	assert.deepEqual(withoutMembership.usedBy.map(item => [item.peerLabel, item.primaryField, item.provenanceClass]), [
		['App Insights', 'app_id', 'model-authored'],
		['Diagnostics', 'target_resource_id', 'source-backed'],
	]);

	const withMembership = nodeRelationshipEvidenceList(snapshot, 'app', { includeMembership: true });
	assert.equal(withMembership.total, 5);
	assert.deepEqual(withMembership.uses.map(item => item.peerLabel), [
		'App Subnet',
		'Core RG',
		'Key Vault',
	]);
});
