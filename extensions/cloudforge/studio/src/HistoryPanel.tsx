/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { History, RotateCcw } from 'lucide-react';
import type { RecoveryHistoryItem } from './webviewBridge.ts';

export interface HistoryPanelState {
	readonly ok: boolean;
	readonly snapshots: readonly RecoveryHistoryItem[];
	readonly message?: string;
}

/**
 * Saved copies of the architecture's .tf files, newest first. A restore asks the host to confirm
 * and preview it; the current file is saved to history first, so a restore can be undone.
 */
export function HistoryPanel({ state, onRefresh, onRestore }: {
	readonly state: HistoryPanelState | null;
	readonly onRefresh: () => void;
	readonly onRestore: (snapshotId: string) => void;
}) {
	return (
		<section className="issues-panel history-panel" aria-label="History">
			<header className="history-panel-header">
				<h2><History size={14} aria-hidden="true" /> Saved copies</h2>
				<button type="button" className="quiet-button" onClick={onRefresh}>Refresh</button>
			</header>
			{!state && <p className="history-panel-note">Loading saved copies…</p>}
			{state && !state.ok && <p className="history-panel-note is-error">{state.message ?? 'Recovery history is unavailable.'}</p>}
			{state?.ok && state.snapshots.length === 0 && (
				<p className="history-panel-note">No saved copies yet. CloudForge keeps a copy of a file each time the canvas saves over it.</p>
			)}
			{state?.ok && state.snapshots.length > 0 && (
				<ol className="history-panel-list">
					{state.snapshots.map(snapshot => (
						<li key={snapshot.snapshotId} className="history-panel-item">
							<div className="history-panel-meta">
								<span className="history-panel-file">{snapshot.fileName}</span>
								<span className="history-panel-time">{new Date(snapshot.createdAt).toLocaleString()}</span>
								<span className="history-panel-size">{snapshot.bytes} bytes</span>
							</div>
							<button type="button" className="history-panel-restore" aria-label={`Restore ${snapshot.fileName} from ${new Date(snapshot.createdAt).toLocaleString()}`} onClick={() => onRestore(snapshot.snapshotId)}>
								<RotateCcw size={12}/><span>Restore</span>
							</button>
						</li>
					))}
				</ol>
			)}
		</section>
	);
}
