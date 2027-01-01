/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentOnCanvas } from './agentCanvas.ts';
import { sampleArchitecture } from './fixture.ts';
import { glideAt, planGlide } from './glide.ts';
import type { Architecture } from './model.ts';
import { resourceIdentity } from './resourceIdentity.ts';

const design = sampleArchitecture(); let made = 0;
const setup = { makeId: () => 'n' + ++made, regions: () => ({ names: [] }), hosted: true };
const vm = design.resources.find(item => item.name === 'vm-application')!; const address = resourceIdentity(vm);
const ask = (request: Record<string, unknown>, architecture: Architecture = design, marks: Parameters<typeof agentOnCanvas>[3] = []) => agentOnCanvas(architecture, { agent: 'Codex', request }, setup, marks, [vm.id]);

test('an agent sees where everything stands, and can narrow it down', () => {
	const all = ask({ op: 'look' }).answer as { elements: { on: string; x: number; width: number; in?: string }[]; selected: string[] };
	assert.equal(all.elements.length, design.resources.length + design.items.length); const seen = all.elements.find(item => item.on === address)!;
	assert.equal(seen.x, Math.round(vm.positions.visual.x)); assert.ok(seen.width > 0 && seen.in); assert.deepEqual(all.selected, [address]);
	const some = ask({ op: 'look', words: 'vm-application' }).answer as { elements: unknown[] }; assert.ok(some.elements.length >= 1 && some.elements.length < all.elements.length);
});

test('a very large drawing is cut to what an answer can hold, and says so', () => {
	const many = { ...design, items: Array.from({ length: 900 }, (_, at) => ({ id: 'note-' + at, kind: 'note' as const, text: 'Something to remember ' + at, width: 100, height: 100, positions: { visual: { x: at, y: 0 }, technical: { x: at, y: 0 } }, members: [] })) };
	const { answer } = ask({ op: 'look' }, many); assert.ok(JSON.stringify(answer).length <= 48_000); assert.match(String(answer.more), /more elements/);
});

test('an agent moves things and adds notes in one step, and Terraform stays out of it', () => {
	const result = ask({ op: 'edit', note: 'Make room', edits: [{ do: 'move', on: address, right: 400 }, { do: 'add_note', text: 'Check the size', near: address }] });
	if (!result.architecture) { assert.fail(JSON.stringify(result.answer)); }
	assert.equal(result.answer.applied, true); assert.equal(result.note, 'Make room'); assert.equal(result.architecture.items.length, design.items.length + 1); assert.ok((result.answer.touched as string[]).includes(address));
	const how = ask({ op: 'how', words: 'move something' }).answer; assert.match(JSON.stringify(how.edits), /move/); assert.doesNotMatch(String(how.all), /add_resource/);
	const refused = ask({ op: 'edit', note: 'Rename', edits: [{ do: 'rename', on: address, to: 'vm-web' }] }); assert.equal(refused.architecture, undefined); assert.match(String(refused.answer.reason), /cloudforge_live_edit/);
});

test('all or nothing, and never what another agent holds', () => {
	const move = { do: 'move', on: address, right: 400 };
	const half = ask({ op: 'edit', note: 'x', edits: [move, { do: 'move', on: 'nothing.here', right: 1 }] }); assert.equal(half.architecture, undefined); assert.equal((half.answer.problems as string[]).length, 1);
	const mark = (agent: string) => [{ address, agent, colour: 0, state: 'working' as const }];
	assert.match(String(ask({ op: 'edit', note: 'x', edits: [move] }, design, mark('Claude')).answer.reason), /Claude is working on/); assert.equal(ask({ op: 'edit', note: 'x', edits: [move] }, design, mark('Codex')).answer.applied, true);
	assert.equal(ask({ op: 'format disk' }).answer.applied, false); assert.equal(ask({ op: 'edit', note: 'x', edits: 'all' }).answer.applied, false);
});

test('elements glide from where they are seen, also into another container', () => {
	const at = (x: number, y: number) => ({ x, y }); const frame = { id: 'f', position: at(100, 100) };
	const moved = planGlide([frame, { id: 'a', position: at(0, 0) }], [frame, { id: 'a', position: at(200, 0) }])!;
	assert.deepEqual([...moved.to.keys()], ['a']); assert.deepEqual(glideAt(moved, 'a', 0), at(0, 0)); assert.deepEqual(glideAt(moved, 'a', moved.ms), at(200, 0)); const half = glideAt(moved, 'a', moved.ms / 2)!; assert.ok(half.x > 100 && half.x < 200, 'quick first, slow at the end'); assert.equal(glideAt(moved, 'f', 0), undefined);
	const inside = planGlide([frame, { id: 'a', position: at(400, 100) }], [frame, { id: 'a', position: at(20, 20), parentId: 'f' }])!; assert.deepEqual(glideAt(inside, 'a', 0), at(300, 0));
	assert.equal(planGlide([{ id: 'a', position: at(0, 0) }], [{ id: 'a', position: at(8, 0) }]), undefined, 'a nudge is immediate'); assert.equal(planGlide([], [{ id: 'a', position: at(80, 0) }]), undefined, 'new elements appear in place');
});

