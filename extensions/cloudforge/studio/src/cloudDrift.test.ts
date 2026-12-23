/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { parseCloudDrift, type DriftResource, type DriftSetting } from '../../src/deploy/cloudDrift.ts';
import { driftBlockText, driftDecision, driftMarks, driftValueText, ignoreCloudValue, keepCloudValue, openSettings } from './cloudDrift.ts';
import { ensureTypes, setCatalogReader } from './cloudlab-core/catalog/index.ts';
import { createHistory, historyReducer, type Action, type Architecture } from './model.ts';
import { hydrateResourceValues, parseResourceValues } from './resourceValues.ts';
import { projectGraphSnapshotToArchitecture } from './serviceAdapter.ts';
import { terraformCode } from './terraformProjection.ts';

const setting = (path: string, before: DriftSetting['before'], after: DriftSetting['after'], undone = true): DriftSetting => ({ path: path.split('.'), undone, before, after });
const size = setting('instance_type', 't3.micro', 't3.large');
const disk = setting('root_block_device.volume_size', 8, 16);
const env = setting('tags.env', 'dev', 'prod');
const owner = setting('tags.owner', null, 'sam');

async function design(): Promise<Architecture> {
	setCatalogReader(async file => JSON.parse(await readFile(new URL('../assets/provider-forms/' + file, import.meta.url), 'utf8')));
	const types = { app: 'aws_instance', other: 'aws_instance', main: 'aws_vpc', web: 'aws_security_group' };
	await ensureTypes(Object.values(types));
	const sourceRevision = 'a'.repeat(64);
	const graph = {
		workspaceId: 'w', architectureId: 'a', architectureName: 'x', sourceRevision, status: 'complete' as const, edges: [], diagnostics: [],
		nodes: Object.entries(types).map(([name, resourceType]) => ({ id: name, kind: 'resource' as const, resourceType, name, label: name, hasSource: true, sourceFile: 'main.tf' })),
	};
	const literal = (value: unknown) => ({ kind: 'literal', value });
	const values = parseResourceValues({
		sourceRevision, variables: [{ name: 'size', file: 'variables.tf', type: 'string', sensitive: false }],
		resources: [
			{ address: 'aws_instance.app', file: 'main.tf', attributes: { ami: literal('ami-1'), instance_type: literal('t3.micro') }, blocks: [{ name: 'root_block_device', attributes: { volume_size: literal(8) }, blocks: [] }] },
			{ address: 'aws_instance.other', file: 'main.tf', attributes: { ami: literal('ami-1'), instance_type: { kind: 'expression', text: 'var.size' } }, blocks: [] },
			{ address: 'aws_vpc.main', file: 'main.tf', attributes: { cidr_block: literal('10.0.0.0/16'), tags: literal({ Name: 'main', env: 'dev' }) }, blocks: [] },
			{ address: 'aws_security_group.web', file: 'main.tf', attributes: { name: literal('web') }, blocks: [] },
		],
	})!;
	return hydrateResourceValues(projectGraphSnapshotToArchitecture(graph).architecture, graph, values.resources, values.variables);
}

const keep = (architecture: Architecture, address: string, change: DriftSetting): Architecture => {
	const resources = keepCloudValue(architecture, address, change);
	assert.ok(typeof resources !== 'string', String(resources));
	return apply(architecture, { type: 'applyResourceCode', resources });
};
const apply = (architecture: Architecture, action: Action) => historyReducer(createHistory(architecture), action).present;

test('the cloud value is written into the design: a setting, a block and a tag', async () => {
	let architecture = await design();
	for (const [address, change] of [['aws_instance.app', size], ['aws_instance.app', disk], ['aws_vpc.main', env], ['aws_vpc.main', owner]] as const) {
		assert.equal(driftDecision(architecture, address, change), 'open');
		architecture = keep(architecture, address, change);
		assert.equal(driftDecision(architecture, address, change), 'kept');
	}
	assert.match(terraformCode(architecture, 'app'), /instance_type\s+= "t3.large"/);
	assert.match(terraformCode(architecture, 'app'), /ami\s+= "ami-1"/);
	assert.match(terraformCode(architecture, 'app'), /volume_size\s+= 16/);
	const tags = terraformCode(architecture, 'main');
	assert.match(tags, /env\s+= "prod"/); assert.match(tags, /owner\s+= "sam"/); assert.match(tags, /Name\s+= "main"/);
	// Someone removed a tag in the cloud.
	assert.doesNotMatch(terraformCode(keep(architecture, 'aws_vpc.main', setting('tags.env', 'prod', null)), 'main'), /env/);
});

