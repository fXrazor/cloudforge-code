/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Feedback for every click. The pressed control pulses, also when the press was too short to see. When the click makes
// the host or the page work for longer than a moment, the control and a thin line at the top move until that is done.
// It sits in the message bridge, so a new button has it without doing anything. The looks are in controls.css.

const CONTROL = 'button, summary, a[href], [role="button"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"], [role="tab"]';
/** Work that is over by then shows nothing, and what does show stays long enough to be seen. */
export const SHOW_AFTER = 120; export const SHOW_AT_LEAST = 450;
/** A host that never answers does not leave a control moving for ever. */
export const GIVE_UP = 180_000;
/** One turn of a refresh icon, as in controls.css. It turns at once and always ends on a whole turn, also when the files were read in no time. */
export const TURN = 800;

let pressed: HTMLElement | undefined;
let last = 0;
interface Work { shownAt?: number; readonly turns: boolean; readonly control?: HTMLElement; readonly timers: ReturnType<typeof setTimeout>[] }
const all = new Map<number, Work>(); const listeners = new Set<() => void>(); let shown = 0;

/** Whether something that was clicked is still being worked on. */
export const isWorking = (): boolean => shown > 0;
export function onWorking(listener: () => void): () => void { listeners.add(listener); return () => listeners.delete(listener); }
const changed = (by: number) => { shown += by; for (const listener of listeners) { listener(); } };
const inUse = (control: HTMLElement) => [...all.values()].some(work => work.control === control && work.shownAt !== undefined);

/** Starts work for the control that is being clicked now. Undefined when nobody clicked: the page did it by itself. */
export function beginWork(): number | undefined {
	if (!pressed) { return undefined; }
	const id = ++last; const turns = !!pressed.querySelector(':scope > :is(.lucide-refresh-cw, .lucide-rotate-cw)'); const work: Work = { control: pressed, turns, timers: [] }; all.set(id, work);
	const show = () => { work.shownAt = Date.now(); work.control?.setAttribute('data-working', ''); changed(1); }; if (turns) { show(); }
	work.timers.push(...(turns ? [] : [setTimeout(show, SHOW_AFTER)]), setTimeout(() => finish(id), GIVE_UP));
	return id;
}
function finish(id: number): void {
	const work = all.get(id); if (!work) { return; } all.delete(id); work.timers.forEach(clearTimeout);
	if (work.shownAt === undefined) { return; }
	if (work.control && !inUse(work.control)) { work.control.removeAttribute('data-working'); } changed(-1);
}
export function endWork(id: unknown): void {
	const work = typeof id === 'number' ? all.get(id) : undefined; if (!work) { return; }
	const lasted = work.shownAt === undefined ? 0 : Date.now() - work.shownAt;
	const left = work.shownAt === undefined ? 0 : work.turns ? Math.max(1, Math.ceil(lasted / TURN)) * TURN - lasted : SHOW_AT_LEAST - lasted;
	if (left > 0) { work.timers.push(setTimeout(() => finish(id as number), left)); } else { finish(id as number); }
}
/** Work of the page itself, such as drawing a picture for an export. */
export function whileWorking<T>(run: () => Promise<T>): Promise<T> { const id = beginWork(); return run().finally(() => endWork(id)); }

/** Hears every click before the page does. */
export function installFeedback(root: Document = document): () => void {
	const still = matchMedia('(prefers-reduced-motion: reduce)');
	const click = (event: MouseEvent) => {
		const control = event.target instanceof Element ? event.target.closest<HTMLElement>(CONTROL) : null;
		if (!control || control.matches(':disabled, [aria-disabled="true"]')) { return; }
		pressed = control; setTimeout(() => { if (pressed === control) { pressed = undefined; } });
		if (still.matches) { return; }
		// A ring around small controls, and inside wide ones, which fill their list from edge to edge.
		const side = control.offsetWidth > 150 ? 'inset ' : ''; const colour = 'color-mix(in srgb, var(--accent, #714eff) 55%, transparent)';
		control.animate([{ boxShadow: `${side}0 0 0 0 ${colour}` }, { boxShadow: `${side}0 0 0 ${side ? 4 : 7}px transparent` }], { duration: 380, easing: 'cubic-bezier(.2, .8, .3, 1)', composite: 'add' });
	};
	root.addEventListener('click', click, true); return () => root.removeEventListener('click', click, true);
}
