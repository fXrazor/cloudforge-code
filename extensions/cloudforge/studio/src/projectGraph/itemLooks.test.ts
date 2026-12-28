/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { placeChecks } from '../../../src/projectGraph/checks.ts';
import { firstChoice, readProjectGraph, type Colouring } from '../../../src/projectGraph/projectGraphModel.ts';
import { tone } from '../documents/graphPainter.ts';
import { itemLooks } from './itemLooks.ts';

const block = (architecture: number, address: string, more = {}) => ({ id: `${architecture}/${address}`, kind: 'block', title: address, address, path: 'main.tf', line: 1, architecture, ...more });
const graph = readProjectGraph({
	stamp: '0123456789abcdef', leftOut: 0, edges: [],
	nodes: [block(0, 'azurerm_virtual_network.hub', { group: 0, changed: { at: '2026-12-27T10:00:00Z', who: 'CloudForge Otter', what: 'x' } }), block(0, 'azurerm_storage_account.logs'), block(1, 'aws_instance.web'), block(1, 'data.aws_vpc.main'), block(1, 'module.net'), { id: 'project:docs/Why.md', kind: 'page', title: 'Why', path: 'docs/Why.md', line: 1 }],
	architectures: [{ architectureId: 'a', name: 'Web shop', groups: ['azurerm_virtual_network.hub'], points: [{ kind: 'comment', text: 'x', about: [0] }] }, { architectureId: 'b', name: 'Bank' }]
})!;
const look = (colours: Colouring, at: number, architecture = '') => itemLooks(graph, { ...firstChoice, colours, architecture })(at); const label = (...args: Parameters<typeof look>) => look(...args).label;

const light = (colour: string) => { const [r, g, b] = [1, 3, 5].map(at => Number.parseInt(colour.slice(at, at + 2), 16) / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
const contrast = (a: string, b: string) => { const [low, high] = [light(a), light(b)].sort((one, two) => one - two); return (high + .05) / (low + .05); };

test('each block has the colour of its kind of service, whichever the cloud', () => {
	assert.deepEqual([0, 1, 2, 3, 4, 5].map(at => label('service', at)), ['Network', 'Data and storage', 'Compute', 'Network', 'Module', 'Page']);
	assert.deepEqual([0, 3, 4, 5].map(at => label('kind', at)), ['Resource', 'Read from the cloud', 'Module', 'Page']);
});
test('the other colours say what they stand for', () => {
	assert.deepEqual([label('part', 0), label('part', 0, 'a'), label('part', 1)], ['Web shop: virtual_network.hub', 'virtual_network.hub', 'In no part']); assert.deepEqual([label('agent', 0), label('agent', 1)], ['CloudForge Otter', 'Not known']);
	assert.deepEqual([label('architecture', 2), label('architecture', 5)], ['Bank', 'Whole project']); assert.deepEqual([label('open', 0), label('open', 1)], ['Something is open', 'Nothing open']);
});
test('the colours of errors and warnings can be told apart, and nothing found is not the same as not checked', () => {
	const found = itemLooks(graph, { ...firstChoice, colours: 'checks' }, placeChecks(graph, [{ architectureId: 'a', level: 'warning', text: 'x', address: 'azurerm_storage_account.logs' }, { architectureId: 'a', level: 'error', text: 'y', address: 'azurerm_virtual_network.hub' }]));
	assert.deepEqual([0, 1, 2, 5].map(at => found(at).label), ['Has an error', 'Has a warning', 'Not checked', 'Nothing found']); for (const colour of [found(0).colour, found(1).colour]) { assert.ok(contrast(colour, '#fcfdff') >= 2.9 && contrast(colour, '#13141c') >= 2.9, colour); }
});
test('the sign of a page says its type, and its colour that it is a page', () => {
	const pages = readProjectGraph({ stamp: '0123456789abcdef', leftOut: 0, edges: [], architectures: [], nodes: ['docs/decisions/a.md', 'docs/runbooks/b.md', 'docs/notes/permanent/c.md', 'docs/Why.md'].map(path => ({ id: path, kind: 'page', title: path, path, line: 1 })) })!;
	const looks = itemLooks(pages, firstChoice); assert.deepEqual([0, 1, 2, 3].map(at => looks(at).glyph), ['decision', 'runbook', 'idea', 'page']); assert.equal(new Set([0, 1, 2, 3].map(at => looks(at).colour)).size, 1);
});
test('a page is a sheet of paper in every colouring', () => { for (const colours of ['service', 'kind', 'architecture', 'part', 'agent', 'open', 'checks'] as const) { assert.equal(look(colours, 5).sheet, true, colours); assert.equal(look(colours, 0).sheet, undefined, colours); } });
test('each colour can be seen on a light and on a dark page', () => {
	const types = ['azurerm_virtual_network', 'azurerm_linux_virtual_machine', 'azurerm_service_plan', 'azurerm_storage_account', 'azurerm_key_vault', 'azurerm_role_assignment', 'azurerm_monitor_metric_alert', 'azurerm_resource_group', 'azurerm_unheard_of', 'module.x', 'variable.x'];
	const all = readProjectGraph({ stamp: '0123456789abcdef', leftOut: 0, edges: [], architectures: Array.from({ length: 12 }, (_, at) => ({ architectureId: String(at), name: String(at) })), nodes: Array.from({ length: 12 }, (_, at) => block(at, `${types[at % types.length]}${types[at % types.length].includes('.') ? '' : '.x'}`)) })!;
	for (const colours of ['service', 'kind', 'architecture', 'open'] as const) { const looks = itemLooks(all, { ...firstChoice, colours }); all.items.forEach((_, at) => { const { colour, label } = looks(at); assert.ok(contrast(colour, '#fcfdff') >= 2.9, `${label} ${colour} on light: ${contrast(colour, '#fcfdff')}`); assert.ok(contrast(tone(colour, true), '#1a1b26') >= 3, `${label} ${colour} on dark`); }); }
});
