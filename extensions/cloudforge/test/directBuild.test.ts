/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cloudOf, directBuild, DirectLane, examplesText, namedTypes, plainAmount, plainRequest, wholeDesignRequest, withCloud, type DirectCanvas } from '../src/aiStudio/directBuild.ts';
import { amountsText, parseAmounts, recallAll } from '../src/aiStudio/library.ts';
import type { BridgeRequest } from '../src/aiStudio/aiStudioModel.ts';

test('a plain request for one resource names its type, anything more is for the model', () => {
	const types = Object.fromEntries(['build an azure vm', 'Build a VM', 'please create me a linux VM in Azure.', 'can you add a key vault to the canvas?', 'add a storage account', 'build an ec2 instance', 'make a vm on aws', 'add a windows server please'].map(text => [text, plainRequest(text.replace('?', ''), 'azurerm')]));
	assert.deepEqual(types, {
		'build an azure vm': 'azurerm_linux_virtual_machine',
		'Build a VM': 'azurerm_linux_virtual_machine',
		'please create me a linux VM in Azure.': 'azurerm_linux_virtual_machine',
		'can you add a key vault to the canvas?': 'azurerm_key_vault',
		'add a storage account': 'azurerm_storage_account',
		'build an ec2 instance': 'aws_instance',
		'make a vm on aws': 'aws_instance',
		'add a windows server please': 'azurerm_windows_virtual_machine'
	});
	for (const text of ['build a vm with two disks', 'build a vm called web', 'how do I build a vm?', 'delete the vm', 'build a vm and a database', 'build a vm in my hub network', 'add a vm on azure and aws']) {
		const type = plainRequest(text, 'azurerm');
		assert.ok(!type || !/virtual_machine$/.test(type), `${text}: ${type}`);
	}
	assert.equal(plainRequest('build a vm', undefined), undefined);
	assert.deepEqual(['a vm', 'a vm on AWS'].map(text => withCloud(text, 'azurerm')), ['a vm azure', 'a vm on AWS']);
	assert.deepEqual(namedTypes('add two VMs called web behind a network security group', 'azurerm'), ['azurerm_network_security_group', 'azurerm_linux_virtual_machine']);
	assert.deepEqual(namedTypes('add 5 new linux ubuntu vms in cloudforge-vnet with managed disks and nics', 'azurerm', 6), ['azurerm_linux_virtual_machine', 'azurerm_managed_disk', 'azurerm_virtual_network', 'azurerm_network_interface']);
	assert.deepEqual(namedTypes('add an entra id security group and kubernetes deployment with an app registration', 'azurerm', 5), ['azuread_group', 'kubernetes_deployment_v1', 'azuread_application']);
	assert.deepEqual([
		plainRequest('add an internet gateway on aws', undefined),
		plainRequest('add a bigquery dataset on gcp', undefined),
		plainRequest('add an event grid', 'azurerm')
	], ['aws_internet_gateway', 'google_bigquery_dataset', 'azurerm_eventgrid_topic']);
	assert.deepEqual([
		plainRequest('add a redis cache', 'azurerm'),
		plainRequest('add a bastion host', 'azurerm'),
		plainRequest('add a nat gateway on aws', 'azurerm'),
		plainRequest('add a load balancer', 'azurerm'),
		plainRequest('add an acr', 'azurerm'),
		plainRequest('add a firewall', 'azurerm'),
		plainRequest('add a container registry', 'azurerm'),
		plainRequest('add a redis cache on aws', undefined),
		plainRequest('add an artifact registry on gcp', undefined),
		plainRequest('add a cloud run', undefined),
		plainRequest('add 3 linux ubuntu vms', 'azurerm')
	], ['azurerm_redis_cache', 'azurerm_bastion_host', 'aws_nat_gateway', 'azurerm_lb', 'azurerm_container_registry', 'azurerm_firewall', 'azurerm_container_registry', 'aws_elasticache_cluster', 'google_artifact_registry_repository', 'google_cloud_run_v2_service', 'azurerm_linux_virtual_machine']);
	assert.equal(cloudOf(['aws_vpc', 'azurerm_subnet', 'azurerm_key_vault', null]), 'azurerm');
});

