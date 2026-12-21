import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deployIntro, deployPreflightStatus, engineForChoice, isPlanStale, planSummaryLabel } from './deployCopy.ts';

test('deploy copy names every installed engine and the one this plan uses', () => {
	assert.equal(deployIntro(undefined, []), 'Install OpenTofu or Terraform to deploy.');
	assert.match(deployIntro('openTofu', ['openTofu', 'terraform']), /OpenTofu and Terraform are installed/);
	assert.match(deployIntro('openTofu', ['openTofu', 'terraform']), /This plan uses OpenTofu/);
	assert.match(deployIntro('terraform', ['terraform']), /This plan uses Terraform/);
	assert.doesNotMatch(deployIntro('terraform', ['terraform']), /OpenTofu and Terraform are installed/);
});

test('engine picker: a fixed engine runs only when installed; Auto says the lock file decides', () => {
	assert.equal(engineForChoice('auto', ['openTofu', 'terraform']), 'openTofu');
	assert.equal(engineForChoice('terraform', ['openTofu', 'terraform']), 'terraform');
	assert.equal(engineForChoice('terraform', ['openTofu']), undefined);
	assert.match(deployIntro('openTofu', ['openTofu', 'terraform'], 'auto'), /Engine: Auto \(from the lock file, OpenTofu by default\)/);
	assert.match(deployIntro('terraform', ['openTofu', 'terraform'], 'terraform'), /This plan uses Terraform/);
	assert.match(deployIntro(undefined, ['openTofu'], 'terraform'), /Terraform is chosen for this architecture but is not installed/);
});

test('deployPreflightStatus reports clear priority from blocking states down to ready', () => {
	assert.deepEqual(deployPreflightStatus({ hasWorkspace: true, hasEngine: true, isLinkedRepository: true, cliValidateFailed: false, localErrors: 0, localWarnings: 0 }), { label: 'Copy to project', tone: 'warn' });
	assert.deepEqual(deployPreflightStatus({ hasWorkspace: false, hasEngine: true, isLinkedRepository: false, cliValidateFailed: false, localErrors: 0, localWarnings: 0 }), { label: 'No project', tone: 'warn' });
	assert.deepEqual(deployPreflightStatus({ hasWorkspace: true, hasEngine: false, isLinkedRepository: false, cliValidateFailed: false, localErrors: 0, localWarnings: 0 }), { label: 'No engine', tone: 'err' });
	assert.deepEqual(deployPreflightStatus({ hasWorkspace: true, hasEngine: true, isLinkedRepository: false, cliValidateFailed: true, localErrors: 0, localWarnings: 0 }), { label: 'Validate failed', tone: 'err' });
	assert.deepEqual(deployPreflightStatus({ hasWorkspace: true, hasEngine: true, isLinkedRepository: false, cliValidateFailed: false, localErrors: 2, localWarnings: 1 }), { label: '2 advisory', tone: 'warn' });
	assert.deepEqual(deployPreflightStatus({ hasWorkspace: true, hasEngine: true, isLinkedRepository: false, cliValidateFailed: false, localErrors: 0, localWarnings: 1 }), { label: '1 warning', tone: 'warn' });
	assert.deepEqual(deployPreflightStatus({ hasWorkspace: true, hasEngine: true, isLinkedRepository: false, cliValidateFailed: false, localErrors: 0, localWarnings: 0 }), { label: 'Ready', tone: 'ok' });
});

test('isPlanStale and planSummaryLabel accurately reflect revision drift and zero-change plans', () => {
	assert.equal(isPlanStale('rev-1', 'rev-2'), true);
	assert.equal(isPlanStale('rev-2', 'rev-2'), false);
	assert.equal(isPlanStale(undefined, 'rev-2'), false);
	assert.equal(planSummaryLabel({ create: 0, update: 0, replace: 0, delete: 0, total: 0 }), 'No changes');
	assert.equal(planSummaryLabel({ create: 2, update: 1, replace: 0, delete: 1, total: 4 }), '+2 ~1 ±0 -1');
});
