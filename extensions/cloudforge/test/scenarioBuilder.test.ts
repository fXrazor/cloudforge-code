/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	buildScenarioCanvasLayout,
	buildScenarioFromQuestion,
	groundingQueryFor,
	type ScenarioPackage
} from '../src/learningWorkbench/scenarioBuilder.ts';
import { renderScenarioWalkthrough } from '../src/learningWorkbench/scenarioWalkthroughView.ts';
import type { StudyQuestion } from '../src/learning/study.ts';

const backupVaultQuestion: StudyQuestion = {
	id: 'q-td-vaults',
	kind: 'matching',
	scenario: 'You are managing an Azure subscription that contains the following vaults and datasources.',
	tables: [
		{
			header: ['Vaults', 'Name'],
			rows: [
				['Azure Backup vault', 'td-BackupVault'],
				['Recovery Services vault', 'td-RecoveryVault']
			]
		},
		{
			header: ['Datasources', 'Name'],
			rows: [
				['Azure Container Instance', 'td-CagayanContainer'],
				['Azure Blobs', 'td-BatangasBlob'],
				['Azure App Service', 'td-AyalaApp'],
				['SQL in Azure VM', 'td-SamarSQL']
			]
		}
	],
	prompt: 'Which datasource can back up each vault?',
	options: [
		{ id: 'A', text: 'td-CagayanContainer' },
		{ id: 'B', text: 'td-BatangasBlob' },
		{ id: 'C', text: 'td-AyalaApp' },
		{ id: 'D', text: 'td-SamarSQL' }
	],
	statements: [
		{ id: '1', text: 'td-BackupVault' },
		{ id: '2', text: 'td-RecoveryVault' }
	],
	figures: [],
	source: { document: 'tutorials-dojo-az104.pdf', page: 18, number: '14', importedAt: '2026-12-31T00:00:00Z' },
	confidence: 100,
	problems: []
};

test('groundingQueryFor includes table resources and exhibit facts', () => {
	const q = groundingQueryFor(backupVaultQuestion, [
		{ kind: 'vault', name: 'td-BackupVault', summary: 'Data Protection backup vault', properties: {} }
	]);
	assert.match(q, /td-BackupVault/);
	assert.match(q, /td-RecoveryVault/);
	assert.match(q, /td-BatangasBlob/);
	assert.match(q, /td-SamarSQL/);
});

