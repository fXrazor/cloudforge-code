/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCanvasCommand } from './canvasOperations.ts';
import { restoreBoard, serializeBoard } from './boardState.ts';
import { designPatterns, patternDrawing } from './designPatterns.ts';
import { docCard, docKindIds, documentMarkdown, documentSections, parseDoc, plainDoc, withCardText, type DocSection } from './elementDocs.ts';
import { projectPage } from './pageLinks.ts';
import type { Architecture, BoardItem } from './model.ts';
import { powerPointSlides } from './powerPoint.ts';

const box = (id: string, kind: BoardItem['kind'], x: number, y: number, width: number, height: number, text = id): BoardItem => ({ id, kind, text, width, height, positions: { visual: { x, y }, technical: { x, y } }, members: [] });
const design = (items: BoardItem[]) => ({ name: 'Shop', resources: [], items, connections: [], groups: [], layerOrder: [] } as unknown as Architecture);
const titles = (list: readonly DocSection[]): unknown[] => list.map(item => item.children.length ? [item.title, titles(item.children)] : item.title);

test('frames are sections, nested by what surrounds them, in reading order', () => {
	const board = design([docCard('runbook', 'late', { x: 40, y: 700 }, 'Restart'), box('outer', 'frame', 0, 0, 1200, 1200, 'Network'), box('inner', 'frame', 50, 50, 500, 500, 'Subnet'), docCard('adr', 'card', { x: 80, y: 100 }, 'Use private links'), box('loose', 'shape', 100, 400, 50, 50, 'Box')]);
	assert.deepEqual(titles(documentSections(board)), [['Network', [['Subnet', ['Use private links']], 'Restart']]]);
	const text = documentMarkdown(board);
	assert.match(text, /^# Shop\n\n## Contents\n\n- \[Network\]\(#network\)\n {4}- \[Subnet\]\(#subnet\)/); assert.match(text, /\n## Network\n/); assert.match(text, /\n#### Use private links\n/); assert.match(text, /\n###### Context\n/);
});

test('a page is written, retitled and removed as single edits, and survives saving', () => {
	const board = design([box('a', 'shape', 0, 0, 100, 60)]);
	const written = applyCanvasCommand(board, { kind: 'doc', id: 'a', doc: { kind: 'api', body: '# Hello' } }); assert.deepEqual(written.items[0].doc, { kind: 'api', body: '# Hello' });
	const again = restoreBoard(JSON.parse(JSON.stringify(serializeBoard(design([...written.items, docCard('slo', 'b', { x: 0, y: 200 })])))), id => id, new Set())!;
	assert.deepEqual(again.items[0].doc, written.items[0].doc); assert.equal(again.items[1].card, true); assert.equal(again.items[1].doc?.kind, 'slo');
	assert.equal(applyCanvasCommand(written, { kind: 'doc', id: 'a', title: 'New' }).items[0].text, 'New'); assert.equal('doc' in applyCanvasCommand(written, { kind: 'doc', id: 'a' }).items[0], false);
	assert.equal(applyCanvasCommand(board, { kind: 'doc', id: 'missing', doc: { kind: 'note', body: 'x' } }), board);
	assert.equal(parseDoc({ kind: 'toString', body: '' }), undefined); assert.equal(parseDoc({ kind: 'note', body: 'x'.repeat(20_001) }), undefined);
});

test('cards are written out as text for exports', () => {
	assert.equal(plainDoc('## Steps\n- [ ] One\n- [x] **Two**\n\n| A | B |\n| --- | --- |\n| 1 | 2 |'), 'Steps\n☐ One\n☑ Two\n\nA   B\n1   2');
	const [item] = withCardText(design([docCard('runbook', 'r', { x: 0, y: 0 }, 'Restart')])).items; assert.equal(item.card, undefined); assert.match(item.text, /^Restart\nUse when:/);
	assert.match(powerPointSlides(design([docCard('runbook', 'r', { x: 0, y: 0 }, 'Restart')]))[0].xml, /Use when/);
});

test('every pattern draws, with all of it inside its frame', () => {
	let serial = 0;
	for (const pattern of designPatterns) {
		const { items, connections } = patternDrawing(pattern.id, () => 'p' + ++serial)!; const [frame, ...rest] = items; const ids = new Set(items.map(item => item.id)); assert.equal(ids.size, items.length);
		for (const item of rest) { const at = item.positions.visual; assert.ok(at.x > frame.positions.visual.x && at.y > frame.positions.visual.y && at.x + item.width < frame.positions.visual.x + frame.width && at.y + item.height < frame.positions.visual.y + frame.height, pattern.id + ' ' + item.text); }
		for (const line of connections) { assert.ok(line.source.kind === 'element' && ids.has(line.source.elementId) && line.target.kind === 'element' && ids.has(line.target.elementId)); }
		for (const icon of Object.values(pattern.icons ?? {})) { assert.ok(items.some(item => item.icon === icon)); }
	}
	assert.equal(docKindIds.length, 6);
});

test('a page kept with the project keeps links to resources, and turns links to drawings into words', () => {
	assert.deepEqual(projectPage('adr', 'Private endpoints', 'The [vault](#azurerm_key_vault.shop) and the [\\[old\\] map](#item-4). Not [a page](docs/a.md).', 'azurerm_key_vault.shop'), { pageType: 'decision', title: 'Private endpoints', body: 'The [vault](#azurerm_key_vault.shop) and the \\[old\\] map. Not [a page](docs/a.md).', about: 'azurerm_key_vault.shop' });
	assert.equal('about' in projectPage('note', 'A', ''), false);
});
