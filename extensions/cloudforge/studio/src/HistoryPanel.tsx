/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { History, RotateCcw } from 'lucide-react';
import { historyRows, type HistoryPanelState } from './historyPanelRows.ts';

export type { HistoryPanelState };

/**
 * The open architecture's saved steps, newest first. Undo asks the host to confirm
 * and reverts only that step. Ctrl+Z stays on unsaved canvas edits.
 */
export function HistoryPanel({ state, onRefresh, onUndo }: {
	readonly state: HistoryPanelState | null;
	readonly onRefresh: () => void;
	readonly onUndo: (stepId: string) => void;
}) {
	const rows = state?.ok ? historyRows(state) : [];
	return (
		<section className="issues-panel history-panel" aria-label="History">
			<header className="history-panel-header">
				<h2><History size={14} aria-hidden="true" /> History</h2>
				<button type="button" className="quiet-button" onClick={onRefresh}>Refresh</button>
			</header>
			<p className="history-panel-note">Click a step to undo that change. Your other steps stay.</p>
			{!state && <p className="history-panel-note">Loading history…</p>}
			{state && !state.ok && <p className="history-panel-note is-error">{state.message ?? 'History is unavailable.'}</p>}
			{state?.ok && rows.length === 0 && (
				<p className="history-panel-note">No saved steps yet. A canvas save or a template add shows up here.</p>
			)}
			{rows.length > 0 && (
				<ol className="history-panel-list">
					{rows.map(step => (
						<li key={step.id} className="history-panel-item">
							<div className="history-panel-meta">
								<span className="history-panel-file">{step.label}</span>
								<span className="history-panel-size">{step.detail}</span>
								<span className="history-panel-time">{new Date(step.at).toLocaleString()}</span>
							</div>
							<button type="button" className="history-panel-restore" aria-label={`Undo ${step.label}`} onClick={() => onUndo(step.id)}>
								<RotateCcw size={12}/><span>Undo</span>
							</button>
						</li>
					))}
				</ol>
			)}
		</section>
	);
}
