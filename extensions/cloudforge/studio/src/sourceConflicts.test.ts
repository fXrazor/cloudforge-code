/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHistory, historyReducer, type Architecture, type History, type Resource } from './model.ts';
import { rebaseHistory, rebaseSnapshot } from './historyRebase.ts';
import {
	acknowledgeSaved,
	applyConflictResolutions,
	detectRebaseConflicts,
	formatConflictValue,
	isSensitiveConflictField,
	openConflicts,
	reconcilePendingConflicts,
	refreshConflicts,
	type SourceFieldConflict,
} from './sourceConflicts.ts';
import type { VariableDefinition } from './variables.ts';

function storageResource(overrides: Partial<Resource> = {}): Resource {
	return {
		id: 'node-1',
		kind: 'storage',
		provider: 'azure',
		name: 'logs',
		label: 'Logs storage',
		region: 'eastus',
		blocks: [],
		positions: { visual: { x: 100, y: 120 }, technical: { x: 100, y: 120 } },
		settings: {
			account_tier: 'Standard',
			account_replication_type: 'LRS',
		},
		...overrides,
	};
}

function makeArch(resources: Resource[]): Architecture {
	return {
		name: 'prod-stack',
		resources,
		items: [],
		connections: [],
	};
}

test('non-overlapping edits and convergent edits produce zero conflicts', () => {
	const base = makeArch([storageResource()]);
	const studio = makeArch([storageResource({
		settings: { account_tier: 'Premium', account_replication_type: 'LRS' },
	})]);
	const incoming = makeArch([storageResource({
		settings: { account_tier: 'Standard', account_replication_type: 'GRS' },
	})]);

	const conflicts = detectRebaseConflicts(studio, base, incoming, 'rev-1111');
	assert.equal(conflicts.length, 0);

	const merged = rebaseSnapshot(studio, base, incoming, { preserveConflicts: true });
	assert.equal(merged.resources[0].settings.account_tier, 'Premium');
	assert.equal(merged.resources[0].settings.account_replication_type, 'GRS');

	// Convergent same-value edit produces zero conflicts.
	const convergentIncoming = makeArch([storageResource({
		settings: { account_tier: 'Premium', account_replication_type: 'LRS' },
	})]);
	assert.equal(detectRebaseConflicts(studio, base, convergentIncoming, 'rev-2222').length, 0);
});

test('same-field conflict is detected and preserveConflicts keeps Studio value on canvas', () => {
	const base = makeArch([storageResource()]);
	const studio = makeArch([storageResource({
		region: 'westus2',
		settings: { account_tier: 'Premium', account_replication_type: 'LRS' },
	})]);
	const incoming = makeArch([storageResource({
		region: 'northeurope',
		settings: { account_tier: 'Standard', account_replication_type: 'GRS' },
	})]);

	const conflicts = detectRebaseConflicts(studio, base, incoming, 'rev-aaaa1111');
	assert.equal(conflicts.length, 1);
	assert.equal(conflicts[0].resourceId, 'node-1');
	assert.equal(conflicts[0].fieldPath, 'region');
	assert.equal(conflicts[0].baseValue, 'eastus');
	assert.equal(conflicts[0].studioValue, 'westus2');
	assert.equal(conflicts[0].sourceValue, 'northeurope');
	assert.equal(conflicts[0].sourceRevision, 'rev-aaaa1111');

	const rebased = rebaseHistory(createHistory(studio), incoming, base, { preserveConflicts: true });
	// Conflicted field preserves Studio's value; non-overlapping source edit still merges cleanly!
	assert.equal(rebased.present.resources[0].region, 'westus2');
	assert.equal(rebased.present.resources[0].settings.account_tier, 'Premium');
	assert.equal(rebased.present.resources[0].settings.account_replication_type, 'GRS');
});

test('detectRebaseConflicts aligns opaque Rust node ID shifts by canonical Terraform address', () => {
	const base = makeArch([storageResource({ id: 'node-1' })]);
	const studio = makeArch([storageResource({ id: 'node-1', settings: { account_tier: 'Premium', account_replication_type: 'LRS' } })]);
	const incoming = makeArch([storageResource({ id: 'node-9', settings: { account_tier: 'Cool', account_replication_type: 'LRS' } })]);

	const conflicts = detectRebaseConflicts(studio, base, incoming, 'rev-idshift');
	assert.equal(conflicts.length, 1);
	assert.equal(conflicts[0].resourceId, 'node-9');
	assert.equal(conflicts[0].fieldPath, 'settings.account_tier');
	assert.equal(conflicts[0].studioValue, 'Premium');
	assert.equal(conflicts[0].sourceValue, 'Cool');
});

