/*---------------------------------------------------------------------------------------------
 *  The Restore view keeps one graph per architecture and escapes its labels.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRestoreHtml } from '../src/history/restoreHtml.ts';
import { describeStepDetail, orderRestoreArchitectures } from '../src/history/restoreModel.ts';

test('the open architecture is the first graph', () => {
	const ordered = orderRestoreArchitectures([
		{ architectureId: 'b', name: 'api', open: false, steps: [] },
		{ architectureId: 'a', name: 'web', open: true, steps: [] },
		{ architectureId: 'c', name: 'data', open: false, steps: [] },
	]);
	assert.deepEqual(ordered.map(item => item.name), ['web', 'api', 'data']);
});

test('a step count is written out, and a name cannot break the page', () => {
	assert.equal(describeStepDetail('+2'), '2 files added');
	assert.equal(describeStepDetail('~1'), '1 file changed');
	const html = buildRestoreHtml({
		projectName: 'Shop',
		architectures: [{
			architectureId: 'id',
			name: '<web>',
			open: true,
			steps: [{ id: 'op-1', at: 1, label: 'Saved <app>.tf', detail: '+2', added: ['<app>.tf'], changed: ['main.tf'] }],
		}],
	}, 'nonce', 'csp');
	assert.match(html, /&lt;web&gt;/);
	assert.match(html, /Saved &lt;app&gt;\.tf/);
	assert.doesNotMatch(html, /<web>/);
	assert.match(html, /2 files added/);
	assert.match(html, /Each architecture has its own graph/);
	assert.match(html, /How Restore works/);
	assert.match(html, /This does not change the file/);
	assert.match(html, /does not run Terraform/);
	assert.match(html, /class="inspector"/);
	assert.match(html, /class="kind">Added/);
	assert.match(html, /class="kind">Changed/);
	assert.match(html, /data-action="reveal"[^>]*data-file="&lt;app&gt;\.tf"[^>]*data-step="op-1"/);
	assert.match(html, /data-action="reveal"[^>]*data-file="main\.tf"[^>]*data-step="op-1"/);
	assert.match(html, /<span class="mark">A<\/span><span class="path">&lt;app&gt;\.tf<\/span>/);
	assert.match(html, /<span class="mark">M<\/span><span class="path">main\.tf<\/span>/);
	assert.match(html, /class="chip added">\+2/);
	assert.match(html, /class="dot"/);
	assert.match(html, /aria-selected="true"/);
	assert.match(html, /data-action="undo"[^>]*data-step="op-1"/);
});

test('a dirty editor is a working-copy row, not a restore point', () => {
	const html = buildRestoreHtml({
		architectures: [{
			architectureId: 'id',
			name: 'web',
			open: true,
			workingCopy: { files: ['<app>.tf'], detail: 'Live unsaved' },
			steps: [{ id: 'op-1', at: 1, label: 'Saved main.tf', detail: '~1', added: [], changed: ['main.tf'] }],
		}],
	}, 'nonce', 'csp');
	assert.match(html, /data-wip="true" data-tone="work" aria-selected="true"/);
	assert.match(html, /class="chip work">WIP/);
	assert.match(html, /class="chip changed">~1/);
	assert.match(html, /Saving the editor updates the canvas and does not add a step/);
	assert.match(html, /data-action="reveal"[^>]*data-file="&lt;app&gt;\.tf"/);
	assert.doesNotMatch(html, /data-file="&lt;app&gt;\.tf"[^>]*data-step=/);
	assert.match(html, /function group\(section, box, row, title, items, kind\)/);
	assert.match(html, /group\(section, box, row, 'Added'/);
	assert.match(html, /group\(section, box, row, 'Changed'/);
	assert.match(html, /<span class="mark">M<\/span><span class="path">&lt;app&gt;\.tf<\/span>/);
	assert.doesNotMatch(html, /data-wip="true"[\s\S]{0,400}data-action="undo"/);
	assert.match(html, /open dot on the open architecture/);
});

test('a syntax error stays on the working-copy row', () => {
	const html = buildRestoreHtml({
		architectures: [{
			architectureId: 'id',
			name: 'web',
			open: true,
			workingCopy: { files: ['main.tf'], detail: 'Stale · syntax error', tone: 'warning' },
			steps: [],
		}],
	}, 'nonce', 'csp');
	assert.match(html, /data-wip="true" data-tone="warning"/);
	assert.match(html, /class="chip warn">WIP/);
	assert.match(html, /Stale · syntax error/);
	assert.doesNotMatch(html, /data-action="undo"[^>]*data-step=/);
});
