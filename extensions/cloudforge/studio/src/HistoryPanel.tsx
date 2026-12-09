/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useState } from 'react';
import { History, RotateCcw } from 'lucide-react';
import { historyGraph, liveForHistoryFile, type HistoryGraphNode } from './historyGraph.ts';
import { historyRows, type HistoryPanelState } from './historyPanelRows.ts';
import type { LiveProjectionState } from './liveProjectionState.ts';

export type { HistoryPanelState };

function rowTip(node: HistoryGraphNode): string {
	if (node.role === 'head') {
		return 'You are here. These are the current saved files. There is nothing to undo.';
	}
	if (node.role === 'live') {
		return node.tone === 'warning'
			? 'Unsaved editor text needs attention. This is not a restore point.'
			: 'Unsaved editor text. Saving the editor updates the canvas and does not add a step.';
	}
	return 'Select this step. Undo puts only this one back. Other steps stay.';
}

function fileTip(node: HistoryGraphNode, name: string): string {
	if (node.undoId && /^[0-9a-f]{32}$/.test(node.undoId)) {
		return `Compare ${name} in this revision with the current file. This does not change the file.`;
	}
	return node.undoId
		? `Compare the saved copy of ${name} with the current file. This does not change the file.`
		: `Open ${name}.`;
}

function chipsFor(node: HistoryGraphNode): readonly { readonly kind: string; readonly text: string }[] {
	if (node.role === 'head') {
		return [{ kind: 'head', text: 'HEAD' }];
	}
	if (node.role === 'live') {
		const chips = [{ kind: node.tone === 'warning' ? 'warn' : 'work', text: 'WIP' }];
		const count = node.changed?.length ?? 0;
		if (count > 0) {
			chips.push({ kind: 'changed', text: `~${count}` });
		}
		return chips;
	}
	const tag = node.tag ? [{ kind: `tag ${node.tag.toLowerCase()}`, text: node.tag }] : [];
	if (!node.badge) {
		return tag;
	}
	const created = /^\+(\d+)/.exec(node.badge);
	const changed = /~(\d+)/.exec(node.badge);
	const chips: { kind: string; text: string }[] = [];
	if (created) {
		chips.push({ kind: 'added', text: `+${created[1]}` });
	}
	if (changed) {
		chips.push({ kind: 'changed', text: `~${changed[1]}` });
	}
	// Restore Center steps carry who made them in the detail; it is not a count chip.
	if (chips.length === 0 && !(node.undoId && /^[0-9a-f]{32}$/.test(node.undoId))) {
		chips.push({ kind: 'changed', text: node.badge });
	}
	return [...tag, ...chips];
}

/**
 * Saved steps of the open architecture, newest at the top, with the time of each step.
 * Unsaved editor text is one open dot above the line. Undo reverts only that saved step.
 * Ctrl+Z stays on unsaved canvas edits and does not add a dot.
 */
