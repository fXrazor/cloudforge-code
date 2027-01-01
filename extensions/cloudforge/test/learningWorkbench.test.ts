/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { StudyFlow, type StudyHost } from '../src/aiStudio/studyFlow.ts';
import { renderStudy } from '../src/aiStudio/studyView.ts';
import type { Certification, StudyItem } from '../src/learning/study.ts';
import { buildLearningDashboardHtml } from '../src/learningWorkbench/learningDashboardHtml.ts';
import { renderLearningSidebarHtml } from '../src/learningWorkbench/learningSidebarView.ts';
import { buildTutorPrompt, renderTutorPane, tutorPromptChips } from '../src/learningWorkbench/learningTutor.ts';

const SAMPLE_CERTS: readonly Certification[] = [
	{
		id: 'az-104',
		provider: 'azure',
		code: 'AZ-104',
		name: 'Microsoft Azure Administrator',
		url: 'https://learn.microsoft.com/en-us/credentials/certifications/resources/study-guides/az-104',
		objectives: '2026-06',
		domains: [{ name: 'Implement and manage virtual networking', min: 15, max: 20, topics: ['VNet peering', 'NSG rules', 'Azure DNS'] }]
	},
	{
		id: 'aws-saa-c03',
		provider: 'aws',
		code: 'SAA-C03',
		name: 'AWS Certified Solutions Architect – Associate',
		url: 'https://aws.amazon.com/certification/certified-solutions-architect-associate/',
		objectives: '2026-01',
		domains: [{ name: 'Design Secure Architectures', min: 30, max: 30, topics: ['IAM roles', 'VPC security groups'] }]
	},
	{
		id: 'cka',
		provider: 'kubernetes',
		code: 'CKA',
		name: 'Certified Kubernetes Administrator',
		url: 'https://training.linuxfoundation.org/certification/certified-kubernetes-administrator-cka/',
		objectives: '2026-01',
		domains: [{ name: 'Troubleshooting', min: 30, max: 30, topics: ['Pod logs', 'CoreDNS'] }]
	}
];

function fakeHost(calls: [string, Record<string, unknown> | undefined][]): StudyHost {
	return {
		call: async <T>(op: string, params?: Record<string, unknown>): Promise<T> => {
			calls.push([op, params]);
			switch (op) {
				case 'banks': return {
					banks: [{
						id: 'legacy-az104', name: 'AZ-104: Azure Administrator', certification: 'az-104',
						documents: ['Written by CloudForge'], questions: 40, seen: 3, known: 0, due: 0,
						flagged: 0, bookmarked: 0, labs: 0, domains: {}, noKey: 0, verified: 0, disputed: 0
					}]
				} as T;
				case 'sessions': return {
					sessions: [{
						id: 'legacy-1', title: 'CloudForge questions: AZ-104: Azure Administrator',
						mode: 'practice', startedAt: '2026-12-23T00:00:00Z', finishedAt: '2026-12-23T00:10:00Z',
						questions: 3, answered: 3, result: { right: 2, marked: 3 }
					}]
				} as T;
				case 'progress': return { certifications: [] } as T;
				case 'certifications': return SAMPLE_CERTS as T;
				case 'listScenarios': return {
					scenarios: [{
						id: 'scen-1', bankId: 'bank-1', questionId: 'q-1',
						title: 'VNet Peering IP Update', provider: 'azurerm', updatedAt: '2026-12-31T00:00:00Z'
					}]
				} as T;
				case 'searchQuestions': return {
					results: [{
						id: 'q-peering', bankId: 'bank-1', bankName: 'AZ-104', kind: 'singleChoice',
						text: 'What happens if you update VNet1 IP address space?', scenario: 'VNet1 peered to VNet2',
						domain: 'Networking', score: 0.92, seen: 1, lastRight: false, flagged: false, bookmarked: true, hasScenario: true
					}],
					total: 1
				} as T;
				default: return {} as T;
			}
		},
		importFile: async () => undefined,
		pages: async () => [],
		confirm: async () => true,
		model: () => 'Claude Sonnet',
		ask: async () => '{}',
		labs: () => [],
		architecture: () => undefined,
		lab: async () => undefined,
		tutor: async () => undefined,
		build: async () => true,
		profile: () => undefined,
		saveProfile: () => undefined,
		open: () => undefined,
		keepOpen: () => undefined,
		changed: () => undefined
	};
}

