/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listenToToolInput, ToolInputFeed, toolInputListener } from '../src/ai/toolInput.ts';
import { BridgeStream, applyEvent, proposalIn, toolSubject, type Transcript } from '../src/aiStudio/aiStudioModel.ts';
import { AgentDrafts, architectureIn, DraftReader, partialTexts, readDraft } from '../src/aiStudio/buildDraft.ts';
import { othersText, parseBase, parseOthers, parsePieces, piecesText } from '../src/aiStudio/library.ts';
import { chatContext } from '../src/aiStudio/chatContext.ts';

const HCL = `resource "azurerm_resource_group" "app" {
  name = "rg-\u00e9\\"x\\""
}

variable "size" {}

resource "azurerm_virtual_network" "main" {
  resource_group_name = azurerm_resource_group.app.name
  tags = { note = "}" }
}

resource "azurerm_subnet" "web" {
  virtual_network_name = azurerm_virtual_network.main.name
  other = data.azurerm_client_config.me.id
}
`;

test('a design is read while it is written, one finished block at a time', () => {
	const input = JSON.stringify({ title: 'Web "app"', remove: ['a.b', { x: ['"'] }], hcl: HCL });
	const reader = new DraftReader(new Set(['data.azurerm_client_config.me']));
	const seen: number[] = [];
	let last;
	for (const letter of input) {
		const draft = reader.add(letter);
		if (draft) { seen.push(draft.nodes.length); last = draft; }
	}
	assert.deepEqual(seen, [0, 1, 2, 3]);
	assert.equal(last!.title, 'Web "app"');
	assert.deepEqual(last!.nodes, [
		{ address: 'azurerm_resource_group.app', dependsOn: [] },
		{ address: 'azurerm_virtual_network.main', dependsOn: ['azurerm_resource_group.app'] },
		{ address: 'azurerm_subnet.web', dependsOn: ['azurerm_virtual_network.main', 'data.azurerm_client_config.me'] }
	]);
	// Wherever it is cut off, nothing breaks.
	for (let end = 0; end < input.length; end += 7) { readDraft(input.slice(0, end)); }
	assert.equal(partialTexts('{"title":"a\\u00').title, 'a');
	assert.deepEqual(partialTexts('nothing'), {});
});

test('a design named by its reference is drawn before the model writes a block', () => {
	const pieces = new Map([['design:vm', 'resource "a_net" "main" {\n}\n\nresource "a_vm" "main" {\n  net = a_net.main.id\n}'], ['design:vm-large', 'resource "a_big" "x" {\n}']]);
	const reader = new DraftReader(new Set(), pieces);
	const steps = ['{"title":"VM","use":"design:vm', '",', '"hcl":"resource \\"a_net\\" \\"main\\" {\\n}'].map(text => reader.add(text)?.nodes.map(node => node.address));
	assert.deepEqual(steps, [[], ['a_net.main', 'a_vm.main'], undefined]);
	assert.deepEqual(readDraft('{"use":"design:vm-large design:vm"}', new Set(), pieces).nodes.map(node => node.address), ['a_big.x', 'a_net.main', 'a_vm.main']);
	assert.equal(readDraft('{"use":"design:unknown "}', new Set(), pieces).nodes.length, 0);
});

test('a draft says how many a block makes', () => {
	const two = 'resource "azurerm_subnet" "a" {\n  count = 3\n  name = "x"\n}\nresource "azurerm_linux_virtual_machine" "vm" {\n  os_disk {\n    count = 9\n  }\n}\nresource "aws_vpc" "v" {\n  count = var.on ? 1 : 0\n}';
	const copies = (input: object) => readDraft(JSON.stringify(input)).nodes.map(node => node.copies);
	assert.deepEqual(copies({ hcl: two }), [3, undefined, undefined]);
	assert.deepEqual(copies({ hcl: two, quantities: { machine: 5, azurerm_subnet: 7 } }), [3, 5, undefined], 'what is written down counts');
	const reader = new DraftReader(new Set(), new Map([['design:vm', 'resource "aws_instance" "web" {\n}']]));
	assert.deepEqual(['{"use":"design:vm",', '"quantities":{"machine":5', '}}'].map(text => reader.add(text)?.nodes[0].copies), [undefined, undefined, 5]);
});

