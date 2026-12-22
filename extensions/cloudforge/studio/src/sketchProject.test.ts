/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleArchitecture } from './fixture.ts';
import { applyTemplateLayout, parseTemplateLayout } from './templateLayout.ts';
import { drawTerraform } from './canvasCommand.ts';
import type { Architecture, BoardItem, Resource } from './model.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { portableSketch, readSketch, sketchProject, sketchResourceCount, terraformForSketch } from './sketchProject.ts';

const PASTED = `resource "aws_vpc" "main" {
  cidr_block = "10.0.0.0/16"
}

resource "aws_subnet" "app" {
  vpc_id     = aws_vpc.main.id
  cidr_block = "10.0.1.0/24"
}

resource "aws_db_instance" "db" {
  password = "hunter2hunter2"
}
`;
const at = (x: number, y: number) => ({ visual: { x, y }, technical: { x, y } });
const note = (id: string, x = 0, y = 0): BoardItem => ({ id, kind: 'text', text: 'Hello', positions: at(x, y), width: 100, height: 40, members: [] });
const blank = (extra: Partial<Architecture> = {}): Architecture => ({ name: 'Sketch', resources: [], items: [], connections: [], ...extra });
function pasted(): Architecture {
	const kept = terraformForSketch(PASTED); assert.ok(!('problem' in kept));
	let next = 0; const drawn = drawTerraform(kept.text, {}, () => 'id' + next++)!;
	return blank({ items: drawn.items, connections: drawn.connections, terraform: [kept.text] });
}
const text = (project: ReturnType<typeof sketchProject>) => project.files.map(file => file.contents).join('\n');
/** The project's own graph, as it arrives: other ids, all at the origin. */
const loaded = (addresses: string[]): Architecture => blank({ resources: addresses.map((address, index) => { const [kind, name] = address.split('.'); return { ...sampleArchitecture().resources[0], id: 'real' + index, kind: 'network', provider: 'aws', catalogue: { type: kind, label: kind, icon: '', category: 'Network' }, name, terraformName: name, parentId: undefined, visualParentId: undefined, positions: at(index * 300, 50) } as unknown as Resource; }) });

test('every resource of a sketch is written with the versions and providers it needs', () => {
	const sketch = sampleArchitecture(); const project = sketchProject(sketch); const all = text(project);
	for (const resource of sketch.resources) { const [type, name] = resourceIdentity(resource).split('.'); assert.ok(all.includes(`resource "${type}" "${name}"`), resourceIdentity(resource)); }
	assert.equal(all.match(/required_providers/g)?.length, 1);
	assert.equal(all.match(/provider "azurerm"/g)?.length, 1);
	assert.equal(new Set(project.files.map(file => file.fileName)).size, project.files.length);
	assert.deepEqual(project.problems, []);
	assert.equal(sketchResourceCount(sketch), sketch.resources.length);
});

test('a sketch over many files still fits in a new project', () => {
	const base = sampleArchitecture().resources[0];
	const sketch = blank({ resources: Array.from({ length: 30 }, (_, index) => ({ ...base, id: 'r' + index, name: 'vnet-' + index, terraformName: 'vnet_' + index, sourceFile: `part${index}.tf` })) });
	const project = sketchProject(sketch);
	assert.ok(project.files.length <= 16);
	assert.equal(text(project).match(/resource "azurerm_virtual_network"/g)?.length, 30);
});

test('pasted Terraform is kept without its secret and becomes real resources', () => {
	const sketch = pasted();
	assert.ok(!JSON.stringify(sketch).includes('hunter2'));
	assert.deepEqual(sketch.items.flatMap(item => item.terraform ?? []).sort(), ['aws_db_instance.db', 'aws_subnet.app', 'aws_vpc.main']);
	assert.equal(sketchResourceCount(sketch), 3);
	const project = sketchProject(sketch); const all = text(project);
	assert.match(all, /resource "aws_vpc" "main"/);
	assert.match(all, /vpc_id\s+= aws_vpc\.main\.id/);
	assert.match(all, /sensitive\s+= true/);
	assert.deepEqual(project.problems, []);
});

