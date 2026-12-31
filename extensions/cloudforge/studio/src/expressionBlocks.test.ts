import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBlock, readBlock, recipes } from './expressionBlocks.ts';
import { withExtraFieldValue } from './additionalTerraform.ts';
import { createHistory, historyReducer } from './model.ts';
import { sampleArchitecture } from './fixture.ts';
import { terraformCode } from './terraformProjection.ts';
import { modulePlan } from './modulePlan.ts';
import { initialLiveProjectionState } from './liveProjectionState.ts';
import type { HostEnginePlanReport } from './webviewBridge.ts';

const prefix = { id: 'p', type: 'string' as const, name: 'prefix', value: 'North', description: '', sensitive: false };
const flag = { id: 'b', type: 'bool' as const, name: 'enabled', value: false, description: '', sensitive: false };

test('each starter reopens without changing the expression and previews false correctly', () => {
	for (const kind of Object.keys(recipes) as (keyof typeof recipes)[]) {
		const block = { kind, variable: kind === 'choice' ? 'enabled' : 'prefix', text: '-web', otherwise: 'test' };
		const result = buildBlock(block, [prefix, flag]);
		assert.ok(result.expression);
		assert.equal(buildBlock(readBlock(result.expression)!, [prefix, flag]).expression, result.expression);
		assert.equal(result.preview, { lower: 'north', upper: 'NORTH', trimspace: 'North', prefix: 'North-web', suffix: '-webNorth', choice: 'test' }[kind]);
	}
});

test('blocks reject missing, secret, wrong-type and interpolated inputs', () => {
	const block = { kind: 'prefix' as const, variable: 'prefix', text: '-vm', otherwise: '' };
	for (const variables of [[], [flag], [{ ...prefix, sensitive: true }], [{ ...prefix, ephemeral: true }]]) {
		assert.ok(buildBlock(block, variables).error);
	}
	assert.ok(buildBlock({ ...block, text: '$' + '{var.secret}' }, [prefix]).error);
	assert.ok(buildBlock({ ...block, variable: 'admin_password' }, [{ ...prefix, name: 'admin_password' }]).error);
	assert.equal(readBlock('upper(local.a)'), undefined);
});

test('the plan lists scoped instances only while files match, with no deleted or unrelated calls', () => {
	const live = initialLiveProjectionState('rev');
	const change = (moduleAddress: string, actionKind = 'create') => ({ mode: 'managed', actionKind, moduleAddress });
	const report = { status: 'planned', errored: false, truncated: false, sourceRevision: 'rev', resourceChanges: [
		change('module.net.module.nic["west"]'), change('module.net.module.nic["west"]'), change('module.net2'),
		change('module.net[0]', 'delete'), change('module.net[1]', 'noOp'),
	] } as unknown as HostEnginePlanReport;
	const plan = (r = report) => modulePlan(r, 'net', 'rev', live, false);
	assert.deepEqual(plan(), { paths: ['module.net.module.nic["west"]', 'module.net[1]'], partial: false });
	assert.equal(plan({ ...report, truncated: true })?.partial, true);
	assert.equal(plan({ ...report, errored: true }), undefined);
	assert.equal(plan({ ...report, sourceRevision: 'old' }), undefined);
	assert.equal(modulePlan(report, 'net', 'rev', live, true), undefined);
	assert.equal(modulePlan(report, 'net', 'rev', { ...live, status: 'invalid-stale' }, false), undefined);
});

test('a starter travels through the existing field update and a single Undo restores Terraform', () => {
	const base = sampleArchitecture();
	const vm = { ...base.resources.find(r => r.name === 'vm-application')!,
		terraformExtras: { attrs: { name: { $expr: 'var.prefix' } }, blocks: [] } };
	const history = createHistory({ ...base, resources: [vm], connections: [], variables: [prefix] });
	const original = terraformCode(history.present);
	const expression = buildBlock({ kind: 'prefix', variable: 'prefix', text: '-web', otherwise: '' }, [prefix]).expression!;
	const terraformExtras = withExtraFieldValue(vm, { kind: 'name' }, expression);
	assert.ok(terraformExtras);
	const edit = historyReducer(history, { type: 'update', id: vm.id, patch: { terraformExtras } });
	assert.ok(terraformCode(edit.present).includes(expression));
	assert.equal(terraformCode(historyReducer(edit, { type: 'undo' }).present), original);
});
