/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	BufferSnapshotCoordinator,
	MAX_BUFFER_FILES,
	MAX_BUFFER_FILE_BYTES,
	MAX_BUFFER_TOTAL_BYTES,
	captureBufferSnapshot,
	classifySourceBufferKind,
	findDirtyTargetConflicts,
	formatDirtyBufferSummary,
	resolveArchitectureRelativePath,
	type OpenBufferInput,
} from '../src/canvas/bufferSnapshot.ts';

const ROOT = 'C:\\work\\project\\architectures\\prod';
const BASE_SCOPE = {
	workspaceId: 'ws-1',
	architectureId: 'arch-prod',
	diskSourceRevision: 'a'.repeat(64),
	rootFsPath: ROOT,
} as const;

function doc(relativePath: string, overrides: Partial<OpenBufferInput> = {}): OpenBufferInput {
	return {
		scheme: 'file',
		fsPath: `${ROOT}\\${relativePath.replace(/\//g, '\\')}`,
		version: 1,
		dirty: false,
		text: '# terraform\n',
		...overrides,
	};
}

test('classifySourceBufferKind distinguishes HCL, OpenTofu, tfvars, lockfile, and unsupported files', () => {
	assert.equal(classifySourceBufferKind('main.tf'), 'hcl');
	assert.equal(classifySourceBufferKind('modules/net/main.tf.json'), 'hcl');
	assert.equal(classifySourceBufferKind('stack.tofu'), 'hcl');
	assert.equal(classifySourceBufferKind('stack.TOFU.JSON'), 'hcl');
	assert.equal(classifySourceBufferKind('prod.tfvars'), 'tfvars');
	assert.equal(classifySourceBufferKind('env/prod.tfvars.json'), 'tfvars');
	assert.equal(classifySourceBufferKind('.terraform.lock.hcl'), 'lockfile');
	assert.equal(classifySourceBufferKind('README.md'), undefined);
	assert.equal(classifySourceBufferKind('terraform.tfstate'), undefined);
});

test('resolveArchitectureRelativePath scopes strictly inside root and rejects traversal or sibling prefixes', () => {
	assert.equal(resolveArchitectureRelativePath(ROOT, 'C:\\work\\project\\architectures\\prod\\main.tf'), 'main.tf');
	assert.equal(resolveArchitectureRelativePath(ROOT, 'c:/work/project/architectures/prod/modules/net/vpc.tf'), 'modules/net/vpc.tf');
	assert.equal(resolveArchitectureRelativePath(ROOT, 'C:\\work\\project\\architectures\\prod-evil\\main.tf'), undefined);
	assert.equal(resolveArchitectureRelativePath(ROOT, 'C:\\work\\project\\architectures\\prod\\..\\other\\main.tf'), undefined);
	assert.equal(resolveArchitectureRelativePath(ROOT, 'D:\\work\\project\\architectures\\prod\\main.tf'), undefined);
});

test('captureBufferSnapshot produces deterministic, order-independent composite keys separate from diskSourceRevision', () => {
	const a = captureBufferSnapshot(BASE_SCOPE, [
		doc('variables.tf', { version: 3, dirty: true, text: 'variable "env" {}' }),
		doc('main.tf', { version: 2, dirty: false, text: 'resource "null_resource" "a" {}' }),
		{ scheme: 'untitled', fsPath: `${ROOT}\\scratch.tf`, version: 1, dirty: true, text: 'resource "x" "y" {}' },
		{ scheme: 'file', fsPath: 'C:\\other\\outside.tf', version: 1, dirty: true, text: 'resource "x" "y" {}' },
		doc('README.md', { version: 1, dirty: true, text: 'notes' }),
	], 1);
	const b = captureBufferSnapshot(BASE_SCOPE, [
		doc('main.tf', { version: 2, dirty: false, text: 'resource "null_resource" "a" {}' }),
		doc('variables.tf', { version: 3, dirty: true, text: 'variable "env" {}' }),
	], 2);

	assert.equal(a.entries.length, 2);
	assert.deepEqual(a.entries.map(entry => entry.relativePath), ['main.tf', 'variables.tf']);
	assert.equal(a.snapshotKey, b.snapshotKey, 'input order and generation must not change content identity');
	assert.notEqual(a.snapshotKey, BASE_SCOPE.diskSourceRevision);
	assert.equal(a.generation, 1);
	assert.equal(b.generation, 2);
	assert.equal(a.dirtyCount, 1);
	assert.equal(a.incomplete, false);

	const bumpedVersion = captureBufferSnapshot(BASE_SCOPE, [
		doc('main.tf', { version: 2, dirty: false, text: 'resource "null_resource" "a" {}' }),
		doc('variables.tf', { version: 4, dirty: true, text: 'variable "env" { default = "prod" }' }),
	], 3);
	assert.notEqual(bumpedVersion.snapshotKey, a.snapshotKey);

	const bumpedDisk = captureBufferSnapshot({ ...BASE_SCOPE, diskSourceRevision: 'b'.repeat(64) }, [
		doc('main.tf', { version: 2, dirty: false, text: 'resource "null_resource" "a" {}' }),
		doc('variables.tf', { version: 3, dirty: true, text: 'variable "env" {}' }),
	], 4);
	assert.notEqual(bumpedDisk.snapshotKey, a.snapshotKey);
});

