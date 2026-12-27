/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { blockItem } from './blocks.ts';
import { test } from 'node:test';
import { abilityGraph, canvasAbilities, elementKinds, findAbilities } from './canvasAbilities.ts';
import { canvasQuestion, commentTarget } from './canvasAsk.ts';
import { drawingPins } from './canvasComments.ts';
import { applyEdits, colourValue, missingAbilities, providerOfType, typesIn, type EditSetup } from './canvasEdits.ts';
import { papersEdits } from '../../src/aiStudio/designPapers.ts';
import type { CanvasCommand } from './canvasOperations.ts';
import { componentBoxes } from './components.ts';
import { linkedFiles } from './projectPages.ts';
import { ensureTypes } from './cloudlab-core/catalog/index.ts';
import { sampleArchitecture } from './fixture.ts';
import { mindMapItems, mindTemplates } from './mindMap.ts';
import type { Action, Architecture, BoardItem, CatalogueEntry } from './model.ts';
import { newSwimlanes } from './swimlanes.ts';

const sample = sampleArchitecture();
const at = (x: number, y: number) => ({ visual: { x, y }, technical: { x, y } });
const drawing = (id: string, kind: BoardItem['kind'], text: string, x: number, more: Partial<BoardItem> = {}): BoardItem => ({ id, kind, text, width: 160, height: 100, positions: at(x, 2000), members: [], ...more });
function setup(target?: string): EditSetup {
	let next = 0; const entry: CatalogueEntry = { type: 'azurerm_storage_account', label: 'Storage account', service: 'Storage', category: 'Storage', icon: 'storage.svg', fields: [{ name: 'account_tier', type: 'string', required: true, options: ['Standard', 'Premium'] }] };
	return { target, makeId: () => 'new-' + ++next, catalogue: type => type === entry.type ? { entry, provider: 'azure' } : undefined, regions: () => ({ names: ['UK South', 'West Europe'] }), hosted: false };
}
function design(): Architecture {
	const architecture = structuredClone(sample); let next = 0; const id = () => 'mind-' + ++next; const mind = mindMapItems(mindTemplates[0], { x: 0, y: 4000 }, id); const card = architecture.resources.find(item => item.name === 'nic-application')!; card.positions = at(card.positions.visual.x, card.positions.visual.y + 30); mind[0] = { ...mind[0], text: 'Main idea' }; const [first, second] = mind.filter(item => item.mind?.parent === mind[0].id); first.text = 'Cost'; second.text = 'Risks';
	return { ...architecture, items: [...architecture.items, drawing('s1', 'shape', 'Load test', 0, { shape: 'rectangle' }), drawing('s2', 'shape', 'Release', 400, { shape: 'rectangle', height: 160 }), { ...blockItem('storage', 'b1', { x: 0, y: 5200 }, 'Uploads') }, drawing('n1', 'note', 'Check the size', 800), drawing('f1', 'frame', 'Application', 1200, { width: 600, height: 400, members: ['s1'] }), { ...drawing('l1', 'frame', 'Swimlanes', 3000), ...newSwimlanes('rows') }, ...mind] };
}
const vm = sample.resources.find(item => item.name === 'vm-application')!.id; const nic = sample.resources.find(item => item.name === 'nic-application')!.id;
const resource = (architecture: Architecture, name: string) => architecture.resources.find(item => item.name === name)!;

