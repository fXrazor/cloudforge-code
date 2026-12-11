/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Identity the canvas held when a service call was rejected as stale. */
export interface StaleRefreshIdentity {
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly architectureName: string;
	readonly sourceRevision: string;
}

/**
 * After a stale-source refresh: the open architecture moved to a new revision,
 * the reload did not move the revision, or the canvas left that architecture.
 * A new architecture id with the same name still counts as the same architecture.
 */
export function staleRefreshOutcome(before: StaleRefreshIdentity, after: StaleRefreshIdentity | undefined): 'refreshed' | 'unchanged' | 'left' {
	if (!after || after.workspaceId !== before.workspaceId) {
		return 'left';
	}
	const sameArchitecture = after.architectureId === before.architectureId || after.architectureName === before.architectureName;
	if (!sameArchitecture) {
		return 'left';
	}
	return after.sourceRevision !== before.sourceRevision ? 'refreshed' : 'unchanged';
}

/** One automatic reload per architecture revision, so a call that stays stale does not reload forever. */
export function shouldReloadStale(lastKey: string | undefined, workspaceId: string, architectureId: string, sourceRevision: string): boolean {
	return lastKey !== `${workspaceId}\n${architectureId}\n${sourceRevision}`;
}

export function staleReloadKey(workspaceId: string, architectureId: string, sourceRevision: string): string {
	return `${workspaceId}\n${architectureId}\n${sourceRevision}`;
}

/** The only two things we tell the user when files move under an open canvas. */
export function staleUserMessage(updated: boolean): string {
	return updated
		? 'The files changed on disk. The canvas was updated and your unsaved edits were kept. Try that again.'
		: 'The files changed on disk. The canvas could not update. Try again.';
}
