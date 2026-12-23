/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { selectionFragment } from './canvasOperations.ts';
import { historyReducer, type Architecture, type BoardItem, type History } from './model.ts';
import { dropChanges, hiddenMindIds, mindBranches, mindDrop, MindIndex, mindMapItems, mindNeighbour, mindTemplates, outlineFromText, parseMindNode, settleMindMaps, withoutHiddenNodes, type MindCommand } from './mindMap.ts';

let serial = 0;
const makeId = () => 'n' + ++serial;
const empty: Architecture = { name: 'Map', resources: [], items: [], connections: [], groups: [], layerOrder: [] } as unknown as Architecture;

/** A canvas holding one template map, driven through the same reducer as the app. */
function board(template = 'curve-right') {
	const items = mindMapItems(mindTemplates.find(item => item.id === template)!, { x: 500, y: 400 }, makeId);
	let history = { past: [], present: empty, future: [] } as unknown as History;
	const act = (action: Parameters<typeof historyReducer>[1]) => { history = historyReducer(history, action); };
	act({ type: 'canvas', command: { kind: 'addItems', items } });
	const mind = (edit: MindCommand) => act({ type: 'canvas', command: { kind: 'mind', edit } });
	const index = () => new MindIndex(history.present.items);
	return { root: items[0].id, act, mind, index, get: (id: string) => history.present.items.find(item => item.id === id)!, items: () => history.present.items, design: () => history.present, steps: () => history.past.length };
}
const box = (item: BoardItem) => ({ ...item.positions.visual, width: item.width, height: item.height });
const overlaps = (items: readonly BoardItem[]) => items.some((a, at) => items.slice(at + 1).some(b => { const p = box(a); const q = box(b); return p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height; }));

test('every template lays out without overlaps and has a line for each node but the centre', () => {
	for (const template of mindTemplates) {
		const map = board(template.id);
		assert.ok(map.items().length >= 6, template.id);
		assert.equal(overlaps(map.items()), false, template.id);
		assert.equal(mindBranches(map.items()).length, map.items().length - 1);
		const colours = new Set(map.index().children(map.root).map(item => item.strokeColor));
		assert.equal(colours.size, template.colourful ? map.index().children(map.root).length : 1);
	}
	const both = board('curve-both'); const middle = both.get(both.root).positions.visual.x;
	assert.ok(both.index().children(both.root).some(item => item.positions.visual.x < middle) && both.index().children(both.root).some(item => item.positions.visual.x > middle));
});

test('a child joins below its parent and a sibling right after its neighbour, in one undo step each', () => {
	const map = board(); const [first, second] = map.index().children(map.root); const steps = map.steps();
	map.mind({ op: 'add', id: 'sib', of: first.id, as: 'sibling' });
	assert.deepEqual(map.index().children(map.root).map(item => item.id).slice(0, 3), [first.id, 'sib', second.id]);
	map.mind({ op: 'add', id: 'kid', of: 'sib', as: 'child' });
	assert.equal(map.get('kid').mind?.parent, 'sib');
	assert.equal(map.get('kid').strokeColor, map.get('sib').strokeColor);
	assert.equal(map.steps(), steps + 2);
	assert.equal(overlaps(map.items()), false);
	// Beside the centre means a new main branch.
	map.mind({ op: 'add', id: 'main', of: map.root, as: 'sibling' });
	assert.equal(map.get('main').mind?.parent, map.root);
});

test('typing makes a node grow and the map makes room', () => {
	const map = board(); const first = map.index().children(map.root)[0]; const before = map.get(first.id).width;
	map.act({ type: 'updateItem', id: first.id, patch: { text: 'A much longer topic than there was before\nand a second line' } });
	assert.ok(map.get(first.id).width > before);
	assert.equal(overlaps(map.items()), false);
	const child = map.index().children(first.id)[0]; const now = map.get(first.id);
	assert.ok(child.positions.visual.x > now.positions.visual.x + now.width);
});

test('moving the centre moves the map; deleting a node deletes its branch', () => {
	const map = board(); const first = map.index().children(map.root)[0]; const at = map.get(first.id).positions.visual; const root = map.get(map.root).positions.visual;
	map.act({ type: 'canvas', command: { kind: 'move', mode: 'visual', positions: { [map.root]: { x: root.x + 100, y: root.y - 40 } } } });
	assert.deepEqual(map.get(first.id).positions.visual, { x: at.x + 100, y: at.y - 40 });
	const gone = map.index().descendants(first.id).length + 1; const total = map.items().length;
	map.act({ type: 'canvas', command: { kind: 'delete', ids: [first.id] } });
	assert.equal(map.items().length, total - gone);
});