test('what has to be changed elsewhere says where', async () => {
	const architecture = await design();
	assert.equal(keepCloudValue(architecture, 'aws_instance.other', size), 'instance_type comes from var.size. Change it there.');
	assert.match(String(keepCloudValue(architecture, 'aws_instance.app[0]', size)), /count or for_each/);
	assert.match(String(keepCloudValue(architecture, 'module.net.aws_vpc.main', env)), /module/);
	assert.match(String(keepCloudValue(architecture, 'aws_instance.app', { path: ['user_data'], undone: true, without: 'secret' })), /user_data in the form/);
	assert.match(String(keepCloudValue(architecture, 'aws_instance.app', setting('key_name', 'old', 'new'))), /does not show how key_name is set/);
	assert.match(String(keepCloudValue(architecture, 'aws_security_group.web', { path: ['ingress'], undone: true, removed: [], added: [{ from_port: 22 }] })), /ingress in the form/);
});

test('ignoring a setting writes ignore_changes once, for the tag or the whole block', async () => {
	let architecture = await design();
	for (const [address, change] of [['aws_vpc.main', env], ['aws_vpc.main', env], ['aws_instance.app', disk], ['aws_instance.app[1]', size]] as const) {
		const { id, meta } = ignoreCloudValue(architecture, address, change)!;
		architecture = apply(architecture, { type: 'update', id, patch: { meta } });
		assert.equal(driftDecision(architecture, address, change), 'ignored');
	}
	assert.equal(driftDecision(architecture, 'aws_vpc.main', owner), 'open');
	assert.match(terraformCode(architecture, 'main'), /ignore_changes = \[tags\["env"\]\]/);
	assert.match(terraformCode(architecture, 'app'), /ignore_changes = \[root_block_device, instance_type\]/);
	assert.equal(ignoreCloudValue(architecture, 'aws_vpc.gone', env), undefined);
});

test('a mark stays on the canvas until everything about the resource is decided', async () => {
	const architecture = await design();
	const resource = (address: string, change: DriftResource['change'], putBack: DriftResource['putBack'], settings: DriftSetting[] = []): DriftResource => ({ address, typeName: 't', name: 'n', change, putBack, settings });
	const resources = [
		resource('aws_vpc.main', 'changed', 'update', [env, owner]), resource('aws_security_group.web', 'deleted', 'create'),
		resource('aws_instance.app', 'changed', 'none', [setting('version', 1, 2, false)]), resource('aws_instance.other', 'deleted', 'none'),
	];
	const drift = { architectureId: 'a', stage: 'checked' as const, resources };
	assert.deepEqual([...driftMarks(architecture, drift)], [['main', 'changed'], ['web', 'deleted']]);
	const half = keep(architecture, 'aws_vpc.main', env);
	assert.deepEqual(openSettings(half, resources[0]), [owner]);
	assert.deepEqual([...driftMarks(keep(half, 'aws_vpc.main', owner), drift).keys()], ['web']);
	assert.equal(driftMarks(architecture, { ...drift, stage: 'checking' }).size, 0);
});

test('values read as text, and a reply of the service is checked', () => {
	assert.equal(driftValueText(null), 'not set'); assert.equal(driftValueText(false), 'false'); assert.equal(driftValueText(['a', 'b']), 'a, b');
	assert.equal(driftBlockText({ from_port: 22, protocol: 'tcp', cidr_blocks: ['0.0.0.0/0'], self: false }), 'from_port 22, protocol tcp, cidr_blocks 0.0.0.0/0');
	const reply = { status: 'checked', truncated: false, resources: [{ address: 'aws_vpc.main', typeName: 'aws_vpc', name: 'main', change: 'changed', putBack: 'update', settings: [
		{ path: ['tags', 'env'], undone: true, before: 'dev', after: 'prod' }, { path: ['password'], undone: true, hidden: true, before: 'x', after: 'y' },
	] }] };
	const parsed = parseCloudDrift(reply)!;
	assert.deepEqual(parsed.resources[0].settings, [env, { path: ['password'], undone: true, without: 'secret' }]);
	assert.equal(parsed.truncated, false);
	assert.equal(parseCloudDrift({ ...reply, resources: [{ address: 1 }] })?.truncated, true);
	assert.deepEqual(parseCloudDrift({ status: 'failed', diagnostics: [{ severity: 'error', summary: 'No access' }] }), { failed: true, problem: 'No access', resources: [], truncated: false });
	assert.equal(parseCloudDrift({ status: 'ready' }), undefined);
});
