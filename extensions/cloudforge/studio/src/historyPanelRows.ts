/*---------------------------------------------------------------------------------------------
 *  Rows for the inspector History tab.
 *--------------------------------------------------------------------------------------------*/

import type { RecoveryHistoryItem, RecoveryHistoryScope, RecoveryHistoryStep } from './webviewBridge.ts';

export interface HistoryPanelState {
	readonly ok: boolean;
	readonly snapshots: readonly RecoveryHistoryItem[];
	readonly steps?: readonly RecoveryHistoryStep[];
	readonly scope?: RecoveryHistoryScope;
	readonly message?: string;
}

/** The same steps the Timeline shows. A snapshot list is only a fallback. */
export function historyRows(state: HistoryPanelState): readonly RecoveryHistoryStep[] {
	if (state.steps) {
		return state.steps;
	}
	return state.snapshots.map(snapshot => ({
		id: snapshot.snapshotId,
		at: snapshot.createdAt,
		label: `Saved ${snapshot.fileName}`,
		detail: '1 file',
		added: [],
		changed: [snapshot.fileName],
	}));
}