test('captureBufferSnapshot redacts .tfvars and .tfvars.json text completely (Gate A #7)', () => {
	const secret = 'super-secret-api-token-987654';
	const snapshot = captureBufferSnapshot(BASE_SCOPE, [
		doc('prod.tfvars', { version: 5, dirty: true, text: `db_password = "${secret}"\n` }),
		doc('override.tfvars.json', { version: 2, dirty: true, text: JSON.stringify({ api_key: secret }) }),
		doc('main.tf', { version: 1, dirty: true, text: 'resource "null_resource" "a" {}' }),
	], 1);

	const tfvars = snapshot.entries.find(entry => entry.relativePath === 'prod.tfvars')!;
	const tfvarsJson = snapshot.entries.find(entry => entry.relativePath === 'override.tfvars.json')!;
	const hcl = snapshot.entries.find(entry => entry.relativePath === 'main.tf')!;

	assert.equal(tfvars.kind, 'tfvars');
	assert.equal(tfvars.redacted, true);
	assert.equal(tfvars.text, undefined);
	assert.ok(tfvars.byteLength > 0);
	assert.equal(tfvarsJson.redacted, true);
	assert.equal(tfvarsJson.text, undefined);
	assert.equal(hcl.redacted, false);
	assert.equal(hcl.text, 'resource "null_resource" "a" {}');
	assert.equal(JSON.stringify(snapshot).includes(secret), false, 'secret must never appear in serialized snapshot');
});

test('captureBufferSnapshot enforces file-size, file-count, and total-byte bounds explicitly (Gate A #10)', () => {
	const oversized = captureBufferSnapshot(BASE_SCOPE, [
		doc('huge.tf', { text: 'a'.repeat(MAX_BUFFER_FILE_BYTES + 1), dirty: true }),
		doc('ok.tf', { text: 'resource "null_resource" "a" {}', dirty: true }),
	], 1);
	assert.equal(oversized.incomplete, true);
	assert.deepEqual(oversized.entries.map(entry => entry.relativePath), ['ok.tf']);
	assert.deepEqual(oversized.omittedFiles, [{ relativePath: 'huge.tf', reason: 'oversized' }]);

	const manyDocs = Array.from({ length: MAX_BUFFER_FILES + 2 }, (_, idx) =>
		doc(`file-${String(idx).padStart(3, '0')}.tf`, { text: '# ok\n' })
	);
	const cappedCount = captureBufferSnapshot(BASE_SCOPE, manyDocs, 2);
	assert.equal(cappedCount.incomplete, true);
	assert.equal(cappedCount.entries.length, MAX_BUFFER_FILES);
	assert.equal(cappedCount.omittedFiles.length, 2);
	assert.ok(cappedCount.omittedFiles.every(item => item.reason === 'fileLimit'));

	const chunk = 'x'.repeat(MAX_BUFFER_FILE_BYTES);
	const tooManyBytes = captureBufferSnapshot(BASE_SCOPE, [
		doc('a.tf', { text: chunk }),
		doc('b.tf', { text: chunk }),
		doc('c.tf', { text: chunk }),
		doc('d.tf', { text: chunk }),
		doc('e.tf', { text: 'overflow' }),
	], 3);
	assert.equal(MAX_BUFFER_TOTAL_BYTES, 4 * MAX_BUFFER_FILE_BYTES);
	assert.equal(tooManyBytes.incomplete, true);
	assert.equal(tooManyBytes.entries.length, 4);
	assert.deepEqual(tooManyBytes.omittedFiles, [{ relativePath: 'e.tf', reason: 'totalByteLimit' }]);
});

