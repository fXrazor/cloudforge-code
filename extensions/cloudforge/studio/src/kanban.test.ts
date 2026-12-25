/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canvasAbilities } from './canvasAbilities.ts';
import { applyEdits } from './canvasEdits.ts';
import { applyCanvasCommand } from './canvasOperations.ts';
import { diagramDrawing } from './diagramTemplates.ts';
import { withCardText } from './elementDocs.ts';
import { cardFromNote, cardsIn, editKanban, isLate, kanbanHeight, kanbanItem, newKanban, parseKanban, withKanban, type Kanban } from './kanban.ts';
import { sampleArchitecture } from './fixture.ts';
import type { Architecture, BoardItem } from './model.ts';
import { describeEdit } from './stepLabels.ts';

const board = (): Kanban => {
	let next = 0; const kanban = newKanban(['To do', 'Doing', 'Done'], () => 'c' + ++next);
	return { ...kanban, cards: ['a', 'b', 'c'].map(id => ({ id, column: 'c1', title: 'Card ' + id })) };
};
const order = (kanban: Kanban | undefined, column = 'c1') => kanban && cardsIn(kanban, column).map(card => card.id).join('');
const design = (...items: BoardItem[]): Architecture => ({ ...sampleArchitecture(), resources: [], connections: [], items });
const item = () => kanbanItem('Plan', board(), 'k', { x: 0, y: 0 });

test('cards move within and between columns', () => {
	const kanban = board();
	assert.equal(order(editKanban(kanban, { op: 'move', id: 'a', column: 'c1', at: 1 })), 'bac');
	assert.equal(order(editKanban(kanban, { op: 'move', id: 'c', column: 'c1', at: 0 })), 'cab');
	const moved = editKanban(kanban, { op: 'move', id: 'b', column: 'c2' })!; assert.equal(order(moved), 'ac'); assert.equal(order(moved, 'c2'), 'b');
	assert.equal(order(editKanban(moved, { op: 'move', id: 'a', column: 'c2', at: 0 }), 'c2'), 'ab');
	assert.equal(editKanban(kanban, { op: 'move', id: 'c', column: 'c1' }), undefined, 'the same place is no change');
	assert.equal(editKanban(kanban, { op: 'move', id: 'c', column: 'gone' }), undefined);
});

test('a card keeps only what is filled in, and never loses its title', () => {
	const full = editKanban(board(), { op: 'card', id: 'a', patch: { owner: 'Sam', due: '2026-01-31', about: 'azurerm_subnet.app' } })!;
	assert.deepEqual(full.cards[0], { id: 'a', column: 'c1', title: 'Card a', owner: 'Sam', due: '2026-01-31', about: 'azurerm_subnet.app' });
	const bare = editKanban(full, { op: 'card', id: 'a', patch: { owner: '', due: '', about: '', title: ' ' } })!; assert.deepEqual(bare.cards[0], board().cards[0]);
	assert.equal(editKanban(bare, { op: 'card', id: 'a', patch: { note: '' } }), undefined);
	assert.equal(editKanban(bare, { op: 'add', card: { id: 'z', column: 'c1', title: '  ' } }), undefined);
});

test('columns: limits, order, and cards that survive their column', () => {
	const kanban = board();
	assert.equal(editKanban(kanban, { op: 'column', id: 'c1', patch: { limit: 2 } })!.columns[0].limit, 2);
	assert.equal('limit' in editKanban(editKanban(kanban, { op: 'column', id: 'c1', patch: { limit: 2 } })!, { op: 'column', id: 'c1', patch: { limit: undefined } })!.columns[0], false);
	assert.deepEqual(editKanban(kanban, { op: 'moveColumn', id: 'c1', by: 1 })!.columns.map(column => column.id), ['c2', 'c1', 'c3']);
	assert.equal(editKanban(kanban, { op: 'moveColumn', id: 'c1', by: -1 }), undefined);
	const less = editKanban(kanban, { op: 'removeColumn', id: 'c1' })!; assert.equal(order(less, 'c2'), 'abc');
	assert.equal(editKanban({ columns: [kanban.columns[0]], cards: [] }, { op: 'removeColumn', id: 'c1' }), undefined, 'the last column stays');
});

test('late means past its date and not in the last column', () => {
	const kanban = board(); const card = { ...kanban.cards[0], due: '2026-01-31' };
	assert.equal(isLate(kanban, card, '2026-02-01'), true); assert.equal(isLate(kanban, card, '2026-01-31'), false); assert.equal(isLate(kanban, { ...card, column: 'c3' }, '2026-02-01'), false);
});

test('a board grows with its cards and columns', () => {
	const before = item(); const many = { ...board(), cards: Array.from({ length: 12 }, (_, at) => ({ id: 'n' + at, column: 'c1', title: 'Something to do' })) };
	const after = withKanban(before, many); assert.ok(after.height > before.height); assert.equal(after.height, kanbanHeight(many, after.width));
	const wider = withKanban(before, editKanban(before.kanban!, { op: 'addColumn', column: { id: 'c4', title: 'Later', colour: '#1f6feb' } })!); assert.equal(Math.round(wider.width - before.width), 246);
});

