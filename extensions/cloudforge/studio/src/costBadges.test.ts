/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { costBadgeViews } from './costBadges.ts';
import { sampleArchitecture } from './fixture.ts';
import { designCanvasNodes } from './canvasProjection.ts';
import type { HostCostBadges } from './webviewBridge.ts';

const revision = 'a'.repeat(64);
const badges: HostCostBadges = {
	sourceRevision: revision,
	currency: 'USD',
	items: {
		'azurerm_linux_virtual_machine.vm-application': { monthly: 70.08, partial: false, free: false },
		'azurerm_network_interface.nic-application': { partial: false, free: true },
		'azurerm_kubernetes_cluster.aks-production': { monthly: 140, partial: true, free: false },
		'azurerm_storage_account.stplatformdata': { partial: true, free: false },
		'azurerm_virtual_network.vnet-production': { partial: false, free: true },
	},
};

test('each resource gets its own badge; a missing price is never zero', () => {
	const views = costBadgeViews(sampleArchitecture(), badges, revision);
	assert.match(views.get('vm')!.text, /70\.08/);
	assert.equal(views.get('vm')!.tone, 'priced');
	assert.equal(views.has('nic'), false, 'a free resource shows no badge');
	assert.match(views.get('cluster')!.text, /^≥ .*140/);
	assert.equal(views.get('storage')!.text, 'No price');
	assert.equal(views.has('gateway'), false, 'no estimate line, no badge');
});

test('containers add up what is drawn inside them', () => {
	const views = costBadgeViews(sampleArchitecture(), badges, revision);
	// vnet: itself (free) + subnet (none) + vm 70.08 + nic (free) = 70.08, fully priced.
	assert.match(views.get('network')!.text, /70\.08/);
	assert.match(views.get('network')!.title, /3 resources in this group/);
	// resource group also holds the partial cluster and the unpriced storage account.
	assert.match(views.get('resource-group')!.text, /^≥ .*210/);
});

test('an estimate for other files shows nothing', () => {
	assert.equal(costBadgeViews(sampleArchitecture(), badges, 'b'.repeat(64)).size, 0);
	assert.equal(costBadgeViews(sampleArchitecture(), null, revision).size, 0);
});

test('the projection carries the badge to the node', () => {
	const architecture = sampleArchitecture();
	const costs = costBadgeViews(architecture, badges, revision);
	const vm = designCanvasNodes(architecture, 'visual', [], { costs }).find(node => node.id === 'vm');
	assert.equal(vm?.type === 'resource' ? vm.data.cost?.tone : undefined, 'priced');
});
