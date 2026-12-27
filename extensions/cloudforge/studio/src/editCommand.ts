/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** The Edit menu of the workbench: on the canvas an item does what its shortcut does there, in text it edits the text. */
export type CanvasEditCommand = 'undo' | 'redo' | 'selectAll' | 'copy' | 'cut' | 'paste';

const keys: Readonly<Record<CanvasEditCommand, string>> = { undo: 'z', redo: 'y', selectAll: 'a', copy: 'c', cut: 'x', paste: 'v' };

export function runEditCommand(command: CanvasEditCommand): void {
	const active = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
	const inField = !!active && (active.matches('input, textarea, select') || active.isContentEditable);
	const textSelected = (command === 'copy' || command === 'cut') && !window.getSelection()?.isCollapsed;
	if (inField || textSelected || !pressOnCanvas(keys[command], active)) {
		document.execCommand(command);
	}
}

/** True when the canvas has done something with it. */
function pressOnCanvas(key: string, active: HTMLElement | undefined): boolean {
	const canvas = document.querySelector('main.canvas');
	const event = new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true });
	// Nothing past the page may see this key: the workbench would run its own command for it once more.
	const stop = (pressed: Event) => pressed.stopPropagation();
	document.addEventListener('keydown', stop);
	try {
		(active && canvas?.contains(active) ? active : canvas ?? document.body).dispatchEvent(event);
	} finally {
		document.removeEventListener('keydown', stop);
	}
	return event.defaultPrevented;
}
