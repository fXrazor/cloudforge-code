/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { boardTags, noteTagLayout, noteTagLimits, parseNoteTags, resolveTag } from './noteTags.ts';
import { drawingTargetFontSize, drawingTextAlign, drawingTextBox, drawingVerticalAlign } from './drawingTextFit.ts';
import { restoreDrawingItems, serializeDrawingItems } from './drawingItems.ts';
import { presentationSvg } from './exportPresentation.ts';
import { createHistory, historyReducer, type Architecture, type BoardItem } from './model.ts';

const note = (id: string, extra: Partial<BoardItem> = {}): BoardItem => ({ id, kind: 'note', text: id, positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } }, width: 200, height: 140, members: [], ...extra });
const board = (...items: BoardItem[]): Architecture => ({ name: 'Tags', resources: [], connections: [], items });
const risk = { label: 'Risk', color: '#fca5a5' };

test('a tag goes on every selected note in one undo step and comes off again', () => {
	const start = createHistory(board(note('a'), note('b'), note('locked', { canvasLocked: true }), note('text', { kind: 'text' })));
	const ids = ['a', 'b', 'locked', 'text'];
	const on = historyReducer(start, { type: 'canvas', command: { kind: 'tag', ids, tag: risk, on: true } });
	assert.deepEqual(on.present.items.map(item => item.tags), [[risk], [risk], undefined, undefined]);
	assert.equal(on.past.length, 1);
	assert.equal(historyReducer(on, { type: 'canvas', command: { kind: 'tag', ids, tag: { ...risk, label: ' risk ' }, on: true } }), on, 'the same name in another case is the same tag');
	const off = historyReducer(on, { type: 'canvas', command: { kind: 'tag', ids, tag: risk, on: false } });
	assert.ok(off.present.items.every(item => !('tags' in item)));
	assert.deepEqual(historyReducer(on, { type: 'undo' }).present, start.present);
});

test('a duplicate keeps its tags and a connected copy starts without them', () => {
	const start = createHistory(board(note('a', { tags: [risk] })));
	const copied = historyReducer(start, { type: 'canvas', command: { kind: 'duplicate', fragment: start.present, idMap: { a: 'b' }, offset: 224, offsetY: 0 } });
	assert.deepEqual(copied.present.items[1].tags, [risk]);
	assert.deepEqual(copied.present.items[1].positions.visual, { x: 224, y: 0 });
	const spawned = historyReducer(start, { type: 'canvas', command: { kind: 'spawnConnected', sourceId: 'a', id: 'c', connectionId: 'link', direction: 'right', mode: 'visual' } });
	assert.equal(spawned.present.items[1].tags, undefined);
});

test('board tags are listed once, and a new tag takes an unused colour', () => {
	const items = [note('a', { tags: [risk] }), note('b', { tags: [{ label: 'risk', color: '#93c5fd' }, { label: 'Cost', color: '#c4b5fd' }] })];
	assert.deepEqual(boardTags(items).map(tag => tag.label), ['Risk', 'Cost']);
	assert.equal(resolveTag(items, 'RISK').color, risk.color);
	assert.equal(resolveTag(items, 'New').color, '#93c5fd');
});

test('tags survive close and reopen; malformed ones are dropped', () => {
	const restored = restoreDrawingItems(serializeDrawingItems([note('a', { tags: [risk] })]), id => id, new Set());
	assert.deepEqual(restored[0].tags, [risk]);
	assert.deepEqual(parseNoteTags([risk, null, { label: 'RISK', color: '#000000' }, { label: 'x', color: 'url(a)' }, { label: ' ', color: '#000000' }]), [risk]);
	assert.equal(parseNoteTags(Array.from({ length: 40 }, (_, index) => ({ label: 't' + index, color: '#000000' }))).length, noteTagLimits.perNote);
	assert.deepEqual(parseNoteTags('nope'), []);
});

test('chips stay inside the note, never overlap and count what does not fit', () => {
	for (const width of [140, 200, 300]) {
		for (const height of [80, 140]) {
			for (const labels of [['a'], ['x'.repeat(40), 'b'], ['Risk', 'Cost', 'Security review', 'Later', 'Networking', 'Q3', 'Owner: platform team']]) {
				const item = note('a', { width, height, tags: labels.map(label => ({ label, color: '#c4b5fd' })) });
				const { chips } = noteTagLayout(item);
				const shown = chips.filter(chip => chip.color).length; const more = chips.find(chip => !chip.color);
				assert.equal(shown + Number(more?.label.slice(1) ?? 0), labels.length);
				chips.forEach((chip, index) => {
					assert.ok(chip.width > 0 && chip.x >= 0 && chip.x + chip.width <= width && chip.y >= 0 && chip.y + chip.height <= height, JSON.stringify({ width, height, chip }));
					const previous = chips[index - 1];
					if (previous?.y === chip.y) { assert.ok(previous.x + previous.width < chip.x); }
				});
				const box = drawingTextBox(item);
				assert.ok(height - box.insetBottom <= Math.min(...chips.map(chip => chip.y)), 'text ends above the chips');
			}
		}
	}
	assert.deepEqual(noteTagLayout(note('a', { kind: 'shape', tags: [risk] })), { chips: [], reserved: 0 });
});

test('exported diagrams include escaped tags', async () => {
	const svg = await presentationSvg(board(note('a', { tags: [{ label: 'R&D <1>', color: '#fca5a5' }] })));
	assert.ok(svg.includes('R&amp;D &lt;1&gt;') && svg.includes('fill="#fca5a5"'));
});

test('a sticky note starts in the centre, keeps a chosen alignment and grows its text with the note', () => {
	assert.equal(drawingTextAlign({ kind: 'note' }), 'center'); assert.equal(drawingVerticalAlign({ kind: 'note' }), 'middle');
	assert.equal(drawingTextAlign({ kind: 'note', textAlign: 'left' }), 'left'); assert.equal(drawingVerticalAlign({ kind: 'note', verticalAlign: 'top' }), 'top');
	assert.equal(drawingTextAlign({ kind: 'text' }), 'left'); assert.equal(drawingVerticalAlign({ kind: 'frame' }), 'top');
	const size = (side: number) => drawingTargetFontSize({ kind: 'note', text: 'Hi', width: side, height: side });
	assert.ok(size(300) > size(160)); assert.equal(size(2000), 128);
});