test('parts that are written at the same time are one drawing, and a correction changes only its block', () => {
	const reader = new DraftReader(new Set());
	const part = (name: string, hcl: string) => JSON.stringify({ title: name, hcl });
	const network = part('network', 'resource "a_net" "main" {\n}\n');
	const compute = part('compute', 'resource "a_vm" "web" {\n  net = a_net.main.id\n}\n');
	// The one that refers to the other is finished first: the line appears when the other one is there.
	assert.deepEqual(reader.add(compute, 'c')?.nodes, [{ address: 'a_vm.web', dependsOn: [] }]);
	reader.add(network.slice(0, 20), 'n');
	assert.deepEqual(reader.add(network.slice(20), 'n')?.nodes, [{ address: 'a_vm.web', dependsOn: ['a_net.main'] }, { address: 'a_net.main', dependsOn: [] }]);
	assert.equal(reader.settle('n', { part: 'network' }), undefined);
	const fix = { finish: true, remove: ['a_vm.web'], hcl: 'resource "a_vm" "api" {\n  net = a_net.main.id\n}\n' };
	reader.add(JSON.stringify(fix), 'f');
	assert.deepEqual(reader.settle('f', fix)?.nodes.map(node => node.address), ['a_net.main', 'a_vm.api']);
	// A new design starts over.
	const other = { title: 'Other', hcl: 'resource "a_db" "main" {\n}\n' };
	reader.add(JSON.stringify(other), 'o');
	assert.deepEqual(reader.settle('o', other), { title: 'Other', nodes: [{ address: 'a_db.main', dependsOn: [] }] });
});

test('the library is offered by reference, and a strange answer is left out', () => {
	const found = parsePieces({ designs: [{ ref: 'design:vm', name: 'VM', summary: 'One.', fits: true, resources: ['a.b'], variablesToFill: ['key'], hcl: 'secret text' }, { ref: 'x y', hcl: '' }], blocks: [{ ref: 'block:vm/a.b', from: 'VM', brings: [], hcl: '' }, null] });
	assert.deepEqual(found.map(piece => [piece.ref, piece.fits]), [['design:vm', true], ['block:vm/a.b', false]]);
	assert.match(piecesText(found)!, /design:vm \(VM\. One\. Has: a\.b\. The user fills in: key\.\)/);
	assert.ok(!piecesText(found)!.includes('secret text'));
	assert.doesNotMatch(piecesText(found, true)!, /Has:|block:/);
	const large = parsePieces({ designs: [{ ref: 'design:hub', name: 'Hub', summary: 'Large.', hcl: '', resources: [...Array(20).keys()].flatMap(i => [`azurerm_subnet.s${i}`, `azurerm_subnet_route_table_association.s${i}`]) }] });
	assert.match(piecesText(large)!, /Has 40 resources, such as azurerm_subnet\.s0, (?:azurerm_subnet\.s\d+, ){10}azurerm_subnet\.s11\. cloudforge_recall/);
	assert.deepEqual([parsePieces(undefined), piecesText([]), parseBase(undefined), parseBase({ base: null }), parseBase({ base: { ref: 'design:hub', name: 'Hub', summary: 'One.', resources: ['a.b'], hcl: '' } })?.about], [[], undefined, undefined, undefined, 'Hub. One. Has: a.b.']);
});

