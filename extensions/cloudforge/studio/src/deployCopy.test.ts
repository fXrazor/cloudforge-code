import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deployIntro } from './deployCopy.ts';

test('deploy copy names every installed engine and the one this plan uses', () => {
	assert.equal(deployIntro(undefined, []), 'Install OpenTofu or Terraform to deploy.');
	assert.match(deployIntro('openTofu', ['openTofu', 'terraform']), /OpenTofu and Terraform are installed/);
	assert.match(deployIntro('openTofu', ['openTofu', 'terraform']), /This plan uses OpenTofu/);
	assert.match(deployIntro('terraform', ['terraform']), /This plan uses Terraform/);
	assert.doesNotMatch(deployIntro('terraform', ['terraform']), /OpenTofu and Terraform are installed/);
});
