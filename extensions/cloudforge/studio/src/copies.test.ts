/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// `count = 5` is one block and five machines, and the canvas shows five.

import assert from 'node:assert/strict';
import test from 'node:test';
import { agentOnCanvas } from './agentCanvas.ts';
import { boardProblems } from './boardQuality.ts';
import { designCanvasNodes } from './canvasProjection.ts';
import { componentBoxes } from './components.ts';
import { copiesOf, copyNames, SHOWN } from './copies.ts';
import { hclValue } from './hclValue.ts';
import type { Architecture, Resource } from './model.ts';
import type { ResourceNodeType } from './ResourceNode.tsx';
import { hydrateResourceValues, type FileResourceValues, type FileValue } from './resourceValues.ts';
import { makeRoomForCopies, projectGraphSnapshotToArchitecture } from './serviceAdapter.ts';
import type { HostGraphSnapshot } from './webviewBridge.ts';

const variables = [
	{ id: 'a', name: 'machines', type: 'number', defaultValue: 5 }, { id: 'b', name: 'prefix', type: 'string', value: 'shop' }, { id: 'c', name: 'on', type: 'bool', defaultValue: false },
	{ id: 'd', name: 'zones', type: 'list(string)', defaultValue: ['b', 'a', 'b'] }, { id: 'e', name: 'secret', type: 'number', sensitive: true, defaultValue: 3 },
] as unknown as NonNullable<Architecture['variables']>;

test('an expression is worked out when it only depends on known variables, and never guessed', () => {
	const value = (text: string, names?: Record<string, never>) => hclValue(text, { variables, names });
	for (const [text, wanted] of [
		['5', 5], ['var.machines', 5], ['var.machines * 2 - 1', 9], ['(1 + 2) * 3', 9], ['var.on ? 3 : 0', 0], ['var.machines > 3 && !var.on ? 2 : aws_vpc.x.id', 2], ['length(var.zones)', 3],
		['length(toset(var.zones))', 2], ['toset(["a", "b", "a"])', ['a', 'b']], ['{ web = 1, "db" = { size = 2 } }', { web: 1, db: { size: 2 } }], ['{ web = { size = 2 } }.web.size', 2], ['[for name in ["a", "b"] : upper(name)]', ['A', 'B']],
		['{ for index, name in ["x", "y"] : name => index if index > 0 }', { y: 1 }], ['"${var.prefix}-${format("%02d", 3)}"', 'shop-03'], ['"a $${b}"', 'a ${b}'], ['max(1, 2, 3)', 3], ['"x" == "x"', true], ['range(3)', [0, 1, 2]], ['length("a}\\"b")', 4],
	] as const) { assert.deepEqual(value(text), wanted, text); }
	for (const text of ['local.machines', 'var.missing', 'var.secret', 'aws_vpc.x.id', 'timestamp()', '1 +', '"a', '5 6', 'length(5)', 'var.on ? 1 : local.x', '"%{ if true }a%{ endif }"', '1 / 0', '['.repeat(5000), '{ a = }', 'range(1, 99999999)']) { assert.equal(value(text), undefined, text.slice(0, 40)); }
});

const block = (type: string, name: string, more: Partial<Resource> = {}): Resource => ({ id: type + '.' + name, kind: 'generic', provider: 'azure', name, terraformName: name, region: '', settings: {}, blocks: [], catalogue: { type, label: type, service: '', category: '', icon: '', fields: [] }, positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } }, ...more });
const named = (expression: string) => ({ terraformExtras: { attrs: { name: { $expr: expression } }, blocks: [] } });
const vm = (more: Partial<Resource>) => block('azurerm_linux_virtual_machine', 'az104_vm2', more);

test('every copy has the name it gets in the cloud', () => {
	const names = (more: Partial<Resource>) => copyNames(vm(more), { variables });
	assert.deepEqual(names({ meta: { count: '5' }, ...named('"az104-vm2-${count.index + 1}"') }), ['az104-vm2-1', 'az104-vm2-2', 'az104-vm2-3', 'az104-vm2-4', 'az104-vm2-5']);
	assert.deepEqual(names({ meta: { forEach: 'toset(["web", "api"])' }, ...named('"vm-${each.key}"') }), ['vm-api', 'vm-web']);
	assert.deepEqual(names({ meta: { forEach: '{ web = { label = "front" } }' }, ...named('"vm-${each.value.label}"') }), ['vm-front']);
	assert.deepEqual(names({ meta: { count: '2' }, ...named('"vm-${random_id.x.hex}-${count.index}"') }), ['az104_vm2[0]', 'az104_vm2[1]'], 'a name that is not known yet');
	assert.deepEqual(names({ meta: { count: '2' }, name: 'vm-same' }), ['vm-same[0]', 'vm-same[1]'], 'all copies have one name');
	assert.deepEqual([copiesOf(vm({}), undefined), copiesOf(vm({ meta: { count: '1' } }), undefined)], [undefined, undefined]);
	assert.deepEqual([copiesOf(vm({ meta: { count: 'local.n' } }), undefined)?.total, copiesOf(vm({ meta: { count: 'var.on ? 1 : 0' } }), { variables })?.total], [undefined, 0]);
});