test('sensitive fields are flagged and redacted in formatted conflict previews', () => {
	assert.equal(isSensitiveConflictField('settings.admin_password'), true);
	assert.equal(isSensitiveConflictField('settings.client_secret'), true);
	assert.equal(isSensitiveConflictField('settings.sas_token'), true);
	assert.equal(isSensitiveConflictField('settings.api_key'), true);
	assert.equal(isSensitiveConflictField('settings.connection_string'), true);
	assert.equal(isSensitiveConflictField('settings.account_tier'), false);

	const secretStudio = 'studio-super-secret-123';
	const secretSource = 'source-super-secret-456';
	const base = makeArch([storageResource({ settings: { admin_password: 'old' } })]);
	const studio = makeArch([storageResource({ settings: { admin_password: secretStudio } })]);
	const incoming = makeArch([storageResource({ settings: { admin_password: secretSource } })]);

	const [conflict] = detectRebaseConflicts(studio, base, incoming, 'rev-sec');
	assert.equal(conflict.sensitive, true);
	assert.equal(formatConflictValue(conflict.studioValue, conflict.sensitive), '[Redacted sensitive value]');
	assert.equal(formatConflictValue(conflict.sourceValue, conflict.sensitive), '[Redacted sensitive value]');
	assert.equal(formatConflictValue('Premium', false), 'Premium');
	assert.equal(formatConflictValue(undefined, false), '(unset)');
});

test('Use Source resolution applies cleanly as one undoable semantic action in historyReducer', () => {
	const base = makeArch([storageResource()]);
	const studio = makeArch([storageResource({
		region: 'westus2',
		settings: { account_tier: 'Premium', account_replication_type: 'LRS' },
	})]);
	const incoming = makeArch([storageResource({
		region: 'northeurope',
		settings: { account_tier: 'Cool', account_replication_type: 'LRS' },
	})]);

	const conflicts = detectRebaseConflicts(studio, base, incoming, 'rev-undo');
	assert.equal(conflicts.length, 2);

	const applied = applyConflictResolutions(studio, conflicts);
	assert.equal(applied.resources[0].region, 'northeurope');
	assert.equal(applied.resources[0].settings.account_tier, 'Cool');

	const startHistory = createHistory(studio);
	const resolvedHistory = historyReducer(startHistory, { type: 'resolveSourceConflicts', conflicts });
	assert.equal(resolvedHistory.past.length, 1);
	assert.equal(resolvedHistory.present.resources[0].region, 'northeurope');
	assert.equal(resolvedHistory.present.resources[0].settings.account_tier, 'Cool');

	const undone = historyReducer(resolvedHistory, { type: 'undo' });
	assert.equal(undone.present.resources[0].region, 'westus2');
	assert.equal(undone.present.resources[0].settings.account_tier, 'Premium');
});

test('reconcilePendingConflicts updates stale conflicts on newer refreshes and clears matched ones', () => {
	const base1 = makeArch([storageResource()]);
	const studio = makeArch([storageResource({
		region: 'westus2',
		settings: { account_tier: 'Premium', account_replication_type: 'LRS' },
	})]);
	const incoming1 = makeArch([storageResource({
		region: 'northeurope',
		settings: { account_tier: 'Cool', account_replication_type: 'LRS' },
	})]);
	const initial = detectRebaseConflicts(studio, base1, incoming1, 'rev-1');
	assert.equal(initial.length, 2);

	// Newer refresh: region now matches Studio ('westus2'), while account_tier moved to 'Archive'.
	const incoming2 = makeArch([storageResource({
		region: 'westus2',
		settings: { account_tier: 'Archive', account_replication_type: 'LRS' },
	})]);
	const next = reconcilePendingConflicts(initial, studio, incoming1, incoming2, 'rev-2');
	assert.equal(next.length, 1);
	assert.equal(next[0].fieldPath, 'settings.account_tier');
	assert.equal(next[0].sourceValue, 'Archive');
	assert.equal(next[0].sourceRevision, 'rev-2');
});

const variable = (patch: Partial<VariableDefinition> = {}): VariableDefinition => ({ id: 'var-size', name: 'size', type: 'string', description: 'Old text', sensitive: false, defaultValue: 'small', ...patch });

