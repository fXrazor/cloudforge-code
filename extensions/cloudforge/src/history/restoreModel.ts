/*---------------------------------------------------------------------------------------------
 *  The activity-bar Restore view: one graph per architecture, open one first.
 *--------------------------------------------------------------------------------------------*/

export interface RestoreStepView {
	readonly id: string;
	readonly at: number;
	readonly label: string;
	readonly detail: string;
	readonly added: readonly string[];
	readonly changed: readonly string[];
}

export interface RestoreArchitectureView {
	readonly architectureId: string;
	readonly name: string;
	readonly open: boolean;
	/** Terraform file open in the editor, when it belongs to this architecture. */
	readonly activeFile?: string;
	/** Unsaved editor files for the open architecture. Not a restore point. */
	readonly workingCopy?: { readonly files: readonly string[]; readonly detail: string; readonly tone?: 'work' | 'warning' };
	/** Whether the open architecture's edits are on disk. Only the open architecture has one. */
	readonly status?: RestoreSaveStatus;
	readonly steps: readonly RestoreStepView[];
	readonly error?: string;
}

export type RestoreSaveKind = 'saved' | 'unsaved' | 'saving' | 'failed';

export interface RestoreSaveStatus {
	readonly kind: RestoreSaveKind;
	readonly text: string;
	readonly tip: string;
}

/**
 * One word for the open architecture. A failure wins, then a save in flight, then unsaved edits.
 * Saved means on disk. It never means a step was added: every save adds its own step.
 */
export function restoreSaveStatus(input: { readonly unsavedFiles: number; readonly canvasUnsaved: boolean; readonly saving: boolean; readonly historyError?: string }): RestoreSaveStatus {
	if (input.historyError) {
		return { kind: 'failed', text: 'History paused', tip: `${input.historyError} Saves still write your files, but they are not kept as steps until this clears.` };
	}
	if (input.saving) {
		return { kind: 'saving', text: 'Saving…', tip: 'A save is being written. Undo waits for it.' };
	}
	if (input.unsavedFiles > 0 || input.canvasUnsaved) {
		return { kind: 'unsaved', text: 'Unsaved', tip: 'Some edits are not on disk yet and are not in history. Saving keeps a step on its own.' };
	}
	return { kind: 'saved', text: 'Saved', tip: 'Every edit is on disk. Each save below is a step you can undo.' };
}

/** The architecture on the canvas is first. The others follow by name. */
export function orderRestoreArchitectures(items: readonly RestoreArchitectureView[]): readonly RestoreArchitectureView[] {
	return [...items].sort((left, right) => Number(right.open) - Number(left.open) || left.name.localeCompare(right.name));
}

/** `+2` and `~3` read as words under the step label. */
export function describeStepDetail(detail: string): string {
	const created = /^\+(\d+)/.exec(detail);
	const changed = /~(\d+)/.exec(detail);
	if (!created && !changed) {
		return detail === '1 file' ? '1 file changed' : detail;
	}
	const parts: string[] = [];
	if (created) {
		const count = Number(created[1]);
		parts.push(`${count} ${count === 1 ? 'file' : 'files'} added`);
	}
	if (changed) {
		const count = Number(changed[1]);
		parts.push(`${count} ${count === 1 ? 'file' : 'files'} changed`);
	}
	return parts.join(', ');
}
