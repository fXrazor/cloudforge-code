/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { around, blockLines, busiest, findItems, firstChoice, fromGraphView, graphChoice, openPoints, reaches, readProjectGraph, sectionOf, shortName, shownGraph, taskFor, wayBetween } from '../src/projectGraph/projectGraphModel.ts';

const block = (architecture: number, address: string, more = {}) => ({ id: `${architecture}/${address}`, kind: 'block', title: address, address, path: 'main.tf', line: 3, architecture, ...more });
const sent = {
	stamp: '0123456789abcdef', leftOut: 0,
	nodes: [
		block(0, 'azurerm_resource_group.main', { shared: true }), block(0, 'azurerm_virtual_network.hub', { group: 0, changed: { at: '2026-12-27T10:00:00Z', who: 'CloudForge Otter', what: 'A larger range' } }), block(0, 'azurerm_subnet.app', { group: 0 }), block(0, 'azurerm_storage_account.logs'),
		block(1, 'azurerm_virtual_network.hub'),
		{ id: 'project:docs/Why.md', kind: 'page', title: 'Why', path: 'docs/Why.md', line: 1 }, { id: 'project:docs/Other.md', kind: 'page', title: 'Other', path: 'docs/Other.md', line: 1 },
		{ id: '0/variable.location', kind: 'value', title: 'variable.location', address: 'variable.location', path: 'variables.tf', line: 1, architecture: 0 }
	],
	edges: [[1, 0], [2, 0], [3, 0], [2, 1], [5, 1], [6, 5], [0, 7], [2, 99], 'x'],
	architectures: [
		{ architectureId: 'a', name: 'Web shop', groups: ['azurerm_virtual_network.hub'], done: ['x'], atWork: [], points: [{ kind: 'comment', text: 'main.tf:4: TODO: a second region', about: [1, 99] }, { kind: 'waiting', text: 'Add a bastion', about: [] }, { kind: 'turnedDown', text: 'One network', about: [] }, { kind: 'new sort', text: '?', about: [] }] },
		{ architectureId: 'b', name: 'Bank', points: [{ kind: 'missing', text: 'azurerm_subnet.x refers to var.y, which does not exist', about: [4] }] }
	]
};
const graph = readProjectGraph(sent)!;
const names = (choice: object, chosen?: number) => shownGraph(graph, { ...firstChoice, ...choice }, chosen).nodes.map(node => node.title);

test('what the service sends is checked before it is shown', () => {
	assert.equal(graph.edges.length, 7);
	assert.deepEqual(graph.architectures[0].points.map(point => [point.kind, point.about]), [['comment', [1]], ['waiting', []], ['turnedDown', []]]);
	assert.equal(readProjectGraph({ same: true, stamp: 'x' }), undefined);
	assert.equal(readProjectGraph({ ...sent, nodes: [{ id: 1 }] }), undefined);
	assert.deepEqual(graphChoice({ near: 99, colours: 'x', values: true }), { ...firstChoice, near: 4, values: true });
	assert.equal(fromGraphView({ type: 'give', architectureId: 'a', kind: 'rm' }), undefined);
	assert.equal(fromGraphView({ type: 'show' }), undefined);
	assert.deepEqual(fromGraphView({ type: 'show', id: '0/x', more: 1 }), { type: 'show', id: '0/x' });
});

