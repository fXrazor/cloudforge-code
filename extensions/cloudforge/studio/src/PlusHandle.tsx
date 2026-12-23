/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { ButtonHTMLAttributes } from 'react';

/** Keeps the glyph in proportion to the button: an 18 unit circle with a 7 unit plus. */
const box = 18;

/**
 * The round + that adds something next to an element: connected copies, mind map nodes and swimlanes.
 * Circle and plus are one drawing. A border and an icon laid out apart are each rounded to whole pixels,
 * which leaves the plus off centre at most zoom levels.
 */
export function PlusHandle({ size = box, label, className = '', style, ...rest }: { /** In the units around it, so divide by the zoom on the canvas. */ size?: number; label: string } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'title' | 'aria-label'>) {
	return <button type="button" {...rest} className={('plus-handle nodrag nopan ' + className).trim()} aria-label={label} title={label} style={{ ...style, width: size, height: size }}>
		<svg viewBox={`0 0 ${box} ${box}`} aria-hidden="true"><circle cx="9" cy="9" r="8.25"/><path d="M9 5.5V12.5M5.5 9H12.5"/></svg>
	</button>;
}