test('look includes viewport bounds, marks inView elements, and filters by "in view" or "selected"', () => {
	const vp = { x: vm.positions.visual.x - 10, y: vm.positions.visual.y - 10, width: 120, height: 120, zoom: 1.25 };
	const all = agentOnCanvas(design, { agent: 'Codex', request: { op: 'look' } }, setup, [], [vm.id], vp).answer as {
		viewport: { x: number; y: number; width: number; height: number; zoom: number };
		elements: { on: string; inView?: boolean }[];
	};
	assert.equal(all.viewport.zoom, 1.25);
	assert.equal(all.elements.find(el => el.on === address)?.inView, true);

	const visible = agentOnCanvas(design, { agent: 'Codex', request: { op: 'look', words: 'in view' } }, setup, [], [vm.id], vp).answer as { elements: { on: string; inView?: boolean }[] };
	assert.ok(visible.elements.length >= 1 && visible.elements.every(el => el.inView === true));
	assert.ok(visible.elements.some(el => el.on === address));

	const picked = agentOnCanvas(design, { agent: 'Codex', request: { op: 'look', words: 'selected' } }, setup, [], [vm.id], vp).answer as { elements: { on: string }[] };
	assert.deepEqual(picked.elements.map(el => el.on), [address]);
});

test('look returns deduplicated suggestedEdits for overlaps and partial frame collisions, and edit reports remainingHardToRead', () => {
	const frameA = { id: 'f1', kind: 'frame' as const, text: 'Hub', width: 200, height: 150, positions: { visual: { x: 5000, y: 5000 }, technical: { x: 5000, y: 5000 } }, members: [] };
	const frameB = { id: 'f2', kind: 'frame' as const, text: 'Spoke', width: 200, height: 150, positions: { visual: { x: 5120, y: 5040 }, technical: { x: 5120, y: 5040 } }, members: [] };
	const nested = { id: 'f3', kind: 'frame' as const, text: 'Inner', width: 80, height: 60, positions: { visual: { x: 5010, y: 5020 }, technical: { x: 5010, y: 5020 } }, members: [] };
	const crowded: Architecture = { ...design, items: [...design.items, frameA, frameB, nested] };
	const looked = ask({ op: 'look', words: 'Hub Spoke' }, crowded).answer as { layout: { hardToRead: number; suggestedEdits?: Record<string, unknown>[] } };
	assert.equal(looked.layout.hardToRead, 1, 'partial frame collision flagged, nested frame permitted');
	assert.equal(looked.layout.suggestedEdits?.length, 1);
	assert.equal(looked.layout.suggestedEdits?.[0].do, 'move');

	const fixed = ask({ op: 'edit', note: 'Separate frames', edits: looked.layout.suggestedEdits! }, crowded).answer as { applied: boolean; remainingHardToRead: number };
	assert.equal(fixed.applied, true);
	assert.equal(typeof fixed.remainingHardToRead, 'number');
});

test('case-insensitive ref lookup, ref-based typo suggestions, and idempotent no-op lay_out', () => {
	// Case-insensitive Terraform address works directly.
	const moved = ask({ op: 'edit', note: 'Move by uppercase ref', edits: [{ do: 'move', on: address.toUpperCase(), right: 120 }] });
	assert.equal(moved.answer.applied, true);

	// Typo suggests exact Terraform ref rather than only display title.
	const typo = ask({ op: 'edit', note: 'Typo', edits: [{ do: 'move', on: 'vm_application_typo', right: 10 }] });
	assert.equal(typo.answer.applied, false);
	const partial = ask({ op: 'edit', note: 'Partial', edits: [{ do: 'move', on: 'application_x', right: 10 }] });
	assert.equal(partial.answer.applied, false);
	const near = ask({ op: 'edit', note: 'Near', edits: [{ do: 'move', on: 'vm-app', right: 10 }] });
	assert.match(String((near.answer.problems as string[])[0]), new RegExp(address.replace('.', '\\.')));

	// Repeating lay_out on an already laid-out canvas returns applied: true, unchanged: true instead of failing.
	const laid = ask({ op: 'edit', note: 'Tidy once', edits: [{ do: 'lay_out', on: 'all' }] });
	const again = ask({ op: 'edit', note: 'Tidy twice', edits: [{ do: 'lay_out', on: 'all' }] }, laid.architecture ?? design);
	assert.equal(again.answer.applied, true);
	assert.equal(again.answer.unchanged, true);

	// A mixed batch where one edit is a benign no-op ("already laid out") still applies the real edits in the same call.
	const base = laid.architecture ?? design;
	const beforeX = base.resources.find(r => r.id === vm.id)!.positions.visual.x;
	const mixed = ask({ op: 'edit', note: 'Tidy and nudge', edits: [{ do: 'lay_out', on: 'all' }, { do: 'move', on: address, right: 80 }] }, base);
	assert.equal(mixed.answer.applied, true);
	assert.notEqual(mixed.answer.unchanged, true);
	assert.ok(mixed.architecture, 'mixed batch must return the updated architecture');
	assert.ok(mixed.architecture!.resources.find(r => r.id === vm.id)!.positions.visual.x > beforeX);
});
