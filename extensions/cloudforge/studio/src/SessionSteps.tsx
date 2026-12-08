/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useState } from 'react';
import type { SessionStepRow } from './stepLabels.ts';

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
export function SessionSteps({ rows, onJump }: { readonly rows: readonly SessionStepRow[]; readonly onJump: (index: number) => void }) {
	const [all, setAll] = useState(false);
	const steps = rows.length - 1;
	const shown = all ? rows : rows.slice(0, SHOWN);
	return (
		<details className="session-steps" open>
			<summary>
				<span>Steps this session</span>
				<span className="session-steps-count">{steps === 0 ? 'none yet' : `${steps} ${steps === 1 ? 'step' : 'steps'}`}</span>
			</summary>
			<p className="session-steps-hint">Click a step to go back to it. Ctrl+Z and Ctrl+Y move one step. Not saved: the Restore Center keeps saved history.</p>
			<ol className="session-steps-list" aria-label="Canvas steps this session, newest first">
				{shown.map(row => (
					<li key={row.index}>
						<button
							type="button"
							className={`session-step ${row.state}`}
							aria-current={row.state === 'current' ? 'step' : undefined}
							title={row.state === 'current' ? 'The canvas now' : row.state === 'undone' ? 'Undone. Click to redo up to here.' : 'Click to go back to right after this step.'}
							onClick={() => row.state !== 'current' && onJump(row.index)}
						>
							<span className="session-step-dot" aria-hidden="true" />
							<span className="session-step-label">{row.label}</span>
							<span className="session-step-time">{row.state === 'current' ? 'Now' : clock(row.at)}</span>
						</button>
					</li>
				))}
			</ol>
			{rows.length > SHOWN && !all ? <button type="button" className="session-steps-more" onClick={() => setAll(true)}>Show all {steps} steps</button> : null}
		</details>
	);
}
