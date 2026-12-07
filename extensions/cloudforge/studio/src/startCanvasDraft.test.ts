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
