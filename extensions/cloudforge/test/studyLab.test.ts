/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The practice architecture of a study question: what it says as Terraform, what is only drawn, and how it lies on the board.

import test from 'node:test';
import assert from 'node:assert/strict';
import { labConcept, studyLab } from '../src/learning/studyLab.ts';
import type { StudyQuestion } from '../src/learning/study.ts';
import { isValidArchitectureName } from '../src/importSelections.ts';
import { boardProblems } from '../studio/src/boardQuality.ts';
import { projectGraphSnapshotToArchitecture } from '../studio/src/serviceAdapter.ts';
import { applyTemplateLayout, parseTemplateLayout } from '../studio/src/templateLayout.ts';

/** The AZ-104 question of the brief, with other rows where a test needs them. */
function question(rows: string[][], kind = 'Network Security Group', source = 'TDNSG1'): StudyQuestion {
	const networks = rows.filter(row => row[1] === 'Virtual Network').map(row => row[0]);
	return {
		id: 'q-1', kind: 'singleChoice', scenario: 'Your company has an Azure subscription named `TDSubcription1`. It contains the following resources:', statements: [], figures: [], confidence: 100, problems: [],
		tables: [{ header: ['Name', 'Type', 'Region', 'Resource Group'], rows }], prompt: `Which subnet or subnets can you associate \`${source}\` with?`,
		options: networks.map((name, i) => ({ id: 'ABCDEF'[i], text: `You can associate it to the subnet of \`${name}\` only.` })), source: { document: 'az-104.md', number: '1', importedAt: '2026-12-23T12:00:00Z' }
	} as StudyQuestion;
}
const NSG = ['TDNSG1', 'Network Security Group', 'East Asia', 'TD4'];
const az104 = question([['TDVnet1', 'Virtual Network', 'Southeast Asia', 'TD1'], ['TDVnet2', 'Virtual Network', 'Southeast Asia', 'TD2'], ['TDVnet3', 'Virtual Network', 'East Asia', 'TD3'], NSG]);
const code = (lab: NonNullable<ReturnType<typeof studyLab>>) => lab.files.map(file => file.contents).join('\n');
const count = (text: string, type: string) => text.match(new RegExp(`^resource "${type}"`, 'gm'))?.length ?? 0;

/** The board as the canvas shows it, from the Terraform and the layout. */
function board(lab: NonNullable<ReturnType<typeof studyLab>>) {
	const blocks = [...code(lab).matchAll(/^resource "(\w+)" "(\w+)" \{\n([\s\S]*?)^\}/gm)].map(([, type, name, body]) => ({ id: `${type}.${name}`, type, name, body }));
	const { architecture } = projectGraphSnapshotToArchitecture({
		workspaceId: 'w', architectureId: 'a', architectureName: 'A', sourceRevision: '1'.repeat(64), status: 'complete', diagnostics: [],
		nodes: blocks.map(({ id, type, name }) => ({ id, kind: 'resource' as const, resourceType: type, name, label: name, hasSource: true, sourceFile: 'main.tf' })),
		edges: blocks.flatMap(({ id, body }) => blocks.filter(other => new RegExp(`\\b${other.id.replace('.', '\\.')}\\.`).test(body)).map(other => ({ fromId: id, toId: other.id, kind: 'reference' as const })))
	});
	const result = applyTemplateLayout(architecture, parseTemplateLayout(lab.layout)!, { placement: 'asIs' });
	return { ...result, blocks };
}