test('Learning Dashboard home shows hybrid search, saved scenarios, and omits old built-in/filler quiz generators', async () => {
	const calls: [string, Record<string, unknown> | undefined][] = [];
	const flow = new StudyFlow(fakeHost(calls));
	await flow.open();
	await flow.action('learningSearch', undefined, { search: 'vnet perring' });

	assert.ok(calls.some(([op, p]) => op === 'searchQuestions' && p?.query === 'vnet perring'));
	const rendered = renderStudy(flow.state);
	const html = rendered.parts.map(p => p.html).join('\n');
	assert.match(html, /Learning Studio/);
	assert.match(html, /Search all imported questions/);
	assert.match(html, /What happens if you update VNet1 IP address space/);
	assert.match(html, /Saved interactive scenarios/);
	assert.match(html, /VNet Peering IP Update/);
	assert.match(html, /data-action="studySearchStart"/);
	assert.match(html, /data-action="scenarioDelete"/);
	assert.match(html, /Cloud certifications &amp; learning tracks/);
	assert.match(html, /AZ-104/);
	assert.match(html, /SAA-C03/);
	assert.match(html, /CKA/);
	assert.match(html, /data-action="studyRemoveOld"/);
	assert.doesNotMatch(html, /CloudForge questions: AZ-104/, 'orphaned legacy sample sessions are hidden when no banks exist');
	assert.doesNotMatch(html, /New questions, written by AI/);
	assert.doesNotMatch(html, /The questions CloudForge used to bring/);

	// Provider filter narrows visible certification tracks.
	await flow.action('learningProvider', 'aws');
	const awsHtml = renderStudy(flow.state).parts.map(p => p.html).join('\n');
	assert.match(awsHtml, /SAA-C03/);
	assert.doesNotMatch(awsHtml, /CKA/);

	// Opening a certification track shows official guide link and clickable Tutor topic chips.
	await flow.action('learningCert', 'az-104');
	const certHtml = renderStudy(flow.state).parts.map(p => p.html).join('\n');
	assert.match(certHtml, /Open Official Study Guide/);
	assert.match(certHtml, /data-action="learningOpenUrl"/);
	assert.match(certHtml, /data-action="tutorAskTopic"/);
	assert.match(certHtml, /VNet peering/);

	await flow.action('scenarioDelete', 'scen-1');
	assert.ok(calls.some(([op, p]) => op === 'deleteScenario' && p?.scenarioId === 'scen-1'));
});

