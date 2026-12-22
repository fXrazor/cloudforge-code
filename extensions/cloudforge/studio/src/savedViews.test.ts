/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { restoreBoard, serializeBoard } from './boardState.ts';
import { sampleArchitecture } from './fixture.ts';
import { editArchitecture, type Architecture } from './model.ts';
import { rekeyArchitecture } from './resourceIdentity.ts';
import { architectureInView, parseSavedViews, suggestedViews, uniqueViewName, withContents, withView } from './savedViews.ts';

const design = sampleArchitecture();
const view = (shown: string[]) => ({ id: 'v', name: 'Network', shown });

test('a view keeps what it shows, the containers around it, and lines with both ends in it', () => {
	const child = design.resources.find(item => item.parentId && design.resources.some(parent => parent.id === item.parentId && parent.kind === 'subnet'))!;
	const seen = architectureInView(design, view([child.id]));
	assert.ok(seen.resources.some(item => item.id === child.id)); assert.ok(seen.resources.some(item => item.id === child.parentId));
	assert.ok(seen.resources.length < design.resources.length);
	const ids = new Set([...seen.resources, ...seen.items].map(item => item.id));
	assert.ok(seen.connections.every(line => [line.source, line.target].every(end => typeof end !== 'string' || ids.has(end))));
	assert.equal(architectureInView(design, undefined), design);
});

test('a view of a container shows what is inside it', () => {
	const network = design.resources.find(item => item.kind === 'subnet')!;
	assert.ok(withContents(design, [network.id]).length > 1);
});

test('views are one undoable edit and survive saving, reopening and renamed resources', () => {
	const id = design.resources[0].id; const saved = editArchitecture(design, { type: 'setViews', views: [view([id])] });
	assert.deepEqual(saved.views, [view([id])]);
	assert.deepEqual(restoreBoard(JSON.parse(JSON.stringify(serializeBoard(saved))), id => id, new Set(saved.resources.map(item => item.id)))?.views, [view([id])]);
	assert.deepEqual(rekeyArchitecture(saved, new Map([[id, 'new-id']])).views, [view(['new-id'])]);
	assert.equal('views' in editArchitecture(saved, { type: 'setViews', views: [] }), false);
});

test('names stay unique, malformed views are dropped, and suggestions hold several resources each', () => {
	const views = withView([], view(['a'])); assert.equal(uniqueViewName(views, ' network '), 'network 2');
	assert.deepEqual(parseSavedViews([null, { id: 'x' }, { id: 'v', name: 'Network', shown: ['a', 'a', 3] }]), [view(['a'])]);
	assert.equal(parseSavedViews('no'), undefined);
	const suggested = suggestedViews(design); assert.ok(suggested.length); assert.ok(suggested.every(item => item.shown.length > 1));
});