export function HistoryPanel({ state, live, onRefresh, onUndo, onOpenFile, onOpenRestoreCenter }: {
	readonly state: HistoryPanelState | null;
	readonly live?: LiveProjectionState | null;
	readonly onRefresh: () => void;
	readonly onUndo: (stepId: string) => void;
	readonly onOpenFile?: (fileName: string, stepId?: string) => void;
	readonly onOpenRestoreCenter?: (revisionId?: string) => void;
}) {
	const revisions = state?.scope?.source === 'revisions';
	const nodes = state?.ok ? historyGraph(historyRows(state), liveForHistoryFile(live, state.scope?.fileName)) : [];
	const [picked, setPicked] = useState<string | undefined>();
	const selected = nodes.find(node => node.id === picked) ?? nodes.find(node => node.role === 'live') ?? nodes.find(node => node.role === 'step') ?? nodes[0];
	const scopeLabel = state?.scope ? `${state.scope.kind === 'file' ? 'File' : 'Architecture'} · ${state.scope.title}` : undefined;
	return (
		<section className="issues-panel history-panel" aria-label="History">
			<header className="history-panel-header">
				<h2><History size={14} aria-hidden="true" /> Saved history</h2>
			</header>
			{scopeLabel && <p className="history-panel-scope">{scopeLabel}</p>}
			<p className="history-panel-note">{state?.scope?.restore ?? 'Filled dots are canvas saves and templates. Undo puts that one back. The open dot is unsaved editor text. Saving the editor updates the canvas and does not add a dot.'}</p>
			<details className="history-guide">
				<summary>How restore works</summary>
				{revisions ? <ol>
					<li><b>Pick a saved step</b> in the list. Every canvas save, code save, layout change, AI change and template import is one step.</li>
					<li><b>Click a file</b> to compare that saved copy with the file on disk. Nothing changes.</li>
					<li><b>Click Restore…</b> at the bottom. The Restore Center opens the plan: choose Everything, Code only, Chosen files or Canvas only, and see every file it will change.</li>
					<li><b>Click Restore now</b> there. Your current files are saved as a checkpoint first, so Undo this restore brings them back.</li>
					<li>Save or discard unsaved canvas changes first. A restore never runs Terraform, never changes what is deployed, and never touches other architectures.</li>
				</ol> : <ul>
					<li>Select a step to read its time and files. Undo puts only that step back.</li>
					<li>Click a file on a saved step to compare the saved copy with the file on disk. The file stays as it is until you choose Undo.</li>
					<li>You are here and the dashed working-copy dot are not restore points.</li>
					<li>Ctrl+Z undoes unsaved canvas edits. After Undo, it starts from the restored files.</li>
					<li>History does not run Terraform and does not change what is deployed.</li>
				</ul>}
			</details>
			{!state && <p className="history-panel-note">Loading history…</p>}
			{state && !state.ok && <p className="history-panel-note is-error">{state.message ?? 'History is unavailable.'}</p>}
			{state?.ok && nodes.length === 0 && (
				<p className="history-panel-note">{state.scope?.kind === 'file' ? `No saved steps for ${state.scope.title} yet.` : 'No saved steps yet. A canvas save or a template add shows up here.'}</p>
			)}
			{nodes.length > 0 && (
				<>
					<ol className="history-graph">
						{nodes.map((node, index) => (
							<li key={node.id}>
								<button type="button" className="history-graph-row" title={rowTip(node)} data-role={node.role} data-tone={node.tone} aria-selected={node.id === selected?.id} onClick={() => setPicked(node.id)} onKeyDown={event => {
									if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
										return;
									}
									const next = nodes[index + (event.key === 'ArrowDown' ? 1 : -1)];
									if (!next) {
										return;
									}
									event.preventDefault();
									setPicked(next.id);
									const buttons = event.currentTarget.closest('ol')?.querySelectorAll('button');
									buttons?.[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
								}}>
									<span className="history-graph-lane" aria-hidden="true"><span className="history-graph-dot" /></span>
									<span className="history-graph-face">
										<span className="history-graph-label">{node.label}</span>
										<span className="history-graph-chips">{chipsFor(node).map(chip => <span key={chip.text} className={`history-chip ${chip.kind}`}>{chip.text}</span>)}</span>
										<span className="history-graph-rel">{node.relativeTime}</span>
									</span>
								</button>
							</li>
						))}
					</ol>
					{selected && (
						<aside className="history-detail" aria-live="polite">
							<h3>{selected.label}</h3>
							<p>{selected.detail}</p>
							{selected.absoluteTime && <time dateTime={selected.at !== undefined ? new Date(selected.at).toISOString() : undefined}>{selected.absoluteTime}</time>}
							{(selected.added?.length || selected.changed?.length) ? (
								<>
									<h4 className="history-files-title">Files</h4>
									<ul className="history-files">
										{selected.added?.map(name => <li key={`added-${name}`} data-kind="added">{onOpenFile ? <button type="button" className="history-file" title={fileTip(selected, name)} onClick={() => onOpenFile(name, selected.undoId)}><span>A</span>{name}</button> : <><span>A</span>{name}</>}</li>)}
										{selected.changed?.map(name => <li key={`changed-${name}`} data-kind="changed">{onOpenFile ? <button type="button" className="history-file" title={fileTip(selected, name)} onClick={() => onOpenFile(name, selected.undoId)}><span>M</span>{name}</button> : <><span>M</span>{name}</>}</li>)}
									</ul>
								</>
							) : null}
						</aside>
					)}
				</>
			)}
			<footer className="history-panel-footer">
				{selected?.undoId && revisions && (
					<button type="button" className="history-panel-restore primary" title="Open the restore plan for this revision. Nothing changes until you confirm. This does not run Terraform." aria-label={`Restore ${selected.label}`} onClick={() => { if (selected.undoId) { onUndo(selected.undoId); } }}>
						<RotateCcw size={12}/><span>Restore…</span>
					</button>
				)}
				{selected?.undoId && !revisions && (
					<button type="button" className="history-panel-restore primary" title="Put only this step back. Other steps stay. This does not run Terraform." aria-label={`Undo ${selected.label}`} onClick={() => { if (selected.undoId) { onUndo(selected.undoId); } }}>
						<RotateCcw size={12}/><span>Undo</span>
					</button>
				)}
				{onOpenRestoreCenter && <button type="button" className="history-panel-restore" title="Open the full revision graph, compare revisions and restore (Ctrl+Alt+H)." onClick={() => onOpenRestoreCenter(selected?.undoId && /^[0-9a-f]{32}$/.test(selected.undoId) ? selected.undoId : undefined)}>Restore Center</button>}
				<span className="history-panel-footer-spacer" />
				<button type="button" className="history-panel-restore" title="Reload the saved steps for this architecture." onClick={onRefresh}>Refresh</button>
			</footer>
		</section>
	);
}