test('a number in a plain request is not lost', () => {
	for (const [text, type, many] of [
		['add 5 vms', 'azurerm_linux_virtual_machine', 5], ['build me three linux virtual machines in azure', 'azurerm_linux_virtual_machine', 3], ['add 2 storage accounts please', 'azurerm_storage_account', 2],
		['create 4 new s3 buckets on aws', 'aws_s3_bucket', 4], ['add 5 x vm', 'azurerm_linux_virtual_machine', 5], ['build a vm', 'azurerm_linux_virtual_machine', 1], ['add an s3 bucket', 'aws_s3_bucket', 1]
	] as const) { assert.deepEqual([plainRequest(text, 'azurerm'), plainAmount(text)], [type, many], text); }
	assert.equal(plainRequest('add 500 vms', 'azurerm'), undefined); assert.equal(plainAmount('build a vm and 5 databases with private endpoints?'), 1);
	assert.deepEqual(parseAmounts({ amounts: { machine: 5, 'no good': 2, subnet: 0, disk: 1.5, vault: '3' } }), { machine: 5 });
	assert.match(amountsText({ machine: 5 })!, /"quantities": \{"machine":5\}/); assert.equal(amountsText({}), undefined);
});

test('the numbers in a message go to the engine with what the library has', async () => {
	const host = { callService: async () => ({ ok: true, value: { designs: [], blocks: [], amounts: { machine: 5 } } }) } as unknown as Parameters<typeof recallAll>[0];
	assert.deepEqual(await recallAll(host, 'add 5 vms'), { pieces: [], others: [], amounts: { machine: 5 } });
	const lane = new DirectLane({ plan: async () => undefined, land: async () => true, lookup: async () => undefined, draw: async () => undefined, amounts: async () => ({ machine: 5 }) });
	assert.deepEqual(await lane.ask({ step: 'plan', text: 'add 5 vms behind a load balancer', tool: 'x_cloudforge_build' }), { change: true, facts: undefined, quantities: { machine: 5 } });
	assert.deepEqual(await lane.ask({ step: 'plan', text: 'how do I add 5 vms?', tool: 'x_cloudforge_build' }), {});
});

