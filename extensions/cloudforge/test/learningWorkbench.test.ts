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
import { buildLearningDashboardHtml } from '../src/learningWorkbench/learningDashboardHtml.ts';
import { renderLearningSidebarHtml } from '../src/learningWorkbench/learningSidebarView.ts';

function fakeHost(calls: [string, Record<string, unknown> | undefined][]): StudyHost {
	return {
		call: async <T>(op: string, params?: Record<string, unknown>): Promise<T> => {
			calls.push([op, params]);
			switch (op) {
				case 'banks': return { banks: [] } as T;
				case 'sessions': return { sessions: [] } as T;
				case 'progress': return { certifications: [] } as T;
				case 'certifications': return [] as T;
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
	assert.doesNotMatch(html, /New questions, written by AI/);
	assert.doesNotMatch(html, /The questions CloudForge used to bring/);

	await flow.action('scenarioDelete', 'scen-1');
	assert.ok(calls.some(([op, p]) => op === 'deleteScenario' && p?.scenarioId === 'scen-1'));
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
	assert.doesNotMatch(sidebar, /<img src=x/);

	const dashboard = buildLearningDashboardHtml('nonce456', 'vscode-webview:');
	assert.match(dashboard, /nonce-nonce456/);
	assert.match(dashboard, /id="study"/);
	// Verify the standalone webview script parses cleanly with zero duplicate identifiers or syntax errors.
	const scriptMatch = /<script nonce="nonce456">([\s\S]*?)<\/script>/.exec(dashboard);
	assert.ok(scriptMatch?.[1], 'dashboard script block present');
	assert.doesNotThrow(() => new Function(scriptMatch[1]), 'dashboard script has valid JavaScript syntax');
	assert.doesNotMatch(scriptMatch[1], /tutorToggle|document\.getElementById\('chat'\)/, 'dashboard script does not reference removed AI Studio globals');
});

test('package.json registers dedicated Learning Activity Bar container and commands', () => {
	const pkg = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8'));
	const containers = pkg.contributes.viewsContainers.activitybar as { id: string; icon: string }[];
	const learning = containers.find(c => c.id === 'cloudforge-learning');
	assert.ok(learning, 'cloudforge-learning activitybar container exists');
	assert.equal(learning.icon, 'resources/learning/learning-mark.svg');
	assert.ok(Array.isArray(pkg.contributes.views['cloudforge-learning']));
});
