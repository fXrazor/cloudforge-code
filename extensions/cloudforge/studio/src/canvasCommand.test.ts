/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { commandChoices, readCloudFormation, readTerraform, type Catalogues } from './canvasCommand.ts';
import { designPatterns } from './designPatterns.ts';
import { sampleArchitecture } from './fixture.ts';
import { visualAncestors } from './resourceHierarchy.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { resourceTitle } from './resourceNaming.ts';

const assets = new URL('../assets/', import.meta.url); let serial = 0;
const catalogues = Object.fromEntries((['azure', 'aws', 'gcp'] as const).map(id => [id, JSON.parse(readFileSync(new URL('catalogue/' + id + '.json', assets), 'utf8')).entries])) as Catalogues;
const choices = (text: string) => commandChoices(text, catalogues, 'azure', () => 'c' + ++serial);
const names = (text: string) => choices(text)[0].draw!()!.items.map(item => item.text);

test('plain words become a joined diagram with real service icons', () => {
	const [first] = choices('users to front door to aks and key vault'); const { items, connections } = first.draw!()!;
	assert.deepEqual(items.map(item => item.text), ['Users', 'Front door', 'AKS', 'Key vault']); assert.equal(connections.length, 3); assert.equal(items.filter(item => item.kind === 'icon').length, 3);
	assert.deepEqual(names('create a vnet with 2 subnets'), ['VNet', 'Subnet 1', 'Subnet 2']);
	assert.deepEqual(choices('hello there'), []); assert.deepEqual(choices('  '), []);
});

test('templates, cards and mind maps are found by name', () => {
	assert.equal(choices('zero trust')[0].id, 'zero-trust'); assert.equal(choices('incident review')[0].id, 'post-mortem');
	const card = choices('runbook for failed deployments')[0].draw!()!.items[0]; assert.equal(card.text, 'Failed deployments'); assert.equal(card.doc?.kind, 'runbook');
	assert.equal(names('mind map about landing zone')[0], 'landing zone');
});

test('Terraform becomes resources, what they use, and an overview', () => {
	const code = 'resource "azurerm_resource_group" "main" {\n  name = "rg } x"\n}\nresource "azurerm_virtual_network" "hub" {\n  resource_group_name = azurerm_resource_group.main.name\n}\n# resource "azurerm_subnet" "off" {\n';
	assert.deepEqual(readTerraform(code)!.resources.map(item => [item.address, item.uses]), [['azurerm_resource_group.main', []], ['azurerm_virtual_network.hub', ['azurerm_resource_group.main']]]);
	const { items, connections } = choices(code)[0].draw!()!; assert.equal(connections.length, 1); assert.equal(items[0].doc?.kind, 'note'); assert.match(items[0].doc!.body, /azurerm_virtual_network \| hub/); assert.equal(items.filter(item => item.kind === 'icon').length, 2);
});

test('CloudFormation is read as JSON and as YAML', () => {
	const yaml = 'AWSTemplateFormatVersion: "2010-09-09"\nResources:\n  Vpc:\n    Type: AWS::EC2::VPC\n  Web:\n    Type: AWS::EC2::Subnet\n    Properties:\n      VpcId: !Ref Vpc\nOutputs:\n  Id:\n    Value: !Ref Web\n';
	const json = JSON.stringify({ Resources: { Vpc: { Type: 'AWS::EC2::VPC' }, Web: { Type: 'AWS::EC2::Subnet', Properties: { VpcId: { Ref: 'Vpc' } } } } });
	for (const text of [yaml, json]) { assert.deepEqual(readCloudFormation(text)!.resources.map(item => [item.name, item.type, item.uses]), [['Vpc', 'AWS::EC2::VPC', []], ['Web', 'AWS::EC2::Subnet', ['Vpc']]]); }
	assert.equal(readCloudFormation('Resources are low'), undefined);
});

test('the pictures of every pattern are bundled', () => { for (const pattern of designPatterns) { for (const icon of Object.values(pattern.icons ?? {})) { assert.ok(existsSync(new URL(icon, assets)), icon); } } });

test('pasted Terraform is offered as real resources first, and only where there are files to add it to', () => {
	const code = 'variable "a" {}\nresource "azurerm_resource_group" "main" {\n  name = "rg"\n}\n'; const into = (text: string) => commandChoices(text, catalogues, 'azure', () => 'c' + ++serial, true);
	assert.deepEqual(choices(code).map(item => item.id), ['code'], 'a quick sketch can only be drawn on');
	const [add, draw] = into(code); assert.equal(add.title, 'Add 1 real resource to this architecture'); assert.equal(add.terraform, code); assert.equal(add.draw, undefined); assert.equal(draw.id, 'code');
	assert.equal(into('locals {\n  a = 1\n}')[0].title, 'Add this Terraform to this architecture');
	const broken = into('resource "azurerm_resource_group" "main" {\n  name = "rg"\n').at(-1)!; assert.equal(broken.blocked, true); assert.match(broken.detail, /line 1 is not closed/); assert.equal(broken.terraform, undefined);
	assert.equal(into('flowchart LR\n A --> B')[0].id, 'mermaid');
});

test('the open design becomes a mind map that follows its containers, and a board with a card for every resource', () => {
	const design = sampleArchitecture(); const make = (text: string) => { const [choice, ...more] = commandChoices(text, {}, 'azure', () => 'c' + ++serial, false, design); assert.equal(more.length, 0); return choice.draw!()!.items; };
	const map = make('make a mind map of this design'); const root = map.find(item => item.mind && !item.mind.parent)!; const node = (name: string) => map.find(item => item.text.startsWith(name))!;
	assert.equal(root.text, design.name); assert.ok(design.resources.every(resource => map.some(item => item.text.startsWith(resourceTitle(resource, design)))));
	const vm = design.resources.find(item => item.name === 'vm-application')!; const parent = visualAncestors(design, vm)[0]; const above = map.find(item => item.id === node('vm-application').mind!.parent)!;
	assert.ok(above.text.startsWith(resourceTitle(parent, design)) || above.text === (vm.catalogue?.category ?? 'Other'));
	const [board] = make('Turn this architecture into a kanban board'); assert.equal(board.kanban!.cards.length, design.resources.length); assert.ok(board.kanban!.cards.some(card => card.about === resourceIdentity(vm)));
	assert.equal(commandChoices('mind map of this design', {}, 'azure', () => 'c' + ++serial, false, { ...design, resources: [] })[0].id, 'mind');
});
