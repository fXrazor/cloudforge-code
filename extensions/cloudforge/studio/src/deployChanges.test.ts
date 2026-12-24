/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCloudDrift, parsePlanned, type CloudDriftView } from '../../src/deploy/cloudDrift.ts';
import { cardAction, cardLines, changesByCard, countChanges, deployChanges, lineText, matchesFilter, plannedItems, searchChanges, waitsForDecision } from './deployChanges.ts';

const change = (address: string, action: string, settings: unknown[] = [], more: object = {}) => {
	const [typeName, name] = address.replace(/\[[^\]]*\]/g, '').split('.').slice(-2);
	return { address, typeName, name, action, settings, ...more };
};
const drifted = (address: string, settings: unknown[], more: object = {}) => ({ ...change(address, 'update', settings, { change: 'changed', putBack: 'update' }), ...more });
const revision = 'a'.repeat(64);

function check(resources: unknown[], planned: unknown[], more: Partial<CloudDriftView> = {}): CloudDriftView {
	const answer = parseCloudDrift({ status: 'checked', resources, planned })!;
	return { architectureId: 'a', stage: 'checked', checkedAt: 100, sourceRevision: revision, resources: answer.resources, planned: answer.planned!, ...more };
}

test('a change in the cloud and a change in the files are told apart, on the same resource', () => {
	const result = deployChanges({
		drift: check(
			[drifted('aws_instance.app', [{ path: ['instance_type'], undone: true, before: 't3.micro', after: 't3.large' }, { path: ['launch'], undone: false, before: 1, after: 2 }])],
			[change('aws_instance.app', 'update', [{ path: ['tags', 'env'], before: 'dev', after: 'test' }, { path: ['instance_type'], before: 't3.large', after: 't3.micro' }], { cloudId: 'arn:aws:ec2:eu-west-2:1:instance/i-1', region: 'eu-west-2' })]),
	})!;
	const [app] = result.items;
	assert.equal(result.source, 'cloud');
	assert.deepEqual(app.rows.map(row => [row.name, row.now, row.next, row.cloud?.before]), [['instance_type', 't3.large', 't3.micro', 't3.micro'], ['tags.env', 'dev', 'test', undefined]]);
	assert.deepEqual(app.settled.map(setting => setting.path), [['launch']]);
	assert.equal(app.region, 'eu-west-2');
	assert.ok(waitsForDecision(app));
	assert.deepEqual(countChanges(result.items), { all: 1, create: 0, update: 1, replace: 0, delete: 0, cloud: 1 });
});

test('the two readings match when one stops at a block and the other goes inside it', () => {
	const inside = deployChanges({ drift: check(
		[drifted('aws_instance.app', [{ path: ['disk', 'size'], undone: true, before: 8, after: 16 }])],
		[change('aws_instance.app', 'replace', [{ path: ['disk'], forces: true, removed: [{ size: 16 }], added: [{ size: 8 }] }])]) })!;
	assert.equal(inside.items[0].rows.length, 1);
	assert.equal(inside.items[0].rows[0].cloud?.after, 16);
	// The files were changed after the check, so the plan has nothing to say about it.
	const alone = deployChanges({ drift: check([drifted('aws_vpc.main', [{ path: ['tags', 'env'], undone: true, before: 'dev', after: 'prod' }])], []) })!;
	assert.deepEqual(alone.items[0].rows.map(row => [row.now, row.next]), [['prod', 'dev']]);
	assert.equal(alone.items[0].action, 'none');
});

test('what the engine reports is told in plain words, risky changes first', () => {
	const result = deployChanges({ drift: check([], [
		change('aws_s3_bucket.logs', 'create', [{ path: ['bucket'], before: null, after: 'logs' }]),
		change('aws_instance.web[0]', 'update', [{ path: ['ami'], before: 'a', after: 'b' }]),
		change('aws_instance.web[1]', 'update', [{ path: ['ami'], before: 'a', after: 'b' }]),
		change('aws_instance.web[2]', 'update', [{ path: ['ami'], before: 'x', after: 'b' }]),
		change('aws_db_instance.db', 'replace', [{ path: ['engine'], before: 'mysql', after: 'postgres', forces: true }, { path: ['id'], later: true, before: 'db-1' }], { reason: 'replace_because_cannot_update' }),
		change('aws_sqs_queue.old', 'delete', [], { reason: 'delete_because_no_resource_config' }),
	]) })!;
	assert.deepEqual(result.items.map(item => [item.action, item.addresses.length]), [['delete', 1], ['replace', 1], ['update', 2], ['update', 1], ['create', 1]]);
	assert.match(result.items[0].reason!, /no longer in your files/);
	const db = result.items[1];
	assert.deepEqual([db.rows.length, db.rows[0].forces, db.later], [1, true, ['id']]);
	assert.equal(countChanges(result.items).update, 3);
	assert.deepEqual(searchChanges(result.items, 'postgres').map(item => item.key), ['aws_db_instance.db']);
	assert.deepEqual(searchChanges(result.items, 'instance ami').length, 2);
	assert.deepEqual(result.items.filter(item => matchesFilter(item, 'create')).map(item => item.name), ['logs']);
});