test('Built-in Study Tutor enforces spoiler guard, builds context chips, and renders safely', () => {
	const hiddenItem: StudyItem = {
		bankId: 'bank-az104',
		question: {
			id: 'q1',
			kind: 'singleChoice',
			prompt: 'Which vault backs up Azure Blobs?',
			scenario: 'You manage td-BackupVault and td-RecoveryVault.',
			options: [{ id: 'A', text: 'td-BackupVault' }, { id: 'B', text: 'td-RecoveryVault' }],
			statements: [],
			tables: [],
			figures: [],
			source: { document: 'az104.pdf', page: 1, number: '1' },
			confidence: 100,
			problems: []
		},
		answer: null,
		sure: null,
		flagged: false,
		hints: 0,
		ruledOut: [],
		shown: false,
		mark: null,
		key: null,
		hasKey: true,
		mine: { note: '', bookmarked: false, lab: null, seen: 0, right: 0 }
	};

	const hiddenPrompt = buildTutorPrompt('Give me a hint', { profile: {}, certification: SAMPLE_CERTS[0], item: hiddenItem, history: [] });
	assert.match(hiddenPrompt, /STRICT SPOILER GUARD/);
	const hiddenChips = tutorPromptChips(SAMPLE_CERTS[0], hiddenItem);
	assert.ok(hiddenChips.some(c => /no spoiler/i.test(c.label)));

	const revealedPrompt = buildTutorPrompt('Explain each option', { profile: {}, certification: SAMPLE_CERTS[0], item: { ...hiddenItem, shown: true }, history: [] });
	assert.match(revealedPrompt, /Answer status: REVEALED/);

	const paneHtml = renderTutorPane({
		open: true,
		busy: false,
		model: 'NVIDIA: Nemotron 3.5',
		messages: [
			{ id: 'm1', role: 'user', text: 'What is <script>alert(1)</script>?', at: '2027-01-01' },
			{ id: 'm2', role: 'assistant', text: 'Use **Backup Vault** for operational Azure Blobs.', at: '2027-01-01' }
		],
		chips: tutorPromptChips(SAMPLE_CERTS[0]),
		contextLabel: 'AZ-104 · Microsoft Azure Administrator'
	});
	assert.match(paneHtml, /NVIDIA: Nemotron 3\.5/);
	assert.match(paneHtml, /<strong>Backup Vault<\/strong>/);
	assert.doesNotMatch(paneHtml, /<script>alert\(1\)/);

	const examPane = renderTutorPane({
		open: true,
		busy: false,
		model: 'NVIDIA: Nemotron 3.5',
		messages: [],
		chips: [],
		examining: true
	});
	assert.match(examPane, /Exam mode is active/);
});

test('Learning Sidebar and Dashboard HTML enforce nonce CSP and escape untrusted titles', () => {
	const sidebar = renderLearningSidebarHtml({
		banks: [],
		sessions: [],
		scenarios: [{
			id: 's1', bankId: 'b1', questionId: 'q1',
			title: 'Backup Vault <img src=x onerror=alert(1)>', provider: 'azurerm', updatedAt: '2026-12-31'
		}],
		model: 'GPT-4o'
	}, 'nonce123', 'vscode-webview:');
	assert.match(sidebar, /nonce-nonce123/);
	assert.match(sidebar, /Open Learning Dashboard/);
	assert.match(sidebar, /Open Study Tutor/);
	assert.match(sidebar, /data-action="configureModels"/);
	assert.doesNotMatch(sidebar, /<img src=x/);

	const dashboard = buildLearningDashboardHtml('nonce456', 'vscode-webview:');
	assert.match(dashboard, /nonce-nonce456/);
	assert.match(dashboard, /id="study"/);
	assert.match(dashboard, /id="tutorPane"/);
	// Verify the standalone webview script parses cleanly with zero duplicate identifiers or syntax errors.
	const scriptMatch = /<script nonce="nonce456">([\s\S]*?)<\/script>/.exec(dashboard);
	assert.ok(scriptMatch?.[1], 'dashboard script block present');
	assert.doesNotThrow(() => new Function(scriptMatch[1]), 'dashboard script has valid JavaScript syntax');
	assert.match(scriptMatch[1], /tutorSend/);
	assert.doesNotMatch(scriptMatch[1], /document\.getElementById\('chat'\)/, 'dashboard script does not reference removed AI Studio globals');
});

test('package.json registers dedicated Learning Activity Bar container and commands', () => {
	const pkg = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8'));
	const containers = pkg.contributes.viewsContainers.activitybar as { id: string; icon: string }[];
	const learning = containers.find(c => c.id === 'cloudforge-learning');
	assert.ok(learning, 'cloudforge-learning activitybar container exists');
	assert.equal(learning.icon, 'resources/learning/learning-mark.svg');
	assert.ok(Array.isArray(pkg.contributes.views['cloudforge-learning']));
});