test('pasted Terraform gets the providers it needs, and its own provider settings win', () => {
	const mixed = text(sketchProject({ ...pasted(), resources: sampleArchitecture().resources }));
	assert.equal(mixed.match(/required_providers/g)?.length, 1);
	for (const source of ['hashicorp/aws', 'hashicorp/azurerm']) { assert.ok(mixed.includes(source)); }
	for (const provider of ['aws', 'azurerm']) { assert.equal(mixed.match(new RegExp(`provider "${provider}"`, 'g'))?.length, 1); }
	const own = text(sketchProject(blank({ terraform: ['provider "aws" {\n  region = "eu-west-2"\n}\n\nresource "aws_vpc" "main" {\n  cidr_block = "10.0.0.0/16"\n}\n'], items: [{ ...note('v'), terraform: 'aws_vpc.main' }] })));
	assert.equal(own.match(/provider "aws"/g)?.length, 1);
	assert.match(own, /region\s+= "eu-west-2"/);
});

test('a drawn block that was deleted from the sketch is not written', () => {
	const sketch = pasted();
	const project = sketchProject({ ...sketch, items: sketch.items.filter(item => item.terraform !== 'aws_db_instance.db') });
	assert.doesNotMatch(text(project), /aws_db_instance|db_password/);
	assert.match(text(project), /aws_subnet/);
	assert.deepEqual(sketchProject({ ...sketch, items: [] }).files, []);
});

test('the same Terraform pasted twice gets names that do not clash', () => {
	const one = pasted(); const two = { ...one, items: [...one.items, ...one.items.map(item => ({ ...item, id: item.id + 'b' }))], connections: [], terraform: [...one.terraform!, ...one.terraform!] };
	const names = [...text(sketchProject(two)).matchAll(/resource "(\w+)" "(\w+)"/g)].map(match => match[1] + '.' + match[2]);
	assert.equal(names.length, 6);
	assert.equal(new Set(names).size, 6);
});

test('the project canvas shows the sketch: drawings, lines to real resources, and pasted resources where they were drawn', () => {
	const sketch = pasted(); const vpc = sketch.items.find(item => item.terraform === 'aws_vpc.main')!;
	sketch.items = [...sketch.items, note('n', 900, 900)];
	sketch.connections = [...sketch.connections, { id: 'mine', source: { kind: 'element', elementId: 'n' }, target: { kind: 'element', elementId: vpc.id } } as Architecture['connections'][number]];
	const layout = parseTemplateLayout(JSON.parse(JSON.stringify(sketchProject(sketch).layout)))!;
	const { architecture } = applyTemplateLayout(loaded(['aws_vpc.main', 'aws_subnet.app', 'aws_db_instance.db']), layout, { placement: 'asIs' });
	assert.deepEqual(architecture.items.map(item => item.id).filter(id => id === 'n'), ['n']);
	assert.ok(!architecture.items.some(item => item.terraform), 'the real resource replaces its drawing');
	const line = architecture.connections.find(item => item.id === 'mine');
	assert.deepEqual(line?.target, { kind: 'element', elementId: 'real0' });
	assert.equal(architecture.connections.length, 1, 'lines the graph draws itself are not drawn twice');
	const drawn = sketch.items.filter(item => item.terraform);
	assert.equal(Math.min(...architecture.resources.map(item => item.positions.visual.x)), Math.round(Math.min(...drawn.map(item => item.positions.visual.x))));
	assert.equal(architecture.resources[1].positions.visual.x - architecture.resources[0].positions.visual.x, 300, 'they move together');
});

test('a sketch of drawings only still brings its drawings', () => {
	const project = sketchProject(blank({ items: [note('n', 5, 6)] }));
	assert.deepEqual(project.files, []);
	const layout = parseTemplateLayout(project.layout)!;
	assert.equal(applyTemplateLayout(blank(), layout, { placement: 'asIs' }).architecture.items[0].id, 'n');
});

test('a sketch file has no secrets, and keeps the rest', () => {
	const sketch: Architecture = { ...pasted(), variables: [{ id: 'v', name: 'db_password', type: 'string', sensitive: true, value: 'topsecret1' } as NonNullable<Architecture['variables']>[number]] };
	const { architecture, secrets } = portableSketch(sketch);
	assert.equal(secrets, 1);
	assert.ok(!JSON.stringify(architecture).includes('topsecret1'));
	const read = readSketch(JSON.parse(JSON.stringify(architecture)));
	assert.deepEqual(read?.terraform, sketch.terraform);
	assert.deepEqual(read?.items.map(item => item.terraform), sketch.items.map(item => item.terraform));
	assert.equal(readSketch({ name: 'x' }), null);
	assert.equal(readSketch('nope'), null);
});
