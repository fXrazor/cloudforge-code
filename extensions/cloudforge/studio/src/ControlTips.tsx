/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef } from 'react';
import { placeTip, type TipSide } from './tipPlacement.ts';

const firstDelay = 400;
/** Moving along a bar shows the next tip at once, for this long after the last one closed. */
const warm = 300;
/** Larger things, such as a card or a whole bar, keep the browser's own tooltip at the pointer. */
const largest = { width: 360, height: 72 };

function tipTarget(from: EventTarget | null): HTMLElement | undefined {
	const target = from instanceof Element ? from.closest<HTMLElement>('[data-tip], [title]') : null;
	if (!target) { return undefined; }
	const box = target.getBoundingClientRect();
	return target.dataset.tip || (box.width <= largest.width && box.height <= largest.height) ? target : undefined;
}

/** A control whose menu is open says nothing: the tooltip would cover the menu. */
const isOpen = (target: HTMLElement) => target.getAttribute('aria-expanded') === 'true' && target.hasAttribute('aria-haspopup')
	|| target.matches('details[open] > summary, select:open');

function sideFor(target: HTMLElement): TipSide {
	if (target.closest('.canvas-tools, .tg-rail')) { return 'right'; }
	return target.closest('.cloudlab-topbar, .canvas-options') ? 'below' : 'above';
}

/**
 * The one tooltip of the Studio. It reads `data-tip` or `title` from the control under the pointer or with keyboard
 * focus, so every control gets the same tip, centred on it. While it shows, the browser's own tooltip is held back.
 */
export function ControlTips() {
	const tip = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const element = tip.current;
		if (!element) { return; }
		let current: HTMLElement | undefined; let held: string | undefined; let timer: ReturnType<typeof setTimeout> | undefined; let closedAt = -Infinity;
		const hide = () => {
			clearTimeout(timer);
			if (element.matches(':popover-open')) { element.hidePopover(); closedAt = performance.now(); }
		};
		const leave = () => {
			hide();
			if (current && held !== undefined && !current.hasAttribute('title')) { current.setAttribute('title', held); }
			current = undefined; held = undefined;
		};
		const show = () => {
			const text = current?.dataset.tip || held;
			if (!current?.isConnected || !text || isOpen(current)) { return; }
			element.textContent = text;
			element.showPopover();
			const place = placeTip(current.getBoundingClientRect(), { width: element.offsetWidth, height: element.offsetHeight }, { width: innerWidth, height: innerHeight }, sideFor(current));
			element.style.left = place.left + 'px'; element.style.top = place.top + 'px'; element.dataset.side = place.side;
		};
		const enter = (target: HTMLElement | undefined) => {
			if (target === current) { return; }
			leave();
			if (!target) { return; }
			current = target; held = target.getAttribute('title') ?? undefined;
			// A control named only by its title keeps that name for screen readers.
			if (held !== undefined && (target.hasAttribute('aria-label') || target.textContent?.trim())) { target.removeAttribute('title'); }
			else if (held !== undefined && !target.dataset.tip) { target.setAttribute('aria-label', held); target.removeAttribute('title'); }
			timer = setTimeout(show, performance.now() - closedAt < warm ? 0 : firstDelay);
		};
		const over = (event: PointerEvent) => { if (event.pointerType !== 'touch') { enter(event.buttons ? undefined : tipTarget(event.target)); } };
		const focus = (event: FocusEvent) => { if (event.target instanceof Element && event.target.matches('button:focus-visible, summary:focus-visible, [role="radio"]:focus-visible')) { enter(tipTarget(event.target)); } };
		const key = (event: KeyboardEvent) => { if (event.key !== 'Tab') { hide(); } };
		document.addEventListener('pointerover', over);
		document.addEventListener('focusin', focus);
		document.addEventListener('focusout', leave);
		document.documentElement.addEventListener('pointerleave', leave);
		document.addEventListener('pointerdown', hide, true);
		document.addEventListener('wheel', hide, { capture: true, passive: true });
		document.addEventListener('keydown', key, true);
		return () => {
			leave();
			document.removeEventListener('pointerover', over);
			document.removeEventListener('focusin', focus);
			document.removeEventListener('focusout', leave);
			document.documentElement.removeEventListener('pointerleave', leave);
			document.removeEventListener('pointerdown', hide, true);
			document.removeEventListener('wheel', hide, true);
			document.removeEventListener('keydown', key, true);
		};
	}, []);
	// Focus sits on an option while a dropdown is open. Its keys belong to the dropdown: Escape must not also close
	// the panel around it, and typing to find a choice must not reach the canvas shortcuts.
	useEffect(() => {
		const keep = (event: KeyboardEvent) => { if (event.target instanceof HTMLOptionElement) { event.stopPropagation(); } };
		document.addEventListener('keydown', keep, true);
		return () => document.removeEventListener('keydown', keep, true);
	}, []);
	return <div ref={tip} className="control-tip" popover="manual" aria-hidden="true"/>;
}