test('a branch hangs from another node, takes its colour, and never from its own child', () => {
	const map = board(); const [first, second] = map.index().children(map.root); const kid = map.index().children(first.id)[0];
	map.mind({ op: 'reparent', ids: [first.id], to: kid.id });
	assert.equal(map.get(first.id).mind?.parent, map.root);
	map.mind({ op: 'reparent', ids: [first.id], to: second.id });
	assert.equal(map.get(first.id).mind?.parent, second.id);
	assert.equal(map.get(kid.id).strokeColor, map.get(second.id).strokeColor);
	map.mind({ op: 'detach', id: first.id, position: { x: 0, y: 900 } });
	assert.equal(map.get(first.id).mind?.parent, undefined);
	assert.deepEqual([map.get(first.id).mind?.layout, map.get(kid.id).mind?.parent], ['right', first.id]);
	assert.ok(map.get(kid.id).positions.visual.y > 700);
});

test('dropping finds the nearest parent and the place among its children', () => {
	const map = board(); const [first, second, third] = map.index().children(map.root);
	const over = { ...box(third), y: box(first).y - 30 };
	assert.deepEqual(mindDrop(map.items(), third.id, over), { to: map.root, before: first.id });
	assert.equal(dropChanges(map.items(), third.id, { to: map.root, before: first.id }), true);
	assert.equal(dropChanges(map.items(), first.id, { to: map.root, before: second.id }), false);
	assert.equal(mindDrop(map.items(), third.id, box(second))?.to, second.id);
	assert.equal(mindDrop(map.items(), third.id, { ...box(third), x: 5000 }), undefined);
	map.mind({ op: 'reparent', ids: [third.id], to: map.root, before: first.id });
	assert.equal(map.index().children(map.root)[0].id, third.id);
});

test('a folded branch is hidden, left out of exports, and opens when a node is added to it', () => {
	const map = board(); const first = map.index().children(map.root)[0]; const count = map.index().descendants(first.id).length;
	map.mind({ op: 'collapse', id: first.id, on: true });
	assert.equal(hiddenMindIds(map.items()).size, count);
	assert.equal(withoutHiddenNodes(map.design()).items.length, map.items().length - count);
	assert.equal(mindBranches(map.items()).length, map.items().length - 1 - count);
	map.mind({ op: 'add', id: 'open', of: first.id, as: 'child' });
	assert.equal(hiddenMindIds(map.items()).size, 0);
});

test('without automatic layout nodes stay where they are put, until the map is tidied', () => {
	const map = board(); const first = map.index().children(map.root)[0]; const home = map.get(first.id).positions.visual;
	map.mind({ op: 'map', id: first.id, free: true });
	map.act({ type: 'canvas', command: { kind: 'move', mode: 'visual', positions: { [first.id]: { x: home.x + 300, y: home.y + 90 } } } });
	assert.deepEqual(map.get(first.id).positions.visual, { x: home.x + 300, y: home.y + 90 });
	map.mind({ op: 'add', id: 'free', of: first.id, as: 'child' });
	assert.ok(map.get('free').width > 0 && !overlaps(map.items()));
	map.mind({ op: 'tidy', id: first.id });
	assert.equal(map.get(first.id).positions.visual.x, home.x);
});

test('the direction, line and colours are changed for the whole map', () => {
	const map = board(); const first = map.index().children(map.root)[0]; const curve = mindBranches(map.items())[0].path;
	map.mind({ op: 'map', id: first.id, layout: 'both', line: 'elbow' });
	assert.ok(map.index().children(map.root).some(item => item.mind?.side === 'left'));
	assert.notEqual(mindBranches(map.items())[0].path, curve);
	assert.equal(overlaps(map.items()), false);
	const colour = map.get(first.id).strokeColor;
	map.mind({ op: 'map', id: map.root, colours: 'colourful' });
	assert.notEqual(map.get(first.id).strokeColor, colour);
	map.mind({ op: 'map', id: map.root, colours: 'plain' });
	assert.equal(map.get(first.id).strokeColor, undefined);
	map.act({ type: 'canvas', command: { kind: 'style', ids: [first.id], patch: { strokeColor: '#123456' } } });
	assert.ok(map.index().descendants(first.id).every(item => item.strokeColor === '#123456'));
	const size = map.get(first.id).fontSize!;
	map.act({ type: 'canvas', command: { kind: 'style', ids: [map.root], patch: { fontSize: 40 } } });
	assert.equal(map.get(first.id).fontSize, size * 2);
});

