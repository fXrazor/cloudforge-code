/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Brain, History, Minus, Square, X } from 'lucide-react';
import type { StudioRequest, StudioState } from '../../src/canvas/studioAi.ts';
import './studioAssistant.css';

interface Props {
	scope: string;
	selected: string;
	state?: StudioState;
	post: (message: StudioRequest) => void;
	close: () => void;
	/** Words typed elsewhere, ready to send. */
	start?: string;
}

export function StudioAssistant({ scope, selected, state, post, close, start = '' }: Props) {
	const [history, setHistory] = useState(false);
	const [draft, setDraft] = useState(start);
	const [compact, setCompact] = useState(false);
	const input = useRef<HTMLTextAreaElement>(null);
	const thread = useRef<HTMLDivElement>(null);
	const historyButton = useRef<HTMLButtonElement>(null);
	const title = useRef<HTMLButtonElement>(null);
	const send = (action: string, value = '') => post({ type: 'studioRequest', scope, action, value, version: state?.version ?? 0 });
	useEffect(() => {
		post({ type: 'studioRequest', scope, action: 'open', value: selected, version: 0 });
		return () => post({ type: 'studioRequest', scope, action: 'close', value: '', version: 0 });
	}, [post, scope, selected]);
	useEffect(() => {
		if (thread.current) { thread.current.scrollTop = state?.chatting ? thread.current.scrollHeight : 0; }
		if (state?.canSend && !state.busy && !compact && document.activeElement === document.body) { input.current?.focus(); }
	}, [state?.html, state?.canSend, state?.busy, state?.chatting, compact]);
	useEffect(() => { title.current?.focus(); }, []);
	const submit = () => {
		if (!state?.canSend || state.busy || !draft.trim()) { return; }
		send('send', draft.trim());
		setDraft('');
	};
	const hideHistory = () => { setHistory(false); historyButton.current?.focus(); };
	return <div className="studio-assistant" role="region" aria-label="Architecture assistant"
		onKeyDown={e => {
			e.stopPropagation();
			if (e.key === 'Escape') { if (history) { hideHistory(); } else { close(); } }
		}}>
		{history && <aside aria-label="Conversation history">
			<div className="sa-row"><strong>History</strong><button aria-label="Close history" onClick={hideHistory}><X size={15}/></button></div>
			<small>Current architecture · this session</small>
			{!state?.chatting && <p>Choose “Ask about this architecture” to resume questions.</p>}
			{state?.history.length ? state.history.map(item => <button disabled={state.busy || !state.chatting} key={item.id} onClick={() => {
				send('guide-thread', item.id); setDraft(''); hideHistory();
			}}>{item.title}</button>) : state?.chatting && <p>Send your first question to start a conversation.</p>}
		</aside>}
		<div className="sa-dock">
			<div className="sa-row">
				<button ref={title} aria-expanded={!compact} title="Toggle Studio AI" onClick={() => setCompact(!compact)}><Brain size={18}/> Studio AI</button>
				{!!state?.models.length && <select aria-label="AI provider" value={state.modelKey ?? ''} disabled={state.busy} onChange={e => send('model', e.target.value)}>
					<option value="" disabled>Choose provider</option>
					{state.models.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
				</select>}
				<button ref={historyButton} title="Chat history" aria-label="Chat history" aria-expanded={history} onClick={() => setHistory(!history)}><History size={16}/></button>
				{!compact && <button title="Minimize" aria-label="Minimize assistant" onClick={() => { setCompact(true); title.current?.focus(); }}><Minus size={16}/></button>}
				<button title="Close (Escape)" aria-label="Close assistant" onClick={close}><X size={16}/></button>
			</div>
			{!compact && <>
				{/* Same escaped host renderer as AI Studio. Never interpolate provider output here. */}
				<div className="sa-thread" ref={thread} aria-live="polite" onClick={e => {
					const button = (e.target as Element).closest<HTMLButtonElement>('button[data-action]');
					if (!button) { return; }
					const { action, id, text } = button.dataset;
					if (action === 'suggest') { setDraft(text ?? ''); input.current?.focus(); }
					else if (action) { send(action, id); }
				}} dangerouslySetInnerHTML={{ __html: state?.html ?? 'Connecting to AI Studio…' }}/>
				{(state?.canSend || state?.busy) && <div className="sa-row sa-input">
					<textarea ref={input} rows={2} aria-label="Message Studio AI" placeholder={state.chatting ? 'Ask about your architecture…' : 'Describe your idea or answer here…'}
						value={draft} maxLength={8000} onChange={e => setDraft(e.target.value)}
						onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}/>
					{state.busy ? <button aria-label="Stop" onClick={() => send('stop')}><Square size={15}/></button> :
						<button className="primary" aria-label="Send" disabled={!draft.trim()} onClick={submit}><ArrowUp size={18}/></button>}
				</div>}
			</>}
		</div>
	</div>;
}
