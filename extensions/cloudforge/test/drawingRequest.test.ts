/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asksForDrawing, designDrawingAsked, drawingIn } from '../src/canvas/drawingRequest.ts';

test('CloudForge draws the design by itself only when nothing else is asked', () => {
	const asked = ['make a mind map of this design', 'can you build a mindmap based on this design?', 'Turn my architecture into a Kanban board', 'kanban board from the design please', 'also make me a mind map of everything on the canvas',
		'make a mind map of the risks in this design', 'build a kanban board for the migration', 'make a mind map', 'what is a mind map of this design?', 'make a mind map of this design and add a VM', 'build a vm'];
	assert.deepEqual(asked.map(designDrawingAsked), ['mind map', 'mind map', 'Kanban board', 'Kanban board', 'mind map', ...Array(6).fill(undefined)]);
});

test('other drawings are for the model, and cloud designs and questions are not drawings', () => {
	const asked = ['make a mind map of the risks in this design', 'draw a flowchart of our deployment', 'please create a kanban board for the migration', 'what is a kanban board?', 'draw a hub and spoke network', 'add a storage account'];
	assert.deepEqual(asked.map(asksForDrawing), [true, true, true, false, false, false]);
});

test('a design with a drawing beside it is still a design', () => {
	const both = ['build a web shop with a flowchart', 'Create a hub and spoke network and also draw a data flow diagram', 'build me an API with SQL, and add a sequence diagram'];
	assert.deepEqual(both.map(asksForDrawing), [false, false, false]);
	const drawings = ['make a flowchart and a mind map of the risks', 'draw a flowchart of the login with a queue', 'create a simple mind map of a web shop'];
	assert.deepEqual(drawings.map(asksForDrawing), [true, true, true]);
});

test('the last readable drawing in an answer is taken', () => {
	const block = (text: string) => '```mermaid\n' + text + '\n```';
	assert.equal(drawingIn(`First ${block('mindmap\n  a')}\nBetter:\n${block('%% v2\nkanban\n  todo[To do]\n    a[Card]')}\nDone.`), '%% v2\nkanban\n  todo[To do]\n    a[Card]');
	assert.equal(drawingIn('```\nflowchart LR\n A --> B\n```'), 'flowchart LR\n A --> B');
	assert.equal(drawingIn(`${block('pie\n "a": 1')} and \`\`\`hcl\nresource "x" "y" {}\n\`\`\``), undefined);
});

test('a database diagram is a drawing, and the answer to it is found', () => {
	assert.deepEqual(['draw an ERD for a web shop', 'make an entity relationship diagram of our orders', 'what is an ERD?'].map(asksForDrawing), [true, true, false]);
	assert.match(drawingIn('Here it is.\n\n```mermaid\nerDiagram\n  USER ||--o{ ORDER : places\n```')!, /^erDiagram/);
});
