/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';

const WIDTH_KEY = 'cloudforge.technicalGraph.changesWidth';
const MIN_WIDTH = 340;
const MAX_WIDTH = 900;
/** A third of a wide window, so that old and new values fit beside each other. */
const DEFAULT_WIDTH = typeof window === 'undefined' ? 460 : Math.min(560, Math.max(420, Math.round(window.innerWidth * .3)));

export interface PanelWidth {
	readonly value: number;
	readonly style: CSSProperties;
	readonly set: (width: number) => void;
}

/** The width of the list of changes; it is remembered per browser. */
export function usePanelWidth(): PanelWidth {
	const [value, setValue] = useState(() => {
		try { const saved = Number(localStorage.getItem(WIDTH_KEY)); return saved >= MIN_WIDTH && saved <= MAX_WIDTH ? saved : DEFAULT_WIDTH; } catch { return DEFAULT_WIDTH; }
	});
	return {
		value, style: { '--chg-width': value + 'px' } as CSSProperties,
		set: width => {
			const next = Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)));
			setValue(next);
			try { localStorage.setItem(WIDTH_KEY, String(next)); } catch { /* storage unavailable */ }
		},
	};
}

export function PanelResize({ width }: { width: PanelWidth }) {
	const start = (event: PointerEvent<HTMLDivElement>) => {
		event.preventDefault();
		const from = event.clientX; const before = width.value;
		const move = (moved: globalThis.PointerEvent) => width.set(before + from - moved.clientX);
		const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
		window.addEventListener('pointermove', move);
		window.addEventListener('pointerup', up);
	};
	const nudge = (event: KeyboardEvent<HTMLDivElement>) => {
		const by = event.key === 'ArrowLeft' ? 24 : event.key === 'ArrowRight' ? -24 : 0;
		if (by) { event.preventDefault(); width.set(width.value + by); }
	};
	return <div className="chg-resize" role="separator" aria-orientation="vertical" aria-label="Resize the list" aria-valuemin={MIN_WIDTH} aria-valuemax={MAX_WIDTH} aria-valuenow={width.value} tabIndex={0} onPointerDown={start} onKeyDown={nudge}/>;
}
