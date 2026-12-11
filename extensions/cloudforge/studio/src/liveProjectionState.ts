/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pure live editor-buffer projection state machine, provenance labels, and secret-free banner
// copy helpers (M3 T07-T08). Zero React/DOM imports.

import type { HostLiveBufferDiagnostic, HostLiveProjectionPayload } from './webviewBridge.ts';

export type LiveProjectionStatus = 'saved' | 'live' | 'partial' | 'invalid-stale' | 'stale' | 'unavailable';

export interface InvalidBufferEntry {
	readonly relativePath: string;
	readonly documentVersion?: number;
}

export interface LiveProjectionState {
	readonly status: LiveProjectionStatus;
	readonly diskSourceRevision?: string;
	readonly ephemeralSnapshotKey?: string;
	readonly lastValidSnapshotKey?: string;
	readonly generation: number;
	readonly dirtyFiles: readonly string[];
	readonly invalidFiles: readonly InvalidBufferEntry[];
	readonly omittedFiles: readonly { readonly relativePath: string; readonly reason: string }[];
	readonly diagnostics: readonly HostLiveBufferDiagnostic[];
	readonly incomplete: boolean;
	readonly reason?: string;
}

export type LiveProjectionEvent =
	| { readonly type: 'reset'; readonly diskSourceRevision?: string }
	| { readonly type: 'incoming'; readonly payload: HostLiveProjectionPayload };

export function initialLiveProjectionState(diskSourceRevision?: string): LiveProjectionState {
	return {
		status: 'saved',
		...(diskSourceRevision ? { diskSourceRevision } : {}),
		generation: 0,
		dirtyFiles: [],
		invalidFiles: [],
		omittedFiles: [],
		diagnostics: [],
		incomplete: false,
	};
}

export function reduceLiveProjectionState(prev: LiveProjectionState, event: LiveProjectionEvent): LiveProjectionState {
	if (event.type === 'reset') {
		return initialLiveProjectionState(event.diskSourceRevision);
	}
	const { payload } = event;
	if (payload.status !== 'saved' && payload.generation < prev.generation) {
		return prev;
	}

	if (payload.status === 'saved') {
		return initialLiveProjectionState(payload.diskSourceRevision);
	}

	if (payload.status === 'live' || payload.status === 'partial') {
		const validKey = payload.ephemeralSnapshotKey ?? prev.lastValidSnapshotKey;
		return {
			status: payload.status,
			diskSourceRevision: payload.diskSourceRevision,
			ephemeralSnapshotKey: payload.ephemeralSnapshotKey,
			lastValidSnapshotKey: validKey,
			generation: payload.generation,
			dirtyFiles: payload.dirtyFiles,
			invalidFiles: [],
			omittedFiles: payload.omittedFiles,
			diagnostics: payload.diagnostics,
			incomplete: payload.incomplete,
		};
	}

	if (payload.status === 'invalid') {
		const invalidFiles: InvalidBufferEntry[] = payload.fileStates
			.filter(entry => entry.parseStatus === 'invalid')
			.map(entry => ({
				relativePath: entry.relativePath,
				...(entry.documentVersion !== undefined ? { documentVersion: entry.documentVersion } : {}),
			}));
		return {
			status: 'invalid-stale',
			diskSourceRevision: payload.diskSourceRevision,
			ephemeralSnapshotKey: payload.ephemeralSnapshotKey,
			lastValidSnapshotKey: prev.lastValidSnapshotKey,
			generation: payload.generation,
			dirtyFiles: payload.dirtyFiles,
			invalidFiles,
			omittedFiles: payload.omittedFiles,
			diagnostics: payload.diagnostics,
			incomplete: payload.incomplete,
		};
	}

	if (payload.status === 'stale') {
		return {
			status: 'stale',
			diskSourceRevision: payload.diskSourceRevision,
			ephemeralSnapshotKey: prev.ephemeralSnapshotKey,
			lastValidSnapshotKey: prev.lastValidSnapshotKey,
			generation: payload.generation,
			dirtyFiles: payload.dirtyFiles,
			invalidFiles: prev.invalidFiles,
			omittedFiles: payload.omittedFiles,
			diagnostics: prev.diagnostics,
			incomplete: payload.incomplete,
			reason: payload.reason,
		};
	}

	return {
		status: 'unavailable',
		diskSourceRevision: payload.diskSourceRevision,
		ephemeralSnapshotKey: prev.ephemeralSnapshotKey,
		lastValidSnapshotKey: prev.lastValidSnapshotKey,
		generation: payload.generation,
		dirtyFiles: payload.dirtyFiles,
		invalidFiles: prev.invalidFiles,
		omittedFiles: payload.omittedFiles,
		diagnostics: prev.diagnostics,
		incomplete: payload.incomplete,
		reason: payload.reason,
	};
}

export function formatLiveProjectionPillSuffix(state: LiveProjectionState): string | undefined {
	switch (state.status) {
		case 'saved':
			return undefined;
		case 'live':
			return 'Live unsaved';
		case 'partial':
			return state.incomplete ? 'Partial live (incomplete)' : 'Partial live';
		case 'invalid-stale':
			return 'Stale · syntax error';
		case 'stale':
			return 'Stale · refreshing';
		case 'unavailable':
			return 'Live sync unavailable';
	}
}

export function formatLiveProjectionBanner(state: LiveProjectionState): { readonly tone: 'error' | 'warning'; readonly text: string } | undefined {
	if (state.status === 'invalid-stale') {
		const listed = state.invalidFiles
			.slice(0, 3)
			.map(item => `${item.relativePath}${item.documentVersion !== undefined ? ` (v${item.documentVersion})` : ''}`);
		const target = listed.length > 0
			? listed.join(', ') + (state.invalidFiles.length > 3 ? ` (+${state.invalidFiles.length - 3} more)` : '')
			: state.diagnostics[0]?.file
				? `${state.diagnostics[0].file}${state.diagnostics[0].documentVersion !== undefined ? ` (v${state.diagnostics[0].documentVersion})` : ''}`
				: 'an open buffer';
		return {
			tone: 'error',
			text: `Showing last valid projection — syntax error in ${target}. Fix in editor to resume live sync.`,
		};
	}
	if (state.status === 'stale') {
		return {
			tone: 'warning',
			text: state.reason ?? 'Workspace files changed on disk while projecting unsaved buffers. Refresh to sync.',
		};
	}
	if (state.status === 'unavailable') {
		return {
			tone: 'warning',
			text: state.reason
				? `Live buffer projection unavailable (${state.reason}). Showing last saved or valid view.`
				: 'Live buffer projection unavailable. Showing last saved or valid view.',
		};
	}
	if (state.status === 'partial' && state.incomplete) {
		const count = state.omittedFiles.length;
		const detail = count > 0 ? `${count} omitted ${count === 1 ? 'file' : 'files'}` : 'source limits reached';
		return {
			tone: 'warning',
			text: `Live projection is incomplete (${detail}). Some open buffers were omitted from parsing.`,
		};
	}
	return undefined;
}
