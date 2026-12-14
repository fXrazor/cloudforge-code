import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewedCodeIsCurrent } from './codeReview.ts';

test('a reviewed Terraform draft stays applicable when the canvas source has not changed', () => {
	assert.equal(reviewedCodeIsCurrent({ base: 'before', text: 'after' }, 'before', 'after'), true);
	assert.equal(reviewedCodeIsCurrent({ base: 'before', text: 'after' }, 'changed', 'after'), false);
	assert.equal(reviewedCodeIsCurrent({ base: 'before', text: 'after' }, 'before', 'edited again'), false);
});