test('a copied branch hangs beside the original, and a whole copied map stands alone', () => {
	const copy = (map: ReturnType<typeof board>, id: string, prefix: string) => {
		const fragment = selectionFragment(map.design(), [id]); const idMap = Object.fromEntries(fragment.items.map(item => [item.id, prefix + item.id]));
		map.act({ type: 'canvas', command: { kind: 'duplicate', fragment, idMap, offset: 0, offsetY: 600 } });
	};
	const map = board(); const first = map.index().children(map.root)[0]; const mains = map.index().children(map.root).length; const kids = map.index().descendants(first.id).length;
	copy(map, first.id, 'copy-');
	assert.equal(map.index().children(map.root).length, mains + 1);
	assert.equal(map.index().descendants('copy-' + first.id).length, kids);
	copy(map, map.root, 'all-');
	assert.equal(map.index().root('all-' + first.id)?.id, 'all-' + map.root);
	assert.equal(overlaps(map.items()), false);
});

test('pasted text becomes branches by its indents, and arrow keys walk the map', () => {
	const map = board(); const lines = outlineFromText('- Network\n  - Hub\n  - Spoke\n- Identity', makeId);
	map.mind({ op: 'outline', to: map.root, lines });
	const [network, hub, , identity] = lines.map(line => line.id);
	assert.equal(map.get(hub).mind?.parent, network);
	assert.equal(map.get(identity).mind?.parent, map.root);
	assert.equal(mindNeighbour(map.items(), network, 'left'), map.root);
	assert.equal(mindNeighbour(map.items(), network, 'down'), identity);
	assert.equal(map.index().root(mindNeighbour(map.items(), network, 'right')!)?.id, map.root);
	assert.deepEqual(outlineFromText('# A\n## B\ntext', makeId).map(line => line.depth), [-98, -97, 0]);
});

test('a saved node is checked, and damaged links are repaired', () => {
	assert.deepEqual(parseMindNode({ parent: 'a', shape: 'pill', side: 'left', collapsed: true, layout: 'up', extra: 1 }), { parent: 'a', shape: 'pill', side: 'left', collapsed: true });
	const map = board(); const first = map.index().children(map.root)[0]; const kid = map.index().children(first.id)[0];
	const broken = { ...map.design(), items: map.items().map(item => item.id === first.id ? { ...item, mind: { parent: kid.id } } : item) };
	const index = new MindIndex(settleMindMaps(map.design(), broken).items);
	assert.equal(index.root(first.id)?.mind?.parent, undefined);
});

test('a node can go in between, before another, and swap with its neighbours', () => {
	const map = board(); const names = (of: string) => map.index().children(of).map(item => item.id); const [one, two, three] = names(map.root); const details = names(one);
	map.mind({ op: 'add', id: 'mid', of: one, as: 'parent' }); assert.deepEqual(names(map.root), ['mid', two, three]); assert.deepEqual(names('mid'), [one]); assert.deepEqual(names(one), details); assert.equal(map.get('mid').strokeColor, map.get(one).strokeColor);
	map.mind({ op: 'add', id: 'top', of: two, as: 'before' }); assert.deepEqual(names(map.root), ['mid', 'top', two, three]);
	map.mind({ op: 'step', id: two, by: -1 }); assert.deepEqual(names(map.root), ['mid', two, 'top', three]); assert.ok(map.get(two).positions.visual.y < map.get('top').positions.visual.y);
	map.mind({ op: 'step', id: two, by: 1 }); map.mind({ op: 'step', id: three, by: 1 }); assert.deepEqual(names(map.root), ['mid', 'top', two, three]);
	map.mind({ op: 'add', id: 'none', of: map.root, as: 'parent' }); assert.equal(map.get('none'), undefined, 'nothing goes above the centre');
	assert.equal(overlaps(map.items()), false);
});

test('a whole map folds to its main branches and opens again', () => {
	const map = board('curve-both'); map.mind({ op: 'foldAll', id: map.root, on: true });
	assert.deepEqual([...hiddenMindIds(map.items())].length, map.index().descendants(map.root).length - map.index().children(map.root).length);
	map.mind({ op: 'foldAll', id: map.root, on: false }); assert.equal(hiddenMindIds(map.items()).size, 0);
});

test('line thickness is set for the whole map from its centre, or for one line', () => {
	const map = board(); const [main] = map.index().children(map.root); const width = (id: string) => mindBranches(map.items()).find(line => line.id === id)!.width;
	assert.equal(width(main.id), 3);
	map.mind({ op: 'weight', ids: [main.id], width: 9 }); assert.equal(width(main.id), 9);
	const detail = map.index().children(main.id)[0]; assert.equal(width(detail.id), 2);
	map.mind({ op: 'weight', ids: [map.root], width: 6 }); assert.equal(width(main.id), 6); assert.equal(width(detail.id), 4); assert.equal(map.get(map.root).mind?.weight, 6);
	assert.equal(parseMindNode({ weight: 6 })?.weight, 6); assert.equal(parseMindNode({ weight: 99 })?.weight, undefined);
});
