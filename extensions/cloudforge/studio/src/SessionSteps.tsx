/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useState } from 'react';
import { Pin, X } from 'lucide-react';
import type { SessionPin, SessionStepRow } from './stepLabels.ts';

const SHOWN = 40;

function clock(at: number): string {
	return at ? new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
}

/**
 * Photoshop-style step list for this canvas session: every move, resize, drawing and edit, newest
 * first. Clicking a step goes back (or forward) to the canvas right after it; nothing is saved or
 * lost until the next edit, which drops the undone steps, as Undo does. Saved history stays in
 * the Restore Center.
 */
export function SessionSteps({ rows, onJump, pins = [], onPin, onOpenPin, onUnpin }: {
	readonly rows: readonly SessionStepRow[];
	readonly onJump: (index: number) => void;
	readonly pins?: readonly SessionPin[];
	readonly onPin?: (index: number) => void;
	readonly onOpenPin?: (pin: SessionPin) => void;
	readonly onUnpin?: (id: string) => void;
}) {
	const [all, setAll] = useState(false);
	const steps = Math.max(0, rows.length - 1);
	const currentIndex = rows.findIndex(row => row.state === 'current');
	const start = Math.min(Math.max(0, currentIndex - Math.floor(SHOWN / 2)), Math.max(0, rows.length - SHOWN));
	const shown = all ? rows : rows.slice(start, start + SHOWN);
	return (
		<details className="session-steps" open>
			<summary className="history-section-head">
				<span className="history-section-title">This session</span>
				<span className="session-steps-count">{steps === 0 ? 'no steps yet' : `${steps} ${steps === 1 ? 'step' : 'steps'}`}{pins.length ? ` · ${pins.length} pinned` : ''}</span>
				{onPin && <button type="button" className="session-pin-now" onClick={event => { event.preventDefault(); onPin(rows.find(row => row.state === 'current')?.index ?? 0); }} title="Pin the canvas as it is now, so you can come back to it"><Pin size={12} aria-hidden="true"/><span>Pin</span></button>}
			</summary>
			<p className="session-steps-hint">Choose a step to move through this session. Steps and pins last until the canvas closes. Saved revisions appear below.</p>
			{pins.length > 0 && (
				<ol className="session-pins" aria-label="Pinned points, newest first">
					{pins.map((pin, number) => (
						<li key={pin.id} className="session-pin">
							<button type="button" className="session-pin-open" title="Bring the canvas back to this pin. This is one step, so Ctrl+Z undoes it." onClick={() => onOpenPin?.(pin)}>
								<Pin size={12} aria-hidden="true"/>
								<span className="session-step-label">Pin {pins.length - number}: {pin.label}</span>
								<span className="session-step-time">{clock(pin.at)}</span>
							</button>
							{onUnpin && <button type="button" className="session-pin-remove" aria-label={`Remove pin ${pins.length - number}`} title="Remove this pin" onClick={() => onUnpin(pin.id)}><X size={12} aria-hidden="true"/></button>}
						</li>
					))}
				</ol>
			)}
			<ol className="session-steps-list" aria-label="Canvas steps this session, newest first">
				{shown.map(row => (
					<li key={row.index} className="session-step-item">
						<button
							type="button"
							className={`session-step ${row.state}`}
							aria-current={row.state === 'current' ? 'step' : undefined}
							title={row.state === 'current' ? 'The canvas now' : row.state === 'undone' ? 'Undone. Click to redo up to here.' : 'Click to go back to right after this step.'}
							onClick={() => row.state !== 'current' && onJump(row.index)}
						>
							<span className="session-step-dot" aria-hidden="true" />
							<span className="session-step-label">{row.label}</span>
							<span className="session-step-time">{row.state === 'current' ? 'Now' : row.state === 'undone' ? 'Undone' : clock(row.at)}</span>
						</button>
						{onPin && <button type="button" className="session-step-pin" aria-label={`Pin ${row.label}`} title="Pin this point so you can come back to it" onClick={() => onPin(row.index)}><Pin size={12} aria-hidden="true"/></button>}
					</li>
				))}
			</ol>
			{rows.length > SHOWN && <button type="button" className="session-steps-more" aria-expanded={all} onClick={() => setAll(value => !value)}>{all ? 'Show fewer steps' : `Show all ${steps} steps`}</button>}
		</details>
	);
}
