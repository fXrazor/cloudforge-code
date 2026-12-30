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

/** A queued Auto-save request. `fileName` is the per-file coalescing key; `scopeKey` binds it to one workspace/architecture. */
export interface AutoSaveRequestBase {
	readonly fileName: string;
	readonly scopeKey?: string;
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
	/** Disk source revision known when the applied save completed, so a skipped refresh still advances. */
	readonly preApplyRevision?: string;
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
 * Begin the first eligible request as the single in-flight write. `contentsFor` builds the
 * payload for the head request (kept out of this pure module because it needs host state).
 * No-op unless `canBeginAutoSave` holds.
 */
export function beginAutoSave<T extends AutoSaveRequestBase>(state: AutoSaveQueueState<T>, contentsFor: (request: T) => string, eligible: (request: T) => boolean = () => true): AutoSaveQueueState<T> {
	if (!canBeginAutoSave(state)) {
		return state;
	}
	const index = state.pending.findIndex(eligible);
	if (index < 0) { return state; }
	const request = state.pending[index];
	const pending = state.pending.filter((_, position) => position !== index);
	return { phase: 'preview', pending, active: { request, contents: contentsFor(request) }, awaitingRevision: undefined, preApplyRevision: undefined };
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
	if (state.phase !== 'preview' || !state.active) {
		return state;
	}
	const pending = isAutoSaveSuperseded(state) ? state.pending : [state.active.request, ...state.pending];
	return { ...state, pending, active: null };
}

/** Advance an accepted preview to its guarded apply step. */
export function noteAutoSavePreviewReady<T extends AutoSaveRequestBase>(state: AutoSaveQueueState<T>): AutoSaveQueueState<T> {
	return state.phase === 'preview' ? { ...state, phase: 'apply' } : state;
}

/** Discard a superseded in-flight preview and return to idle (the newer request re-begins). */
export function noteAutoSaveSuperseded<T extends AutoSaveRequestBase>(state: AutoSaveQueueState<T>): AutoSaveQueueState<T> {
	return { ...state, phase: 'idle', active: null, awaitingRevision: undefined, preApplyRevision: undefined };
}

/**
 * A guarded apply succeeded. Move to `refresh` and wait for `newSourceRevision` (or a newer
 * post-apply revision if a watcher skipped it) before draining the next queued file (Q03 / TF-04).
 */
export function noteAutoSaveApplied<T extends AutoSaveRequestBase>(
	state: AutoSaveQueueState<T>,
	newSourceRevision: string,
	preApplyRevision?: string,
): AutoSaveQueueState<T> {
	return { ...state, phase: 'refresh', active: null, awaitingRevision: newSourceRevision, preApplyRevision };
}

/**
 * Observe a disk source revision. Advances when the awaited revision arrives (Q03) or when
 * the host delivers a different post-apply revision after skipping the awaited one (TF-04),
 * while ignoring the pre-apply revision.
 */
export function noteAutoSaveRevisionObserved<T extends AutoSaveRequestBase>(state: AutoSaveQueueState<T>, revision: string | undefined): AutoSaveQueueState<T> {
	if (state.phase !== 'refresh' || !state.awaitingRevision || !revision) {
		return state;
	}
	if (revision === state.awaitingRevision || (state.preApplyRevision !== undefined && revision !== state.preApplyRevision)) {
		return { ...state, phase: 'idle', active: null, awaitingRevision: undefined, preApplyRevision: undefined };
	}
	return state;
}

/**
 * TF-01: Clear queued and in-flight requests bound to another workspace or architecture when
 * the active scope changes, so a newly opened architecture never receives another project's writes.
 */
export function noteAutoSaveScopeChanged<T extends AutoSaveRequestBase>(state: AutoSaveQueueState<T>, scopeKey: string | undefined): AutoSaveQueueState<T> {
	const matches = (request: T) => !request.scopeKey || request.scopeKey === scopeKey;
	const activeMatches = !state.active || matches(state.active.request);
	const allPendingMatch = state.pending.every(matches);
	if (activeMatches && allPendingMatch && (scopeKey !== undefined || state.phase === 'idle')) {
		return state;
	}
	const pending = scopeKey ? state.pending.filter(matches) : [];
	if (!scopeKey || !activeMatches) {
		return { phase: 'idle', pending, active: null, awaitingRevision: undefined, preApplyRevision: undefined };
	}
	return { ...state, pending };
}

export type AutoSaveApplyBlockReason = 'conflicts' | 'dirty-buffer' | 'invalid-buffer';

export type AutoSaveOutcome = { readonly fileName: string; readonly state: 'saved' | 'error'; readonly detail?: string; /** Something of this file waits for the person's review. */ readonly review?: boolean };
export type AutoSaveFeedback = { readonly fileName: string; readonly state: 'saving' | 'waiting' | 'saved' | 'error'; readonly detail?: string; readonly review?: boolean; readonly reason?: AutoSaveApplyBlockReason };

// Routine activity uses the thin progress line. Only interruptions need controls.
export function needsSaveAttention(row: AutoSaveFeedback): boolean {
	return row.state === 'error' || !!row.review || (row.state === 'waiting' && !!row.reason);
}

export function autoSaveFeedback<T extends AutoSaveRequestBase>(queue: AutoSaveQueueState<T>, outcome: AutoSaveOutcome | undefined, conditions: Omit<Parameters<typeof shouldBlockAutoSaveApply>[0], 'fileName'> & { readonly reviewing: boolean }): AutoSaveFeedback[] {
	const rows = new Map<string, AutoSaveFeedback>();
	if (outcome) { rows.set(outcome.fileName.toLowerCase(), outcome); }
	for (const { fileName } of queue.pending) {
		const reason = shouldBlockAutoSaveApply({ ...conditions, fileName });
		const detail = reason === 'conflicts' ? 'Review source conflicts to resume.'
			: reason === 'invalid-buffer' ? 'Fix the Terraform syntax in the editor, then save the file.'
				: reason === 'dirty-buffer' ? 'Save or discard the unsaved editor changes to resume.'
					: conditions.reviewing ? 'Close the save review to resume.' : 'Queued for live save.';
		rows.set(fileName.toLowerCase(), { fileName, state: 'waiting', detail, ...(reason ? { reason } : {}) });
	}
	if (queue.active) {
		const { fileName } = queue.active.request;
		rows.set(fileName.toLowerCase(), { fileName, state: 'saving' });
	}
	return [...rows.values()];
}

/**
 * TF-05: Immediately before dispatching `applyDraftSave` from an accepted Auto preview, recheck
 * whether source conflicts exist or the target file has unsaved/invalid editor buffer changes.
 * Unrelated dirty files do not block saving `fileName`.
 */
export function shouldBlockAutoSaveApply(params: {
	readonly fileName: string;
	readonly hasConflicts: boolean;
	readonly dirtyFiles: readonly string[];
	readonly invalidFiles: readonly string[];
}): AutoSaveApplyBlockReason | null {
	if (params.hasConflicts) {
		return 'conflicts';
	}
	const target = params.fileName.toLowerCase();
	if (params.invalidFiles.some(file => file.toLowerCase() === target)) {
		return 'invalid-buffer';
	}
	if (params.dirtyFiles.some(file => file.toLowerCase() === target)) {
		return 'dirty-buffer';
	}
	return null;
}

/**
 * A save failed. The other files stay queued: an error about one file says nothing about them.
 * `retry` queues the same file again, for a save that only came too late (the files changed meanwhile).
 */
export function noteAutoSaveFailed<T extends AutoSaveRequestBase>(state: AutoSaveQueueState<T>, retry = false): AutoSaveQueueState<T> {
	const pending = retry && state.active && !isAutoSaveSuperseded(state) ? [state.active.request, ...state.pending] : state.pending;
	return { ...createAutoSaveQueueState<T>(), pending };
}

/** How often a save that came too late is tried again before the person hears about it. */
export const AUTO_SAVE_RETRIES = 3;

/** The service reconnected to the same architecture under new ids. Its queued edits go on under those. */
export function noteAutoSaveReconnected<T extends AutoSaveRequestBase>(state: AutoSaveQueueState<T>, from: string | undefined, to: string): AutoSaveQueueState<T> {
	if (!from || from === to || (!state.active && !state.pending.length)) {
		return state;
	}
	const { pending } = state.phase === 'preview' || state.phase === 'apply' ? noteAutoSaveFailed(state, true) : state;
	return { ...createAutoSaveQueueState<T>(), pending: pending.map(request => request.scopeKey === from ? { ...request, scopeKey: to } : request) };
}

type HoldingFinding = { readonly resourceId: string; readonly path?: string; readonly code?: string; readonly message: string };
/** One error of one field. Not its text: that can name another resource, so a rename would make an old error look new. */
export const findingKey = (finding: HoldingFinding): string => finding.resourceId + '\n' + (finding.path || finding.code || finding.message);

/**
 * The errors that hold a live save: only those the edit itself brought in. One that was there before the edit
 * is about something else, and holding the file for it would stop every later edit of that file.
 */
export function errorsFromEdit<T extends HoldingFinding>(errors: readonly T[], before: ReadonlySet<string>): T[] {
	return errors.filter(error => !before.has(findingKey(error)));
}
