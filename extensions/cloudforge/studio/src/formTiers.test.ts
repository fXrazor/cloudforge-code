/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyFieldTier, groupFieldsByTier, FORM_TIER_ORDER, FORM_TIER_LABEL } from './formTiers.ts';

test('classifyFieldTier: read-only/computed → technical', () => {
	assert.equal(classifyFieldTier({ readOnly: true }), 'technical');
	assert.equal(classifyFieldTier({ access: 'computedOnly' }), 'technical');
	assert.equal(classifyFieldTier({ access: 'readOnly' }), 'technical');
	// technical wins even when required is also set (a required computed output is still read-only)
	assert.equal(classifyFieldTier({ readOnly: true, required: true }), 'technical');
});

test('classifyFieldTier: required → essential', () => {
	assert.equal(classifyFieldTier({ required: true }), 'essential');
	assert.equal(classifyFieldTier({ access: 'required' }), 'essential');
});

test('classifyFieldTier: risk/sensitivity → recommended', () => {
	assert.equal(classifyFieldTier({ riskGuidance: 'Publicly reachable.' }), 'recommended');
	assert.equal(classifyFieldTier({ sensitivity: 'high' }), 'recommended');
	assert.equal(classifyFieldTier({ sensitivity: 'medium' }), 'recommended');
});

test('classifyFieldTier: plain optional → advanced; unknown → advanced', () => {
	assert.equal(classifyFieldTier({ sensitivity: 'low' }), 'advanced');
	assert.equal(classifyFieldTier({}), 'advanced');
	assert.equal(classifyFieldTier(undefined), 'advanced');
});

test('groupFieldsByTier preserves order within a tier and never drops a field', () => {
	const grouped = groupFieldsByTier([
		{ tier: 'essential' as const, value: 'a' },
		{ tier: 'advanced' as const, value: 'b' },
		{ tier: 'essential' as const, value: 'c' },
		{ tier: 'recommended' as const, value: 'd' },
		{ tier: 'technical' as const, value: 'e' },
	]);
	assert.deepEqual(grouped.essential, ['a', 'c']);
	assert.deepEqual(grouped.recommended, ['d']);
	assert.deepEqual(grouped.advanced, ['b']);
	assert.deepEqual(grouped.technical, ['e']);
	const total = FORM_TIER_ORDER.reduce((n, tier) => n + grouped[tier].length, 0);
	assert.equal(total, 5, 'no field is dropped');
});

test('every tier has a non-empty display label', () => {
	for (const tier of FORM_TIER_ORDER) {
		assert.ok(FORM_TIER_LABEL[tier].length > 0, tier);
	}
});