/** What the app does with a refresh. */
function refresh(history: History, conflicts: readonly SourceFieldConflict[], base: Architecture, incoming: Architecture, rekey = new Map<string, string>()) {
	const next = refreshConflicts(conflicts, history.present, base, incoming, 'rev', rekey);
	return { conflicts: next.conflicts, history: historyReducer(history, { type: 'rebase', architecture: incoming, base: next.base, rekey, preserveConflicts: true }) };
}

test('an edited resource that is deleted in the files stays until the user decides', () => {
	const base = makeArch([storageResource({ hasSource: true }), storageResource({ id: 'node-2', name: 'media' })]);
	const edited = historyReducer(createHistory(base), { type: 'update', id: 'node-1', patch: { region: 'westus2' } });
	// The service numbers by position, so the other resource takes over the id.
	const files = makeArch([storageResource({ id: 'node-1', name: 'media' })]);
	const rekey = new Map([['node-1', 'node-1~stale'], ['node-2', 'node-1']]);
	const first = refresh(edited, [], base, files, rekey);
	assert.deepEqual(first.conflicts.map(item => [item.scope, item.resourceId]), [['deleted', 'node-1~stale']]);
	assert.deepEqual(first.history.present.resources.map(item => [item.id, item.name, item.region]).sort(), [['node-1', 'media', 'eastus'], ['node-1~stale', 'logs', 'westus2']]);
	assert.equal(first.history.present.resources.find(item => item.name === 'logs')!.hasSource, undefined);

	// Another refresh asks the same, and undo of the edit takes the question away.
	const again = refresh(first.history, first.conflicts, files, structuredClone(files));
	assert.equal(again.conflicts.length, 1);
	assert.equal(again.history.present.resources.length, 2);
	const undone = historyReducer(again.history, { type: 'undo' });
	assert.equal(undone.present.resources.length, 1);
	assert.equal(openConflicts(again.conflicts, undone.present).length, 0);
	assert.equal(openConflicts(again.conflicts, historyReducer(undone, { type: 'redo' }).present).length, 1);

	const deleted = historyReducer(again.history, { type: 'resolveSourceConflicts', conflicts: again.conflicts });
	assert.deepEqual(deleted.present.resources.map(item => item.name), ['media']);
	assert.equal(historyReducer(deleted, { type: 'undo' }).present.resources.length, 2);

	// "Keep it": no question any more, and later refreshes leave it alone.
	const kept = refresh(again.history, [], files, structuredClone(files));
	assert.equal(kept.conflicts.length, 0);
	assert.equal(kept.history.present.resources.length, 2);
});

test('a block that is cut and pasted keeps the unsaved edit and takes the other changes of the files', () => {
	const base = makeArch([storageResource()]);
	const edited = historyReducer(createHistory(base), { type: 'update', id: 'node-1', patch: { region: 'westus2' } });
	const empty = makeArch([]);
	const cut = refresh(edited, [], base, empty);
	assert.equal(cut.conflicts.length, 1);
	const pasted = refresh(cut.history, cut.conflicts, empty, makeArch([storageResource({ settings: { account_tier: 'Standard', account_replication_type: 'GRS' } })]));
	assert.equal(pasted.conflicts.length, 0);
	assert.equal(pasted.history.present.resources[0].region, 'westus2');
	assert.equal(pasted.history.present.resources[0].settings.account_replication_type, 'GRS');
});

test('a resource that was only moved, or not edited, still goes when the files delete it', () => {
	const base = makeArch([storageResource()]);
	const moved = historyReducer(createHistory(base), { type: 'move', id: 'node-1', mode: 'visual', position: { x: 900, y: 900 } });
	const next = refresh(moved, [], base, makeArch([]));
	assert.equal(next.conflicts.length, 0);
	assert.equal(next.history.present.resources.length, 0);
});