const literal = (value: unknown): FileValue => ({ kind: 'literal', value }) as FileValue; const expression = (text: string): FileValue => ({ kind: 'expression', text }) as FileValue;
const nodes = [['node-1', 'azurerm_resource_group', 'rg'], ['node-2', 'azurerm_virtual_network', 'net'], ['node-3', 'azurerm_subnet', 'app'], ['node-4', 'azurerm_network_interface', 'nic'], ['node-5', 'azurerm_linux_virtual_machine', 'vm'], ['node-6', 'azurerm_public_ip', 'ip'], ['node-7', 'azurerm_network_security_group', 'nsg']] as const;
const graph = (wanted: readonly string[] = nodes.map(node => node[0])) => ({
	workspaceId: 'w', architectureId: 'a', architectureName: 'A', sourceRevision: 'a'.repeat(64), status: 'complete', diagnostics: [],
	nodes: nodes.filter(node => wanted.includes(node[0])).map(([id, resourceType, name]) => ({ id, kind: 'resource', resourceType, name, label: name, hasSource: true })),
	edges: ([['node-1', 'node-2'], ['node-2', 'node-3'], ['node-3', 'node-4'], ['node-4', 'node-5'], ['node-1', 'node-6'], ['node-1', 'node-7'], ['node-1', 'node-5'], ['node-1', 'node-4']] as const).filter(edge => edge.every(id => wanted.includes(id))).map(([fromId, toId]) => ({ fromId, toId, kind: 'reference' })),
}) as unknown as HostGraphSnapshot;
const values = (count: number): FileResourceValues[] => ['azurerm_network_interface.nic', 'azurerm_linux_virtual_machine.vm'].map(address => ({ address, attributes: { count: literal(count), name: expression('"' + address.split('.')[1] + '-${count.index + 1}"') }, blocks: [] }) as unknown as FileResourceValues);

test('five machines are five icons with their names, in the order of the design and with nothing on top of each other', () => {
	const projected = projectGraphSnapshotToArchitecture(graph());
	const five = makeRoomForCopies(hydrateResourceValues(projected.architecture, graph(), values(5)), projected.architecture, projected.unplaced, true);
	assert.deepEqual(boardProblems(five), []);
	const drawn = designCanvasNodes(five, 'visual', []).filter((node): node is ResourceNodeType => node.type === 'resource');
	const machine = drawn.find(node => node.data.resource.name.includes('vm') || node.data.resource.terraformName === 'vm')!;
	assert.deepEqual(machine.data.copies?.copies.map(copy => copy.name), ['vm-1', 'vm-2', 'vm-3', 'vm-4', 'vm-5']);
	assert.equal(machine.data.copies?.text, '×5'); assert.match(machine.ariaLabel!, /5 copies/);
	const box = (name: string) => componentBoxes(five).find(item => item.id === five.resources.find(resource => resource.terraformName === name)!.id)!;
	assert.ok(box('vm').height > 400 && box('nic').y === box('vm').y, 'machine n stands beside its network card n');
	assert.ok(box('app').y + box('app').height > box('vm').y + box('vm').height + 40, 'the subnet holds all of them');
	const seen = agentOnCanvas(five, { agent: 'a', request: { op: 'look', words: 'virtual_machine' } }, { makeId: () => 'x' } as never).answer.elements as { copies?: number }[];
	assert.equal(seen[0].copies, 5, 'an agent that looks sees the number too');
});

test('a change of the number moves only that block, and only when its copies would lie on something', () => {
	const projected = projectGraphSnapshotToArchitecture(graph());
	const one = hydrateResourceValues(projected.architecture, graph(), values(1)); const places = (architecture: Architecture) => new Map(architecture.resources.map(resource => [resource.terraformName, resource.positions.visual]));
	const two = makeRoomForCopies(hydrateResourceValues(one, graph(), values(5), [], { resources: values(1), variables: [] }), one, new Set());
	assert.deepEqual(boardProblems(two).filter(problem => ['node-4', 'node-5'].includes(problem.id) || ['node-4', 'node-5'].includes(problem.with)), []);
	for (const name of ['rg', 'net', 'app', 'ip', 'nsg']) { assert.deepEqual(places(two).get(name), places(one).get(name), name); }
	assert.equal(makeRoomForCopies(two, two, new Set()), two);
});

test('many copies are drawn up to a dozen, with the real number beside them', () => {
	const many = vm({ meta: { count: '40' } });
	assert.deepEqual([copiesOf(many, undefined)?.total, copyNames(many, undefined).length], [40, SHOWN]);
	assert.ok(componentBoxes({ name: 'x', resources: [many], items: [], connections: [] } as unknown as Architecture)[0].width > 300);
});
