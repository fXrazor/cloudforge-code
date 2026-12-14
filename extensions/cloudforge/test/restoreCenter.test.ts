/*---------------------------------------------------------------------------------------------
 *  Restore Center (Stage 17): revision model, graph rows, recorder coalescing, write intents.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	buildGraphRows,
	canvasHistoryDocument,
	compareCanvasDocuments,
	describeOrigin,
	describePlan,
	filterRevisions,
	groupRevisionsByDay,
	parseArchitectureHistory,
	parseRestorePlan,
	parseRevisionSummary,
	recentlyModifiedResources,
	stableStringify,
	type RevisionSummary,
} from '../src/history/revisionModel.ts';
import { ChangeRecorder, intentForServiceWrite, RevisionService, type ServiceCall } from '../src/history/revisionService.ts';

const hex = (n: number): string => n.toString(16).padStart(32, '0');

function raw(n: number, extra: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		id: hex(n), sequence: n, ...(n > 1 ? { parentId: hex(n - 1) } : {}), createdMs: 1_700_000_000_000 + n, label: `Revision ${n}`,
		origin: 'user', operation: 'save', kind: 'revision', subsystems: ['code'], authoring: 'generated', layoutOnly: false,
		resourceCount: 1, fileCount: 1, changes: [{ path: 'main.tf', change: 'modified', addedLines: 1, removedLines: 0 }], resources: [], ...extra,
	};
}

const summary = (n: number, extra: Record<string, unknown> = {}): RevisionSummary => parseRevisionSummary(raw(n, extra))!;

test('history is grouped by day like GitLens, newest first, in local time', () => {
	const now = new Date(2026, 11, 9, 10, 0, 0).getTime();
	const at = (days: number, hour: number) => new Date(2026, 11, 9 - days, hour).getTime();
	const revisions = [summary(5, { createdMs: at(0, 9) }), summary(4, { createdMs: at(0, 0) }), summary(3, { createdMs: at(1, 23) }), summary(2, { createdMs: at(6, 8) }), summary(1, { createdMs: at(7, 8) })];
	assert.deepEqual(groupRevisionsByDay(revisions, now).map(group => [group.label, group.revisions.map(item => item.sequence)]), [
		['Today', [5, 4]], ['Yesterday', [3]], ['Last 7 days', [2]], ['Older', [1]],
	]);
});
test('parsers drop malformed ids and clamp unknown enums', () => {
	assert.equal(parseRevisionSummary({ ...raw(1), id: 'not-an-id' }), undefined);
	const parsed = parseRevisionSummary(raw(2, { origin: 'hacker', kind: 'weird', subsystems: ['code', 'cloud'], restoredFrom: '../x' }))!;
	assert.equal(parsed.origin, 'user');
	assert.equal(parsed.kind, 'revision');
	assert.deepEqual(parsed.subsystems, ['code']);
	assert.equal(parsed.restoredFrom, undefined);
	assert.equal(parsed.parentId, hex(1));
	assert.equal(parseRestorePlan({ planToken: 'hist-zz', targetRevisionId: hex(1) }), undefined);
	const plan = parseRestorePlan({ planToken: `hist-${hex(9)}`, targetRevisionId: hex(1), scope: 'files', fileOperations: [{ name: 'a.tf', op: 'delete' }], findings: [{ severity: 'blocking', code: 'SYNTAX', message: 'x' }], blocked: true })!;
	assert.equal(plan.scope, 'files');
	assert.equal(plan.findings[0].severity, 'blocking');
	assert.equal(plan.blocked, true);
	const history = parseArchitectureHistory({ workspaceId: 'w', architectureId: 'a', historyId: hex(5), revisions: [raw(2), { id: 'bad' }, raw(1)], recovery: { checkpointRevisionId: hex(3), targetRevisionId: hex(1), scope: 'code' } })!;
	assert.equal(history.revisions.length, 2);
	assert.equal(history.recovery?.scope, 'code');
});

test('graph rows show one real chain with restore links and no invented branches', () => {
	const revisions = [summary(4, { kind: 'restore', origin: 'restore', restoredFrom: hex(1) }), summary(3, { kind: 'checkpoint' }), summary(2), summary(1)];
	const rows = buildGraphRows(revisions, hex(4));
	assert.ok(rows.every(row => row.lane === 0));
	assert.equal(rows[0].current, true);
	assert.equal(rows[0].restoreLinkTo, 3);
	assert.deepEqual(rows[3].restoredBy, [hex(4)]);
	assert.equal(rows[3].parentMissing, false);
	// The oldest loaded revision's parent was paged out.
	const paged = buildGraphRows([summary(9), summary(8)], hex(9));
	assert.equal(paged[1].parentMissing, true);
});

test('filters search labels, files and resources, and hide layout-only revisions', () => {
	const revisions = [
		summary(3, { layoutOnly: true, subsystems: ['canvas'], changes: [] }),
		summary(2, { resources: [{ address: 'azurerm_subnet.app', change: 'added', attributes: [] }], subsystems: ['resource', 'code'] }),
		summary(1, { origin: 'ai', agent: { source: 'CloudForge Learn', task: 'Add a firewall' } }),
	];
	assert.equal(filterRevisions(revisions, { hideLayoutOnly: true }).length, 2);
	assert.deepEqual(filterRevisions(revisions, { query: 'subnet.app' }).map(item => item.sequence), [2]);
	assert.deepEqual(filterRevisions(revisions, { query: 'firewall' }).map(item => item.sequence), [1]);
	assert.deepEqual(filterRevisions(revisions, { subsystems: ['canvas'] }).map(item => item.sequence), [3]);
	assert.deepEqual(filterRevisions(revisions, { origins: ['ai'] }).map(item => item.sequence), [1]);
	assert.equal(describeOrigin(revisions[2]), 'AI agent · CloudForge Learn');
	assert.equal(describeOrigin(summary(5, { authoring: 'manual' })), 'You · code editor');
	assert.deepEqual(recentlyModifiedResources(revisions).map(item => item.address), ['azurerm_subnet.app']);
});

test('the plan summary says what changes, that a checkpoint is taken, and that nothing deploys', () => {
	const plan = parseRestorePlan({
		planToken: `hist-${hex(1)}`, targetRevisionId: hex(1), targetLabel: 'Added VNet', scope: 'full', restoresCanvas: true,
		fileOperations: [{ name: 'a.tf', op: 'replace' }, { name: 'b.tf', op: 'replace' }, { name: 'c.tf', op: 'create' }, { name: 'd.tf', op: 'delete' }],
	})!;
	const text = describePlan(plan);
	assert.match(text, /rewrites 2 files, brings back 1 file, removes 1 file, puts the canvas layout back/);
	assert.match(text, /checkpoint/);
	assert.match(text, /Nothing is deployed/);
});

test('canvas documents keep layout and drawings, ignore zoom, and compare by element', () => {
	const before = canvasHistoryDocument({ nodePositions: { architecture: { 'azurerm_vnet.main': { x: 1, y: 2 }, 'azurerm_subnet.a': { x: 5, y: 5 } } }, zoom: 2, frames: [] })!;
	const same = canvasHistoryDocument({ frames: [], zoom: 0.5, nodePositions: { architecture: { 'azurerm_subnet.a': { y: 5, x: 5 }, 'azurerm_vnet.main': { y: 2, x: 1 } } } })!;
	assert.equal(before, same, 'key order and zoom must not change the document');
	assert.equal(canvasHistoryDocument({ zoom: 1 }), undefined);
	const after = canvasHistoryDocument({ nodePositions: { architecture: { 'azurerm_vnet.main': { x: 40, y: 2 }, 'azurerm_nsg.web': { x: 0, y: 0 } } }, frames: [{ id: 'f' }] })!;
	const difference = compareCanvasDocuments(before, after);
	assert.deepEqual(difference.moved, ['azurerm_vnet.main']);
	assert.deepEqual(difference.added, ['azurerm_nsg.web']);
	assert.deepEqual(difference.removed, ['azurerm_subnet.a']);
	assert.equal(difference.drawingsChanged, true);
	assert.equal(stableStringify({ b: 1, a: [undefined, { d: 2, c: 1 }] }), '{"a":[null,{"c":1,"d":2}],"b":1}');
});

test('service writes map to attributable intents', () => {
	assert.equal(intentForServiceWrite('applyFocusedSave', { fileName: 'network.tf' })?.label, 'Saved network.tf from the canvas');
	assert.equal(intentForServiceWrite('applyFocusedSaveBatch', { files: [1, 2, 3] })?.label, 'Saved 3 files from the canvas');
	assert.equal(intentForServiceWrite('applyRestoreSnapshot', {})?.origin, 'restore');
	assert.equal(intentForServiceWrite('runEngineFmt', {})?.origin, 'system');
	assert.equal(intentForServiceWrite('readArchitecture', {}), undefined);
});

function fakeService(): { service: RevisionService; calls: { method: string; params: Record<string, unknown> }[] } {
	const calls: { method: string; params: Record<string, unknown> }[] = [];
	const call: ServiceCall = async <T>(method: string, params: Record<string, unknown>) => {
		calls.push({ method, params });
		return { ok: true as const, value: { recorded: true, revision: raw(calls.length) } as T };
	};
	return { service: new RevisionService(call, () => 500), calls };
}

const ref = { workspaceId: 'ws', architectureId: 'arch', extra: 'must not be sent' } as unknown as { workspaceId: string; architectureId: string };

test('a drag of many layout steps is recorded once, after the pause, with only the two ids', async t => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const { service, calls } = fakeService();
	const recorder = new ChangeRecorder(service, { writeDelayMs: 700, layoutDelayMs: 4000, recordLayout: () => true });
	for (let step = 0; step < 50; step++) {
		recorder.noteLayout(ref, `{"nodePositions":{"x":${step}}}`);
		t.mock.timers.tick(100);
	}
	assert.equal(calls.length, 0);
	t.mock.timers.tick(4000);
	await new Promise(resolve => setImmediate(resolve));
	assert.equal(calls.length, 1);
	assert.equal(calls[0].method, 'recordHistoryRevision');
	assert.equal(calls[0].params.operation, 'layout');
	assert.equal(calls[0].params.canvas, '{"nodePositions":{"x":49}}');
	assert.equal('extra' in calls[0].params, false);
	// The same document again changes nothing.
	recorder.noteLayout(ref, '{"nodePositions":{"x":49}}');
	t.mock.timers.tick(5000);
	await new Promise(resolve => setImmediate(resolve));
	assert.equal(calls.length, 1);
});

test('a higher-priority intent wins when it joins a pending write; disabled recorder records nothing', async t => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const { service, calls } = fakeService();
	const recorder = new ChangeRecorder(service, { writeDelayMs: 700, layoutDelayMs: 4000, recordLayout: () => true });
	recorder.noteWrite(ref, { origin: 'user', operation: 'save', label: 'Saved main.tf' });
	recorder.noteWrite(ref, { origin: 'ai', operation: 'ai-change', label: 'AI: add firewall', agent: { source: 'Learn' } });
	recorder.noteWrite(ref, { origin: 'system', operation: 'format', label: 'Formatted' });
	t.mock.timers.tick(700);
	await new Promise(resolve => setImmediate(resolve));
	assert.equal(calls.length, 1);
	assert.equal(calls[0].params.origin, 'ai');
	assert.equal(calls[0].params.label, 'AI: add firewall');
	assert.deepEqual(calls[0].params.agent, { source: 'Learn' });

	recorder.setEnabled(false);
	recorder.noteWrite(ref, { origin: 'user', operation: 'save' });
	t.mock.timers.tick(700);
	await new Promise(resolve => setImmediate(resolve));
	assert.equal(calls.length, 1);
});

test('layout recording can be switched off in settings', async t => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const { service, calls } = fakeService();
	const recorder = new ChangeRecorder(service, { writeDelayMs: 700, layoutDelayMs: 10, recordLayout: () => false });
	recorder.noteLayout(ref, '{"a":1}');
	t.mock.timers.tick(100);
	await new Promise(resolve => setImmediate(resolve));
	assert.equal(calls.length, 0);
	assert.equal(recorder.currentCanvas(ref), '{"a":1}', 'the canvas is still remembered for the next code revision');
});

test('the Studio History tab lists Restore Center revisions without the current one, per file when asked', async () => {
	const { studioHistorySteps } = await import('../src/history/revisionModel.ts');
	const history = parseArchitectureHistory({
		workspaceId: 'w', architectureId: 'a', historyId: hex(50), headRevisionId: hex(4),
		revisions: [
			raw(4),
			raw(3, { origin: 'ai', agent: { source: 'Learn' }, changes: [{ path: 'security.tf', change: 'added', addedLines: 30, removedLines: 0 }] }),
			raw(2, { layoutOnly: true, changes: [], subsystems: ['canvas'], label: 'Changed the canvas layout' }),
			raw(1, { kind: 'snapshot', name: 'Baseline', label: 'Baseline' }),
		],
	})!;
	const steps = studioHistorySteps(history);
	assert.deepEqual(steps.map(step => step.id), [hex(3), hex(2), hex(1)]);
	assert.equal(steps[0].tag, 'AI');
	assert.equal(steps[0].detail, '+1 · AI agent · Learn');
	assert.deepEqual(steps[0].added, ['security.tf']);
	assert.equal(steps[1].tag, 'Layout');
	assert.equal(steps[2].tag, 'Snapshot');
	assert.equal(steps[2].label, 'Baseline');
	assert.deepEqual(studioHistorySteps(history, 'SECURITY.tf').map(step => step.id), [hex(3)]);
});

test('working state: unsaved, saved-and-recording and saved-behind never contradict each other', async () => {
	const { summarizeWorkingState } = await import('../src/history/revisionModel.ts');
	const pending = [{ path: 'network.tf', change: 'modified' as const, addedLines: 1, removedLines: 0 }];
	const unsaved = summarizeWorkingState({ unsavedFiles: ['network.tf'], canvasUnsaved: true, recording: false }, pending);
	assert.equal(unsaved.tone, 'unsaved');
	assert.match(unsaved.detail, /^canvas, network\.tf\./);
	assert.deepEqual(unsaved.files, [{ path: 'network.tf', state: 'unsaved' }], 'a file is listed once, as unsaved');
	assert.equal(unsaved.canRecord, false);
	const recording = summarizeWorkingState({ unsavedFiles: [], canvasUnsaved: false, recording: true }, pending);
	assert.equal(recording.title, 'All changes saved', 'a saved file never looks unsaved while history catches up');
	assert.equal(recording.canRecord, false);
	const behind = summarizeWorkingState({ unsavedFiles: [], canvasUnsaved: false, recording: false }, pending);
	assert.equal(behind.tone, 'behind');
	assert.equal(behind.title, 'All changes saved');
	assert.equal(behind.canRecord, true);
	assert.equal(summarizeWorkingState({ unsavedFiles: [], canvasUnsaved: false, recording: false }, []).tone, 'clean');
});

test('auto saves in one session become one revision; a manual save still records quickly', async t => {
	t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
	const { service, calls } = fakeService();
	const recorder = new ChangeRecorder(service, { writeDelayMs: 700, layoutDelayMs: 4000, autoDelayMs: 15_000, autoMaxWaitMs: 60_000, recordLayout: () => true });
	for (let i = 0; i < 10; i++) {
		recorder.markAuto(ref);
		recorder.noteWrite(ref, { origin: 'user', operation: 'code-edit', authoring: 'manual', label: 'Edited main.tf in the code editor' }, 'main.tf');
		t.mock.timers.tick(2000);
	}
	await new Promise(resolve => setImmediate(resolve));
	assert.equal(calls.length, 0, 'still typing');
	assert.equal(recorder.isPending(ref), true);
	t.mock.timers.tick(15_000);
	await new Promise(resolve => setImmediate(resolve));
	assert.equal(calls.length, 1);
	assert.equal(recorder.isPending(ref), false);
	recorder.noteWrite(ref, { origin: 'user', operation: 'code-edit', authoring: 'manual', label: 'Edited a.tf in the code editor' }, 'a.tf');
	recorder.noteWrite(ref, { origin: 'user', operation: 'code-edit', authoring: 'manual', label: 'Edited b.tf in the code editor' }, 'b.tf');
	t.mock.timers.tick(700);
	await new Promise(resolve => setImmediate(resolve));
	assert.equal(calls.length, 2);
	assert.equal(calls[1].params.label, 'Edited 2 files in the code editor', 'Save All is one revision');
});

test('a never-ending auto-save session is still recorded after the maximum wait', async t => {
	t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
	const { service, calls } = fakeService();
	const recorder = new ChangeRecorder(service, { writeDelayMs: 700, layoutDelayMs: 4000, autoDelayMs: 15_000, autoMaxWaitMs: 60_000, recordLayout: () => true });
	for (let i = 0; i < 40; i++) {
		recorder.markAuto(ref);
		recorder.noteWrite(ref, { origin: 'user', operation: 'code-edit' }, 'main.tf');
		t.mock.timers.tick(2000);
		await new Promise(resolve => setImmediate(resolve));
	}
	assert.ok(calls.length >= 1 && calls.length <= 2, `recorded ${calls.length} times in 80 s of typing`);
});

test('a save recorded while another window holds the history is retried, not dropped', async () => {
	let attempts = 0;
	const errors: string[] = [];
	const call: ServiceCall = async <T>() => {
		attempts += 1;
		return attempts < 3
			? { ok: false as const, error: { code: 'HISTORY_BUSY', message: 'busy' } }
			: { ok: true as const, value: { recorded: true, revision: raw(attempts) } as T };
	};
	const recorder = new ChangeRecorder(new RevisionService(call, () => 500), { writeDelayMs: 1, layoutDelayMs: 1, recordLayout: () => true, onError: message => errors.push(message) });
	const revision = await recorder.recordNow(ref, { origin: 'user', operation: 'save', authoring: 'unknown' });
	assert.equal(attempts, 3);
	assert.ok(revision);
	assert.deepEqual(errors, []);
});

test('a template import waits for the canvas to place its resources before it is recorded', async t => {
	t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
	const { service, calls } = fakeService();
	const recorder = new ChangeRecorder(service, { writeDelayMs: 700, layoutDelayMs: 4000, canvasSettleMs: 1500, importWaitMs: 12_000, recordLayout: () => true });
	recorder.noteLayout(ref, '{"nodePositions":{"old":1}}');
	t.mock.timers.tick(4000);
	await new Promise(resolve => setImmediate(resolve));
	const before = calls.length;
	recorder.noteWrite(ref, { origin: 'import', operation: 'template-import', label: 'Imported template "Hub"' });
	t.mock.timers.tick(700);
	await new Promise(resolve => setImmediate(resolve));
	assert.equal(calls.length, before, 'not recorded before the template is placed');
	recorder.noteLayout(ref, '{"nodePositions":{"hub":2}}');
	t.mock.timers.tick(1000);
	recorder.noteLayout(ref, '{"nodePositions":{"hub":3}}');
	t.mock.timers.tick(1500);
	await new Promise(resolve => setImmediate(resolve));
	assert.equal(calls.length, before + 1);
	assert.equal(calls.at(-1)!.params.operation, 'template-import');
	assert.equal(calls.at(-1)!.params.canvas, '{"nodePositions":{"hub":3}}', 'the revision stores where the template was placed');
});

test('the service save that follows a template import does not cut its wait for the layout short', async t => {
	t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
	const { service, calls } = fakeService();
	const recorder = new ChangeRecorder(service, { writeDelayMs: 700, layoutDelayMs: 4000, canvasSettleMs: 1500, importWaitMs: 12_000, recordLayout: () => true });
	recorder.noteLayout(ref, '{"nodePositions":{"old":1}}');
	t.mock.timers.tick(4000);
	await new Promise(resolve => setImmediate(resolve));
	const before = calls.length;
	recorder.noteWrite(ref, { origin: 'import', operation: 'template-import', label: 'Added a template' });
	t.mock.timers.tick(100);
	// Dale's 14 Dec restore: this user write arrived 0.1 s later and the revision was recorded 0.7 s after it, with the old canvas.
	recorder.noteWrite(ref, { origin: 'user', operation: 'canvas-save', authoring: 'unknown' }, 'main.tf');
	t.mock.timers.tick(4000);
	await new Promise(resolve => setImmediate(resolve));
	assert.equal(calls.length, before, 'still waiting for the template layout');
	recorder.noteLayout(ref, '{"nodePositions":{"hub":2}}');
	t.mock.timers.tick(1500);
	await new Promise(resolve => setImmediate(resolve));
	assert.equal(calls.length, before + 1);
	assert.equal(calls.at(-1)!.params.label, 'Added a template');
	assert.equal(calls.at(-1)!.params.canvas, '{"nodePositions":{"hub":2}}', 'the import revision stores the placed template');
});

test('a template import is still recorded when the canvas never answers', async t => {
	t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
	const { service, calls } = fakeService();
	const recorder = new ChangeRecorder(service, { writeDelayMs: 700, layoutDelayMs: 4000, canvasSettleMs: 1500, importWaitMs: 12_000, recordLayout: () => true });
	recorder.noteWrite(ref, { origin: 'import', operation: 'template-import' });
	t.mock.timers.tick(12_000);
	await new Promise(resolve => setImmediate(resolve));
	assert.equal(calls.length, 1);
});

test('a canvas restore replaces the layout: positions the revision did not store do not survive', async () => {
	const { restoredViewState } = await import('../src/canvas/protocol.ts');
	const previous = { theme: 'dark', nodePositions: { visual: { moved: { x: 900, y: 900 } } }, annotations: [{ id: 'n', kind: 'note' }] };
	const restored = restoredViewState(previous, { addresses: { a: 'azurerm_resource_group.rg' } }) as unknown as Record<string, unknown>;
	assert.equal(restored.theme, 'dark', 'presentation is kept');
	assert.equal(JSON.stringify(restored).includes('900'), false, 'later moves are not carried over');
	assert.equal(JSON.stringify(restored).includes('"n"'), false, 'later drawings are not carried over');
});

test('flushing history before restore waits for an in-flight revision', async t => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	let finish!: () => void;
	const gate = new Promise<void>(resolve => { finish = resolve; });
	let calls = 0;
	const service = new RevisionService(async <T>() => {
		calls++;
		await gate;
		return { ok: true, value: { recorded: true, revision: raw(calls) } as T };
	}, () => 500);
	const recorder = new ChangeRecorder(service, { writeDelayMs: 1, layoutDelayMs: 1, recordLayout: () => true });
	recorder.noteWrite(ref, { origin: 'user', operation: 'save' });
	t.mock.timers.tick(1);
	assert.equal(calls, 1);
	let flushed = false;
	const wait = recorder.flushAll().then(() => { flushed = true; });
	await new Promise(resolve => setImmediate(resolve));
	try {
		assert.equal(flushed, false, 'restore must wait for the current History write');
		assert.equal(recorder.isPending(ref), true);
	} finally {
		finish();
		await wait;
	}
	assert.equal(recorder.isPending(ref), false);
});

test('history status bar says whether the open architecture is in history', async () => {
	const { historyStatusBar } = await import('../src/history/revisionModel.ts');
	assert.equal(historyStatusBar({ unsavedFiles: [], canvasUnsaved: true, recording: false }, 'Hub').text, '$(history) Unsaved');
	assert.match(historyStatusBar({ unsavedFiles: [], canvasUnsaved: true, recording: false }, 'Hub').tooltip, /^Hub: Canvas edits are not saved/);
	assert.match(historyStatusBar({ unsavedFiles: ['a.tf', 'b.tf'], canvasUnsaved: false, recording: false }, 'Hub').tooltip, /2 unsaved changes are/);
	assert.equal(historyStatusBar({ unsavedFiles: [], canvasUnsaved: false, recording: true }, 'Hub').text, '$(sync~spin) Adding to history');
	assert.equal(historyStatusBar({ unsavedFiles: [], canvasUnsaved: false, recording: false }, 'Hub').text, '$(history) In history');
});
