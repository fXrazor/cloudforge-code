/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeReturningLayout, planBringBack } from '../src/history/bringBack.ts';
import { parseRevisionSummary, revisionTitle, type RevisionSummary } from '../src/history/revisionModel.ts';

const hex = (n: number): string => n.toString(16).padStart(32, '0');
const revision = (n: number, extra: Record<string, unknown> = {}): RevisionSummary => parseRevisionSummary({
	id: hex(n), sequence: n, ...(n > 1 ? { parentId: hex(n - 1) } : {}), createdMs: n, label: 'Saved main.tf from the canvas', origin: 'user', operation: 'save', kind: 'revision',
	subsystems: ['code'], authoring: 'generated', layoutOnly: false, resourceCount: 1, fileCount: 1, changes: [], resources: [], ...extra,
})!;
const removed = (address: string, file = 'main.tf') => ({ address, change: 'removed' as const, file, attributes: [] });

const before = `resource "azurerm_resource_group" "rg" {
  name = "old"
}

# The app server
# keep this note
resource "azurerm_linux_virtual_machine" "app" {
  name = "vm"
  custom_data = <<EOT
resource "fake" "x" {
}
EOT
}

data "azurerm_client_config" "me" {}
`;

test('only the deleted blocks come back, with their comments, and later edits stay', () => {
	const now = 'resource "azurerm_resource_group" "rg" {\n  name = "edited later"\n}\n\nresource "azurerm_storage_account" "new" {\n}\n';
	const plan = planBringBack([removed('azurerm_linux_virtual_machine.app'), removed('data.azurerm_client_config.me')], new Map([['main.tf', before]]), new Map([['main.tf', now]]));
	assert.deepEqual(plan.addresses, ['azurerm_linux_virtual_machine.app', 'data.azurerm_client_config.me']);
	assert.equal(plan.files.length, 1);
	assert.equal(plan.files[0].created, false);
	assert.ok(plan.files[0].text.startsWith(now.trimEnd() + '\n\n# The app server\n# keep this note\nresource "azurerm_linux_virtual_machine" "app" {'));
	assert.ok(plan.files[0].text.includes('EOT\n}\n\ndata "azurerm_client_config" "me" {}\n'));
	assert.ok(!plan.files[0].text.includes('"old"'));
});

test('what is declared again, or cannot be read, is left alone and reported', () => {
	const plan = planBringBack([removed('azurerm_resource_group.rg'), removed('module.gone'), removed('locals@main.tf')], new Map([['main.tf', before]]), new Map([['other.tf', 'resource "azurerm_resource_group" "rg" {\n}\n']]));
	assert.deepEqual([plan.files.length, plan.addresses, plan.alreadyThere, plan.notFound], [0, [], ['azurerm_resource_group.rg'], ['module.gone']]);
});

test('a deleted file is created again and Windows line endings are kept', () => {
	const created = planBringBack([removed('azurerm_resource_group.rg', 'gone.tf')], new Map([['gone.tf', before]]), new Map());
	assert.deepEqual([created.files[0].name, created.files[0].created, created.files[0].text], ['gone.tf', true, 'resource "azurerm_resource_group" "rg" {\n  name = "old"\n}\n']);
	const windows = planBringBack([removed('azurerm_resource_group.rg')], new Map([['main.tf', before]]), new Map([['main.tf', 'variable "a" {\r\n}\r\n']]));
	assert.equal(windows.files[0].text, 'variable "a" {\r\n}\r\n\r\nresource "azurerm_resource_group" "rg" {\r\n  name = "old"\r\n}\r\n');
});

test('returning resources take their old place; nothing else on the canvas moves', () => {
	const old = JSON.stringify({ addresses: { a1: 'azurerm_x.app', b1: 'azurerm_x.other' }, nodePositions: { visual: { a1: { x: 5, y: 6 }, b1: { x: 1, y: 1 } } }, frames: [{ id: 'old' }] });
	const now = JSON.stringify({ addresses: { b1: 'azurerm_x.other' }, nodePositions: { visual: { b1: { x: 90, y: 90 } } }, frames: [{ id: 'new' }] });
	assert.deepEqual(JSON.parse(mergeReturningLayout(old, now, ['azurerm_x.app'])!), {
		addresses: { a1: 'azurerm_x.app', b1: 'azurerm_x.other' }, nodePositions: { visual: { a1: { x: 5, y: 6 }, b1: { x: 90, y: 90 } } }, frames: [{ id: 'new' }],
	});
	assert.equal(mergeReturningLayout(undefined, now, ['azurerm_x.app']), undefined);
});

test('rows say what happened, and a restore says which side of the change it went to', () => {
	const deleted = revision(5, { resources: [removed('azurerm_a.x'), removed('azurerm_b.y'), removed('azurerm_c.z')] });
	assert.equal(revisionTitle(deleted), 'Deleted 3 resources: azurerm_a.x, azurerm_b.y and 1 more');
	assert.equal(revisionTitle(revision(6, { resources: [removed('azurerm_a.x'), { address: 'azurerm_d.w', change: 'added', attributes: [] }] })), 'Deleted 1 resource, added 1');
	assert.equal(revisionTitle(revision(7)), 'Saved main.tf from the canvas', 'nothing to name');
	assert.equal(revisionTitle(revision(8, { label: 'AI: add firewall', resources: [removed('azurerm_a.x')] })), 'AI: add firewall', 'given names stay');
	const restore = revision(10, { kind: 'restore', restoredFrom: hex(5), label: 'Restored Saved main.tf from the canvas' });
	assert.equal(revisionTitle(restore, [restore, deleted]), 'Went back to just after #5 (Deleted 3 resources)');
	assert.equal(revisionTitle(restore), 'Restored Saved main.tf from the canvas');
});