test('a block is found in the code by its name, also when the file has changed since', () => {
	const code = ['# resource "azurerm_subnet" "app" {', 'resource "azurerm_virtual_network" "hub" {', '  subnet {', '    name = "a"', '  }', '}', '', 'data "azurerm_subnet" "app" {', '}', 'resource "azurerm_subnet" "app" { # the app', '  tags = {', '  }', '}', 'variable "location" {}', 'locals {', '  zones = [', '    1,', '  ]', '  size = 2', '}'].join('\r\n');
	assert.deepEqual(blockLines(code, 'azurerm_virtual_network.hub', 2), [1, 5]);
	assert.deepEqual(blockLines(code, 'azurerm_subnet.app', 3), [9, 12], 'not the comment and not the data source');
	assert.deepEqual(blockLines(code, 'data.azurerm_subnet.app', 1), [7, 8]);
	assert.deepEqual(blockLines(code, 'module.net::variable.location', 99), [13, 13]);
	assert.deepEqual([blockLines(code, 'local.zones', 1), blockLines(code, 'local.size', 1)], [[15, 17], [18, 18]]);
	assert.deepEqual(blockLines(code, 'azurerm_x.gone', 99), [19, 19], 'the line the service gave, as far as the file goes');
	assert.deepEqual(blockLines('', undefined, 1), [0, 0]);
	assert.deepEqual(fromGraphView({ type: 'follow', id: '0/x' }), { type: 'follow', id: '0/x' });
	assert.equal(graphChoice({}).follow, true); assert.equal(graphChoice({ follow: false }).follow, false);
});

test('the graph shows the project, one architecture, or only what is near an item', () => {
	assert.deepEqual(names({}), ['resource_group.main', 'virtual_network.hub', 'subnet.app', 'storage_account.logs', 'virtual_network.hub', 'Why', 'Other']);
	assert.deepEqual(names({ architecture: 'a', values: true }), ['resource_group.main', 'virtual_network.hub', 'subnet.app', 'storage_account.logs', 'Why', 'var.location'], 'and only the pages that name it');
	assert.deepEqual(names({ pages: false, shared: false }), ['virtual_network.hub', 'subnet.app', 'storage_account.logs', 'virtual_network.hub']);
	// Two steps from the subnet do not reach everything that is in the same resource group.
	assert.deepEqual(names({ near: 2 }, 2), ['resource_group.main', 'virtual_network.hub', 'subnet.app', 'Why']);
	assert.deepEqual(names({ pages: false }, 5).slice(-1), ['Why'], 'what is chosen stays');
	const parts = shownGraph(graph, firstChoice); assert.deepEqual([parts.parts, parts.nodes.map(node => node.part)], [['virtual_network.hub'], [undefined, 0, 0, undefined, undefined, undefined, undefined]]);
	assert.equal(shortName({ kind: 'block', title: 'data.aws_ami.web' }), 'data.ami.web');
	assert.equal(shortName({ kind: 'block', title: 'module.net' }), 'module.net');
});

test('words find an item by its name first, and also by who changed it', () => {
	assert.deepEqual(findItems(graph, 'hub').slice(0, 2), [1, 4]);
	assert.deepEqual(findItems(graph, 'hub bank'), [4]);
	assert.deepEqual(findItems(graph, 'otter'), [1]);
	assert.deepEqual(findItems(graph, ' '), []);
	assert.deepEqual(around(graph, 1), { uses: [0], usedBy: [2], writtenIn: [5], pages: [] });
	assert.deepEqual(around(graph, 6), { uses: [], usedBy: [], writtenIn: [], pages: [5] });
});

test('the way between two items leaves out what everything is in, unless there is no other way', () => {
	assert.deepEqual(wayBetween(graph, 5, 2), [5, 1, 2]);
	assert.deepEqual(wayBetween(graph, 3, 2), [3, 0, 2], 'only the resource group ties them');
	assert.deepEqual(wayBetween(graph, 2, 0), [2, 0]); assert.equal(wayBetween(graph, 4, 0), undefined);
	const ids = shownGraph(graph, { ...firstChoice, pages: false }, 2, [6, 5, 1, 2]).nodes.map(node => node.id); assert.deepEqual(ids, ['0', '1', '2', '3', '4', '5', '6'], 'what is on the way is shown, whatever the settings say');
});

