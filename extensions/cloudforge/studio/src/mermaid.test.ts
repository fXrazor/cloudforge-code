/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { diagramFromMermaid, isMermaid } from './mermaid.ts';

let serial = 0; const makeId = () => 'm' + ++serial;
const draw = (text: string) => diagramFromMermaid(text, { x: 0, y: 0 }, makeId)!;

test('only Mermaid is taken for Mermaid', () => {
	assert.ok(isMermaid('flowchart LR\n A --> B')); assert.ok(isMermaid('```mermaid\ngraph TD\n A --> B\n```')); assert.ok(isMermaid('mindmap\n  root'));
	assert.equal(isMermaid('Buy milk\nCall the bank'), false); assert.equal(isMermaid('graph paper'), false);
});

test('a flowchart becomes shapes and lines with its labels, shapes, styles and direction', () => {
	const { items, connections } = draw('flowchart LR\n  %% note\n  U([User]) --> G{Allowed?}\n  G -->|yes| A[(Data store)]\n  G -. no .-> E[Error; stop]\n  A ==> Z\n  Z --x U');
	const by = (text: string) => items.find(item => item.text === text)!;
	assert.equal(by('Allowed?').shape, 'diamond'); assert.equal(by('Data store').shape, 'database'); assert.ok(by('Error; stop')); assert.equal(items.length, 5); assert.equal(connections.length, 5);
	assert.ok(by('User').positions.visual.x < by('Allowed?').positions.visual.x && by('Allowed?').positions.visual.x < by('Data store').positions.visual.x);
	assert.equal(connections[1].label, 'yes'); assert.equal(connections[2].label, 'no'); assert.equal(connections[2].pattern, 'dotted'); assert.equal(connections[3].width, 3); assert.equal(connections[4].endHead, 'bar');
	const down = draw('graph TD\n A --> B & C').items; assert.ok(down[0].positions.visual.y < down[1].positions.visual.y); assert.equal(down[1].positions.visual.y, down[2].positions.visual.y);
});

test('a subgraph becomes a frame around its nodes', () => {
	const { items } = draw('flowchart TB\n subgraph net [Network]\n  A --> B\n end\n B --> C'); const frame = items.find(item => item.kind === 'frame')!;
	assert.equal(frame.text, 'Network'); assert.equal(frame.members.length, 2);
	for (const id of frame.members) { const item = items.find(entry => entry.id === id)!; assert.ok(item.positions.visual.x > frame.positions.visual.x && item.positions.visual.y + item.height < frame.positions.visual.y + frame.height); }
});

test('a mindmap becomes a mind map', () => {
	const { items } = draw('mindmap\n  root((Cloud))\n    Network\n      Hub\n    Identity');
	assert.deepEqual(items.map(item => item.text), ['Cloud', 'Network', 'Hub', 'Identity']); const id = (text: string) => items.find(item => item.text === text)!;
	assert.equal(id('Hub').mind!.parent, id('Network').id);
});

test('text with nothing to draw gives nothing', () => { assert.equal(diagramFromMermaid('flowchart LR', { x: 0, y: 0 }, makeId), undefined); });

test('a kanban block becomes a board with its columns, cards and owners', () => {
	const text = '---\nconfig:\n  kanban:\n    ticketBaseUrl: \'x\'\n---\nkanban\n  Todo\n    [Create the network]\n    docs[Write the runbook]@{ assigned: \'Sam\', priority: \'High\' }\n  id7[In progress]\n    c3["Deploy the VM"]\n  Done\n'; assert.ok(isMermaid(text));
	const [board] = draw(text).items; const { columns, cards } = board.kanban!;
	assert.deepEqual(columns.map(column => [column.title, ...cards.filter(card => card.column === column.id).map(card => card.title + (card.owner ? ' / ' + card.owner : ''))]), [['Todo', 'Create the network', 'Write the runbook / Sam'], ['In progress', 'Deploy the VM'], ['Done']]);
});
