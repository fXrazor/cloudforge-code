import assert from 'node:assert/strict';
import test from 'node:test';
import { sampleArchitecture } from './fixture.ts';
import { changesPreservedCode, reviewedCodeIsCurrent } from './codeReview.ts';

test('a reviewed Terraform draft stays applicable when the canvas source has not changed', () => {
	assert.equal(reviewedCodeIsCurrent({ base: 'before', text: 'after' }, 'before', 'after'), true);
	assert.equal(reviewedCodeIsCurrent({ base: 'before', text: 'after' }, 'changed', 'after'), false);
	assert.equal(reviewedCodeIsCurrent({ base: 'before', text: 'after' }, 'before', 'edited again'), false);
});

test('editing a literal alongside preserved Terraform stays live while expression edits require review', () => {
	const original = sampleArchitecture().resources[0];
	const entry = { ...original, terraformExtras: { attrs: { name: { $expr: 'var.prefix' } }, blocks: [] } };
	assert.equal(changesPreservedCode([entry], [{ ...structuredClone(entry), region: 'westus' }]), false);
	assert.equal(changesPreservedCode([entry], [original]), true);
	assert.equal(changesPreservedCode([original], [entry]), true);
});
