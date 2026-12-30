import assert from 'node:assert/strict';
import { test } from 'node:test';
import { preservesEditorChanges, textDigest, verifiedEditorText } from '../src/canvas/editorMirror.ts';

test('the proposed editor change must match every byte approved by the service', () => {
	const before = 'name = "vm"';
	const after = 'name = "vm2"';
	const original = '# note\r\n  name   = "vm" # keep\r\n';
	const updated = original.replace('"vm"', '"vm2"');
	assert.equal(verifiedEditorText(original, before, after, textDigest(updated)), updated);
	assert.equal(verifiedEditorText(original, before, after, textDigest(updated.trim())), undefined);
	assert.equal(verifiedEditorText(original.repeat(2), before, after, textDigest(updated + original)), undefined);
	assert.equal(verifiedEditorText(original, before, after + '\nother = 3', textDigest(updated)), undefined);
});

test('a second field is included only when the full merged result agrees', () => {
	const base = 'name = "vm"\nsize = "small"';
	const draft = 'name = "vm2"\nsize = "large"';
	assert.equal(verifiedEditorText(base, base, draft, textDigest(draft)), draft);
	assert.equal(verifiedEditorText(base, base, draft, textDigest(draft.replace('large', 'small'))), undefined);
});

test('a native edit must survive a disjoint form change and any later Undo', () => {
	const base = 'name = "vm"\r\nsize = "small"\r\n';
	const native = base.replace('small', 'large');
	const merged = native.replace('vm', 'server');
	assert.equal(preservesEditorChanges(base, native, merged), true);
	assert.equal(preservesEditorChanges(base, native, native), true);
	assert.equal(preservesEditorChanges(base, native, base), false);
	assert.equal(preservesEditorChanges(base, native, merged.replace('large', 'medium')), false);
	assert.equal(preservesEditorChanges(base, native + '# note', merged), false);
	assert.equal(preservesEditorChanges(base, native, ''), false);
});