test('a saved board comes back the same, and malformed parts are dropped', () => {
	const kanban = editKanban(board(), { op: 'card', id: 'a', patch: { owner: 'Sam', due: '2026-01-31', tags: [{ label: 'Cost', color: '#ffd8a8' }] } })!;
	assert.deepEqual(parseKanban(JSON.parse(JSON.stringify(kanban))), kanban);
	assert.equal(parseKanban({ columns: [] }), undefined); assert.equal(parseKanban('x'), undefined);
	assert.deepEqual(parseKanban({ columns: [null, { id: 'a', title: 'A', colour: 'url(x)', limit: -1 }, { id: 'a', title: 'again' }], cards: [null, { id: 'c', column: 'a', title: 'C', due: 'soon' }, { id: 'd', column: 'gone', title: 'D' }] }), { columns: [{ id: 'a', title: 'A', colour: '#1f6feb' }], cards: [{ id: 'c', column: 'a', title: 'C' }] });
});

test('sticky notes dropped on a board become cards, and a card dragged off becomes a note', () => {
	const note: BoardItem = { id: 'n', kind: 'note', text: 'Check backups\nAsk Sam', width: 200, height: 200, positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } }, members: [] };
	assert.deepEqual(cardFromNote(note, 'c2', 'n'), { id: 'n', column: 'c2', title: 'Check backups', note: 'Ask Sam' });
	const taken = applyCanvasCommand(design(item(), note), { kind: 'kanbanTake', id: 'k', notes: ['n'], column: 'c2' });
	assert.deepEqual(taken.items.map(entry => entry.id), ['k']); assert.equal(order(taken.items[0].kanban, 'c2'), 'n');
	const out = applyCanvasCommand(taken, { kind: 'kanbanOut', id: 'k', card: 'n', item: { ...note, id: 'n2' } });
	assert.deepEqual(out.items.map(entry => entry.id).sort(), ['k', 'n2']); assert.equal(order(out.items.find(entry => entry.id === 'k')!.kanban, 'c2'), '');
	const locked = design({ ...item(), canvasLocked: true }, note); assert.equal(applyCanvasCommand(locked, { kind: 'kanbanTake', id: 'k', notes: ['n'], column: 'c2' }), locked);
});

test('exports draw a board as plain shapes with every card written out', () => {
	const plain = withCardText(design(item())); assert.equal(plain.items.some(entry => entry.kanban), false);
	const words = plain.items.map(entry => entry.text).join('\n'); for (const expected of ['Plan', 'To do (3)', 'Done (0)', 'Card c']) { assert.ok(words.includes(expected), expected); }
	const whole = plain.items[0]; for (const entry of plain.items) { assert.ok(entry.positions.visual.y + entry.height <= whole.height && entry.positions.visual.x + entry.width <= whole.width, entry.id); }
	assert.equal(new Set(plain.items.map(entry => entry.id)).size, plain.items.length);
});

test('a board with many cards stays one screen high, and a picture of it still shows every card', () => {
	const many = { ...board(), cards: Array.from({ length: 60 }, (_, at) => ({ id: 'n' + at, column: 'c1', title: 'Something to do' })) };
	const after = withKanban(item(), many); const drawn = withCardText(design(after)).items.filter(entry => entry.text === 'Something to do');
	assert.deepEqual([after.height, drawn.length], [1000, 60]);
});

test('the AI can fill in a board', () => {
	let made = 0; const setup = { makeId: () => 'x' + ++made };
	const start = applyEdits(design(), [canvasAbilities.find(ability => ability.id === 'add_board')!.example], setup as never); assert.deepEqual(start.problems, []);
	const result = applyEdits(start.architecture, [{ do: 'edit_board', on: 'Rollout', change: 'add card', card: 'Set alerts', column: 'doing', owner: 'Sam', due: '2026-01-31', tags: 'Cost' }, { do: 'edit_board', on: 'Rollout', change: 'move card', card: 'deploy the vm', column: 'Done' }], setup as never);
	assert.deepEqual(result.problems, []); const kanban = result.architecture.items[0].kanban!; assert.deepEqual(kanban.columns.map(column => cardsIn(kanban, column.id).map(card => card.title)), [['Create the network'], ['Set alerts'], ['Deploy the VM']]);
	const wrong = applyEdits(start.architecture, [{ do: 'edit_board', on: 'Rollout', change: 'move card', card: 'Nothing', column: 'Done' }], setup as never); assert.match(JSON.stringify(wrong.problems), /There is no card/);
});

test('the diagrams include a working board, and its steps have names', () => {
	let made = 0; const items = diagramDrawing('kanban-rollout', () => 'x' + ++made)!.items; assert.equal(items.length, 1); assert.equal(items[0].kanban!.columns.length, 4); assert.equal(items[0].kanban!.cards.length, 5);
	assert.equal(describeEdit({ type: 'canvas', command: { kind: 'kanban', id: 'k', edit: { op: 'move', id: 'a', column: 'c2' } } }, design(item())), 'Moved a card');
});
