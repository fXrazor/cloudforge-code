/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixTask, inWords, pathInside, placeChecks, readChecks, rowSubject, type Check } from '../src/projectGraph/checks.ts';
import { fromGraphView, readProjectGraph } from '../src/projectGraph/projectGraphModel.ts';

const block = (architecture: number, address: string, line: number, end?: number) => ({ id: `${architecture}/${address}`, kind: 'block', title: address, address, path: 'main.tf', line, architecture, ...(end ? { end } : {}) });
const wrong = (severity: string, line: number, text: string, path = 'main.tf') => ({ severity, line, text, path });
const graph = readProjectGraph({
	stamp: 'x', leftOut: 0, edges: [],
	nodes: [block(0, 'azurerm_subnet.app', 1, 4), block(0, 'azurerm_subnet.web', 10, 14), block(1, 'azurerm_subnet.app', 1), { id: '0/variable.size', kind: 'value', title: 'variable.size', address: 'variable.size', path: 'variables.tf', line: 1, end: 3, architecture: 0 }],
	architectures: [
		{ architectureId: 'a', name: 'Shop', points: [{ kind: 'missing', text: 'azurerm_subnet.web refers to var.y, which does not exist', about: [1] }], checks: [wrong('warning', 3, 'Open to everybody'), wrong('error', 7, 'Written twice'), wrong('warning', 12, 'A Terraform reference could not be resolved statically.'), wrong('info', 1, 'Only a remark')] },
		{ architectureId: 'b', name: 'Bank', points: [] }, { architectureId: 'c', name: 'Lake', points: [], checks: [] }
	]
})!;
const live: Check[] = [
	{ architectureId: 'a', level: 'warning', text: 'Open to everybody', path: 'main.tf', line: 3, address: 'azurerm_subnet.app', resourceId: 'node-1' },
	{ architectureId: 'a', level: 'error', text: 'No such size', path: 'variables.tf', line: 2, source: 'CloudForge (TFLint)' }, { architectureId: 'gone', level: 'error', text: 'x' }
];

test('each error and warning goes to its block, once, and the worst counts', () => {
	const { all, worst, unchecked } = placeChecks(graph, live);
	assert.deepEqual(all.map(check => [check.level, check.text, check.at]), [['error', 'Written twice', undefined], ['error', 'azurerm_subnet.web refers to var.y, which does not exist', 1], ['error', 'No such size', 3], ['warning', 'Open to everybody', 0]], 'line 7 is between two blocks, and what is missing is named once');
	assert.equal(all.at(-1)!.resourceId, 'node-1', 'the desktop knows the form too');
	assert.deepEqual([...worst], [[1, 'error'], [3, 'error'], [0, 'warning']]);
	assert.deepEqual(unchecked, [1]); assert.deepEqual(placeChecks(graph, live, 'b').unchecked, []); assert.equal(inWords(all), '3 errors, 1 warning'); assert.equal(inWords([]), '');
	assert.equal(new Set(all.map(check => check.id)).size, all.length);
});

test('an older service sends no last line, and then the last block before the line counts', () => {
	assert.equal(placeChecks(graph, [{ architectureId: 'b', level: 'error', text: 'x', path: 'Main.tf', line: 90 }]).all.find(check => check.architecture === 1)?.at, 2);
	assert.equal(readChecks(undefined, 'a'), undefined); assert.deepEqual(readChecks([{ level: 'error' }, 'x', { level: 'info', text: 'x', architectureId: 'a' }]), []);
});

test('a row of the Problems view is read back', () => {
	assert.deepEqual(rowSubject('azurerm_subnet.app › address_prefixes'), { address: 'azurerm_subnet.app', field: 'address_prefixes' });
	assert.deepEqual(rowSubject('DESIGN_CHECK · azurerm_subnet.app'), { address: 'azurerm_subnet.app' }); assert.deepEqual(rowSubject('network'), {});
	assert.equal(pathInside('/C:/Projects/Shop', '/c:/projects/shop/modules/net/main.tf'), 'modules/net/main.tf'); assert.equal(pathInside('/p/shop', '/p/shop-2/main.tf'), undefined); assert.equal(pathInside('/p/shop', '/p/shop/.terraform/x.tf'), undefined);
});

test('an agent gets the place and the text of what is wrong', () => {
	const task = fixTask(placeChecks(graph, live).all); assert.match(task, /Errors:\n- main\.tf:7: Written twice\n/); assert.match(task, /Warnings:\n- main\.tf:3, azurerm_subnet\.app: Open to everybody$/); assert.equal(fixTask([]), '');
	assert.match(fixTask(Array.from({ length: 30 }, (_, at) => ({ architectureId: 'a', level: 'error' as const, text: `No ${at}` }))), /- and 5 more$/);
	assert.deepEqual(fromGraphView({ type: 'fix', architectureId: 'a', level: 'info', id: 'x' }), { type: 'fix', architectureId: 'a', id: 'x' }); assert.deepEqual(fromGraphView({ type: 'check', id: 'x' }), { type: 'check', id: 'x', form: false }); assert.equal(fromGraphView({ type: 'check', id: '' }), undefined);
});