test('before the answer: every resource of the question, all candidates alike, and no association', () => {
	const lab = studyLab(az104, false, 'AZ-104')!;
	const text = code(lab);
	assert.deepEqual(['resource_group', 'virtual_network', 'subnet', 'network_security_group'].map(type => count(text, `azurerm_${type}`)), [4, 3, 3, 1]);
	assert.ok(!/association"/.test(text));
	const layout = lab.layout as { connections: Record<string, unknown>[] };
	assert.equal(layout.connections.length, 3);
	const looks = new Set(layout.connections.map(({ source: _source, target: _target, ...look }) => JSON.stringify(look)));
	assert.equal(looks.size, 1, 'one candidate looks different from the others');
	assert.ok(!/both in East Asia|Not possible|Associated/.test(JSON.stringify(lab)), 'the board gives the answer away');
	assert.ok(isValidArchitectureName(lab.name) && lab.name.startsWith('AZ-104'));
	// The same question always gives the same architecture.
	assert.deepEqual(studyLab(az104, false, 'AZ-104'), lab);
});

test('after the answer: only the valid association is in the Terraform, the refused ones are drawings', () => {
	const lab = studyLab(az104, true, 'AZ-104')!;
	const associations = [...code(lab).matchAll(/^resource "azurerm_subnet_network_security_group_association" "(\w+)"/gm)].map(match => match[1]);
	assert.deepEqual(associations, ['tdvnet3']);
	const { connections } = lab.layout as { connections: { target: string; label: string; pattern: string }[] };
	assert.deepEqual(connections.map(line => [line.target, line.label, line.pattern]), [
		['azurerm_subnet.tdvnet1', 'Not possible: other region', 'dashed'], ['azurerm_subnet.tdvnet2', 'Not possible: other region', 'dashed'], ['azurerm_subnet.tdvnet3', 'Associated: same region', 'solid']
	]);
	assert.notEqual(lab.name, studyLab(az104, false, 'AZ-104')!.name);
	// Every drawn line is a drawing on the canvas too: it never counts as something from the code.
	const { architecture, missing, placed, blocks } = board(lab);
	assert.deepEqual([missing.length, placed], [0, blocks.length]);
	assert.equal(architecture.connections.filter(line => line.origin?.kind !== 'service').length, 3);
	assert.equal(architecture.resources.length, blocks.length);
});

test('what the question does not say is marked as made up, in the code and on the board', () => {
	const lab = studyLab(az104, true)!;
	for (const value of code(lab).split('\n').filter(line => /address_space|^ {2}location = /.test(line))) { assert.match(value, /# Made up/); }
	const guide = (lab.layout as { items: { id: string; doc?: { body: string } }[] }).items.find(item => item.id === 'lab-guide')!.doc!.body;
	assert.match(guide, /Made up for this exercise/);
	assert.match(guide, /learn\.microsoft\.com/);
});

test('the board is tidy for every way regions and groups can lie', () => {
	const vnet = (name: string, region: string, group: string) => [name, 'Virtual Network', region, group];
	const cases: Record<string, StudyQuestion> = {
		'the AZ-104 question': az104,
		'one group with two regions': question([vnet('VNET1', 'West Europe', 'RG1'), vnet('VNET2', 'North Europe', 'RG1'), vnet('VNET3', 'West Europe', 'RG2'), ['TDNSG1', 'Network Security Group', 'West Europe', 'RG1']]),
		'three regions': question([vnet('VNET1', 'UK South', 'RG1'), vnet('VNET2', 'North Europe', 'RG2'), vnet('VNET3', 'East Asia', 'RG3'), NSG]),
		'its own group and another in its region': question([vnet('VNET1', 'East Asia', 'TD4'), vnet('VNET2', 'North Europe', 'RG2'), vnet('VNET3', 'UK South', 'RG3'), vnet('VNET4', 'East Asia', 'RG4'), NSG]),
		'everything in one region': question([vnet('VNET1', 'East Asia', 'RG1'), vnet('VNET2', 'East Asia', 'RG2'), NSG]),
		'nothing in its region': question([vnet('VNET1', 'West Europe', 'RG1'), vnet('VNET2', 'West Europe', 'RG1'), NSG]),
		'a route table': question([vnet('VNET1', 'West Europe', 'RG1'), vnet('VNET2', 'East Asia', 'RG1'), ['RT1', 'Route table', 'East Asia', 'RG2']], 'Route table', 'RT1')
	};
	for (const [name, item] of Object.entries(cases)) {
		for (const shown of [false, true]) {
			const lab = studyLab(item, shown);
			assert.ok(lab, name);
			assert.deepEqual(boardProblems(board(lab).architecture), [], `${name}, ${shown ? 'after' : 'before'} the answer`);
		}
	}
});

test('names from a document cannot become code', () => {
	const lab = studyLab(question([['VNET"1${file("x")}', 'Virtual Network', 'East Asia', 'RG\n}\nresource "null_resource" "x" {}'], ['VNET2', 'Virtual Network', 'West Europe', 'RG2'], NSG]), true);
	assert.ok(lab);
	assert.equal(count(code(lab), 'null_resource'), 0);
	assert.ok(!/[^$]\$\{/.test(code(lab).replaceAll(/^#.*$/gm, '')));
});

test('a question without regions or without networks has no practice architecture', () => {
	assert.equal(labConcept({ ...az104, tables: [] }), undefined);
	assert.equal(studyLab({ ...az104, tables: [{ header: ['Name', 'Type'], rows: [['TDVnet1', 'Virtual Network'], ['TDNSG1', 'Network Security Group']] }] } as StudyQuestion, false), undefined);
});
