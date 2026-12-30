/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import { beginWork, endWork, GIVE_UP, installFeedback, isWorking, onWorking, SHOW_AFTER, SHOW_AT_LEAST, TURN, whileWorking } from './working.ts';

class Control { marks = new Set<string>(); offsetWidth = 30; pulses = 0; off = false; refresh = false; querySelector() { return this.refresh ? this : null; } closest() { return this; } matches() { return this.off; } animate() { this.pulses++; } setAttribute(name: string) { this.marks.add(name); } removeAttribute(name: string) { this.marks.delete(name); } }
const stub = globalThis as unknown as Record<string, unknown>; stub.Element = Control; stub.matchMedia = () => ({ matches: false });
let click: (event: { target: unknown }) => void = () => {}; installFeedback({ addEventListener: (_: string, listener: typeof click) => { click = listener; }, removeEventListener() {} } as unknown as Document);

test('a click that takes a while moves its control until the work is done', async t => {
	t.mock.timers.enable({ apis: ['setTimeout', 'Date'] }); const control = new Control(); let heard = 0; const stop = onWorking(() => heard++);
	assert.equal(beginWork(), undefined, 'nobody clicked'); click({ target: control }); assert.equal(control.pulses, 1); const id = beginWork(); assert.ok(id);
	t.mock.timers.tick(0); assert.equal(beginWork(), undefined, 'the click is over');
	t.mock.timers.tick(SHOW_AFTER); assert.ok(isWorking() && control.marks.has('data-working')); endWork(id); assert.ok(isWorking(), 'long enough to be seen');
	t.mock.timers.tick(SHOW_AT_LEAST); assert.ok(!isWorking() && !control.marks.size); endWork(id); assert.equal(heard, 2); stop();
});
test('quick work shows nothing, two pieces of work end one by one, and a host that never answers is given up', async t => {
	t.mock.timers.enable({ apis: ['setTimeout', 'Date'] }); const control = new Control();
	click({ target: control }); endWork(beginWork()); t.mock.timers.tick(SHOW_AFTER); assert.ok(!isWorking());
	click({ target: control }); const first = beginWork(); const second = beginWork(); t.mock.timers.tick(SHOW_AFTER + SHOW_AT_LEAST); endWork(first); assert.ok(isWorking() && control.marks.has('data-working'));
	t.mock.timers.tick(GIVE_UP); assert.ok(!isWorking() && !control.marks.size); endWork(second); assert.ok(!isWorking());
	control.off = true; click({ target: control }); assert.equal(beginWork(), undefined, 'a disabled control does nothing');
});
test('a refresh icon turns at once and stops after whole turns', async t => {
	t.mock.timers.enable({ apis: ['setTimeout', 'Date'] }); const control = new Control(); control.refresh = true;
	click({ target: control }); endWork(beginWork()); assert.ok(control.marks.has('data-working'), 'also when the answer is there at once');
	t.mock.timers.tick(TURN - 1); assert.ok(control.marks.has('data-working')); t.mock.timers.tick(1); assert.ok(!isWorking() && !control.marks.size);
	click({ target: control }); const slow = beginWork(); t.mock.timers.tick(TURN * 2 + 100); endWork(slow); t.mock.timers.tick(TURN - 101); assert.ok(isWorking()); t.mock.timers.tick(1); assert.ok(!isWorking() && !control.marks.size);
});
test('work of the page itself ends when it fails too', async () => {
	click({ target: new Control() }); await assert.rejects(whileWorking(() => Promise.reject(new Error('no')))); assert.ok(!isWorking());
});
