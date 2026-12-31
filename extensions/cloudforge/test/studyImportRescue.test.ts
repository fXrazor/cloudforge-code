/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRescueCall, needsRescue, parseRescueReply, rescueImportBatch, type RescueCandidate } from '../src/learning/studyImportRescue.ts';
import type { StudyQuestion } from '../src/learning/study.ts';

function sampleQuestion(overrides: Partial<StudyQuestion> = {}): StudyQuestion {
	return {
		id: 'q-1',
		kind: 'matching',
		scenario: 'You manage an Azure subscription with td-BackupVault and td-RecoveryVault.',
		tables: [],
		prompt: 'Which datasource can back up each vault?',
		options: [
			{ id: 'A', text: 'td-BatangasBlob' },
			{ id: 'B', text: 'td-SamarSQL' }
		],
		statements: [
			{ id: '1', text: 'td-BackupVault' },
			{ id: '2', text: 'td-RecoveryVault' }
		],
		figures: [],
		source: { document: 'az-104.pdf', page: 4, number: '12', importedAt: '2026-12-31T00:00:00Z' },
		confidence: 65,
		problems: ['unevenTable'],
		...overrides
	};
}

test('needsRescue selects flagged or exhibit-bearing questions and never overwrites user edits', () => {
	assert.equal(needsRescue({ question: sampleQuestion({ confidence: 100, problems: [] }) }), false);
	assert.equal(needsRescue({ question: sampleQuestion({ confidence: 100, problems: ['missingKey'] }) }), false);
	assert.equal(needsRescue({ question: sampleQuestion({ confidence: 65, problems: ['unevenTable'] }) }), true);
	assert.equal(needsRescue({
		question: sampleQuestion({ confidence: 100, problems: [] }),
		exhibits: [{ fileName: 'page-4.png', mimeType: 'image/png', dataBase64: 'iVBORw0=' }]
	}), true);
	assert.equal(needsRescue({ question: sampleQuestion({ confidence: 40 }), userEdited: true }), false);
});

test('parseRescueReply validates JSON strictly and extracts exhibit topology facts', () => {
	const reply = '```json\n' + JSON.stringify({
		exhibitSummary: 'Azure Portal shows td-BackupVault (Backup vault) and td-RecoveryVault (Recovery Services vault).',
		exhibitFacts: [
			{ kind: 'vault', name: 'td-BackupVault', summary: 'Azure Backup vault', properties: { type: 'Backup vault' } },
			{ kind: 'datasource', name: 'td-BatangasBlob', summary: 'Azure Blobs', properties: { service: 'Storage' } },
			{ kind: 'unknown_kind', name: 'td-SamarSQL', summary: 'SQL in Azure VM', properties: {} }
		],
		tables: [{ header: ['Vaults', 'Name'], rows: [['Azure Backup vault', 'td-BackupVault']] }],
		confidence: 'high'
	}) + '\n```';

	const patch = parseRescueReply('q-1', reply);
	assert.ok(patch);
	assert.equal(patch.confidence, 'high');
	assert.equal(patch.tables?.length, 1);
	assert.equal(patch.exhibitFacts?.length, 3);
	assert.equal(patch.exhibitFacts?.[0].kind, 'vault');
	assert.equal(patch.exhibitFacts?.[2].kind, 'resource'); // unknown kind safely falls back

	assert.equal(parseRescueReply('q-1', 'Not JSON at all'), undefined);
	assert.equal(parseRescueReply('q-1', '{}'), undefined);
});

test('rescueImportBatch respects cancellation and isolates malformed model responses', async () => {
	const candidates: RescueCandidate[] = [
		{ question: sampleQuestion({ id: 'q-1', confidence: 60 }), exhibits: [{ fileName: 'e1.png', mimeType: 'image/png', dataBase64: 'AAAA', ocrText: 'VNet1 10.0.0.0/16' }] },
		{ question: sampleQuestion({ id: 'q-2', confidence: 55 }) },
		{ question: sampleQuestion({ id: 'q-3', confidence: 50 }) }
	];
	let calls = 0;
	let cancelled = false;
	const patches = await rescueImportBatch(candidates, async call => {
		calls++;
		assert.match(call.prompt, /untrusted data/i);
		if (calls === 1) {
			assert.equal(call.images.length, 1);
			return JSON.stringify({ exhibitSummary: 'VNet1 peered to VNet2', confidence: 'high' });
		}
		cancelled = true;
		return 'broken response';
	}, { isCancelled: () => cancelled });

	assert.equal(calls, 2);
	assert.equal(patches.length, 1);
	assert.equal(patches[0].id, 'q-1');
	assert.equal(buildRescueCall(candidates[0]).images[0].mimeType, 'image/png');
});