test('the newest answer counts, and a finished deployment ends them', () => {
	const planned = parsePlanned([change('aws_vpc.main', 'update', [{ path: ['a'], before: 1, after: 2 }])])!;
	const summary = { create: 0, update: 1, replace: 0, delete: 0, read: 3, noOp: 9, total: 13 };
	const preview = { planned, summary, sourceRevision: revision, truncated: false, at: 200 };
	const deployment = { planned, changes: [{ address: 'aws_vpc.main', actionKind: 'update' as const }, { address: 'data.aws_region.now', actionKind: 'read' as const }], destroy: false, stage: 'awaitingApproval' as const, sourceRevision: revision, times: { planStarted: 250, planFinished: 300 } };
	const drift = check([drifted('aws_vpc.main', [{ path: ['a'], undone: true, before: 2, after: 1 }])], [], { checkedAt: 100 });
	assert.equal(deployChanges({}), undefined);
	assert.equal(deployChanges({ drift: { ...drift, stage: 'checking' } }), undefined);
	const both = deployChanges({ drift, preview })!;
	assert.equal(both.source, 'files');
	assert.ok(both.items[0].rows[0].cloud, 'the change in the cloud is still marked');
	assert.equal(deployChanges({ drift, preview, deployment })!.source, 'deployment');
	assert.deepEqual([deployChanges({ preview })!.truncated, deployChanges({ deployment })!.truncated], [false, false]);
	assert.equal(deployChanges({ preview: { ...preview, summary: { ...summary, create: 1 } } })!.truncated, true, 'one change came without its values');
	assert.equal(deployChanges({ deployment: { ...deployment, changes: [...deployment.changes, { address: 'aws_vpc.b', actionKind: 'delete' as const }] } })!.truncated, true);
	const done = { ...deployment, stage: 'succeeded' as const, times: { ...deployment.times, finished: 400 } };
	assert.equal(deployChanges({ preview, deployment: done }), undefined);
	assert.equal(deployChanges({ preview: { ...preview, at: 500 }, deployment: done })!.source, 'files');
});

test('every change finds its card: a copy, a module, and what is no longer drawn', () => {
	const { items } = deployChanges({ drift: check([], [
		change('aws_instance.web["a"]', 'update'), change('module.net["eu"].module.sub.aws_subnet.a[0]', 'create'), change('module.net["eu"].aws_vpc.b', 'delete'), change('aws_sqs_queue.old', 'delete'),
	]) })!;
	const { byCard, undrawn } = changesByCard(items, [{ id: '1', address: 'aws_instance.web' }, { id: '2', address: 'module.net' }]);
	assert.deepEqual([...byCard].map(([id, list]) => [id, list.length]).sort(), [['1', 1], ['2', 2]]);
	assert.deepEqual(undrawn.map(item => item.key), ['aws_sqs_queue.old']);
});

test('only known shapes pass the reader', () => {
	const [first, ...rest] = parsePlanned([
		change('aws_vpc.a', 'update', [{ path: ['x'], before: { deep: 1 }, after: 2 }, { path: ['y'], hidden: true, before: 'secret' }, { path: ['z'], later: true, before: 'id' }], { cloudId: 'javascript:alert(1)', region: 'eu<b>', reason: 'Bad Reason' }),
		change('aws_vpc.b', 'noOp'), 'nothing', { address: 'x' },
	])!;
	assert.equal(rest.length, 0);
	assert.deepEqual(first, { address: 'aws_vpc.a', typeName: 'aws_vpc', name: 'a', action: 'update', settings: [{ path: ['y'], without: 'secret' }, { path: ['z'], before: 'id', later: true }] });
	assert.equal(parsePlanned([change('a.b', 'update', [], { cloudId: '/subscriptions/1/resourceGroups/rg', region: 'uk south' })])![0].cloudId, '/subscriptions/1/resourceGroups/rg');
	assert.equal(parsePlanned(undefined), undefined);
});

test('a card shows its first settings, and names the copies of a resource', () => {
	const settings = ['a', 'b', 'c', 'd', 'e'].map((name, index) => ({ path: [name], before: index, after: index + 1 }));
	const linesOf = (...changes: ReturnType<typeof change>[]) => cardLines(plannedItems(parsePlanned(changes)!));
	const five = linesOf(change('aws_vpc.main', 'update', settings));
	assert.deepEqual([five.lines.map(line => line.name), five.more], [['a', 'b', 'c'], 2]);
	assert.deepEqual(lineText(five.lines[1]), { now: '1', next: '2' });
	const four = linesOf(change('aws_vpc.main', 'update', settings.slice(0, 4)));
	assert.deepEqual([four.lines.length, four.more], [4, 0], '"and 1 more" would take the room of the line itself');
	assert.equal(linesOf(change('aws_vpc.main', 'create', settings)).lines.length, 0);
	const copies = [change('aws_instance.web["a"]', 'update', settings), change('aws_instance.web["b"]', 'replace', settings)];
	assert.deepEqual(linesOf(...copies).lines.map(line => [line.name, lineText(line).next]).sort(), [['["a"]', 'Changed'], ['["b"]', 'Rebuilt']]);
	assert.equal(cardAction(plannedItems(parsePlanned(copies)!)), 'replace');
	const [secret] = linesOf(change('aws_db_instance.db', 'update', [{ path: ['password'], hidden: true }])).lines;
	assert.deepEqual(lineText(secret), { now: '', next: 'changes (secret)' });
});
