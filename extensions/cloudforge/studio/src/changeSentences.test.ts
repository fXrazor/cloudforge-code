/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import { describeChange } from './changeSentences.ts';

test('a field change with no risk says it takes effect on the next plan', () => {
	const result = describeChange({ kind: 'setField', resourceLabel: 'web-tier', field: 'sku', before: 'Basic', after: 'Standard' });
	assert.equal(result.text, 'Set sku on web-tier from “Basic” to “Standard”. This takes effect on the next plan, with no restart.');
	assert.equal(result.needsConfirm, false);
	assert.equal(result.risk, 'none');
});

test('a replacement-forcing field change needs confirm and names the data risk', () => {
	const result = describeChange({ kind: 'setField', resourceLabel: 'rg-main', field: 'location', before: 'uksouth', after: 'westeurope', risk: 'replacement' });
	assert.equal(result.needsConfirm, true);
	assert.match(result.text, /replaces the resource, so its existing data can be lost/);
});

test('a restart-only change does not need confirm', () => {
	const result = describeChange({ kind: 'setField', resourceLabel: 'vm-1', field: 'machine_type', before: 'e2', after: 'n2', risk: 'restart' });
	assert.equal(result.needsConfirm, false);
	assert.match(result.text, /restarts the resource/);
});

test('sensitive values are never printed', () => {
	const result = describeChange({ kind: 'setField', resourceLabel: 'db', field: 'admin_password', before: 'old-secret', after: 'new-secret', sensitive: true });
	assert.ok(!result.text.includes('old-secret'));
	assert.ok(!result.text.includes('new-secret'));
	assert.match(result.text, /\[hidden\] to \[hidden\]/);
});

test('removing a resource names its dependents and always confirms', () => {
	const result = describeChange({ kind: 'removeResource', resourceLabel: 'subnet-a', dependents: ['vm-1', 'vm-2', 'nic-1', 'nic-2'] });
	assert.equal(result.needsConfirm, true);
	assert.match(result.text, /vm-1, vm-2, nic-1 and 1 more depend on it\./);
});

test('renaming a resource confirms and says the data can be lost', () => {
	const result = describeChange({ kind: 'renameResource', resourceLabel: 'web', newLabel: 'web-tier' });
	assert.equal(result.needsConfirm, true);
	assert.match(result.text, /Rename web to web-tier\. This replaces the resource/);
});

test('adding a resource changes nothing else and needs no confirm', () => {
	const result = describeChange({ kind: 'addResource', resourceLabel: 'storage-account' });
	assert.equal(result.needsConfirm, false);
	assert.match(result.text, /Nothing else changes/);
});

test('an empty value reads as empty, not as a blank quote', () => {
	const result = describeChange({ kind: 'setField', resourceLabel: 'vm', field: 'tags', before: '', after: 'prod' });
	assert.match(result.text, /from empty to/);
});
