/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveFieldDescription } from './fieldImpact.ts';
import type { HostFormSchema } from './liveSchema.ts';

function schema(overrides: Partial<HostFormSchema> = {}): HostFormSchema {
	return {
		kind: 'resource',
		typeName: 'azurerm_network_security_group',
		providerSource: 'hashicorp/azurerm',
		providerVersion: '5.14.0',
		description: '',
		docsUrl: 'https://registry.terraform.io/providers/hashicorp/azurerm/5.14.0/docs/resources/network_security_group',
		exampleHcl: '',
		attributes: [
			{ name: 'name', path: 'name', access: 'required', valueType: 'string', description: 'The name of the security group.' },
		],
		blocks: [
			{
				name: 'security_rule',
				path: 'security_rule',
				description: 'A security rule.',
				attributes: [
					{ name: 'priority', path: 'security_rule.priority', access: 'required', valueType: 'number', description: 'Duplicate priorities in the same direction are rejected by Azure.' },
					{ name: 'destination_port_range', path: 'security_rule.destination_port_range', access: 'optional', valueType: 'string', description: 'A rule open to the Internet on SSH (22) or RDP (3389) is a common security mistake.' },
				],
			},
		],
		outputs: [],
		...overrides,
	};
}

test('resolveFieldDescription reads a top-level attribute by path or name', () => {
	assert.equal(resolveFieldDescription(schema(), 'name'), 'The name of the security group.');
});

test('Q13: resolveFieldDescription finds a nested block attribute by its full path', () => {
	assert.equal(
		resolveFieldDescription(schema(), 'security_rule.destination_port_range'),
		'A rule open to the Internet on SSH (22) or RDP (3389) is a common security mistake.',
	);
	assert.equal(resolveFieldDescription(schema(), 'security_rule.priority'), 'Duplicate priorities in the same direction are rejected by Azure.');
});

test('Q13: an unrelated or unknown path resolves to empty, never a wrong description', () => {
	assert.equal(resolveFieldDescription(schema(), 'security_rule.unknown'), '');
	assert.equal(resolveFieldDescription(schema(), 'not_a_field'), '');
	assert.equal(resolveFieldDescription(undefined, 'name'), '');
});

test('a top-level match wins over a same-named nested attribute', () => {
	const base = schema();
	const withCollision: HostFormSchema = {
		...base,
		blocks: base.blocks.map(block => ({
			...block,
			attributes: [...block.attributes, { name: 'name', path: 'security_rule.name', access: 'optional' as const, valueType: 'string' as const, description: 'Nested name.' }],
		})),
	};
	assert.equal(resolveFieldDescription(withCollision, 'name'), 'The name of the security group.');
});