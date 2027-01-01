/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Braces, Camera, Code, Eraser, ExternalLink, Flag, LocateFixed, Move, Palette, PencilLine, Plus, Redo2, RotateCcw, Scaling, Search, Spline, Trash2, Type, Undo2, X, type LucideIcon } from 'lucide-react';
import { MAX_STEPS, type Architecture, type History } from './model.ts';
import { changeSummary, stepChanges, type StepChange } from './sessionChanges.ts';
import { architectureAt, MAX_SESSION_PINS, sessionStepRows, stepKind, type SessionPin, type StepKind } from './stepLabels.ts';

const ICONS: Record<StepKind, LucideIcon> = { start: Flag, add: Plus, remove: Trash2, move: Move, size: Scaling, line: Spline, style: Palette, text: Type, code: Code, variable: Braces, return: RotateCcw, edit: PencilLine };
const SHOWN_CHANGES = 30;

function clock(at: number, seconds = true): string {
	return at ? new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) }) : '';
}

function Changes({ changes, onShow }: { readonly changes: readonly StepChange[]; readonly onShow: (id: string) => void }) {
	return (
		<ul className="session-changes">
			{changes.slice(0, SHOWN_CHANGES).map((change, at) => (
				<li key={`${change.kind}${change.id}${at}`} data-kind={change.kind}>
					<div className="session-change-head">
						<span className="session-change-kind">{{ added: 'Added', removed: 'Removed', moved: 'Moved', changed: 'Changed' }[change.kind]}</span>
						<span className="session-change-title" title={change.title}>{change.title}</span>
						<span className="session-change-what">{change.what === change.title ? '' : change.what}</span>
						{change.id && <button type="button" className="session-icon-button" aria-label={`Show ${change.title} on the canvas`} title="Show it on the canvas" onClick={() => onShow(change.id)}><LocateFixed size={13} aria-hidden="true"/></button>}
					</div>
					{change.details.length > 0 && <dl>{change.details.map(detail => (
						<div key={detail.name}>
							<dt>{detail.name}</dt>
							<dd>{detail.before !== undefined && <del>{detail.before}</del>}{detail.after !== undefined ? <ins>{detail.after}</ins> : <span className="muted">taken out</span>}</dd>
						</div>
					))}</dl>}
				</li>
			))}
			{changes.length > SHOWN_CHANGES && <li className="session-changes-more">and {changes.length - SHOWN_CHANGES} more</li>}
		</ul>
	);
}

/**
 * The history of this canvas session, laid out like the History panel of Photoshop: snapshots on top,
 * every step below with the newest last, what a step changed, and the tools at the bottom. Choosing a
 * step moves the canvas there; the next edit drops the undone ones. It has no saved history on purpose:
 * that is the Restore Center, which the note at the bottom opens.
 */
