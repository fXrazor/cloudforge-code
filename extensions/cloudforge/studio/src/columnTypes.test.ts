/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultsFor, freeName, listType, plainType, typeGroups } from './columnTypes.ts';

test('a new column or copy gets a name that is free, whatever the case', () => {
	assert.equal(freeName('total', [{ name: 'id' }]), 'total');
	assert.equal(freeName('total', [{ name: 'Total' }, { name: 'total_2' }]), 'total_3');
});

test('default values follow the type of the column', () => {
	assert.deepEqual(defaultsFor('timestamptz'), ['now()']);
	assert.deepEqual(defaultsFor('time'), ['current_time']);
	assert.deepEqual(defaultsFor('numeric(10,2)'), ['0']);
	assert.deepEqual(defaultsFor('boolean'), ['true', 'false']);
	assert.deepEqual(defaultsFor('uuid'), ['gen_random_uuid()']);
	assert.deepEqual(defaultsFor('integer[]'), ["'{}'"]);
	for (const type of ['interval', 'bigserial', 'bytea', '']) { assert.deepEqual(defaultsFor(type), [], type); }
	const lists = [{ name: 'Status', table: { values: true, columns: [{ id: 'a', name: 'new', type: '' }, { id: 'b', name: "can't", type: '' }] } }] as const;
	assert.deepEqual(defaultsFor('status', lists), ["'new'", "'can''t'"]);
});

test('an array type is the plain type with brackets', () => {
	assert.equal(plainType('varchar(20)[]'), 'varchar(20)'); assert.ok(listType('integer[]')); assert.ok(!listType('integer'));
	const all = typeGroups.flatMap(group => group.types); assert.equal(new Set(all).size, all.length);
});
