import assert from 'node:assert/strict';
import test from 'node:test';
import { parseEnginePlanReport } from '../../src/canvas/serviceAdapters.ts';
import { modulePlan, planEditTargets } from './modulePlan.ts';
import { initialLiveProjectionState } from './liveProjectionState.ts';
import type { Resource } from './model.ts';
import fixture from './modulePlan.fixture.json' with { type: 'json' };

// Structural rows from Terraform 1.15.8 show -json via engine_plan::parse_show_plan_json.
// Built-in terraform_data, two root copies and a child module filtered to two sites.
const revision = 'a'.repeat(64);
const report = parseEnginePlanReport({ ...fixture, sourceRevision: revision, engine: 'terraform',
	engineInferred: false, engineVersion: '1.15.8', durationMs: 1, diagnostics: [], status: 'planned' })!;
const root: Resource = {
	id: 'root-id', name: 'root', kind: 'generic', provider: 'azure', region: '', blocks: [], settings: {},
	catalogue: { type: 'terraform_data', fields: [], label: 'Data', category: '', service: '', icon: '' },
	positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } },
};
const fleet: Resource = { ...root, id: 'fleet-id', name: 'display', terraformName: 'fleet', kind: 'module', catalogue: undefined };

test('a real plan with dotted keys opens the owning call or resource, never an instance copy', () => {
	assert.equal(report.summary.create, 4);
	const resolve = planEditTargets([root, fleet]);
	assert.deepEqual(report.resourceChanges.map(c => resolve(c)?.id), ['root-id', 'root-id', 'fleet-id', 'fleet-id']);
	const live = initialLiveProjectionState(revision);
	assert.deepEqual(modulePlan(report, 'fleet', revision, live, false)?.paths,
		['module.fleet["east.1"]', 'module.fleet["west.2"]']);
	assert.equal(modulePlan(report, 'fleet', revision, live, true), undefined);
	assert.equal(modulePlan(report, 'fleet', 'outdated', live, false), undefined);
});

test('nested calls, ambiguous owners, mismatched paths and deleted resources', () => {
	const row = report.resourceChanges[2];
	const path = 'module.fleet["west.2"].module.nics[0]';
	const nested = { ...row, moduleAddress: path, address: path + '.terraform_data.node["sub.net"]' };
	const resolve = planEditTargets([root, fleet]);
	assert.equal(resolve(nested)?.id, fleet.id);
	assert.equal(resolve({ ...nested, moduleAddress: undefined })?.id, fleet.id);
	assert.equal(planEditTargets([fleet, { ...fleet, id: 'duplicate' }])(row), undefined);
	assert.equal(resolve({ ...row, moduleAddress: 'module.wrong' }), undefined);
	assert.equal(resolve({ ...row, actionKind: 'delete' }), undefined);
	assert.equal(resolve({ ...row, mode: 'data' }), undefined);
	assert.equal(resolve({ ...row, name: 'other' }), undefined);
});