export function SessionHistory({ history, savedStep, pins, onJump, onDrop, onClear, onPin, onOpenPin, onRenamePin, onUnpin, onShow, onOpenRestoreCenter }: {
	readonly history: History;
	/** The step that the files were last in step with; 0 is the start. Undefined when it is not in the list. */
	readonly savedStep: number | undefined;
	readonly pins: readonly SessionPin[];
	readonly onJump: (index: number) => void;
	readonly onDrop: (index: number) => void;
	readonly onClear: () => void;
	readonly onPin: (index: number) => void;
	readonly onOpenPin: (pin: SessionPin) => void;
	readonly onRenamePin: (id: string, label: string) => void;
	readonly onUnpin: (id: string) => void;
	readonly onShow: (id: string) => void;
	readonly onOpenRestoreCenter: () => void;
}) {
	const rows = useMemo(() => sessionStepRows(history).reverse(), [history]);
	const current = history.past.length;
	const last = rows.length - 1;
	const [query, setQuery] = useState('');
	/** The row with the keyboard, which the lower half describes. Follows the canvas until another is looked at. */
	const [looked, setLooked] = useState<number>();
	const [comparedPin, setComparedPin] = useState<string>();
	const [renaming, setRenaming] = useState<string>();
	const [clearing, setClearing] = useState(false);
	const list = useRef<HTMLOListElement>(null);
	const listName = useId();
	useEffect(() => { setLooked(undefined); setComparedPin(undefined); setClearing(false); }, [history]);
	useEffect(() => { list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }); }, [current, last]);

	const words = query.trim().toLowerCase();
	const shown = words ? rows.filter(row => row.label.toLowerCase().includes(words)) : rows;
	const described = Math.min(looked ?? current, last);
	const pin = pins.find(item => item.id === comparedPin);
	const changes = useMemo(() => {
		if (pin) { return stepChanges(pin.architecture, history.present); }
		const [before, after]: (Architecture | undefined)[] = [architectureAt(history, described - 1), architectureAt(history, described)];
		return before && after ? stepChanges(before, after) : [];
	}, [history, described, pin]);

	const focusRow = (index: number) => {
		setComparedPin(undefined);
		setLooked(index);
		list.current?.querySelector<HTMLElement>(`[data-step="${index}"]`)?.focus();
	};
	const onKeyDown = (event: React.KeyboardEvent) => {
		const at = shown.findIndex(row => row.index === described);
		const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: shown.length - 1 }[event.key];
		if (to !== undefined) {
			event.preventDefault();
			const row = shown[Math.max(0, Math.min(to, shown.length - 1))];
			if (row) { focusRow(row.index); }
		} else if (event.key === 'Delete' && described > 0) {
			event.preventDefault();
			onDrop(described);
		}
	};
	const tab = shown.some(row => row.index === described) ? described : shown[0]?.index;

	return (
		<section className="session-history" aria-label="Session history">
			<header className="session-history-head">
				<h2>Session history</h2>
				<span className="session-history-count">{last === 0 ? 'No steps yet' : `${last} ${last === 1 ? 'step' : 'steps'}`}{last >= MAX_STEPS ? ' (the most it keeps)' : ''}</span>
			</header>

			{pins.length > 0 && <ul className="session-snapshots" aria-label="Snapshots">
				{pins.map(item => (
					<li key={item.id} className={item.id === comparedPin ? 'is-compared' : undefined}>
						<button type="button" className="session-snapshot-open" title={`Bring the canvas back to this snapshot${item.after ? `, taken after “${item.after}”` : ''}. This is one step, so Ctrl+Z undoes it.`} aria-label={`Bring the canvas back to ${item.label}`} onClick={() => onOpenPin(item)}>
							{item.picture ? <img src={item.picture} alt=""/> : <span className="session-snapshot-empty"><Camera size={16} aria-hidden="true"/></span>}
						</button>
						{renaming === item.id
							? <input aria-label="Name of the snapshot" defaultValue={item.label} maxLength={60} autoFocus onFocus={event => event.currentTarget.select()} onBlur={event => { onRenamePin(item.id, event.currentTarget.value.trim() || item.label); setRenaming(undefined); }} onKeyDown={event => { if (event.key === 'Enter') { event.currentTarget.blur(); } else if (event.key === 'Escape') { event.currentTarget.value = item.label; event.currentTarget.blur(); } }}/>
							: <button type="button" className="session-snapshot-name" title="Rename this snapshot" onClick={() => setRenaming(item.id)}>{item.label}</button>}
						<div className="session-snapshot-foot">
							<time>{clock(item.at, false)}</time>
							<button type="button" aria-pressed={item.id === comparedPin} title="See what changed on the canvas since this snapshot" onClick={() => setComparedPin(id => id === item.id ? undefined : item.id)}>Compare</button>
							<button type="button" className="session-icon-button" aria-label={`Remove the snapshot ${item.label}`} title="Remove this snapshot" onClick={() => onUnpin(item.id)}><X size={12} aria-hidden="true"/></button>
						</div>
					</li>
				))}
			</ul>}

			{last > 8 && <label className="session-search"><Search size={13} aria-hidden="true"/><input type="search" value={query} placeholder="Find a step" aria-label="Find a step" onChange={event => setQuery(event.currentTarget.value)}/></label>}

			<span id={listName} className="sr-only">Steps of this session, oldest first. Up and Down look at a step, Enter moves the canvas there, Delete takes it back.</span>
			<ol ref={list} className="session-list" aria-labelledby={listName} onKeyDown={onKeyDown}>
				{shown.map(row => {
					const Icon = ICONS[stepKind(row.label)];
					return (
						<li key={row.index} className={`session-row is-${row.state}${row.index === described && !pin ? ' is-described' : ''}`}>
							<button type="button" data-step={row.index} tabIndex={row.index === tab ? 0 : -1} aria-current={row.state === 'current' ? 'step' : undefined}
								title={row.state === 'current' ? 'The canvas is here' : row.state === 'undone' ? 'Undone. Choose it to redo up to here.' : 'Go back to right after this step'}
								onFocus={() => { if (row.index !== described || comparedPin) { setLooked(row.index); setComparedPin(undefined); } }} onClick={() => { if (row.state !== 'current') { onJump(row.index); } }}>
								<Icon size={14} aria-hidden="true"/>
								<span className="session-row-label">{row.label}</span>
								{row.index === savedStep && <span className="session-row-saved" title="Your files match the canvas as it was right after this step">Saved</span>}
								<span className="session-row-time">{row.state === 'undone' ? 'Undone' : clock(row.at)}</span>
							</button>
							<button type="button" className="session-icon-button" tabIndex={-1} aria-label={`New snapshot from ${row.label}`} title="New snapshot from this step" onClick={() => onPin(row.index)}><Camera size={13} aria-hidden="true"/></button>
						</li>
					);
				})}
				{shown.length === 0 && <li className="session-list-empty">No step has “{query.trim()}” in its name.</li>}
			</ol>

			<section className="session-details" aria-live="polite" aria-label="What changed">
				<h3>{pin ? `Since ${pin.label}` : described === 0 ? 'Start of session' : rows[described]?.label}</h3>
				{!pin && described === 0
					? <p>{last === 0 ? 'Every move, resize, drawing and setting you change on the canvas becomes a step here. To undo blocks written to .tf files by an agent or outside the canvas, use the Restore Center below.' : last >= MAX_STEPS ? `Only the newest ${MAX_STEPS} steps are kept, so this is the canvas before the oldest of them.` : 'The start of this canvas session (blocks saved to .tf files by agents or outside edits stay in the files — roll them back in the Restore Center below).'}</p>
					: pin && changes.length === 0 ? <p>The canvas is the same as this snapshot.</p>
						: <><p>{changeSummary(changes)}</p><Changes changes={changes} onShow={onShow}/></>}
			</section>

			<div className="session-tools" role="toolbar" aria-label="Session history tools">
				<button type="button" aria-label="Step back" title="Step back (Ctrl+Z)" disabled={current === 0} onClick={() => onJump(current - 1)}><Undo2 size={15} aria-hidden="true"/></button>
				<button type="button" aria-label="Step forward" title="Step forward (Ctrl+Y)" disabled={current === last} onClick={() => onJump(current + 1)}><Redo2 size={15} aria-hidden="true"/></button>
				<span className="spacer"/>
				<button type="button" aria-label="New snapshot" title={pins.length >= MAX_SESSION_PINS ? `New snapshot of the canvas. The oldest of ${MAX_SESSION_PINS} goes.` : 'New snapshot of the canvas'} onClick={() => onPin(current)}><Camera size={15} aria-hidden="true"/></button>
				<button type="button" aria-label="Take back this step and the ones after it" title={described === 0 ? 'Choose a step to take back' : `Take back “${rows[described]?.label}” and every step after it. They leave the list.`} disabled={described === 0} onClick={() => onDrop(described)}><Trash2 size={15} aria-hidden="true"/></button>
				{clearing
					? <><button type="button" className="session-clear" autoFocus onClick={() => { onClear(); setClearing(false); }} onBlur={() => setClearing(false)}>Clear {last} {last === 1 ? 'step' : 'steps'}</button></>
					: <button type="button" aria-label="Clear the steps" title="Clear the steps. The canvas stays as it is, and you can no longer undo them." disabled={last === 0} onClick={() => setClearing(true)}><Eraser size={15} aria-hidden="true"/></button>}
			</div>

			<footer className="session-note">
				<p>These are the edits of this session only. They go when the canvas closes. For checkpoints, older versions and more ways to restore, use the Restore Center.</p>
				<button type="button" onClick={onOpenRestoreCenter}>Open Restore Center<ExternalLink size={12} aria-hidden="true"/></button>
			</footer>
		</section>
	);
}
