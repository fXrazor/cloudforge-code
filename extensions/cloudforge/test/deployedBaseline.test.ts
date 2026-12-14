/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planCost, type PlanOperation } from '../src/deploy/deployPlanModel.ts';
import { makeBaseline, parseBaseline } from '../src/finops/deployedBaseline.ts';

const op = (address: string, action: PlanOperation['action']): PlanOperation => ({ address, action, status: 'planned', inGraph: true }) as PlanOperation;

test('plan cost delta against the last deploy', () => {
	const now = new Map([
		['azurerm_linux_virtual_machine.web', { monthly: 120, partial: false, free: false }],
		['azurerm_managed_disk.data', { monthly: 10, partial: false, free: false }],
		['azurerm_storage_account.logs', { partial: true, free: false }],
	]);
	const before = makeBaseline('r1', 'GBP', new Map([
		['azurerm_linux_virtual_machine.web', { monthly: 70, partial: false, free: false }],
		['azurerm_public_ip.old', { monthly: 3, partial: false, free: false }],
		['azurerm_virtual_network.net', { partial: false, free: true }],
	]), 1000);
	const cost = planCost([
		op('azurerm_linux_virtual_machine.web', 'update'),   // +50
		op('azurerm_managed_disk.data', 'create'),           // +10
		op('azurerm_public_ip.old', 'delete'),               // -3
		op('azurerm_virtual_network.net', 'delete'),         // -0
		op('azurerm_storage_account.logs', 'create'),        // unknown
	], now, 'GBP', before);
	assert.equal(cost.delta?.monthly, 57);
	assert.equal(cost.delta?.unknown, 1);
	assert.equal(cost.delta?.since, 1000);
});

test('no delta without a baseline in the same currency', () => {
	const now = new Map([['a.b', { monthly: 1, partial: false, free: false }]]);
	assert.equal(planCost([op('a.b', 'create')], now, 'GBP').delta, undefined);
	assert.equal(planCost([op('a.b', 'create')], now, 'GBP', makeBaseline('r', 'USD', new Map(), 1)).delta, undefined);
});

test('a destroy baseline has nothing deployed, so creates are the whole change', () => {
	const now = new Map([['a.b', { monthly: 5, partial: false, free: false }]]);
	assert.equal(planCost([op('a.b', 'create')], now, 'EUR', makeBaseline('r', 'EUR', undefined, 1)).delta?.monthly, 5);
});

test('stored baselines are validated', () => {
	assert.equal(parseBaseline(null), undefined);
	assert.equal(parseBaseline({ sourceRevision: 'r', currency: 'GBP' }), undefined);
	const parsed = parseBaseline({ sourceRevision: 'r', currency: 'GBP', recordedAt: 5, items: { 'a.b': { monthly: 2, partial: false, free: false }, bad: { monthly: 'x', partial: false, free: false } } });
	assert.deepEqual(Object.keys(parsed!.items), ['a.b']);
});
