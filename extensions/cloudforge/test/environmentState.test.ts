/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { isStateSummaryBlocked, parseStudioInputInventory } from '../src/deploy/deployment.ts';
import { canPlan, readinessChecks } from '../src/deploy/deploymentCenterModel.ts';
import { deployedText, environmentOfVarFile, isEnvironmentUndecided, parseEnvironmentStates } from '../src/deploy/environmentState.ts';

const undecided = { code: 'undecidedEnvironmentState', message: 'Say whose resources these are.' };
const state = (ownershipStatus: 'new' | 'owned' | 'conflict', blockers = [undecided]) => ({ stateLabel: 'local', workspace: 'dev', ownershipStatus, stateRevision: 'a'.repeat(64), blockers });

test('a variables file names an environment unless every plan loads it', () => {
	assert.equal(environmentOfVarFile('dev.tfvars'), 'dev');
	assert.equal(environmentOfVarFile('prod-eu.tfvars.json'), 'prod-eu');
	assert.equal(environmentOfVarFile('terraform.tfvars'), undefined);
	assert.equal(environmentOfVarFile('x.auto.tfvars'), undefined);
	assert.equal(environmentOfVarFile(undefined), undefined);
});

test('an open question can be answered while planning; every other blocker still stops the plan', () => {
	assert.equal(isEnvironmentUndecided(state('new')), true);
	assert.equal(isEnvironmentUndecided(state('new', [])), false);
	assert.equal(isEnvironmentUndecided(state('conflict')), false);
	assert.equal(isEnvironmentUndecided(state('new', [undecided, { code: 'remoteBackend', message: 'x' }])), false);
	assert.equal(isStateSummaryBlocked(state('new')), true, 'nothing is applied before the answer');
	const checks = (stateSummary: ReturnType<typeof state>) => readinessChecks({ graphOpen: true, architectureName: 'hub', resourceCount: 1, canvasUnsaved: false, editorsUnsaved: false, linkedAccounts: [], unlinkedClouds: [], stateSummary } as unknown as Parameters<typeof readinessChecks>[0]);
	assert.equal(checks(state('new')).find(check => check.id === 'state')!.tone, 'warn');
	assert.equal(checks(state('conflict')).find(check => check.id === 'state')!.tone, 'block');
	assert.equal(canPlan(checks(state('conflict'))), false);
});

test('reads what each environment has deployed and refuses a malformed reply', () => {
	const reply = { shared: { workspace: 'default', resources: 1, environment: 'dev' }, environments: [{ name: 'dev', workspace: 'default', hasFile: true, resources: 1, undecided: false }, { name: 'bad', resources: -1 }] };
	const states = parseEnvironmentStates(reply)!;
	assert.deepEqual(states.environments.map(item => item.name), ['dev']);
	assert.equal(deployedText(states, 'dev.tfvars'), '1 resource deployed');
	assert.equal(deployedText(states, 'prod.tfvars'), 'Nothing deployed yet');
	assert.match(deployedText(states, undefined)!, /belong to dev/);
	assert.equal(parseEnvironmentStates(null), null);
	assert.equal(parseEnvironmentStates({ shared: { workspace: 'default' }, environments: [] }), undefined);
	const inventory = (environments: unknown) => parseStudioInputInventory({ environment: 'dev', reviewRevision: 'r', files: [], review: {}, environments })!;
	assert.deepEqual(inventory(reply).environments, states);
	assert.equal(inventory(null).environments, null);
	assert.equal('environments' in inventory(undefined), false);
});
