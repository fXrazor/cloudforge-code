/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { Script } from 'node:vm';
import { buildExplorerHtml, revisionCard, type ExplorerPage } from '../src/history/historyExplorerPage.ts';
import { mapCanvasChange } from '../src/history/revisionDetails.ts';
import { parseArchitectureHistory, parseRevisionComparison } from '../src/history/revisionModel.ts';

const id = (n: number) => n.toString(16).padStart(32, '0');
const now = Date.UTC(2026, 11, 27, 12);
const HOSTILE = '<img src=x onerror=alert(1)>';

function revision(n: number, extra: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		id: id(n), sequence: n, ...(n > 1 ? { parentId: id(n - 1) } : {}), createdMs: now - (100 - n) * 60_000, label: 'Saved main.tf from the canvas', origin: 'user', operation: 'save', kind: 'revision',
		authoring: 'generated', subsystems: ['code', 'resource'], resourceCount: 8, fileCount: 3, canvas: {},
		changes: [{ path: 'main.tf', change: 'modified', addedLines: 4, removedLines: 1 }],
		resources: [{ address: 'azurerm_storage_account.logs', change: 'modified', file: 'main.tf', attributes: [{ path: 'account_replication_type', before: 'LRS', after: 'ZRS' }] }],
		...extra,
	};
}
const layout = (n: number, extra: Record<string, unknown> = {}) => revision(n, { label: 'Moved azurerm_subnet.apps', operation: 'layout', layoutOnly: true, subsystems: ['canvas'], changes: [], resources: [], ...extra });
const quiet = { changes: [], resources: [], subsystems: [] };

const revisions = [
	revision(1), revision(2, { kind: 'snapshot', name: 'Working design', label: 'Working design', ...quiet }),
	layout(3), layout(4), layout(5), revision(6, { origin: 'ai', label: HOSTILE, agent: { source: HOSTILE, task: HOSTILE } }),
	revision(7, { kind: 'checkpoint', origin: 'system', label: 'Before restoring Working design', ...quiet }),
	revision(8, { kind: 'restore', origin: 'restore', label: 'Restored Working design', restoredFrom: id(2), restoreScope: 'full' }),
	layout(9), layout(10), revision(11),
];
const history = parseArchitectureHistory({
	workspaceId: 'w', architectureId: 'a', historyId: id(99), architectureName: 'Orders', selected: true, headRevisionId: id(11), total: 11,
	revisions: revisions.slice().reverse(), truncated: false, pendingChanges: [], corruptRecords: 0, storageBytes: 1024,
})!;
const page: ExplorerPage = { architectures: [{ architectureId: 'a', name: HOSTILE, open: true }], architectureId: 'a', history, now };
const of = (n: number) => history.revisions.find(item => item.id === id(n))!;
const section = (html: string, name: string) => html.slice(html.indexOf(`data-group="${name}"`), html.indexOf('data-group="', html.indexOf(`data-group="${name}"`) + 20));

test('the page script parses, and no text becomes markup, style or a handler', () => {
	const html = buildExplorerHtml({ ...page, opened: { list: 'history', revisionId: id(6) } }, 'nonce', 'csp:');
	const start = html.lastIndexOf('<script nonce="nonce">') + 22;
	assert.doesNotThrow(() => new Script(html.slice(start, html.lastIndexOf('</script>'))));
	const markup = html.slice(html.indexOf('<body>'), html.lastIndexOf('<script'));
	assert.doesNotMatch(markup, /<img/);
	assert.doesNotMatch(markup.replace(/"[^"]*"/g, '""'), /\sstyle=|<[^>]*\son\w+=/);
	assert.ok(markup.includes('Asked for: &lt;img'));
});

test('kept states say what they hold, what they were for and how far back they are', () => {
	const html = buildExplorerHtml(page, 'nonce', 'csp:');
	assert.match(section(html, 'snapshots'), /Working design<\/span><span class="second">8 resources in 3 files · 9 revisions since/);
	assert.match(section(html, 'checkpoints'), /Before going back to #2 · 8 resources in 3 files/);
	assert.match(section(html, 'restores'), /Went back to just after #2[^<]*<\/span><span class="second">Everything · 8 resources/);
});

test('only three or more layout changes in a row are folded, and an open one opens its fold', () => {
	const closed = buildExplorerHtml(page, 'nonce', 'csp:');
	assert.equal(closed.match(/data-fold="/g)?.length, 1);
	assert.match(closed, new RegExp(`data-fold="${id(3)}"><summary>.*3 layout changes`));
	assert.match(buildExplorerHtml({ ...page, opened: { list: 'history', revisionId: id(4) } }, 'nonce', 'csp:'), new RegExp(`data-fold="${id(3)}" open>`));
	for (let n = 1; n <= 11; n++) {
		assert.equal(section(closed, 'history').split('<footer')[0].split(`data-revision="${id(n)}"`).length, 2, `#${n} is listed once`);
	}
});

test('a card shows files, settings, the canvas and the difference with now, and only the actions that apply', () => {
	const canvas = (x: number) => JSON.stringify({ nodePositions: { visual: { r1: { x, y: 0 } } }, addresses: { r1: 'azurerm_subnet.apps' } });
	const edit = revisionCard(of(1), page);
	assert.match(edit, /data-action="diff"[^>]*data-file="main\.tf"/);
	assert.match(edit, /\+4<\/span><span class="minus">−1/);
	assert.match(edit, /account_replication_type<\/span> <del>LRS<\/del> → <ins>ZRS/);
	assert.match(edit, /data-action="restore"[\s\S]*data-action="newArchitecture"[\s\S]*data-action="remove"/);

	const moved = revisionCard(of(4), page, { map: mapCanvasChange(canvas(0), canvas(90)) });
	assert.match(moved, /<rect class="box moved"[^>]*><title>azurerm_subnet\.apps: moved/);
	assert.match(moved, /viewBox="-30 -30 310 124"/);
	assert.match(moved, /1 moved/);
	assert.match(revisionCard(of(4), page), /Drawing the canvas/);

	const sinceThen = parseRevisionComparison({ from: id(2), to: 'working', fileChanges: [{ path: 'main.tf', change: 'modified', addedLines: 1, removedLines: 0 }], resourceChanges: [{ address: 'azurerm_subnet.new', change: 'added', attributes: [] }], canvas: { changed: true } })!;
	const snapshot = revisionCard(of(2), page, { map: mapCanvasChange(canvas(0), canvas(0)), sinceThen });
	assert.match(snapshot, /Resources since then: 1 added, in 1 file/);
	assert.match(snapshot, /The canvas in this revision/);
	assert.match(snapshot, /Rename…/);
	assert.doesNotMatch(snapshot, /data-action="remove"/, 'a named snapshot is never removed');

	const head = revisionCard(of(11), page);
	assert.doesNotMatch(head, /data-action="(restore|compareNow|remove)"/);
	assert.match(head, /data-action="newArchitecture"/);
});

test('an empty history explains what a snapshot is for', () => {
	const html = buildExplorerHtml({ ...page, history: { ...history, revisions: [], total: 0, headRevisionId: undefined } }, 'nonce', 'csp:');
	assert.match(html, /start a new architecture from it/);
	assert.match(html, /Create the first snapshot/);
});