test('buildScenarioFromQuestion retries invalid HCL and produces spoiler-free Clue Map + Solution Lab', async () => {
	let modelCalls = 0;
	let validateCalls = 0;
	const scenario = await buildScenarioFromQuestion('bank-az104', backupVaultQuestion, {
		groundTypes: async () => 'azurerm_data_protection_backup_vault, azurerm_recovery_services_vault, azurerm_storage_account',
		askModel: async prompt => {
			modelCalls++;
			if (modelCalls === 1) {
				// First attempt has broken HCL syntax to exercise auto-retry.
				return JSON.stringify({
					title: 'Azure Backup Vault vs Recovery Services Vault',
					provider: 'azurerm',
					beforeFiles: [{ fileName: 'main.tf', contents: 'resource "broken" {' }]
				});
			}
			assert.match(prompt, /PREVIOUS ATTEMPT FAILED VALIDATION/);
			return JSON.stringify({
				title: 'Azure Backup Vault vs Recovery Services Vault',
				provider: 'azurerm',
				beforeFiles: [{
					fileName: 'main.tf',
					contents: 'resource "azurerm_data_protection_backup_vault" "td_backup_vault" { name = "td-BackupVault" }'
				}],
				afterFiles: [{
					fileName: 'main.tf',
					contents: 'resource "azurerm_data_protection_backup_vault" "td_backup_vault" { name = "td-BackupVault" }\nresource "azurerm_storage_account" "td_batangas_blob" { name = "tdbatangasblob" }'
				}],
				annotations: [
					{
						id: 'clue-backup',
						targetAddress: 'azurerm_data_protection_backup_vault.td_backup_vault',
						tone: 'clue',
						title: 'How Backup Vault works',
						body: 'Data Protection vault used for newer PaaS and storage workloads.',
						visibleIn: 'before'
					},
					{
						id: 'sol-blob',
						targetAddress: 'azurerm_storage_account.td_batangas_blob',
						tone: 'fixed',
						title: 'Backed up by td-BackupVault',
						body: 'Azure Blobs register with Backup Vault, while SQL in Azure VM registers with Recovery Services Vault.',
						visibleIn: 'after'
					}
				],
				connections: [
					{ from: 'azurerm_data_protection_backup_vault.td_backup_vault', to: 'azurerm_storage_account.td_batangas_blob', label: '?', style: 'candidate', visibleIn: 'before' },
					{ from: 'azurerm_data_protection_backup_vault.td_backup_vault', to: 'azurerm_storage_account.td_batangas_blob', label: 'Supported', style: 'solution', visibleIn: 'after' }
				],
				walkthrough: {
					conceptTitle: 'Backup Vault vs Recovery Services Vault',
					clueSummary: 'Compare the two vaults on the left with the four candidate datasources on the right.',
					mechanismSteps: [
						{ title: 'Compare vault engines', detail: 'Data Protection Backup Vault handles Azure Blobs, Disks, and PostgreSQL.', highlightAddresses: ['azurerm_data_protection_backup_vault.td_backup_vault'] }
					],
					madeUpAssumptions: ['Region eastus and resource group rg-study were added because the question omitted them.'],
					options: [
						{ label: 'td-BatangasBlob', verdict: 'correct', highlightAddresses: ['azurerm_storage_account.td_batangas_blob'], underTheHood: 'Azure Blobs use Azure Backup vault.' },
						{ label: 'td-CagayanContainer', verdict: 'incorrect', highlightAddresses: [], underTheHood: 'Azure Container Instances are not backed up by either vault.' }
					],
					verifyCommands: ['az dataprotection backup-vault list -o table']
				}
			});
		},
		validateHcl: async files => {
			validateCalls++;
			if (files[0].contents.includes('"broken"')) {
				return { valid: false, syntaxErrors: [{ file: 'main.tf', message: 'unclosed block' }], reviewProblems: [] };
			}
			return { valid: true, syntaxErrors: [], reviewProblems: [] };
		}
	});

	assert.equal(modelCalls, 2);
	assert.ok(validateCalls >= 2);
	assert.equal(scenario.provider, 'azurerm');
	assert.equal(scenario.annotations.length, 2);

	// Spoiler safety on canvas layout: Before layout MUST omit After-only solution annotations!
	const beforeLayout = buildScenarioCanvasLayout(scenario.annotations, scenario.connections, 'before');
	const beforeItems = beforeLayout.items as { text: string }[];
	assert.equal(beforeItems.length, 1);
	assert.match(beforeItems[0].text, /How Backup Vault works/);
	assert.doesNotMatch(JSON.stringify(beforeLayout), /Backed up by td-BackupVault/);

	const afterLayout = buildScenarioCanvasLayout(scenario.annotations, scenario.connections, 'after');
	assert.match(JSON.stringify(afterLayout), /Backed up by td-BackupVault/);
});

test('renderScenarioWalkthrough enforces spoiler gating until revealed and escapes HTML', () => {
	const scenario: ScenarioPackage = {
		id: 'scen-1',
		bankId: 'bank-1',
		questionId: 'q-1',
		title: 'VNet Peering <script>alert(1)</script>',
		provider: 'azurerm',
		beforeFiles: [{ fileName: 'main.tf', contents: '# before' }],
		afterFiles: [{ fileName: 'main.tf', contents: '# after' }],
		annotations: [
			{ id: 'c1', targetAddress: 'azurerm_virtual_network.vnet1', tone: 'clue', title: 'VNet1 Clue', body: 'Check peering sync.', visibleIn: 'before' },
			{ id: 's1', targetAddress: 'azurerm_virtual_network.vnet1', tone: 'fixed', title: 'Secret Answer', body: 'Must sync peering.', visibleIn: 'after' }
		],
		connections: [],
		layout: {},
		walkthrough: {
			conceptTitle: 'VNet Peering & IP Space',
			clueSummary: 'Inspect VNet1 and VNet2.',
			mechanismSteps: [],
			madeUpAssumptions: ['Address space 10.0.0.0/16 assumed.'],
			options: [{ label: 'Option A', verdict: 'correct', highlightAddresses: ['azurerm_virtual_network.vnet1'], underTheHood: 'Sync updates remote peering.' }],
			verifyCommands: ['az network vnet peering sync']
		}
	};

	const hiddenHtml = renderScenarioWalkthrough({ scenario, activeState: 'after', revealed: false });
	assert.match(hiddenHtml, /Locked until revealed/);
	assert.match(hiddenHtml, /VNet1 Clue/);
	assert.doesNotMatch(hiddenHtml, /Secret Answer/);
	assert.doesNotMatch(hiddenHtml, /Sync updates remote peering/);
	assert.doesNotMatch(hiddenHtml, /<script>/);

	const revealedHtml = renderScenarioWalkthrough({ scenario, activeState: 'after', revealed: true });
	assert.match(revealedHtml, /Secret Answer/);
	assert.match(revealedHtml, /Sync updates remote peering/);
	assert.match(revealedHtml, /az network vnet peering sync/);
	assert.match(revealedHtml, /data-action="scenarioFocus"/);
});
