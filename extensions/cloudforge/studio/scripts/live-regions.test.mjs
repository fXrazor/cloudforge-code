/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { buildSync } from 'esbuild';

const require = createRequire(import.meta.url);

// Exercise the actual channel and panel without starting Electron or contacting a cloud.
function load(entry) {
	const module = { exports: {} };
	const { outputFiles } = buildSync({
		absWorkingDir: import.meta.dirname,
		entryPoints: [entry], bundle: true, write: false, platform: 'node',
		format: 'cjs', target: 'node24', external: ['vscode', 'electron']
	});
	const run = new Function('require', 'module', 'exports', outputFiles[0].text);
	run(id => id === 'vscode' ? { l10n: { t: text => text } } : id === 'electron' ? {} : require(id), module, module.exports);
	return module.exports;
}

const workspaceId = 'workspace-0123456789abcdef0123456789abcdef';

test('the broker accepts a workspace and provider, never an SDK endpoint or account override', () => {
	const { validateCloudForgeServiceParams: validate } = load('../../../../src/vs/code/electron-main/cloudForgeServiceChannel.ts');
	for (const provider of ['azure', 'aws', 'google']) {
		const request = { workspaceId, provider };
		assert.deepEqual(validate('listLiveCloudRegions', request), request);
		for (const key of ['command', 'alias', 'scope', 'endpoint', 'subscriptionId', 'projectId', 'profile']) {
			assert.equal(validate('listLiveCloudRegions', { ...request, [key]: 'other' }), undefined);
		}
	}
	assert.equal(validate('listLiveCloudRegions', { provider: 'azure' }), undefined);
});

test('an old subscription cannot repopulate regions or groups after switching', async () => {
	const { CloudForgeCanvasPanel } = load('../../src/canvas/canvasPanel.ts');
	const events = [], pending = [], groups = [];
	const panel = new CloudForgeCanvasPanel({}, {
		onLoadLiveRegions: (ws, provider) => new Promise(resolve => pending.push(name => resolve({ provider, discovery: 'ok', regions: [name] }))),
		onLoadAzureResourceGroups: () => new Promise(resolve => groups.push(resolve))
	});
	Object.assign(panel, { ready: true, panel: {}, graph: { workspaceId, architectureId: 'a', sourceRevision: 'r' }, post: message => events.push(message) });
	const old = panel.handleMessage({ type: 'requestLiveRegions', provider: 'azure' });
	const previousGroups = panel.handleMessage({ type: 'requestAzureResourceGroups' });
	panel.invalidateOfferings('azure');
	const currentGroups = panel.handleMessage({ type: 'requestAzureResourceGroups' });
	pending[1]('swedencentral');
	groups[1]('current');
	await currentGroups;
	pending[0]('uksouth');
	groups[0]('previous');
	await Promise.all([old, previousGroups]);
	assert.deepEqual(events.filter(e => e.type === 'cloudRegions' && e.data.discovery === 'ok').map(e => e.data.regions), [['swedencentral']]);
	assert.deepEqual(events.filter(e => e.type === 'azureResourceGroups').map(e => e.data), ['current']);
});
