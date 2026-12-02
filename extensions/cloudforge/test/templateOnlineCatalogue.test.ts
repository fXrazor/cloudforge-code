/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTemplateClient, parseCatalogueRefresh, parseOnlineSources, parseOnlineStatus, shouldRefreshCatalogue, type OnlineCatalogueStatus } from '../src/templates/model.ts';

const NOW = Date.parse('2026-12-01T12:00:00Z');
const ready: OnlineCatalogueStatus = { state: 'ready', message: 'ok', templateCount: 30, generatedAt: '2026-11-30T10:00:00Z', fetchedAt: '2026-12-01T09:00:00Z', lastAttemptAt: '2026-12-01T09:00:00Z' };

test('the online status is parsed strictly and bad times are dropped', () => {
	const parsed = parseOnlineSources({ sources: [], online: [{ ...ready, id: 'cloudforge-official', fetchedAt: 'yesterday', lastError: null }] });
	assert.equal(parsed?.state, 'ready');
	assert.equal(parsed?.fetchedAt, undefined);
	assert.equal(parsed?.generatedAt, '2026-11-30T10:00:00Z');
	assert.equal('lastError' in parsed!, false);
	assert.equal(parseOnlineStatus({ ...ready, state: 'downloading' }), undefined);
	assert.equal(parseOnlineSources({ sources: [] }), undefined);
});

test('a refresh report keeps only well-formed failures', () => {
	const parsed = parseCatalogueRefresh({
		report: { state: 'updated', message: 'The online catalogue lists 30 templates; 1 could not be downloaded.', templateCount: 30, downloaded: 29, failed: [{ templateId: 'cloudforge.aws.vpc', version: '1.0.0', message: 'HTTP 404' }, { templateId: '../x', version: '1', message: 'x' }] },
		online: ready,
	});
	assert.equal(parsed?.report.downloaded, 29);
	assert.deepEqual(parsed?.report.failed.map(f => f.templateId), ['cloudforge.aws.vpc']);
	assert.equal(parseCatalogueRefresh({ report: { state: 'maybe', message: '' }, online: ready }), undefined);
});

test('the setting decides when the catalogue is downloaded', () => {
	const old = { ...ready, fetchedAt: '2026-11-29T09:00:00Z', lastAttemptAt: '2026-11-29T09:00:00Z' };
	assert.equal(shouldRefreshCatalogue(ready, 'daily', false, NOW), false, 'fresh copy');
	assert.equal(shouldRefreshCatalogue(old, 'daily', false, NOW), true, 'a day old');
	assert.equal(shouldRefreshCatalogue(old, 'manual', false, NOW), false);
	assert.equal(shouldRefreshCatalogue(old, 'manual', true, NOW), true, 'Refresh');
	assert.equal(shouldRefreshCatalogue(old, 'off', true, NOW), false, 'off means never');
	assert.equal(shouldRefreshCatalogue({ ...ready, state: 'notConfigured' }, 'daily', true, NOW), false, 'no key in this build');
	assert.equal(shouldRefreshCatalogue({ state: 'neverFetched', message: '', templateCount: 0 }, 'daily', false, NOW), true);
	const failedRecently = { state: 'neverFetched' as const, message: '', templateCount: 0, lastAttemptAt: '2026-12-01T11:30:00Z', lastError: 'no connection' };
	assert.equal(shouldRefreshCatalogue(failedRecently, 'daily', false, NOW), false, 'waits an hour after a failure');
	assert.equal(shouldRefreshCatalogue(failedRecently, 'daily', true, NOW), true);
	assert.equal(shouldRefreshCatalogue(undefined, 'daily', true, NOW), true, 'explicit Refresh retries after an unavailable status read');
	assert.equal(shouldRefreshCatalogue(undefined, 'daily', false, NOW), false, 'automatic refresh needs a known catalogue status');
});

test('the client calls refreshTemplateCatalogue with no parameters', async () => {
	const calls: [string, unknown][] = [];
	const client = createTemplateClient(async <T>(method: string, params: unknown) => {
		calls.push([method, params]);
		return { ok: true, value: { report: { state: 'unchanged', message: 'ok', templateCount: 30, downloaded: 0, failed: [] }, online: ready } as T };
	});
	const result = await client.refreshCatalogue();
	assert.equal(result.ok, true);
	assert.deepEqual(calls, [['refreshTemplateCatalogue', {}]]);
});
