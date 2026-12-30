import assert from 'node:assert/strict';
import { test } from 'node:test';
import { textDigest, verifiedEditorText } from '../src/canvas/editorMirror.ts';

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
