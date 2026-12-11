/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import { restoreDrawingItems, serializeDrawingItems } from './drawingItems.ts';
import type { BoardItem } from './model.ts';

const frame: BoardItem = {
	id: 'frame-1', kind: 'frame', text: 'Workload',
	positions: { visual: { x: 800, y: 600 }, technical: { x: 0, y: 0 } },
	width: 400, height: 300, members: ['res-a'],
};
const note: BoardItem = {
	id: 'note-1', kind: 'note', text: 'Review this',
	positions: { visual: { x: 900, y: 800 }, technical: { x: 0, y: 0 } },
	width: 120, height: 40, members: [],
};

test('serializeDrawingItems splits frames from other drawings', () => {
	const { frames, annotations } = serializeDrawingItems([frame, note]);
	assert.equal(frames.length, 1);
	assert.equal(annotations.length, 1);
	assert.deepEqual((frames[0] as BoardItem).id, 'frame-1');
	assert.deepEqual((annotations[0] as BoardItem).id, 'note-1');
});

test('serializeDrawingItems tolerates undefined and caps at 4096', () => {
	assert.deepEqual(serializeDrawingItems(undefined), { frames: [], annotations: [] });
	const many: BoardItem[] = Array.from({ length: 5000 }, (_, i) => ({ ...note, id: 'n' + i }));
	const out = serializeDrawingItems(many);
	assert.equal(out.annotations.length, 4096);
});

test('Q20: a frame and note survive a serialize → restore round trip', () => {
	const state = serializeDrawingItems([frame, note]);
	const restored = restoreDrawingItems(state, id => id, new Set(['res-a']));
	assert.equal(restored.length, 2);
	const restoredFrame = restored.find(item => item.id === 'frame-1')!;
	assert.deepEqual(restoredFrame.members, ['res-a']);
	assert.deepEqual(restoredFrame.positions.visual, { x: 800, y: 600 });
	assert.equal(restoredFrame.width, 400);
});

test('Q20: members are followed to current resource ids and unknown members dropped', () => {
	const state = serializeDrawingItems([frame]);
	const valid = new Set(['res-a-new']);
	const restored = restoreDrawingItems(state, id => (id === 'res-a' ? 'res-a-new' : undefined), valid);
	assert.deepEqual(restored[0].members, ['res-a-new']);
});

test('Q20: a member that resolves outside the current resources is dropped', () => {
	const state = serializeDrawingItems([frame]);
	const restored = restoreDrawingItems(state, () => 'gone', new Set(['res-a']));
	assert.deepEqual(restored[0].members, []);
});

test('restoreDrawingItems skips malformed items and de-duplicates by id', () => {
	const state = {
		frames: [
			{ id: 'bad', kind: 'frame', text: 'x', positions: { visual: { x: 1, y: 2 } }, width: 1, height: 1, members: [] },
			frame,
			frame,
		],
		annotations: [{ id: 'nope', kind: 'zzz' }],
	};
	const restored = restoreDrawingItems(state, id => id, new Set(['res-a']));
	assert.equal(restored.length, 1, 'malformed and duplicate items are dropped');
	assert.equal(restored[0].id, 'frame-1');
});

test('restoreDrawingItems returns empty for undefined view state', () => {
	assert.deepEqual(restoreDrawingItems(undefined, id => id, new Set()), []);
});

test('optional presentation fields round-trip when well-typed', () => {
	const styled: BoardItem = { ...note, id: 'note-2', fill: '#fff', fontSize: 14, bold: true, rotation: 15 };
	const state = serializeDrawingItems([styled]);
	const restored = restoreDrawingItems(state, id => id, new Set());
	assert.equal(restored[0].fill, '#fff');
	assert.equal(restored[0].fontSize, 14);
	assert.equal(restored[0].bold, true);
	assert.equal(restored[0].rotation, 15);
});

test('reopening preserves drawing members and remaps resources in the same frame', () => {
	const state = serializeDrawingItems([{ ...frame, members: [note.id, 'res-a', note.id, 'missing', frame.id] }, note]);
	state.annotations.push({ id: 'missing', kind: 'note' });
	const restored = restoreDrawingItems(state, id => id === 'res-a' ? 'new-resource' : undefined, new Set(['new-resource']));
	assert.deepEqual(restored[0].members, [note.id, 'new-resource']);
});