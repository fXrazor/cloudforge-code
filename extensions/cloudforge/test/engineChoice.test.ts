import assert from 'node:assert/strict';
import test from 'node:test';
import { effectiveEngine, engineChoiceKey, engineChoiceProblem, parseEngineChoice } from '../src/deploy/engineChoice.ts';

test('engine choice parses, defaults to auto and wins over a requested engine', () => {
	assert.equal(parseEngineChoice('terraform'), 'terraform');
	assert.equal(parseEngineChoice('openTofu'), 'openTofu');
	assert.equal(parseEngineChoice('opentofu'), 'auto');
	assert.equal(parseEngineChoice(undefined), 'auto');
	assert.equal(effectiveEngine('auto'), undefined);
	assert.equal(effectiveEngine('auto', 'openTofu'), 'openTofu');
	assert.equal(effectiveEngine('terraform', 'openTofu'), 'terraform');
	assert.equal(engineChoiceKey('arch-1'), 'cloudforge.engineChoice.arch-1');
	assert.equal(engineChoiceProblem('terraform', ['openTofu']), 'Terraform is not installed. Install it on your PATH, or choose another engine.');
	assert.equal(engineChoiceProblem('terraform', ['openTofu', 'terraform']), undefined);
	assert.equal(engineChoiceProblem('auto', []), undefined);
});
