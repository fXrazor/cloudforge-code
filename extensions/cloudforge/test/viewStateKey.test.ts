import test from 'node:test';
import assert from 'node:assert/strict';
import { architectureViewStateKey } from '../src/canvas/viewStateKey.ts';

test('the layout key survives a reopen, where the service gives the architecture a new id', () => {
	const before = architectureViewStateKey({ architectureName: 'ProjectOne', architectureId: 'architecture-aaaa' });
	const after = architectureViewStateKey({ architectureName: 'ProjectOne', architectureId: 'architecture-bbbb' });
	assert.equal(before, after);
});

test('names differing only by case share a layout, as Windows folders do', () => {
	assert.equal(
		architectureViewStateKey({ architectureName: 'Hub', architectureId: 'x' }),
		architectureViewStateKey({ architectureName: 'hub', architectureId: 'y' }),
	);
});

test('different architectures never share a layout key', () => {
	assert.notEqual(
		architectureViewStateKey({ architectureName: 'hub', architectureId: 'x' }),
		architectureViewStateKey({ architectureName: 'spoke', architectureId: 'x' }),
	);
});

test('a blank name falls back to the id, so unnamed canvases still keep their own layout', () => {
	assert.equal(architectureViewStateKey({ architectureName: '  ', architectureId: 'arch-7' }), 'id:arch-7');
	assert.equal(architectureViewStateKey({ architectureId: 'arch-8' }), 'id:arch-8');
});
