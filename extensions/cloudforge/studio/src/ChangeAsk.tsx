/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useId } from 'react';
import { Bot, Check, LoaderCircle, TriangleAlert, X } from 'lucide-react';
import type { ChangeAsks } from '../../src/canvas/studioAi.ts';
import './changeAsk.css';

/**
 * Asks about a change of an agent that did not go onto the canvas by itself. It stays until it is answered and never takes
 * the focus: the person may be in the middle of something, and the canvas can be used while it is there.
 */
export function ChangeAsk({ changes, onAnswer }: { changes: ChangeAsks['changes']; onAnswer: (action: 'changeApply' | 'changeDiscard' | 'changeShow' | 'changeLater', id: string) => void }) {
	const title = useId();
	const change = changes[0];
	if (!change) { return null; }
	const { id, agent = 'The AI', colour, summary, warning, busy } = change;
	return <section className="change-ask nopan nowheel" role="dialog" aria-modal="false" aria-labelledby={title} key={id}>
		<header>
			<Bot size={16} aria-hidden="true"/><span className={'change-ask-agent' + (colour === undefined ? '' : ' colour-' + colour)}>{agent}</span><span>asks</span>
			{changes.length > 1 && <span className="change-ask-count">1 of {changes.length}</span>}
			<button type="button" className="change-ask-later" aria-label="Ask me later" title="Ask me later" disabled={busy} onClick={() => onAnswer('changeLater', id)}><X size={15} aria-hidden="true"/></button>
		</header>
		<h2 id={title}>Put “{change.title}” on the canvas?</h2>
		{summary && summary !== change.title && <p>{summary}</p>}
		{warning && <p className="change-ask-warning"><TriangleAlert size={15} aria-hidden="true"/><span>{warning}</span></p>}
		<footer>
			<button type="button" className="primary" disabled={busy} onClick={() => onAnswer('changeApply', id)}>{busy ? <LoaderCircle size={15} className="change-ask-spin" aria-hidden="true"/> : <Check size={15} aria-hidden="true"/>} {busy ? 'Working…' : 'Apply'}</button>
			<button type="button" disabled={busy} onClick={() => onAnswer('changeShow', id)}>See the change</button>
			<button type="button" disabled={busy} onClick={() => onAnswer('changeDiscard', id)}>Discard</button>
		</footer>
	</section>;
}