test('every ability has code, and every edit of the canvas is an ability or is left out on purpose', () => {
	assert.deepEqual(missingAbilities(), []); assert.equal(new Set(canvasAbilities.map(item => item.id)).size, canvasAbilities.length);
	const commands: Record<CanvasCommand['kind'], string> = {
		move: 'move', style: 'style', tag: 'tag', lock: 'lock', delete: 'delete', group: 'group', ungroup: 'group', arrange: 'layer', duplicate: 'duplicate', resize: 'match_size', rotate: 'rotate', frameSelection: 'add_frame', fitFrame: 'fit_frame', convertItem: 'change_shape', spawnConnected: 'add_shape', slide: 'slide', containerStyle: 'box_or_icon', lanes: 'edit_lane', kanban: 'edit_board', insertOnLine: 'insert_on_line', table: 'edit_table', relate: 'edit_table', relation: 'edit_table', schema: 'write_schema', tidyTables: 'tidy_tables', layOut: 'lay_out', doc: 'write_page', mind: 'mind_layout', addItems: 'add_note',
		cutInk: '-the eraser follows a hand', makeRoom: '-only offered when copies lie on something; an agent has lay_out', kanbanTake: '-notes dropped on a board by hand', kanbanOut: '-a card dragged off a board by hand'
	};
	const actions: Record<Action['type'], string> = {
		placeResource: 'put_in', resizeContainer: 'resize', canvas: 'move', resizeResource: 'resize', bindResourceRef: 'refer', updateConnection: 'line', reverseConnection: 'line', deleteConnection: 'disconnect', connectEndpoints: 'connect', connect: 'connect', update: 'set', move: 'move', add: 'add_resource', delete: 'delete', addItem: 'add_shape', addConnectedItem: 'connect', updateItem: 'rename', moveItem: 'move', resizeItem: 'resize', deleteItem: 'delete', renameArchitecture: 'rename', insert: 'duplicate',
		useInheritance: '-a choice made in the form', settleContainer: '-a person decides, in Problems', bindVariable: '-variables are not part of the drawing', setListEntries: '-lists are edited in the form', styleDependency: '-lines that Terraform makes', makeReal: 'make_real', setViews: '-which part of the design a person looks at', moveConnection: '-lines with no element at either end have no name', reconnectConnection: '-disconnect, then connect',
		applyResourceCode: '-edits of the code itself', mergeArchitecture: '-project files', applyContent: '-how these edits are applied', importVariables: '-variables', addVariables: '-variables', saveVariable: '-variables', deleteVariable: '-variables', saveOutput: '-outputs', deleteOutput: '-outputs', setDefaultRegion: '-project settings', resolveSourceConflicts: '-a choice between the file and the canvas',
		undo: '-a person decides', redo: '-a person decides', replace: '-opening a design', jumpTo: '-a person decides', dropSteps: '-a person decides', clearSteps: '-a person decides', rebase: '-live refresh', pageText: '-the text of a project page as its file has it'
	};
	const known = new Set(canvasAbilities.map(item => item.id)); for (const [edit, id] of Object.entries({ ...commands, ...actions })) { assert.ok(id.startsWith('-') || known.has(id), edit); }
});

test('the example of every ability works', async () => {
	await ensureTypes(['azurerm_linux_virtual_machine', 'azurerm_network_interface', 'azurerm_storage_account', 'azurerm_virtual_network', 'azurerm_resource_group', 'azurerm_subnet']).catch(() => undefined);
	const targets: Record<string, string> = { connect: nic, tag: 'n1', style: 's1', change_shape: 's1', rotate: 's1', mind_layout: '', rename: nic, move: nic, put_in: 's1', resize: 's1', make_real: 'b1' };
	for (const item of canvasAbilities) {
		const start = item.id === 'edit_board' ? applyEdits(design(), [canvasAbilities.find(other => other.id === 'add_board')!.example], setup(vm)).architecture : /^(?:edit_table|tidy_tables)$/.test(item.id) ? applyEdits(design(), [canvasAbilities.find(other => other.id === 'write_schema')!.example, { do: 'move', on: 'orders', down: 900 }], setup(vm)).architecture : design(); const before = item.id === 'refer' || !/^(?:line|disconnect|insert_on_line)$/.test(item.id) ? start : applyEdits(start, [{ do: 'connect', from: nic, to: vm }], setup()).architecture;
		const target = targets[item.id] ?? (/^(?:line|disconnect|insert_on_line)$/.test(item.id) ? nic : vm);
		const result = applyEdits(before, [item.example], setup(target)); assert.deepEqual(result.problems, [], item.id); assert.notEqual(result.architecture, before, item.id); assert.ok(result.lines.length, item.id); assert.equal(result.lines.some(line => line.terraform), !!item.terraform && item.id !== 'put_in', item.id + ' says whether Terraform changes');
	}
});