test('variables and outputs merge field by field, and ask about the same field', () => {
	const output = { id: 'out-1', name: 'url', value: 'one', description: '' };
	const base: Architecture = { ...makeArch([]), variables: [variable()], outputs: [output] };
	const mine: Architecture = { ...base, variables: [variable({ description: 'Typed on the canvas' })], outputs: [{ ...output, description: 'Mine' }] };
	const files: Architecture = { ...base, variables: [variable({ defaultValue: 'large' })], outputs: [{ ...output, value: 'two' }] };
	const merged = refresh(createHistory(mine), [], base, files);
	assert.equal(merged.conflicts.length, 0);
	assert.deepEqual(merged.history.present.variables, [variable({ description: 'Typed on the canvas', defaultValue: 'large' })]);
	assert.deepEqual(merged.history.present.outputs, [{ ...output, description: 'Mine', value: 'two' }]);

	const other: Architecture = { ...base, variables: [variable({ description: 'Typed in the file' })] };
	const asked = refresh(createHistory(mine), [], base, other);
	assert.deepEqual(asked.conflicts.map(item => [item.owner, item.fieldPath, item.studioValue, item.sourceValue]), [['variable', 'description', 'Typed on the canvas', 'Typed in the file']]);
	assert.equal(asked.history.present.variables![0].description, 'Typed on the canvas');
	const taken = historyReducer(asked.history, { type: 'resolveSourceConflicts', conflicts: asked.conflicts });
	assert.equal(taken.present.variables![0].description, 'Typed in the file');

	const gone = refresh(createHistory(mine), [], base, { ...base, variables: [], outputs: [] });
	assert.deepEqual(gone.conflicts.map(item => [item.owner, item.scope]), [['variable', 'deleted'], ['output', 'deleted']]);
	assert.equal(gone.history.present.variables!.length, 1);
	const dropped = historyReducer(gone.history, { type: 'resolveSourceConflicts', conflicts: gone.conflicts });
	assert.deepEqual([dropped.present.variables, dropped.present.outputs], [[], []]);
});

test('a sensitive variable never shows its value in a conflict', () => {
	const base: Architecture = { ...makeArch([]), variables: [variable({ sensitive: true })] };
	const [conflict] = detectRebaseConflicts({ ...base, variables: [variable({ sensitive: true, defaultValue: 'a' })] }, base, { ...base, variables: [variable({ sensitive: true, defaultValue: 'b' })] });
	assert.equal(conflict.sensitive, true);
});

test('typing on while a save lands is not a conflict with your own save', () => {
	const base: Architecture = { ...makeArch([]), variables: [variable()] };
	const saved: Architecture = { ...base, variables: [variable({ description: 'First' })] };
	const present: Architecture = { ...base, variables: [variable({ description: 'First and more' })] };
	const next = refresh(createHistory(present), [], acknowledgeSaved(base, saved, saved), saved);
	assert.equal(next.conflicts.length, 0);
	assert.equal(next.history.present.variables![0].description, 'First and more');
	// A save that did not write the variable changes nothing: the edit stays an edit.
	assert.deepEqual(acknowledgeSaved(base, saved, base).variables, base.variables);
});

test('a source value that is back to what it was before the edit is no conflict', () => {
	const base = makeArch([storageResource()]);
	const studio = makeArch([storageResource({ name: 'renamed' })]);
	// The graph arrives first and only knows the Terraform name.
	const graph = makeArch([storageResource({ name: 'store' })]);
	const first = refreshConflicts([], studio, base, graph);
	assert.equal(first.conflicts.length, 1);
	assert.equal(refreshConflicts(first.conflicts, studio, graph, base).conflicts.length, 0);
	assert.equal(refreshConflicts(first.conflicts, studio, graph, makeArch([storageResource({ name: 'third' })])).conflicts[0].sourceValue, 'third');
});

test('template edits conflict by attribute and resolving one keeps independent expressions', () => {
	const version = (name: string, region: string, group: string) => makeArch([storageResource({
		terraformExtras: { attrs: { name: { $expr: name }, location: { $expr: region }, resource_group_name: { $expr: group } }, blocks: [] },
	})]);
	const base = version('var.original', 'var.region', 'var.group');
	const studio = version('var.studio', 'var.local', 'var.group');
	const source = version('var.native', 'var.region', 'var.shared');
	const conflicts = detectRebaseConflicts(studio, base, source);
	assert.deepEqual(conflicts.map(item => item.fieldPath), ['expression.name']);
	const merged = rebaseSnapshot(studio, base, source, { preserveConflicts: true });
	assert.deepEqual(merged.resources[0].terraformExtras, version('var.studio', 'var.local', 'var.shared').resources[0].terraformExtras);
	const result = applyConflictResolutions(merged, conflicts);
	assert.deepEqual(result.resources[0].terraformExtras, version('var.native', 'var.local', 'var.shared').resources[0].terraformExtras);
	assert.equal(openConflicts(conflicts, result).length, 0);
});

test('template review shows Terraform and conceals sensitive values before formatting', () => {
	const expression = { $expr: 'var.prefix' };
	assert.equal(formatConflictValue(expression, false), 'var.prefix');
	assert.equal(formatConflictValue(expression, true), '[Redacted sensitive value]');
});
