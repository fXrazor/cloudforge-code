/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { planPutBlock } from '../src/history/bringBack.ts';
import { describeFileLines, describeLayoutChange, mapCanvasChange, resourceTrail, storedBlocks } from '../src/history/revisionDetails.ts';
import { parseCleanupPlan, parseRevisionSummary, withKnownParents, type RevisionSummary } from '../src/history/revisionModel.ts';
import { ChangeRecorder, RevisionService } from '../src/history/revisionService.ts';

const id = (n: number) => n.toString(16).padStart(32, '0');
const revision = (n: number, more: Record<string, unknown> = {}): RevisionSummary => parseRevisionSummary({ id: id(n), sequence: n, createdMs: n, label: `Change ${n}`, ...(n > 1 ? { parentId: id(n - 1) } : {}), ...more })!;

/** Puts the listed lines back into a whole file, to check that nothing was lost or moved. */
function rebuild(before: string, after: string): void {
	const { hunks } = describeFileLines(before, after);
	const left = before.split('\n'), right = after.split('\n');
	for (const line of hunks.flatMap(hunk => hunk.lines)) {
		if (line.before !== undefined) { assert.equal(line.text, left[line.before - 1]); }
		if (line.after !== undefined) { assert.equal(line.text, right[line.after - 1]); }
	}
	const removed = new Set(hunks.flatMap(hunk => hunk.lines).filter(line => line.kind === 'removed').map(line => line.before));
	const added = new Map(hunks.flatMap(hunk => hunk.lines).filter(line => line.kind === 'added').map(line => [line.after!, line.text]));
	const kept = left.filter((_, index) => !removed.has(index + 1));
	const result: string[] = [];
	while (kept.length || added.has(result.length + 1)) { result.push(added.get(result.length + 1) ?? kept.shift()!); }
	assert.deepEqual(result, right);
}

test('a file change is listed as its lines with a little around them', () => {
	const before = 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj\n', after = 'a\nb\nc\nD\ne\nf\ng\nh\ni\nj\nk\n';
	const lines = describeFileLines(before, after);
	assert.deepEqual([lines.added, lines.removed, lines.cut, lines.hunks.length], [2, 1, false, 2]);
	assert.deepEqual(lines.hunks[0].lines.map(line => `${line.kind}:${line.text}`), ['same:b', 'same:c', 'removed:d', 'added:D', 'same:e', 'same:f']);
	assert.deepEqual(lines.hunks[1].lines.at(-1), { kind: 'added', text: 'k', after: 11 });
	assert.deepEqual(describeFileLines('', 'x\n').hunks[0].lines, [{ kind: 'added', text: 'x', after: 1 }]);
	assert.equal(describeFileLines('a\r\nb\r\n', 'a\nb\n').hunks.length, 0);
});