test('database tables: drawn from DBML or SQL, changed one column at a time, and told to the model', () => {
	const run = (architecture: Architecture, ...edits: unknown[]) => { const result = applyEdits(architecture, edits, setup()); assert.deepEqual(result.problems, []); return result; }; const table = (architecture: Architecture, name: string) => architecture.items.find(item => item.text === name)!; const names = (architecture: Architecture, name: string) => table(architecture, name).table!.columns.map(entry => entry.name).join();
	const first = run(design(), { do: 'write_schema', schema: 'CREATE TABLE customers (id serial PRIMARY KEY, email text NOT NULL); CREATE TABLE orders (id serial PRIMARY KEY, customer_id int NOT NULL REFERENCES customers(id));' }); assert.match(first.lines[0].text, /Draw 2 tables: customers and orders/); assert.equal(first.architecture.connections.filter(line => line.relation).length, 1);
	// A new table may point at one that is only on the canvas, and a table that is named again is changed where it stands.
	const next = run(first.architecture, { do: 'write_schema', schema: 'Table orders {\n id int [pk]\n customer_id int [not null, ref: > customers.id]\n total numeric\n}\nTable lines {\n id int [pk]\n order_id int [ref: > orders.id]\n}' }); assert.match(next.lines[0].text, /Draw 1 table: lines and change 1 table/); assert.equal(table(next.architecture, 'orders').id, table(first.architecture, 'orders').id); assert.deepEqual(table(next.architecture, 'orders').positions, table(first.architecture, 'orders').positions); assert.ok(table(next.architecture, 'customers')); assert.equal(next.architecture.connections.filter(line => line.relation).length, 2);
	const edited = run(next.architecture, { do: 'edit_table', on: 'lines', change: 'add column', column: 'product', type: 'text', rules: 'not null' }, { do: 'edit_table', on: 'orders', change: 'change column', column: 'total', to: 'amount', type: 'numeric(10,2)' }, { do: 'edit_table', on: 'lines', change: 'add column', column: 'customer_id', points_at: 'customers.id', on_delete: 'cascade' }, { do: 'edit_table', on: 'orders', change: 'change column', column: 'customer_id', points_at: 'nothing' }, { do: 'edit_table', on: 'customers', change: 'change table', note: 'People who buy', colour: 'green' }).architecture;
	assert.equal(names(edited, 'lines'), 'id,order_id,product,customer_id'); assert.equal(names(edited, 'orders'), 'id,customer_id,amount'); assert.deepEqual(edited.connections.flatMap(line => line.relation?.onDelete ?? []), ['cascade']); assert.equal(edited.connections.filter(line => line.relation).length, 2);
	const wrong = applyEdits(edited, [{ do: 'edit_table', on: 'orders', change: 'delete column', column: 'nope' }, { do: 'edit_table', on: 'orders', change: 'change column', column: 'customer_id', points_at: 'shops.id' }, { do: 'write_schema', schema: 'hello' }, { do: 'write_schema', schema: 'Table a {\n id int [ref: > missing.id]\n}' }], setup()).problems; assert.match(wrong[0], /There is no column “nope”\. The columns are id, customer_id and amount/); assert.match(wrong[1], /There is no “shops\.id”/); assert.match(wrong[2], /No tables could be read/); assert.match(wrong[3], /missing/);
	const question = canvasQuestion(edited, { target: table(edited, 'orders').id, text: 'Which index is missing?' }); assert.match(question, /as DBML:\nTable customers/); assert.match(question, /amount numeric\(10,2\)/); assert.match(question, /edit_table: /); assert.doesNotMatch(canvasQuestion(edited, { target: vm, text: 'Make it bigger' }), /as DBML/);
});

test('what a comment asks for: a new name, a line to a named element, and a reference', () => {
	const result = applyEdits(design(), [{ do: 'rename', on: 'this', to: 'nic-web' }, { do: 'connect', from: 'this', to: '"vm-application"', label: 'attached' }, { do: 'add_note', text: 'Ask Sam', near: 'this', as: 'reminder' }, { do: 'connect', from: 'reminder', to: 'azurerm_linux_virtual_machine.vm-application' }], setup(nic));
	assert.deepEqual(result.problems, []); assert.equal(result.architecture.resources.find(item => item.id === nic)!.name, 'nic-web'); assert.equal(result.architecture.connections.length, sample.connections.length + 2);
	assert.match(result.lines[0].text, /Rename “nic-application” to “nic-web”/); assert.equal(result.lines[1].terraform, undefined);
});