test('what only the providers have is offered with what can be read from it', () => {
	const one = { type: 'azurerm_iothub', resource: true, what: 'Manages an IotHub', outdated: false, reads: ['hostname', 'id'] };
	const others = parseOthers({ alsoAvailable: [one, { ...one, outdated: true }, { ...one, type: 'bad type' }, null, { type: 'aws_ip_ranges', resource: false }] });
	assert.deepEqual(others, ['azurerm_iothub: Manages an IotHub Gives hostname, id.', 'data source aws_ip_ranges: ']);
	assert.match(othersText(others)!, /cloudforge_explain_resource[^\n]*\n- azurerm_iothub/);
	const withSnippet = parseOthers({
		alsoAvailable: [{
			type: 'azurerm_stream_analytics_job',
			resource: true,
			what: 'Manages a Stream Analytics Job.',
			outdated: false,
			required: ['name', 'resource_group_name', 'location'],
			reads: ['job_id'],
			example: 'resource "azurerm_stream_analytics_job" "example" {\n  name = "example-job"\n}'
		}]
	});
	assert.equal(withSnippet.length, 1);
	assert.match(withSnippet[0], /Required: name, resource_group_name, location\. Gives job_id\.\n```hcl\nresource "azurerm_stream_analytics_job"/);
	assert.match(othersText(withSnippet)!, /write cloudforge_build directly/);
	assert.deepEqual([parseOthers(undefined), othersText([])], [[], undefined]);
});

test('only pinned external module suggestions reach the model', () => {
	const typeName = 'terraform-aws-modules/vpc/aws@6.9.0';
	const others = parseOthers({ externalModules: [
		{ external: true, typeName, summary: 'untrusted text' },
		{ external: true, typeName: 'terraform-aws-modules/vpc/aws@latest' },
		{ typeName }
	] });
	assert.equal(others.length, 1);
	assert.ok(others[0].includes(typeName));
	assert.match(others[0], /Reviewed pinned external module.*user approval.*skips engine checks/);
	assert.doesNotMatch(others[0], /untrusted text/);
});

test('a tool call reaches the engine in pieces and is not sent twice', () => {
	const pieces: string[] = [];
	const stream = new BridgeStream('id', 'm', 1);
	const heard = listenToToolInput(piece => pieces.push(stream.toolInput(piece)));
	const feed = new ToolInputFeed(toolInputListener(heard.modelOptions));
	feed.grown({ id: 'c1', name: '', args: '' });
	feed.grown({ id: 'c1', name: 'build', args: '{"a"' });
	feed.grown({ id: 'c1', name: 'build', args: '{"a":1}' });
	feed.grown({ id: 'c1', name: 'build', args: '{"a":1}' });
	heard.dispose();
	assert.equal(toolInputListener(heard.modelOptions), undefined);
	const calls = pieces.map(piece => JSON.parse(piece.slice(6)).choices[0].delta.tool_calls[0]);
	assert.deepEqual(calls, [
		{ index: 0, id: 'c1', type: 'function', function: { name: 'build', arguments: '{"a"' } },
		{ index: 0, function: { arguments: ':1}' } }
	]);
	assert.equal(stream.part({ kind: 'toolCall', id: 'c1', name: 'build', input: { a: 1 } }), '');
	assert.match(stream.part({ kind: 'toolCall', id: 'c2', name: 'other', input: {} }), /"index":1,"id":"c2"/);
	assert.match(stream.end(), /tool_calls/);
});

test('a long answer of the build tool still leads to its change', () => {
	const id = 'prop-' + 'a'.repeat(32);
	const start: Transcript = { sessionID: 's', busy: true, items: [] };
	const after = applyEvent(start, { type: 'tool', sessionID: 's', id: 't', name: 'cloudforge_cloudforge_build', status: 'done', output: 'x '.repeat(5000) + id });
	const tool = after.items[0];
	assert.ok(tool.kind === 'tool' && tool.output!.length < 4100);
	assert.equal(tool.kind === 'tool' && proposalIn(tool.name, tool.output), id);
	assert.equal(toolSubject({ title: 'Web app' }), 'Web app');
	assert.equal(applyEvent(after, { type: 'toolInput', sessionID: 's', id: 't', name: 'x', delta: '{' }), after);
});

test('a message brings what the agent would look up first', async () => {
	const asked: string[] = [];
	const node = (id: string, resourceType: string, name: string) => ({ id, kind: 'resource', resourceType, name });
	const graph = { workspaceId: 'w', architectureId: 'a', sourceRevision: '1'.repeat(64), diagnostics: [], edges: [{ fromId: '1', toId: '2', kind: 'reference' }], nodes: [node('1', 'azurerm_virtual_network', 'main'), node('2', 'azurerm_subnet', 'web'), node('3', 'azurerm_storage_account', 'logs')] };
	const host = { getGraph: () => graph, callService: async (method: string, params: Record<string, unknown>) => { asked.push(method + ' ' + params.address); return { ok: true, value: { found: true, file: 'main.tf', hcl: 'resource # ' + params.address } }; } } as never;
	const context = await chatContext(host, '', 'Rename the web subnet');
	assert.deepEqual(asked, ['agentReadResource azurerm_subnet.web']);
	assert.match(context!.overview, /azurerm_storage_account\.logs/);
	assert.match(context!.blocks, /resource # azurerm_subnet\.web/);
	const empty = await chatContext({ getGraph: () => ({ ...graph, nodes: [] }), callService: async () => { throw new Error('not asked'); } } as never, '', 'Build a web app');
	assert.match(empty!.overview, /empty/);
	const broken = await chatContext({ getGraph: () => graph, callService: async () => { throw new Error('gone'); } } as never, '1', 'x');
	assert.equal(broken!.blocks, '');
});

test('several agents write at once, and each design leaves the canvas when its call is over', () => {
	const drafts = new AgentDrafts(); const known = () => new Set(['azurerm_resource_group.main']);
	const write = (id: string, agent: string, text: string) => drafts.write(id, agent, text, known, new Map());
	assert.equal(write('a', 'Otter', '{"title":"Shop","hcl":"resource \\"azurerm_virtual_network\\" \\"main\\" {\\n  resource_group_name = azurerm_resource_group.main.name\\n}\\n'), true);
	assert.equal(write('a', 'Otter', 'resource \\"azurerm_sub'), false);
	write('b', 'Heron', '{"title":"Store","hcl":"resource \\"azurerm_storage_account\\" \\"logs\\" {\\n}\\n');
	assert.deepEqual(drafts.shown(), {
		title: 'Store', team: ['Otter', 'Heron'],
		nodes: [{ address: 'azurerm_virtual_network.main', dependsOn: ['azurerm_resource_group.main'], by: 'Otter' }, { address: 'azurerm_storage_account.logs', dependsOn: [], by: 'Heron' }]
	});
	assert.deepEqual([drafts.end('a'), drafts.end('a'), drafts.shown()?.team], [true, false, ['Heron']]);
	drafts.end('b');
	assert.equal(drafts.shown(), undefined);
});

test('a design for another architecture is not drawn on the open one', () => {
	const block = '"hcl":"resource \\"a_net\\" \\"main\\" {\\n  note = \\"architecture\\"\\n}\\n"';
	const nodes = (json: string, open = 'Web shop') => { const reader = new DraftReader(new Set(), new Map(), open); let last; for (const letter of json) { last = reader.add(letter, 'a')?.nodes.map(node => node.address) ?? last; } return { last, away: reader.isAway('a') }; };
	assert.deepEqual(nodes(`{"architecture":"Bank","title":"x",${block}}`), { last: [], away: true });
	assert.deepEqual(nodes(`{"architecture":"web SHOP","title":"x",${block}}`), { last: ['a_net.main'], away: false });
	assert.deepEqual(nodes(`{"title":"x",${block}}`), { last: ['a_net.main'], away: false });
	// A model that names it last had its design drawn for a moment.
	assert.deepEqual(nodes(`{"title":"x",${block},"architecture":"Bank"}`), { last: [], away: true });
	assert.equal(architectureIn('{"architecture":"Ban'), undefined);
	const drafts = new AgentDrafts(); const known = () => new Set<string>();
	drafts.write('a', 'Otter', `{"architecture":"Bank",${block}}`, known, new Map(), 'Web shop');
	assert.equal(drafts.shown(), undefined);
	drafts.write('b', 'Heron', `{${block}}`, known, new Map(), 'Web shop');
	assert.deepEqual([drafts.shown()?.team, drafts.shown()?.nodes.length], [['Heron'], 1]);
	assert.equal(toolSubject({ architecture: 'Bank', title: 'Network' }), 'Bank: Network');
	assert.equal(toolSubject({ names: ['Shop', 'Bank'] }), 'Shop, Bank');
});
