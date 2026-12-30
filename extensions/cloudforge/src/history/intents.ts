/*---------------------------------------------------------------------------------------------
 *  Lets any feature say why it is about to change an architecture, without importing the
 *  Restore Center. The next service write for that architecture is recorded with this reason,
 *  and a checkpoint can be taken first for big changes (AI proposals, template imports).
 *--------------------------------------------------------------------------------------------*/

import type { ArchitectureRef, RecordIntent } from './revisionService.ts';

interface Handlers {
	note(ref: ArchitectureRef, intent: RecordIntent): void;
	checkpoint(ref: ArchitectureRef, label: string): Promise<string | undefined>;
}

let handlers: Handlers | undefined;

export function registerHistoryIntentHandlers(next: Handlers): { dispose(): void } {
	handlers = next;
	return { dispose: () => { if (handlers === next) { handlers = undefined; } } };
}

/** The reason for the next write to this architecture (who, what, which task). */
export function noteHistoryIntent(ref: ArchitectureRef, intent: RecordIntent): void {
	handlers?.note(ref, intent);
}

/** Records a checkpoint of the architecture as it is now, before a large change. Gives the revision to go back to. */
export async function checkpointBeforeChange(ref: ArchitectureRef, label: string): Promise<string | undefined> {
	return handlers?.checkpoint(ref, label);
}