test('a name that fits nothing or two things is reported, not guessed, and a failed edit leaves nothing behind', () => {
	const start = design(); start.items.push(drawing('s3', 'shape', 'Release', 3000));
	const result = applyEdits(start, [{ do: 'connect', from: 'this', to: 'vm-missing' }, { do: 'delete', on: 'Release' }, { do: 'explode' }, { do: 'rename', on: 'vm-app', to: 'x' }, null, { do: 'region', on: ['vm-application', 's1'], region: 'West Europe' }], setup(nic));
	assert.equal(result.lines.length, 0); assert.equal(result.architecture, start); assert.match(result.problems[0], /Edit 1 \(connect\): Nothing here is called “vm-missing”/); assert.match(result.problems[1], /More than one element is called “Release”: s2, s3/); assert.match(result.problems[2], /not something the canvas can do/); assert.match(result.problems[3], /closest are vm-application/);
	assert.match(applyEdits(design(), [{ do: 'rename', on: 'this', to: 'x' }], setup()).problems[0], /No element is selected/);
});

test('settings are checked: secrets, variables, expressions and unknown names are refused', async () => {
	await ensureTypes(['azurerm_linux_virtual_machine']).catch(() => undefined);
	const run = (setting: string, value: unknown, change?: (architecture: Architecture) => void) => { const start = design(); change?.(start); return applyEdits(start, [{ do: 'set', on: 'this', setting, value }], setup(vm)); };
	assert.equal(resource(run('size', 'Standard_B2s').architecture, 'vm-application').settings.Size, 'Standard_B2s');
	assert.match(run('admin_password', 'hunter2').problems[0], /secret/); assert.match(run('size', '${file("x")}').problems[0], /plain value/); assert.match(run('colour', 'red').problems[0], /no setting called/);
	assert.match(run('size', 'Standard_B2s', start => { resource(start, 'vm-application').fieldBindings = { '["setting","Size"]': { variableId: 'v' } as never }; }).problems[0], /comes from a variable/);
	assert.match(run('location', 'Atlantis').problems[0], /not a region/); assert.match(run('location', 'westeurope').lines[0].text, /West Europe/);
});

test('locked elements stay as they are', () => {
	const start = design(); resource(start, 'vm-application').canvasLocked = true;
	for (const edit of [{ do: 'rename', on: 'this', to: 'x' }, { do: 'delete', on: 'this' }, { do: 'move', on: 'this', right: 40 }, { do: 'set', on: 'this', setting: 'size', value: 'Standard_B2s' }]) { const result = applyEdits(start, [edit], setup(vm)); assert.equal(result.architecture, start, edit.do); assert.match(result.problems[0], /locked/); }
});

test('new elements do not land on what is there', () => {
	const result = applyEdits(design(), Array.from({ length: 6 }, (_, index) => ({ do: 'add_shape', shape: 'rectangle', text: 'Step ' + index, near: 's1', side: index % 2 ? 'below' : 'right' })), setup()); assert.deepEqual(result.problems, []);
	const boxes = result.architecture.items.filter(item => item.kind === 'shape' && item.positions.visual.y >= 1500 && item.positions.visual.y < 3500).map(item => ({ ...item.positions.visual, width: item.width, height: item.height }));
	for (const [index, a] of boxes.entries()) { for (const b of boxes.slice(index + 1)) { assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y); } }
});

test('the map is a graph whose links all lead somewhere, and a request finds what it is about', () => {
	const graph = abilityGraph(); const ids = new Set(graph.nodes.map(node => node.id)); assert.ok(graph.links.every(link => ids.has(link.source) && ids.has(link.target))); assert.equal(graph.nodes.length, canvasAbilities.length + Object.keys(elementKinds).length);
	for (const [request, id] of [['change the name here', 'rename'], ['make this connect to the vm "web"', 'connect'], ['write a runbook for this', 'write_page'], ['make the arrow dashed', 'line'], ['put it inside the subnet', 'put_in'], ['make it yellow with bold text', 'style'], ['add a storage account next to this', 'add_resource'], ['change the size to Standard_B2s', 'set']]) { assert.ok(findAbilities(request, 'resource').slice(0, 5).some(item => item.id === id), request); }
	assert.equal(colourValue('light blue', 'fill'), '#d0ebff'); assert.equal(colourValue('#abc', 'line'), '#aabbcc'); assert.equal(colourValue('url(x)', 'fill'), undefined);
	assert.deepEqual(typesIn([{ do: 'add_resource', type: 'azurerm_subnet' }, { do: 'add_resource', type: '../x' }, null]), ['azurerm_subnet']); assert.equal(providerOfType('google_storage_bucket'), 'gcp');
});