const VM = `resource "azurerm_resource_group" "main" {
  name     = "\${var.prefix}-vm"
  location = var.location
}
resource "azurerm_virtual_network" "main" {
  name                = "\${var.prefix}-vnet"
  address_space       = ["10.42.0.0/16"]
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
}
resource "azurerm_subnet" "vm" {
  name                 = "vm"
  resource_group_name  = azurerm_resource_group.main.name
  virtual_network_name = azurerm_virtual_network.main.name
  address_prefixes     = ["10.42.1.0/24"]
}
resource "azurerm_network_interface" "vm" {
  name                = "\${var.prefix}-vm"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  ip_configuration {
    name      = "private"
    subnet_id = azurerm_subnet.vm.id
  }
}
resource "azurerm_linux_virtual_machine" "vm" {
  name                  = "\${var.prefix}-vm"
  resource_group_name   = azurerm_resource_group.main.name
  network_interface_ids = [azurerm_network_interface.vm.id]
  admin_ssh_key {
    username   = "azureuser"
    public_key = var.ssh_public_key
  }
}
resource "azurerm_bastion_host" "developer" {
  name               = "bastion"
  virtual_network_id = azurerm_virtual_network.main.id
}
resource "azurerm_key_vault" "lab" {
  name = "\${substr(var.prefix, 0, 12)}-kv"
}
variable "prefix" {
  type    = string
  default = "cloudforge"
}
variable "location" {
  type    = string
  default = "uksouth"
}
variable "ssh_public_key" {
  type = string
}
`;
const build = (existing: string, target = 'azurerm_linux_virtual_machine.vm') => directBuild({ target, template: [{ fileName: 'main.tf', contents: VM }], templateId: 't.vm', templateName: 'Linux VM', templateVersion: '1.0.0', existing: existing ? [{ fileName: 'main.tf', contents: existing }] : [], architectureName: 'Shop' });
const added = (hcl: string) => [...hcl.matchAll(/^(?:resource|variable) "(.+?)"(?: "(.+?)")? \{/gm)].map(match => [match[1], match[2]].filter(Boolean).join('.'));

test('a VM brings what it needs, goes into what is there, and a second one gets its own name', () => {
	const alone = build('')!;
	assert.deepEqual([added(alone.hcl), alone.inside, alone.fill], [
		['azurerm_resource_group.main', 'azurerm_virtual_network.main', 'azurerm_subnet.vm', 'azurerm_network_interface.vm', 'azurerm_linux_virtual_machine.vm', 'prefix', 'location', 'ssh_public_key'], [], ['ssh_public_key']]);

	const group = build('resource "azurerm_resource_group" "new-group-1" {\n  name = "new-group-1"\n}\n')!;
	assert.deepEqual(group.inside, ['azurerm_resource_group.new-group-1']);
	assert.ok(!group.hcl.includes('azurerm_resource_group.main') && !added(group.hcl).some(name => name.startsWith('azurerm_resource_group')));

	const second = build(alone.hcl)!;
	assert.deepEqual([added(second.hcl), second.address, second.inside], [['azurerm_network_interface.vm_2', 'azurerm_linux_virtual_machine.vm_2'], 'azurerm_linux_virtual_machine.vm_2', ['azurerm_resource_group.main', 'azurerm_subnet.vm']]);
	assert.match(second.hcl, /"vm_2" \{\n {2}name {18}= "\$\{var\.prefix\}-vm-2"/);
	assert.match(second.hcl, /name {6}= "private"/);
	assert.match(second.hcl, /network_interface_ids = \[azurerm_network_interface\.vm_2\.id\]/);

	const network = 'resource "azurerm_virtual_network" "hub" {\n  name = "hub"\n}\n';
	assert.equal(build(network), undefined, 'a second network is a choice');
	assert.equal(build(network + 'resource "azurerm_subnet" "bastion" {\n  name = "AzureBastionSubnet"\n  virtual_network_name = azurerm_virtual_network.hub.name\n}\n'), undefined);
	assert.equal(build('', 'azurerm_key_vault.none'), undefined);
	assert.deepEqual(['azurerm', 'aws'].map(name => !!build(`provider "${name}" {\n}\n`)), [true, false], 'another cloud needs more than the resource');

	const vault = build('', 'azurerm_key_vault.lab')!;
	assert.deepEqual([added(vault.hcl), vault.address], [['azurerm_key_vault.main', 'prefix'], 'azurerm_key_vault.main']);
	assert.equal(build(vault.hcl, 'azurerm_key_vault.lab'), undefined, 'its worked-out name would be there twice');
});

test('a whole design is looked for only in an empty architecture and a known cloud', () => {
	const group = ['azurerm_resource_group', null, 'mindmap'];
	assert.deepEqual([
		wholeDesignRequest('Build a hub and spoke network with a firewall', group), wholeDesignRequest('build a three tier web app on AWS', []), wholeDesignRequest('build an EKS platform', [])
	], ['Build a hub and spoke network with a firewall azure', 'build a three tier web app on AWS', 'build an EKS platform']);
	for (const [text, types] of [
		['build a hub and spoke network', []], ['build a hub and spoke network', [...group, 'azurerm_subnet']], ['build a hub and spoke network without a firewall', group],
		['how do I build a hub and spoke network?', group], ['make a mind map of a hub and spoke network', group], ['build a spoke for the existing hub', group]
	] as const) {
		assert.equal(wholeDesignRequest(text, types), undefined, text);
	}
});

const TOOL = 'cloudforge-shop-ab12_cloudforge_build';
const PROPOSAL = `prop-${'a'.repeat(32)}`;

test('several projects in one message are not put onto the canvas that is open', () => {
	for (const text of ['Build 5 projects on Azure and document them', 'create three small web architectures on AWS', 'Please design a few separate Azure projects']) { assert.equal(wholeDesignRequest(text, []), undefined, text); }
	assert.ok(wholeDesignRequest('Build a hub with 5 spokes on Azure', []));
	assert.ok(wholeDesignRequest('Build a web project on Azure', []));
});

test('the short way builds, lands the change once and closes without a model', async () => {
	const landed: string[] = [];
	const drawn: unknown[] = [];
	const canvas: DirectCanvas = {
		plan: async text => text === 'build an azure vm' ? { input: { title: 'Add', hcl: 'x' }, said: 'It is there.', waits: 'Press Apply.' } : undefined,
		land: async id => { landed.push(id); return true; },
		lookup: async () => 'Ready in the library: block:x',
		draw: async what => { drawn.push(what); return 'Drawn.'; }
	};
	const lane = new DirectLane(canvas);
	const request = (messages: BridgeRequest['messages'], tools = [TOOL]): BridgeRequest => ({ model: 'm', stream: true, messages, tools: tools.map(name => ({ name, description: '', inputSchema: {} })) });
	const user = { role: 'user', text: 'build an azure vm' } as const;

	assert.equal((await lane.take(request([{ role: 'user', text: '<side-thread>\nOnly look.\n</side-thread>' }, user]), true)).parts, undefined, 'a side question builds nothing');
	const first = await lane.take(request([user]), false);
	const call = first.parts?.[0];
	assert.ok(call?.kind === 'toolCall');
	const result = (id: string, text: string) => [{ role: 'assistant', text: '', toolCalls: [{ id, name: TOOL, input: {} }] }, { role: 'tool', callId: id, text }] as const;
	const stored = `{"built": true, "applied": false, "agent": "CloudForge Otter", "proposalId": "${PROPOSAL}"}`;
	const done = request([user, ...result(call.id, stored)]);
	assert.deepEqual([(await lane.take(done, false)).parts, (await lane.take(done, false)).parts, landed], [[{ kind: 'text', text: 'It is there.\n\nMade by CloudForge Otter.' }], [{ kind: 'text', text: 'It is there.\n\nMade by CloudForge Otter.' }], [PROPOSAL]]);

	// A whole design is only the start: the model hears what is there and adds the rest.
	const large = new DirectLane({ ...canvas, plan: async () => ({ input: { title: 'Hub', use: 'design:hub' }, said: 'It is there.', waits: 'Press Apply.', then: 'Add the rest.' }) });
	const start = (await large.take(request([user]), false)).parts?.[0];
	assert.ok(start?.kind === 'toolCall');
	const rest = await large.take(request([user, ...result(start.id, stored)]), false);
	assert.deepEqual([rest.parts, /Add the rest\. CloudForge put this on the canvas already/.test(rest.request.messages.at(-1)!.text)], [undefined, true]);
	landed.length = 1;

	// The checks refused it: the model takes over with what the tool answered.
	assert.equal((await lane.take(request([user, ...result(call.id, '{"built": false, "reason": "no"}')]), false)).parts, undefined);

	// A change the model made lands as well, but not one nobody asked for.
	const other = `prop-${'b'.repeat(32)}`;
	const own = (text: string) => request([{ role: 'user', text }, ...result('call_1', `{"proposalId": "${other}"}`)]);
	const question = await lane.take(own('what would a firewall cost?'), false);
	assert.ok(!question.request.messages.at(-1)!.text.includes('already'));
	const change = await lane.take(own('add a firewall with two rules'), false);
	assert.ok(change.request.messages.at(-1)!.text.includes('already'));
	const later = await lane.take(request([...change.request.messages.map((message, i) => i ? message : { role: 'user', text: 'add a firewall with two rules' } as const).slice(0, 2), { role: 'tool', callId: 'call_1', text: '{}' }, { role: 'assistant', text: 'Done', toolCalls: [] }, { role: 'user', text: 'thanks' }]), false);
	assert.ok(later.request.messages[2].text.includes('already'), 'what was added stays, so the start of the conversation does not change');
	assert.deepEqual(landed, [PROPOSAL, other]);

	const looked = await lane.take(request([{ role: 'user', text: 'build a shop with a database' }]), false);
	assert.ok(looked.request.messages[0].text.endsWith('block:x'));
	// A drawing of the design needs no model. Any other one is written by the model and drawn from its answer.
	const ask = (text: string) => request([{ role: 'user', text }]);
	assert.deepEqual((await lane.take(ask('make a mind map of this design'), false)).parts, [{ kind: 'text', text: 'Drawn.' }]);
	const risks = ask('make a mind map of the risks');
	assert.match((await lane.take(risks, false)).request.messages[0].text, /```mermaid/);
	const answer = [{ kind: 'text', text: 'Here:\n```mermaid\nmindmap\n  Risks\n```' }] as const;
	assert.deepEqual([await lane.answered(risks, answer, false), await lane.answered(risks, answer, true), await lane.answered(ask('what is a mind map?'), answer, false)], ['Drawn.', undefined, undefined]);
	assert.deepEqual(drawn, ['mind map', { mermaid: 'mindmap\n  Risks' }]);

	const title = request([user], []);
	assert.deepEqual(await lane.take(title, false), { request: title });
});

test('a model that does not pass CloudForge gets the same help from the engine', async () => {
	const landed: string[] = [], working: unknown[] = [], writing: unknown[] = [];
	const lane = new DirectLane({
		plan: async text => text === 'build an azure vm' ? { input: { title: 'Add', hcl: 'x' }, said: 'It is there.', waits: 'Press Apply.' } : undefined,
		land: async id => { landed.push(id); return true; },
		lookup: async () => 'block:x',
		draw: async () => 'Drawn.',
		working: (...what) => { working.push(what); },
		writing: (...what) => { writing.push(what); }
	});
	const output = `{"built": true, "proposalId": "${PROPOSAL}"}`;
	const ask = (step: string, text: string, more = {}) => lane.ask({ step, text, tool: TOOL, ...more });
	assert.deepEqual(await Promise.all([
		ask('plan', 'build an azure vm'), ask('plan', 'make a mind map of this design'), ask('plan', 'build a shop with a database'), ask('plan', 'what is a subnet?'),
		ask('land', 'build an azure vm', { output }), ask('land', 'what would a firewall cost?', { output }), ask('begin', 'build\na shop', { agent: 'Otter' }), ask('end', 'x', { agent: 'Otter' }), lane.ask(null), lane.ask({ step: 'plan', text: 'build an azure vm' })
	]), [
		{ said: 'It is there.', input: { title: 'Add', hcl: 'x' }, waits: 'Press Apply.' }, { said: 'Drawn.' }, { change: true, facts: 'block:x' }, {},
		{ landed: true }, { landed: false }, {}, {}, {}, {}
	]);
	assert.deepEqual([landed, working], [[PROPOSAL], [['Otter', TOOL, 'build a shop'], ['Otter', TOOL, undefined]]]);
	for (const input of ['{"hcl":', undefined]) { await lane.ask({ step: 'write', tool: TOOL, agent: 'Otter', call: 'c1', input }); }
	assert.deepEqual(writing, [['Otter', TOOL, 'c1', '{"hcl":'], ['Otter', TOOL, 'c1', undefined]]);

	// Workbench chat (`chat = true`) gets direct build plans and quantities, without double-landing or duplicating lookup facts.
	assert.deepEqual(await lane.ask({ step: 'plan', text: 'build an azure vm', tool: TOOL }, true), { said: 'It is there.', input: { title: 'Add', hcl: 'x' }, waits: 'Press Apply.' });
	assert.deepEqual(await lane.ask({ step: 'plan', text: 'build a shop with a database', tool: TOOL }, true), { change: true, facts: undefined });
	assert.deepEqual(await lane.ask({ step: 'land', text: 'build an azure vm', tool: TOOL, output }, true), { landed: false });

	// The engine told the model already: nothing is built a second time.
	const told: BridgeRequest = { model: 'm', stream: true, messages: [{ role: 'user', text: '[CloudForge] The next message is done already.' }, { role: 'user', text: 'build an azure vm' }], tools: [{ name: TOOL, description: '', inputSchema: {} }] };
	assert.deepEqual(await lane.take(told, false), { request: told });

	// A trailing Turn-1 architecture database snapshot does not mask the user's real request from DirectLane.
	const withSnap: BridgeRequest = {
		model: 'm',
		stream: true,
		messages: [
			{ role: 'user', text: 'build an azure vm' },
			{ role: 'user', text: '[CloudForge Architecture Database]\n# Arch (1 blocks, 0 vars, 0 outputs)' }
		],
		tools: [{ name: TOOL, description: '', inputSchema: {} }]
	};
	const snappedFast = await lane.take(withSnap, false);
	assert.equal(snappedFast.parts?.[0]?.kind, 'toolCall');

	const withSnapLookup: BridgeRequest = {
		model: 'm',
		stream: true,
		messages: [
			{ role: 'user', text: 'build a shop with a database' },
			{ role: 'user', text: '[CloudForge Architecture Database]\n# Arch (1 blocks, 0 vars, 0 outputs)' }
		],
		tools: [{ name: TOOL, description: '', inputSchema: {} }]
	};
	const snappedLook = await lane.take(withSnapLookup, false);
	assert.ok(snappedLook.request.messages[0].text.endsWith('block:x'));
	assert.ok(snappedLook.request.messages[1].text.startsWith('[CloudForge Architecture Database]'));
});

test('a model gets one checked block of each type a message names', () => {
	assert.deepEqual(namedTypes('a private web shop: a Linux web app, an Azure SQL database that is not public, a key vault, and a virtual network with private endpoints', 'azurerm', 8).sort(),
		['azurerm_key_vault', 'azurerm_linux_web_app', 'azurerm_mssql_database', 'azurerm_private_endpoint', 'azurerm_virtual_network']);
	const text = examplesText([VM, VM.replaceAll('"vm"', '"other"')])!;
	assert.deepEqual([...text.matchAll(/^resource "(?<type>\w+)"/gm)].map(({ groups }) => groups!.type).filter((type, i, all) => all.indexOf(type) !== i || type === 'azurerm_resource_group'), []);
	assert.ok(text.includes('azurerm_linux_virtual_machine'));
	assert.equal(examplesText([]), undefined);

	// Custom multi-subnet topology: does not force a template, yet still surfaces subnet + VM block types.
	const custom = 'add a subnet with two VMs in, and then another subnet with three VMs in';
	assert.equal(plainRequest(custom, 'azurerm'), undefined);
	assert.equal(wholeDesignRequest(custom, []), undefined);
	assert.deepEqual(namedTypes(custom, 'azurerm', 6).sort(), ['azurerm_linux_virtual_machine', 'azurerm_subnet']);
});
