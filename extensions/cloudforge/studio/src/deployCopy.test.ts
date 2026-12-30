import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deployIntro, deployPreflightStatus, engineForChoice, engineStatus, isPlanStale, planActionLabel, planSummaryLabel, secondsText, sortPlanChanges } from './deployCopy.ts';

test('deploy intro is short and says when the chosen engine is missing', () => {
	assert.equal(deployIntro(undefined, []), 'Install OpenTofu or Terraform to deploy.');
	assert.match(deployIntro('openTofu', ['openTofu', 'terraform'], 'auto'), /You review the plan and confirm the account/);
	assert.match(deployIntro(undefined, ['openTofu'], 'terraform'), /Terraform is chosen for this architecture but is not installed/);
});

test('engine picker: a fixed engine runs only when installed, and the row names the one that runs', () => {
	assert.equal(engineForChoice('auto', ['openTofu', 'terraform']), 'openTofu');
	assert.equal(engineForChoice('terraform', ['openTofu', 'terraform']), 'terraform');
	assert.equal(engineForChoice('terraform', ['openTofu']), undefined);
	assert.equal(engineStatus('terraform', 'terraform'), 'Terraform is ready');
	assert.equal(engineStatus(undefined, 'terraform'), 'Terraform was not found');
	assert.equal(engineStatus(undefined, 'auto'), 'OpenTofu or Terraform was not found');
});

test('plan changes list what goes away first, in words', () => {
	const sorted = sortPlanChanges([{ address: 'b.b', actionKind: 'create' }, { address: 'a.a', actionKind: 'create' }, { address: 'c.c', actionKind: 'delete' }, { address: 'd.d', actionKind: 'replace' }]);
	assert.deepEqual(sorted.map(change => change.address), ['c.c', 'd.d', 'a.a', 'b.b']);
	assert.equal(planActionLabel('delete'), 'Destroy');
	assert.equal(secondsText(842), 'under a second');
	assert.equal(secondsText(4210), '4.2 s');
	assert.equal(secondsText(93_000), '1 min 33 s');
});

test('deployPreflightStatus reports clear priority from blocking states down to ready', () => {
	assert.deepEqual(deployPreflightStatus({ hasWorkspace: true, hasEngine: true, isLinkedRepository: true, cliValidateFailed: false, localErrors: 0, localWarnings: 0 }), { label: 'Copy it to your project', tone: 'warn' });
	assert.deepEqual(deployPreflightStatus({ hasWorkspace: false, hasEngine: true, isLinkedRepository: false, cliValidateFailed: false, localErrors: 0, localWarnings: 0 }), { label: 'No project', tone: 'warn' });
	assert.deepEqual(deployPreflightStatus({ hasWorkspace: true, hasEngine: false, isLinkedRepository: false, cliValidateFailed: false, localErrors: 0, localWarnings: 0 }), { label: 'No engine found', tone: 'err' });
	assert.deepEqual(deployPreflightStatus({ hasWorkspace: true, hasEngine: true, isLinkedRepository: false, cliValidateFailed: true, localErrors: 0, localWarnings: 0 }), { label: 'Validation failed', tone: 'err' });
	assert.deepEqual(deployPreflightStatus({ hasWorkspace: true, hasEngine: true, isLinkedRepository: false, cliValidateFailed: false, localErrors: 2, localWarnings: 1 }), { label: '2 errors to check', tone: 'warn' });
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
