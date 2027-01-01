import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleArchitecture } from './fixture.ts';
import { createHistory, historyReducer, type Resource } from './model.ts';
import { bindingKey } from './fieldBindings.ts';
import { inputPatch } from './localInputs.ts';
import { buildBlock } from './expressionBlocks.ts';
import { withExtraFieldValue } from './additionalTerraform.ts';
import { adoptSavedFiles, changedFilePayloads, planSaveAllBatch } from './serviceAdapter.ts';
import { detectRebaseConflicts } from './sourceConflicts.ts';

const prefix = { id: 'p', type: 'string' as const, name: 'prefix', value: 'North', description: '', sensitive: false };
const sample = sampleArchitecture();
const vm = { ...sample.resources.find(r => r.name === 'vm-application')!, sourceFile: 'compute.tf',
	terraformExtras: { attrs: { name: { $expr: 'var.prefix' } }, blocks: [] } };
const call: Resource = { id: 'fleet', name: 'fleet', terraformName: 'fleet', provider: 'azure', region: '', kind: 'module',
	sourceFile: 'network.tf', blocks: [], positions: vm.positions, settings: { Source: './fleet' } };
const base = { ...sample, resources: [vm, call], connections: [], variables: [prefix] };

test('a deleted caller with a pending literal override stays available for conflict review', () => {
	const edited = historyReducer(createHistory(base), { type: 'update', id: call.id, patch: inputPatch(call, 'location', 'eastus') });
	const incoming = { ...base, resources: [vm] };
	const conflicts = detectRebaseConflicts(edited.present, base, incoming);
	assert.deepEqual(conflicts.map(c => c.resourceId), [call.id]);
	const next = historyReducer(edited, { type: 'rebase', base, architecture: incoming, preserveConflicts: true });
	assert.equal(next.present.resources.find(r => r.id === call.id)?.localModuleEdits?.values.location, 'eastus');
});

test('simultaneous first bindings on distinct fields survive Undo and Redo', () => {
	const mine = { [bindingKey({ kind: 'name' })]: { variableId: prefix.id } };
	const theirs = { [bindingKey({ kind: 'region' })]: { variableId: prefix.id } };
	const edited = historyReducer(createHistory(base), { type: 'update', id: vm.id, patch: { fieldBindings: mine } });
	const incoming = { ...base, resources: [{ ...vm, fieldBindings: theirs }, call] };
	assert.deepEqual(detectRebaseConflicts(edited.present, base, incoming), []);
	const merged = historyReducer(edited, { type: 'rebase', base, architecture: incoming, preserveConflicts: true });
	assert.deepEqual(merged.present.resources[0].fieldBindings, { ...mine, ...theirs });
	const undo = historyReducer(merged, { type: 'undo' });
	assert.deepEqual(undo.present.resources[0].fieldBindings, theirs);
	assert.deepEqual(historyReducer(undo, { type: 'redo' }).present.resources[0].fieldBindings, { ...mine, ...theirs });
});

test('two-file save keeps a later edit dirty and preserves an independent Workbench change through Undo', () => {
	const expression = buildBlock({ kind: 'prefix', variable: 'prefix', text: '-web', otherwise: '' }, [prefix]).expression!;
	const terraformExtras = withExtraFieldValue(vm, { kind: 'name' }, expression);
	const first = historyReducer(createHistory(base), { type: 'update', id: vm.id, patch: { terraformExtras } });
	const sent = historyReducer(first, { type: 'update', id: call.id, patch: inputPatch(call, 'location', 'eastus') });
	const files = changedFilePayloads(sent.present, null, base);
	const batch = planSaveAllBatch(files, []);
	assert.deepEqual(batch.batchFiles.map(f => f.fileName).sort(), ['compute.tf', 'network.tf']);
	assert.match(files.find(f => f.fileName === 'compute.tf')!.contents, /var\.prefix.*-web/);
	assert.match(files.find(f => f.fileName === 'network.tf')!.contents, /location\s*=\s*"eastus"/);
	const partial = adoptSavedFiles(base, sent.present, new Set(['compute.tf']));
	assert.deepEqual(changedFilePayloads(sent.present, null, partial).map(f => f.fileName), ['network.tf']);
	const saved = adoptSavedFiles(partial, sent.present, new Set(['network.tf']));
	const later = historyReducer(sent, { type: 'update', id: call.id, patch: inputPatch(call, 'location', 'westus') });
	const incoming = { ...saved, resources: [{ ...saved.resources[0], region: 'westeurope' }, saved.resources[1]] };
	assert.deepEqual(detectRebaseConflicts(later.present, saved, incoming), []);
	const refreshed = historyReducer(later, { type: 'rebase', base: saved, architecture: incoming, preserveConflicts: true });
	const dirty = changedFilePayloads(refreshed.present, null, incoming);
	assert.deepEqual(dirty.map(f => f.fileName), ['network.tf']);
	assert.match(dirty[0].contents, /"westus"/);
	const undo = historyReducer(refreshed, { type: 'undo' });
	assert.deepEqual(changedFilePayloads(undo.present, null, incoming), []);
	assert.equal(undo.present.resources[0].region, 'westeurope');
	assert.deepEqual(changedFilePayloads(historyReducer(undo, { type: 'redo' }).present, null, incoming), dirty);
});

test('removing the last reference in the file preserves a new reference in Studio', () => {
	const key = (name: string) => bindingKey({ kind: 'setting', name });
	const old = { [key('subnet_id')]: { refs: [{ resourceId: call.id, attribute: 'subnet_id' }] } };
	const added = { [key('disk_id')]: { refs: [{ resourceId: call.id, attribute: 'disk_id' }] } };
	const before = { ...base, resources: [{ ...vm, resourceRefs: old }, call] };
	const edited = historyReducer(createHistory(before), { type: 'update', id: vm.id, patch: { resourceRefs: { ...old, ...added } } });
	const merged = historyReducer(edited, { type: 'rebase', base: before, architecture: base, preserveConflicts: true });
	assert.deepEqual(merged.present.resources[0].resourceRefs, added);
	assert.equal(historyReducer(merged, { type: 'undo' }).present.resources[0].resourceRefs, undefined);
});

test('different edits to the same expression still require a decision', () => {
	const change = (fn: string) => ({ attrs: { name: { $expr: fn + '(var.prefix)' } }, blocks: [] });
	const edited = historyReducer(createHistory(base), { type: 'update', id: vm.id, patch: { terraformExtras: change('upper') } });
	const incoming = { ...base, resources: [{ ...vm, terraformExtras: change('lower') }, call] };
	assert.deepEqual(detectRebaseConflicts(edited.present, base, incoming).map(c => c.fieldPath), ['expression.name']);
	const merged = historyReducer(edited, { type: 'rebase', base, architecture: incoming, preserveConflicts: true });
	assert.deepEqual(merged.present.resources[0].terraformExtras, change('upper'));
});
