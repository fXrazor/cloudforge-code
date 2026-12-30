/*---------------------------------------------------------------------------------------------
 *  Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y for unsaved canvas edits.
 *
 *  The workbench webview shell listens on the bubble path, calls preventDefault for undo and
 *  redo, and asks the host to run document.execCommand('undo'). That command edits text fields.
 *  It does not touch the canvas history. The canvas listener therefore runs in the capture
 *  phase and claims the shortcut before the shell sees it. A focused field is left alone so
 *  the shell can still undo text.
 *--------------------------------------------------------------------------------------------*/

export type CanvasUndoKey = 'undo' | 'redo';

export function canvasUndoFromKey(event: {
	readonly defaultPrevented: boolean;
	readonly ctrlKey: boolean;
	readonly metaKey: boolean;
	readonly altKey: boolean;
	readonly shiftKey: boolean;
	readonly key: string;
	readonly inField: boolean;
	readonly readOnlyCanvas: boolean;
}): CanvasUndoKey | undefined {
	if (event.defaultPrevented || event.inField || event.readOnlyCanvas || event.altKey) {
		return undefined;
	}
	if (event.ctrlKey || event.metaKey) {
		const key = event.key.toLowerCase();
		if (key === 'z') { return event.shiftKey ? 'redo' : 'undo'; }
		if (key === 'y' && !event.shiftKey) { return 'redo'; }
	}
	return undefined;
}