test('the size of a dot can stand for what a change reaches, over all steps', () => {
	assert.deepEqual(reaches(graph).slice(0, 5), [5, 3, 0, 0, 0]);
	assert.deepEqual(shownGraph(graph, { ...firstChoice, sizes: 'reach' }).nodes.map(node => node.weight).slice(0, 2), [5, 3]); assert.equal(shownGraph(graph, firstChoice).nodes[0].weight, undefined);
	assert.deepEqual(graphChoice({ deep: true, names: 2, text: 9, sizes: 'x', push: NaN, turning: 1 }), { ...firstChoice, deep: true, text: 1.8 });
});

test('the most connected blocks come first, without the resource group', () => {
	assert.deepEqual(busiest(graph).map(({ at, links }) => [at, links]), [[1, 3], [2, 2]]); assert.deepEqual(busiest(graph, 'b'), []); assert.equal(busiest(graph, '', 1).length, 1);
});

test('an agent gets what it can deal with, and the person keeps their own decisions', () => {
	assert.deepEqual(openPoints(graph).map(({ kind, points }) => [kind, points.map(point => point.architecture)]), [['missing', [1]], ['waiting', [0]], ['comment', [0]]]);
	assert.deepEqual(openPoints(graph, 'b').map(({ kind }) => kind), ['missing']);
	const task = taskFor(graph.architectures[0].points);
	assert.match(task, /cloudforge_explore/); assert.match(task, /a second region/); assert.doesNotMatch(task, /bastion|One network/);
	assert.equal(taskFor(graph.architectures[0].points.filter(point => point.kind === 'waiting')), '');
	assert.match(taskFor(Array.from({ length: 30 }, (_, at) => ({ kind: 'oldName' as const, text: `page ${at}`, about: [] }))), /and 18 more/);
});

test('each architecture has its own area, with the pages that are only about it', () => {
	const item = (id: string, kind: string, architecture?: number) => ({ id, kind, title: id, path: id, line: 1, ...(architecture === undefined ? { } : { architecture, address: id }) });
	const said = { stamp: '0123456789abcdef', leftOut: 0, nodes: [item('azurerm_subnet.a', 'block', 0), item('azurerm_subnet.b', 'block', 1), item('Only a', 'page'), item('Both', 'page')], edges: [[2, 0], [3, 0], [3, 1]], architectures: ['Shop', 'Bank'].map((name, at) => ({ architectureId: `architecture-${at}`, name, groups: [], points: [], done: [], atWork: [] })) };
	const graph = readProjectGraph(said)!; const all = shownGraph(graph, firstChoice);
	assert.deepEqual([all.areas, all.nodes.map(node => node.area)], [['Shop', 'Bank'], [0, 1, 0, undefined]]); assert.equal(all.parts, undefined, 'no block is in a part');
	const one = shownGraph(graph, { ...firstChoice, architecture: 'architecture-0' }); assert.deepEqual([one.areas, one.nodes.map(node => node.area)], [undefined, one.nodes.map(() => undefined)]);
});

test('a section says what is in it, what it hangs on and what is open there', () => {
	const shop = sectionOf(graph, { architecture: 0 })!; assert.deepEqual([shop.name, shop.items, shop.links, shop.out, shop.written], ['Web shop', [0, 1, 2, 3, 7], 5, 0, [5]]); assert.deepEqual(shop.parts, [{ section: { architecture: 0, group: 0 }, name: 'virtual_network.hub', count: 2 }]); assert.deepEqual(shop.points.map(point => point.kind), ['comment', 'waiting']);
	const part = sectionOf(graph, { architecture: 0, group: 0 })!; assert.deepEqual([part.items, part.links, part.out, part.busy.map(({ at }) => at), part.points.map(point => point.kind)], [[1, 2], 1, 2, [1, 2], ['comment']]);
	const tied = sectionOf({ ...graph, edges: [...graph.edges, [4, 1], [4, 3]] }, { architecture: 1 })!; assert.deepEqual([tied.out, tied.beside], [2, [{ section: { architecture: 0 }, name: 'Web shop', links: 2 }]]);
	assert.equal(sectionOf(graph, { architecture: 9 }), undefined); assert.equal(sectionOf(graph, { architecture: 0, group: 4 }), undefined);
});
