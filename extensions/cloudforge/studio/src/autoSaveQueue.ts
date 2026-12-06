/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pure Auto-mode save queue state machine (Q02–Q04). Zero React/DOM imports.
//
// Fixes three desktop-Studio Auto-save defects:
//   Q02 — coalesce queued edits per file, so a later edit to file A never clobbers a
//         queued edit to file B while one guarded write is in flight.
//   Q03 — advance to the next queued file only after the acknowledged disk source
//         revision is observed, including when apply responses arrive out of order.
//   Q04 — gate queue draining on the current code-sync mode, retaining the user's
//         draft (pending) when Restricted is selected instead of dropping it.

export type AutoSavePhase = 'idle' | 'preview' | 'apply' | 'refresh';

/** A queued Auto-save request. `fileName` is the per-file coalescing key. */
export interface AutoSaveRequestBase {
	readonly fileName: string;
}

export interface AutoSaveActive<T extends AutoSaveRequestBase> {
	readonly request: T;
	readonly contents: string;
}

export interface AutoSaveQueueState<T extends AutoSaveRequestBase> {
	readonly phase: AutoSavePhase;
	/** Coalesced one-per-file requests awaiting a guarded write, in insertion order. */
	readonly pending: readonly T[];
	/** The single guarded write currently in flight, if any. */
	readonly active: AutoSaveActive<T> | null;
	/** Disk source revision an applied save is waiting to be observed at. */
	readonly awaitingRevision?: string;
}

export function createAutoSaveQueueState<T extends AutoSaveRequestBase>(): AutoSaveQueueState<T> {
	return { phase: 'idle', pending: [], active: null };
}

/**
 * Queue (or replace) a request for its file. A newer request for a file already in
 * `pending` replaces it in place (keeping order); a request for the file currently in
 * flight is queued behind it. Never changes `phase` or `active`.
 */
export function enqueueAutoSave<T extends AutoSaveRequestBase>(state: AutoSaveQueueState<T>, request: T): AutoSaveQueueState<T> {
	const existing = state.pending.findIndex(candidate => candidate.fileName === request.fileName);
	if (existing < 0) {
		return { ...state, pending: [...state.pending, request] };
	}
	const pending = state.pending.slice();
	pending[existing] = request;
	return { ...state, pending };
}

/** True when a guarded write may begin now: idle with at least one queued request. */
export function canBeginAutoSave<T extends AutoSaveRequestBase>(state: AutoSaveQueueState<T>): boolean {
	return state.phase === 'idle' && state.pending.length > 0;
}

/**
 * Begin the next queued request as the single in-flight write. `contentsFor` builds the
 * payload for the head request (kept out of this pure module because it needs host state).
 * No-op unless `canBeginAutoSave` holds.
 */
export function beginAutoSave<T extends AutoSaveRequestBase>(state: AutoSaveQueueState<T>, contentsFor: (request: T) => string): AutoSaveQueueState<T> {
	if (!canBeginAutoSave(state)) {
		return state;
	}
	const [request, ...pending] = state.pending;
	return { phase: 'preview', pending, active: { request, contents: contentsFor(request) }, awaitingRevision: undefined };
}

/**
 * True when a newer request for the file currently in flight is queued behind it, i.e.
 * the in-flight preview has been superseded and must be discarded before it is applied.
 */
export function isAutoSaveSuperseded<T extends AutoSaveRequestBase>(state: AutoSaveQueueState<T>): boolean {
	if (!state.active) {
		return false;
	}
	return state.pending.some(candidate => candidate.fileName === state.active!.request.fileName);
}

/** Keep the preview slot until its reply arrives, but require a fresh preview after Auto resumes. */
export function suspendAutoSavePreview<T extends AutoSaveRequestBase>(state: AutoSaveQueueState<T>): AutoSaveQueueState<T> {
	if (state.phase !== 'preview' || !state.active) { return state; }
	const pending = isAutoSaveSuperseded(state) ? state.pending : [state.active.request, ...state.pending];
	return { ...state, pending, active: null };
}
/** Advance an accepted preview to its guarded apply step. */
export function noteAutoSavePreviewReady<T extends AutoSaveRequestBase>(state: AutoSaveQueueState<T>): AutoSaveQueueState<T> {
	return state.phase === 'preview' ? { ...state, phase: 'apply' } : state;
}

/** Discard a superseded in-flight preview and return to idle (the newer request re-begins). */
export function noteAutoSaveSuperseded<T extends AutoSaveRequestBase>(state: AutoSaveQueueState<T>): AutoSaveQueueState<T> {
	return { ...state, phase: 'idle', active: null, awaitingRevision: undefined };
}

/**
 * A guarded apply succeeded. Move to `refresh` and wait for `newSourceRevision` to be
 * observed before draining the next queued file (Q03). Pending requests are preserved.
 */
export function noteAutoSaveApplied<T extends AutoSaveRequestBase>(state: AutoSaveQueueState<T>, newSourceRevision: string): AutoSaveQueueState<T> {
	return { ...state, phase: 'refresh', active: null, awaitingRevision: newSourceRevision };
}

/**
 * Observe a disk source revision. Returns to idle only when the awaited revision is seen
 * (Q03); any other revision leaves the queue waiting. Pending requests are preserved.
 */
export function noteAutoSaveRevisionObserved<T extends AutoSaveRequestBase>(state: AutoSaveQueueState<T>, revision: string | undefined): AutoSaveQueueState<T> {
	if (state.phase !== 'refresh' || !state.awaitingRevision) {
		return state;
	}
	if (revision !== state.awaitingRevision) {
		return state;
	}
	return { ...state, phase: 'idle', active: null, awaitingRevision: undefined };
}

/** Pause Auto-save on error: drop the in-flight write and any queued drafts. */
export function pauseAutoSave<T extends AutoSaveRequestBase>(state: AutoSaveQueueState<T>): AutoSaveQueueState<T> {
	return createAutoSaveQueueState<T>();
}