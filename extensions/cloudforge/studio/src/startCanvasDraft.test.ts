import test from 'node:test';
import assert from 'node:assert/strict';
import { blankArchitecture, sampleArchitecture } from './fixture.ts';
import {
	START_CANVAS_DRAFT_KEY,
	clearStartCanvasDraft,
	hasStartCanvasContent,
	loadStartCanvasDraft,
	parseStartCanvasDraft,
	saveStartCanvasDraft,
	type StartCanvasDraftStorage,
} from './startCanvasDraft.ts';

function memoryStorage(): StartCanvasDraftStorage {
	const map = new Map<string, string>();
	return {
		getItem: (k) => map.get(k) ?? null,
		setItem: (k, v) => { map.set(k, v); },
		removeItem: (k) => { map.delete(k); },
	};
}

test('startCanvasDraft persists non-empty start canvas and clears empty or saved drafts', () => {
	const store = memoryStorage();
	const blank = blankArchitecture();
	assert.equal(hasStartCanvasContent(blank), false);
	assert.equal(saveStartCanvasDraft(blank, store), false);
	assert.equal(loadStartCanvasDraft(store), null);

	const sample = sampleArchitecture();
	assert.equal(hasStartCanvasContent(sample), true);
	assert.equal(saveStartCanvasDraft(sample, store), true);

	const restored = loadStartCanvasDraft(store);
	assert.ok(restored);
	assert.equal(restored.resources.length, sample.resources.length);
	assert.equal(restored.resources[0].name, sample.resources[0].name);

	clearStartCanvasDraft(store);
	assert.equal(loadStartCanvasDraft(store), null);
});

test('parseStartCanvasDraft rejects malformed, wrong-version, or oversized payloads', () => {
	assert.equal(parseStartCanvasDraft('not-json'), null);
	assert.equal(parseStartCanvasDraft(JSON.stringify({ version: 2, savedAt: 1, architecture: blankArchitecture() })), null);
	assert.equal(parseStartCanvasDraft(JSON.stringify({ version: 1, savedAt: 1, architecture: blankArchitecture() })), null);
	const store = memoryStorage();
	store.setItem(START_CANVAS_DRAFT_KEY, '{bad');
	assert.equal(loadStartCanvasDraft(store), null);
});

test('saveStartCanvasDraft redacts sensitive resource settings, blocks, and variable values before storage', () => {
	const store = memoryStorage();
	const sample = sampleArchitecture();
	sample.resources[0] = {
		...sample.resources[0],
		settings: { ...sample.resources[0].settings, admin_password: 'super-secret-password', primary_connection_string: 'AccountKey=abc123' },
		blocks: [{ id: 'blk-1', type: 'os_profile', values: { api_key_value: 'sk-live-secret' }, blocks: [] }],
	};
	sample.variables = [
		{ id: 'v1', name: 'db_password', type: 'string', description: '', sensitive: true, defaultValue: 'default-secret', value: 'runtime-secret' },
	];

	assert.equal(saveStartCanvasDraft(sample, store), true);
	const raw = store.getItem(START_CANVAS_DRAFT_KEY) ?? '';
	assert.ok(!raw.includes('super-secret-password'));
	assert.ok(!raw.includes('AccountKey=abc123'));
	assert.ok(!raw.includes('sk-live-secret'));
	assert.ok(!raw.includes('default-secret'));
	assert.ok(!raw.includes('runtime-secret'));
});
