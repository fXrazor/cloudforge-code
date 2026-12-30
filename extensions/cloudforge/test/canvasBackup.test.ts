/*---------------------------------------------------------------------------------------------
 *  Unsaved canvas backups: what is kept, what is refused, and the protocol message.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backupKey, localBackupScope, parseCanvasBackup } from '../src/canvas/canvasBackupModel.ts';
import { parseWebviewMessage } from '../src/canvas/protocol.ts';

const file = { fileName: 'network.tf', contents: 'resource "x" "y" {}\n', baseContents: '' };

test('a backup round-trips for its own architecture only', () => {
	const text = JSON.stringify({ version: 1, workspaceId: 'w', architectureId: 'a', savedMs: 5, files: [file] });
	assert.deepEqual(parseCanvasBackup(text, 'w', 'a')?.files, [file]);
	assert.equal(parseCanvasBackup(text, 'w', 'b'), undefined);
	assert.equal(parseCanvasBackup(text, 'x', 'a'), undefined);
});

test('damaged or unsafe backups are ignored', () => {
	assert.equal(parseCanvasBackup('{not json', 'w', 'a'), undefined);
	assert.equal(parseCanvasBackup(JSON.stringify({ version: 1, workspaceId: 'w', architectureId: 'a', savedMs: 5, files: [] }), 'w', 'a'), undefined);
	const outside = JSON.stringify({ version: 1, workspaceId: 'w', architectureId: 'a', savedMs: 5, files: [{ fileName: '../secrets.tf', contents: '' }] });
	assert.equal(parseCanvasBackup(outside, 'w', 'a'), undefined);
	const tfvars = JSON.stringify({ version: 1, workspaceId: 'w', architectureId: 'a', savedMs: 5, files: [{ fileName: 'prod.tfvars', contents: '' }] });
	assert.equal(parseCanvasBackup(tfvars, 'w', 'a'), undefined);
});

test('backup keys differ per architecture and hide the ids', () => {
	assert.notEqual(backupKey('w', 'a'), backupKey('w', 'b'));
	assert.match(backupKey('w', 'a'), /^[0-9a-f]{32}$/);
});

test('canvasBackup messages: files, clear, and recovered clear', () => {
	assert.deepEqual(parseWebviewMessage({ type: 'canvasBackup', files: [] }), { type: 'canvasBackup', files: [] });
	assert.deepEqual(parseWebviewMessage({ type: 'canvasBackup', files: [], recovered: true }), { type: 'canvasBackup', files: [], recovered: true });
	const parsed = parseWebviewMessage({ type: 'canvasBackup', files: [file] });
	assert.equal(parsed?.type, 'canvasBackup');
	assert.equal(parsed?.type === 'canvasBackup' ? parsed.files[0].fileName : '', 'network.tf');
	assert.equal(parseWebviewMessage({ type: 'canvasBackup', files: [{ fileName: '../x.tf', contents: '' }] }), undefined);
});

test('a seventeenth draft survives backup without raising the guarded write limit', () => {
	const files = Array.from({ length: 17 }, (_, i) => ({ ...file, fileName: 'network' + i + '.tf' }));
	const backup = parseWebviewMessage({ type: 'canvasBackup', files });
	assert.equal(backup?.type === 'canvasBackup' && backup.files.length, 17);
	assert.equal(parseWebviewMessage({ type: 'requestSaveAllPreview', files }), undefined);
	assert.equal(parseWebviewMessage({ type: 'canvasBackup', files: [...files, files[0]] }), undefined);
	assert.equal(parseWebviewMessage({ type: 'canvasBackup', files: [{ ...file, allowSecrets: true }] }), undefined);
});

test('recovery survives service restarts without sharing a name across projects', () => {
	const first = localBackupScope('file:///project-a', 'Production');
	const again = localBackupScope('file:///project-a', 'Production');
	const other = localBackupScope('file:///project-b', 'Production');
	const text = JSON.stringify({ version: 1, ...first, savedMs: 5, files: [file] });
	assert.ok(!text.includes('project-a'));
	assert.ok(parseCanvasBackup(text, again.workspaceId, again.architectureId));
	assert.equal(parseCanvasBackup(text, other.workspaceId, other.architectureId), undefined);
	assert.notDeepEqual(first, localBackupScope('file:///project-a', 'Development'));
});

test('recovery revalidates file data before offering any part of a backup', () => {
	for (const files of [[file, file], [{ ...file, allowSecrets: true }], [{ ...file, baseContents: 7 }]]) {
		assert.equal(parseCanvasBackup(JSON.stringify({ version: 1, workspaceId: 'w', architectureId: 'a', savedMs: 10, files }), 'w', 'a'), undefined);
	}
});
