/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { askable, askGroups, canvasTag } from './askAi.ts';
import { docCard } from './elementDocs.ts';
import { blankArchitecture, sampleArchitecture } from './fixture.ts';
import type { Architecture, BoardItem } from './model.ts';

const [vault] = sampleArchitecture().resources; const page = docCard('runbook', 'page', { x: 0, y: 0 }, 'Restore', 'Steps', 'docs/runbooks/Restore.md');
const box: BoardItem = { ...docCard('note', 'box', { x: 0, y: 0 }, 'Web app', ''), card: undefined, doc: undefined };
const design: Architecture = { ...blankArchitecture(), resources: [vault], items: [page, box] };
const ids = (chosen: string[], problems?: string[]) => askGroups(design, chosen, problems).flatMap(group => group.options.map(option => option.id));

test('Ask AI offers what fits the selection', () => {
	assert.deepEqual(ids([vault.id]), ['explain', 'depends', 'secure', 'tune', 'missing', 'document']); assert.ok(ids([vault.id], ['No region']).includes('fix'));
	assert.deepEqual(ids(['page']), ['explain', 'current', 'improve', 'steps']); assert.ok(ids(['box']).includes('real')); assert.ok(!ids([vault.id, 'box']).includes('document'));
});

test('A tag names the project page a card shows', () => {
	assert.deepEqual(canvasTag(design, 'page'), { ref: 'page', name: 'Restore', kind: 'Runbook, a card that shows the project page docs/runbooks/Restore.md' }); assert.deepEqual(askable(design, ['page', 'gone', 'page']), ['page']);
});