test('findDirtyTargetConflicts matches overlapping dirty targets and ignores clean or unrelated buffers', () => {
	const snapshot = captureBufferSnapshot(BASE_SCOPE, [
		doc('main.tf', { dirty: true, version: 4 }),
		doc('network.tf', { dirty: false, version: 1 }),
		doc('modules/db/main.tf', { dirty: true, version: 2 }),
		doc('prod.tfvars', { dirty: true, version: 3, text: 'secret = "x"' }),
	], 1);

	assert.deepEqual(findDirtyTargetConflicts(snapshot, ['main.tf']), ['main.tf']);
	assert.deepEqual(findDirtyTargetConflicts(snapshot, ['./MAIN.TF', 'network.tf']), ['main.tf']);
	assert.deepEqual(findDirtyTargetConflicts(snapshot, ['network.tf', 'outputs.tf']), []);
	assert.deepEqual(findDirtyTargetConflicts(snapshot, ['modules\\db\\main.tf']), ['modules/db/main.tf']);
	assert.deepEqual(findDirtyTargetConflicts(snapshot, undefined, 'allHcl'), ['main.tf', 'modules/db/main.tf']);
	assert.equal(formatDirtyBufferSummary(snapshot), '3 unsaved files: main.tf, modules/db/main.tf, prod.tfvars');
});

test('BufferSnapshotCoordinator coalesces rapid edits, aborts superseded work, and rejects stale out-of-order replies', async () => {
	const receivedKeys: string[] = [];
	const abortedSignals: boolean[] = [];
	const resolvers: Array<() => void> = [];

	const coordinator = new BufferSnapshotCoordinator<{ readonly acceptedKey: string }>({
		debounceMs: 15,
		transport: (snapshot, signal) => new Promise(resolve => {
			receivedKeys.push(snapshot.snapshotKey);
			signal.addEventListener('abort', () => { abortedSignals.push(true); });
			resolvers.push(() => resolve({ ok: true, value: { acceptedKey: snapshot.snapshotKey } }));
		}),
	});

	const snap1 = captureBufferSnapshot(BASE_SCOPE, [doc('main.tf', { version: 1, dirty: true })], 1);
	const snap2 = captureBufferSnapshot(BASE_SCOPE, [doc('main.tf', { version: 2, dirty: true })], 2);
	const snap3 = captureBufferSnapshot(BASE_SCOPE, [doc('main.tf', { version: 3, dirty: true })], 3);

	// Burst: snap1 is superseded during debounce before transport even runs.
	const p1 = coordinator.schedule(snap1);
	const p2 = coordinator.schedule(snap2);
	const r1 = await p1;
	assert.equal(r1.status, 'superseded');
	assert.equal(coordinator.state.status, 'pending');

	// Wait for snap2 to enter transport.
	await new Promise(resolve => setTimeout(resolve, 35));
	assert.equal(receivedKeys.length, 1);
	assert.equal(receivedKeys[0], snap2.snapshotKey);

	// While snap2 is in flight, snap3 arrives -> snap2's AbortSignal fires.
	const p3 = coordinator.schedule(snap3);
	await new Promise(resolve => setTimeout(resolve, 35));
	assert.equal(abortedSignals.length, 1);
	assert.equal(receivedKeys.length, 2);
	assert.equal(receivedKeys[1], snap3.snapshotKey);

	// Out-of-order resolution: snap3 resolves first, then late snap2 resolves afterwards.
	resolvers[1]();
	const r3 = await p3;
	assert.equal(r3.status, 'current');
	assert.equal(r3.value?.acceptedKey, snap3.snapshotKey);

	resolvers[0]();
	const r2 = await p2;
	assert.equal(r2.status, 'superseded');
	assert.equal(coordinator.state.status, 'current');
	assert.equal(coordinator.state.snapshotKey, snap3.snapshotKey);
	coordinator.dispose();
});

test('BufferSnapshotCoordinator reports unavailable cleanly when transport fails', async () => {
	const coordinator = new BufferSnapshotCoordinator<string>({
		debounceMs: 0,
		transport: async () => ({ ok: false, reason: 'service-disconnected' }),
	});
	const snap = captureBufferSnapshot(BASE_SCOPE, [doc('main.tf', { version: 1, dirty: true })], 1);
	const outcome = await coordinator.schedule(snap);
	assert.equal(outcome.status, 'unavailable');
	assert.equal(outcome.reason, 'service-disconnected');
	assert.equal(coordinator.state.status, 'unavailable');
	coordinator.dispose();
});