test('the listed lines always lead from the old file to the new one', () => {
	let seed = 7;
	const next = (max: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % max;
	for (let round = 0; round < 300; round++) {
		const file = () => Array.from({ length: next(12) }, () => 'abc'[next(3)]).join('\n');
		const [before, after] = [`${file()}\nend`, `${file()}\nend`];
		rebuild(before, after);
	}
});

test('a file that was written over completely is cut, not computed forever', () => {
	const file = (word: string) => Array.from({ length: 5000 }, (_, index) => `${word}${index}`).join('\n');
	const started = Date.now();
	const lines = describeFileLines(file('a'), file('b'));
	assert.deepEqual([lines.added, lines.removed, lines.cut], [5000, 5000, true]);
	assert.ok(lines.hunks.flatMap(hunk => hunk.lines).length <= 400);
	assert.ok(Date.now() - started < 3000);
});

test('values that look like secrets are not listed', () => {
	const after = 'variable "db_password" {\n  type    = string\n  default = "hunter2"\n}\nvariable "region" {\n  default = "uksouth"\n}\nresource "a" "b" {\n  admin_password = "hunter3"\n  custom_data = <<-EOT\n    hunter4\n  EOT\n  password = var.db_password\n}\n';
	const text = describeFileLines('', after).hunks[0].lines.map(line => line.text).join('\n');
	assert.doesNotMatch(text, /hunter/);
	assert.match(text, /uksouth/);
	assert.match(text, /password = var\.db_password/);
});

test('the canvas map follows a resource by address and says what happened to it', () => {
	const before = JSON.stringify({ addresses: { 'n-1': 'a.moved', 'n-2': 'a.same', 'n-3': 'a.gone', 'n-4': 'a.box' }, nodePositions: { visual: { 'n-1': { x: 0, y: 0 }, 'n-2': { x: 5, y: 5 }, 'n-3': { x: 9, y: 9 }, 'n-4': { x: 0, y: 0 } } }, appearance: { 'n-4': { containerSize: { width: 300, height: 200 } } } });
	const after = JSON.stringify({ addresses: { 'n-7': 'a.moved', 'n-2': 'a.same', 'n-8': 'a.new', 'n-4': 'a.box' }, nodePositions: { visual: { 'n-7': { x: 40, y: 0 }, 'n-2': { x: 5, y: 5 }, 'n-8': { x: 1, y: 1 }, 'n-4': { x: 0, y: 0 } } }, appearance: { 'n-4': { containerSize: { width: 500, height: 200 } } }, frames: [{ title: 'Net', x: 0, y: 0, width: 10, height: 10 }] });
	const map = mapCanvasChange(before, after);
	assert.deepEqual(Object.fromEntries(map.boxes.map(box => [box.name, box.state])), { 'a.box': 'resized', 'a.moved': 'moved', 'a.same': 'same', 'a.new': 'added', 'a.gone': 'removed' });
	assert.deepEqual(map.boxes.find(box => box.name === 'a.moved')!.fromX, 0);
	assert.equal(map.boxes[0].name, 'a.box');
	assert.equal(map.drawingsChanged, true);
	assert.equal(map.frames.length, 1);
	assert.deepEqual(mapCanvasChange(undefined, 'not json').boxes, []);
});

const files = (text: string) => new Map([['main.tf', text]]);

test('one block goes back to how it was and the rest of the file stays', () => {
	const then = files('resource "a" "x" {\n  size = 1\n}\n');
	const now = files('# top\r\nresource "a" "x" {\r\n  size = 2\r\n}\r\n\r\nresource "a" "y" {\r\n}\r\n');
	const plan = planPutBlock('a.x', then, now);
	assert.equal(plan.replaces, true);
	assert.equal(plan.files[0].text, '# top\r\nresource "a" "x" {\r\n  size = 1\r\n}\r\n\r\nresource "a" "y" {\r\n}\r\n');
	assert.equal(planPutBlock('a.x', then, files('resource "a" "x" {\r\n  size = 1\r\n}\r\n')).problem, 'same');
	assert.equal(planPutBlock('a.y', then, now).problem, 'not-then');
	assert.equal(planPutBlock('a.x', then, files('resource "a" "x" {}\nresource "a" "x" {}\n')).problem, 'twice');
	const back = planPutBlock('a.x', then, files('resource "a" "y" {\n}\n'));
	assert.equal(back.replaces, false);
	assert.match(back.files[0].text, /"y"[\s\S]*"x"[\s\S]*size = 1/);
});

test('the blocks of a revision say how they differ from now', () => {
	const then = files('resource "a" "x" {\n  size = 1\n}\nresource "a" "y" {\n}\nmodule "m" {\n}\n');
	const now = new Map([['other.tf', 'resource "a" "x" {\n  size = 2\n}\nresource "a" "y" {\n}\n']]);
	assert.deepEqual(storedBlocks(then, now).map(block => [block.address, block.now]), [['a.x', 'different'], ['a.y', 'same'], ['module.m', 'gone']]);
});

test('the trail of a resource follows its renames back', () => {
	const change = (address: string, from?: string) => ({ resources: [{ address, change: from ? 'renamed' : 'modified', ...(from ? { from } : {}), attributes: [] }] });
	const all = [revision(5, change('a.web')), revision(4, change('a.webs')), revision(3, change('a.web', 'a.old')), revision(2, change('a.old')), revision(1)];
	assert.deepEqual(resourceTrail(all, 'a.web'), [id(5), id(3), id(2)]);
});

test('a revision whose parent is no longer stored follows the nearest older one', () => {
	const all = [revision(9), revision(5), revision(2)];
	assert.deepEqual(withKnownParents(all, true).map(item => item.parentId), [id(5), id(2), undefined]);
	assert.equal(withKnownParents(all, false)[2].parentId, id(1));
});

test('a clean-up asks with the local day and says it plainly when the history changed', async () => {
	const calls: Record<string, unknown>[] = [];
	const token = `clean-${id(1)}`;
	const service = new RevisionService((async (method: string, params: Record<string, unknown>) => {
		calls.push({ method, ...params });
		return method === 'planHistoryCleanup'
			? { ok: true, value: { cleanupToken: token, revisionIds: [id(3)], remaining: 2, freedBytes: 10, kept: { named: 1, current: 1, restores: 0 } } }
			: { ok: false, error: { code: 'STALE_SOURCE' } };
	}) as never, () => 500);
	const ref = { workspaceId: 'w', architectureId: 'a' };
	const plan = await service.planCleanup(ref, { what: ['daily'], beforeMs: 5 });
	assert.ok(plan.ok && plan.value.revisionIds.length === 1);
	assert.deepEqual(calls[0], { method: 'planHistoryCleanup', ...ref, what: ['daily'], beforeMs: 5, utcOffsetMinutes: -new Date().getTimezoneOffset() });
	await service.planCleanup(ref, { revisionIds: [id(3)] });
	assert.deepEqual(calls[1], { method: 'planHistoryCleanup', ...ref, revisionIds: [id(3)] });
	const outcome = await service.applyCleanup(ref, token);
	assert.ok(!outcome.ok && /clean-up/.test(outcome.message));
	assert.equal(parseCleanupPlan({ cleanupToken: 'hist-1' }), undefined);
});

const canvasOf = (places: Record<string, [number, number]>, more: Record<string, unknown> = {}) => JSON.stringify({
	nodePositions: { visual: Object.fromEntries(Object.entries(places).map(([name, [x, y]], index) => [`r${index}`, { x, y }])) },
	addresses: Object.fromEntries(Object.keys(places).map((name, index) => [`r${index}`, name])),
	...more,
});

test('a layout change says what it did', () => {
	const base = { 'azurerm_a.one': [0, 0], 'azurerm_a.two': [200, 0], 'azurerm_a.three': [400, 0], 'azurerm_a.four': [600, 0] } as Record<string, [number, number]>;
	const say = (places: Record<string, [number, number]>, more = {}, before = {}) => describeLayoutChange(canvasOf(base, before), canvasOf(places, more));
	assert.equal(say({ ...base, 'azurerm_a.one': [50, 0] }).label, 'Moved azurerm_a.one');
	assert.equal(say({ 'azurerm_a.one': [1, 9], 'azurerm_a.two': [220, 0], 'azurerm_a.three': [440, 0], 'azurerm_a.four': [600, 0] }).label, 'Moved 3 resources: azurerm_a.one, azurerm_a.two and 1 more');
	assert.equal(say({ ...base, 'azurerm_b.new': [0, 300] }).label, 'Placed azurerm_b.new');
	assert.deepEqual(say({ ...base, 'azurerm_a.one': [50, 0] }, { board: { items: [{ id: 'i' }], connections: [] }, frames: [{ id: 'f' }] }), {
		label: 'Moved azurerm_a.one and 2 other changes', description: 'Moved azurerm_a.one. Added 1 frame. Added 1 drawing', design: true,
	});
	// An element that is not in the Terraform yet has only a generated id.
	assert.equal(describeLayoutChange('{"nodePositions":{"visual":{}}}', '{"nodePositions":{"visual":{"draft-81f":{"x":0,"y":0}}}}').label, 'Placed 1 resource');
	const network = (x: number) => JSON.stringify({ nodePositions: { visual: { n: { x, y: 0 }, s: { x: x + 20, y: 20 } } }, addresses: { n: 'azurerm_virtual_network.hub', s: 'azurerm_subnet.apps' }, appearance: { n: { containerSize: { width: 600, height: 400 } } } });
	assert.equal(describeLayoutChange(network(0), network(70)).label, 'Moved azurerm_virtual_network.hub with 1 resource in it');
});

test('another way to look at the canvas is not a change to the design', () => {
	const places = { 'azurerm_a.one': [0, 0] } as Record<string, [number, number]>;
	const view = describeLayoutChange(canvasOf(places, { graph: { lens: 'all', pins: {} }, hiddenLayers: [] }), canvasOf(places, { graph: { lens: 'network', pins: {} }, hiddenLayers: ['security'], collapsedGroups: ['g'] }));
	assert.deepEqual(view, { label: 'Changed how the canvas is shown, nothing moved', design: false });
	assert.equal(describeLayoutChange(canvasOf(places), canvasOf(places)).design, false);
	// A resource placed by hand in the Technical Graph is work someone did.
	assert.equal(describeLayoutChange(canvasOf(places, { graph: { pins: {} } }), canvasOf(places, { graph: { pins: { a: { x: 1, y: 2 } } } })).design, true);
});

test('the recorder names a layout change and sends the canvas history has when only the view differs', async () => {
	const sent: Record<string, unknown>[] = [];
	const service = new RevisionService(async (_method, params) => {
		sent.push(params);
		return { ok: true as const, value: { recorded: true, revision: { id: 'a'.repeat(32), sequence: 1, createdMs: 1, label: 'x', origin: 'user', operation: 'layout', kind: 'revision' } } as never };
	}, () => 500);
	const recorder = new ChangeRecorder(service, { writeDelayMs: 1, layoutDelayMs: 1, recordLayout: () => true });
	const ref = { workspaceId: 'w', architectureId: 'a' };
	const first = canvasOf({ 'azurerm_a.one': [0, 0] }), moved = canvasOf({ 'azurerm_a.one': [90, 0] }), folded = canvasOf({ 'azurerm_a.one': [90, 0] }, { collapsedGroups: ['g'] });
	recorder.rememberCanvas(ref, first);
	recorder.noteLayout(ref, moved);
	await recorder.flushAll();
	assert.deepEqual([sent[0].label, sent[0].canvas], ['Moved azurerm_a.one', moved]);
	recorder.noteLayout(ref, folded);
	await recorder.flushAll();
	assert.equal(sent[1].canvas, moved, 'the service sees nothing new and records nothing');
	await recorder.recordNow(ref, { origin: 'user', operation: 'save', label: 'Saved' });
	assert.equal(sent[2].canvas, folded, 'the next real change takes the view along');
});

test('layout changes recorded without words get them from their canvases, reading each canvas once', async () => {
	const id = (n: number) => n.toString(16).padStart(32, '0');
	const read: string[] = [];
	const service = new RevisionService(async (method, params) => {
		if (method === 'readHistoryCanvas') {
			read.push(params.revisionId as string);
			return { ok: true as const, value: { document: canvasOf({ 'azurerm_a.one': [Number.parseInt(params.revisionId as string, 16) * 10, 0] }) } as never };
		}
		const layout = (n: number) => ({ id: id(n), sequence: n, ...(n > 1 ? { parentId: id(n - 1) } : {}), createdMs: n, label: 'Changed the canvas layout', origin: 'user', operation: 'layout', kind: 'revision', layoutOnly: true, canvas: {}, changes: [], resources: [], subsystems: ['canvas'] });
		return { ok: true as const, value: { workspaceId: 'w', architectureId: 'a', historyId: id(9), architectureName: 'A', selected: true, headRevisionId: id(3), total: 3, revisions: [layout(3), layout(2), layout(1)], truncated: false, pendingChanges: [], corruptRecords: 0, storageBytes: 1 } as never };
	}, () => 500);
	const ref = { workspaceId: 'w', architectureId: 'a' };
	const labels = async () => { const history = await service.history(ref); assert.ok(history.ok); return history.value.revisions; };
	assert.equal(await service.describeLayouts(ref, await labels()), true);
	assert.deepEqual((await labels()).map(item => item.label), ['Moved azurerm_a.one', 'Moved azurerm_a.one', 'Changed the canvas layout']);
	assert.deepEqual(read, [id(3), id(2), id(1)]);
	assert.equal(await service.describeLayouts(ref, await labels()), false, 'asked again, there is nothing left to read');
});