test('the question to the model names the elements and settings, and never sends the values of settings', () => {
	const start = design(); const web = resource(start, 'vm-application'); web.settings.admin_password = 'hunter2'; web.settings.computer_name = 'private-host'; web.doc = { kind: 'note', body: 'Restart weekly.' };
	const question = canvasQuestion(start, { target: nic, text: 'connect this to @vm-application and rename it', thread: [{ author: 'user', text: 'Hello' }, { author: 'Codex', text: 'Hi' }], failed: { edits: [{ do: 'connect' }], problems: ['Edit 1: “to” is missing.'] } });
	assert.match(question, /Commented element \("this"\): azurerm_network_interface\.nic-application/); assert.match(question, /@vm-application is azurerm_linux_virtual_machine\.vm-application/); assert.match(question, /connect: Draws a line/); assert.match(question, /rename: /); assert.match(question, /“to” is missing/); assert.match(question, /You: Hi/);
	for (const secret of ['hunter2', 'private-host', 'labadmin', '10.20.0.0', 'admin_password', 'Restart weekly']) { assert.ok(!question.includes(secret), secret); }
	const large = design(); for (let at = 0; at < 900; at++) { large.items.push(drawing('big-' + at, 'shape', 'A drawing with quite a long name, number ' + at + ' ' + 'x'.repeat(200), at)); } const long = canvasQuestion(large, { target: nic, text: 'rename this' }); assert.ok(long.length <= 58_000); assert.match(long, /Comment: rename this/); assert.match(long, /Edits you can use/);
	assert.equal(commentTarget(start, 's1'), 'canvas:s1'); assert.equal(commentTarget(start, nic), 'azurerm_network_interface.nic-application'); assert.equal(drawingPins({ items: [{ id: 'c1', target: 'canvas:s1', text: 'x', severity: 'info', author: 'user', createdAt: '', replies: 0, edits: [{}] }] }).get('s1')?.count, 1);
});

test('a card can show a page of the project, and pages with their diagram go beside the design without covering it', () => {
	const filed = ['How the shop works', 'Restore the database'].map((title, at) => ({ title, body: 'x', path: `docs/${title}.md`, file: `docs/${title}.md`, kind: at ? 'runbook' : 'note', state: 'new' as const }));
	const before = design(); const result = applyEdits(before, papersEdits(filed, 'flowchart LR\n  A[Visitor] -->|HTTPS| B[Gateway]\n  B --> C[Web app]\n  C -->|private link| D[(Database)]'), setup());
	assert.deepEqual(result.problems, []); assert.deepEqual(linkedFiles(result.architecture), filed.map(page => page.file)); assert.ok(result.lines.every(line => !line.terraform));
	const cards = result.architecture.items.filter(item => item.doc?.file); assert.deepEqual(cards.map(card => [card.text, card.doc!.body]), filed.map(page => [page.title, '']));
	assert.deepEqual([...result.touched].slice(0, 2), cards.map(card => card.id), 'the cards come first, in the order of the pages');
	const boxes = componentBoxes(result.architecture); const mine = boxes.filter(box => result.touched.includes(box.id)); const apart = (one: typeof boxes[number], other: typeof boxes[number]) => one.x >= other.x + other.width || other.x >= one.x + one.width || one.y >= other.y + other.height || other.y >= one.y + one.height;
	assert.ok(mine.length >= 6); for (const box of mine) { for (const other of boxes) { assert.ok(other.id === box.id || apart(box, other), `${box.id} covers ${other.id}`); } }
	assert.equal(applyEdits(before, [{ do: 'add_card', kind: 'note', title: 'x', file: '../secret.md' }], setup()).problems.length, 1);
});
