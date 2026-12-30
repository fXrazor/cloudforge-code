/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { ArrowUp, AtSign, Bot, Brain, ChevronDown, FileText, History, MousePointer2, PanelBottom, PanelRight, Plus, SquarePen, Square, X } from 'lucide-react';
import { agentNamed, isAgentTag, MAX_CANVAS_TAGS, mentionAt, mentionsFor, type CanvasTag, type StudioRequest, type StudioState } from '../../src/canvas/studioAi.ts';
import { ChatMeter } from './ChatMeter.tsx';
import { PROMPT } from './CommandBar.tsx';
import './studioAssistant.css';
import './askAi.css';

/** An element the chat is about. */
export interface ChatTag { readonly id: string; readonly tag: CanvasTag }
/** Something asked elsewhere on the canvas. Without `send` it waits in the message box. */
export interface ChatAsk { readonly text: string; readonly send: boolean }

interface Props {
	scope: string;
	selected: string;
	state?: StudioState;
	post: (message: StudioRequest) => void;
	close: () => void;
	/** Words typed elsewhere, ready to send. */
	start?: string;
	onQuickAdd: () => void;
	/** What the next message is about, and what is selected but not tagged yet. */
	tags: readonly ChatTag[];
	offered: readonly ChatTag[];
	onTag: (ids: readonly string[], on: boolean) => void;
	onShowTag: (id: string) => void;
	/** Everything on the canvas that "@" can add. */
	elements: () => readonly ChatTag[];
	ask?: ChatAsk;
	/** Called once `ask` was taken over. */
	onAsked: () => void;
	/** What the text can become without AI, shown under it. Nothing is drawn before a click. */
	offers?: (text: string, done: () => void) => ReactNode;
}

/** The longest message the host takes. Longer text can still be pasted, to add it without AI. */
const MAX_MESSAGE = 8000;
const PLACE = 'cloudforge.canvas.chatPlace';
const savedPlace = () => { try { return localStorage.getItem(PLACE) === 'side'; } catch { return false; } };

/** One message, drawn by the extension from escaped text. Only a message that changed is drawn again. */
const Part = memo(({ html }: { html: string }) => <div dangerouslySetInnerHTML={{ __html: html }}/>);

/** What the person chose or wrote on a question card. */
function answersOn(form: Element | null): Record<string, string | string[]> | undefined {
	if (!form) { return undefined; }
	const fields: Record<string, string | string[]> = {};
	for (const input of form.querySelectorAll<HTMLInputElement>('input[data-field]')) {
		const key = input.dataset.field!;
		const choice = input.type === 'radio' || input.type === 'checkbox';
		if (choice && !input.checked) { continue; }
		if (input.dataset.many === undefined) { fields[key] = input.value; } else { fields[key] = [...fields[key] ?? [], input.value]; }
	}
	return fields;
}

/** Studio AI on the canvas: a box where the bar was, or a panel at the side of the canvas. Both show the same conversation. */
export function StudioAssistant({ scope, selected, state, post, close, start = '', onQuickAdd, tags, offered, onTag, onShowTag, elements, ask, onAsked, offers }: Props) {
	const [history, setHistory] = useState(false);
	const [draft, setDraft] = useState(start);
	const [side, setSide] = useState(savedPlace);
	/** Written before the AI had started: it goes as soon as it can. */
	const [waiting, setWaiting] = useState(false);
	/** Asked elsewhere on the canvas, apart from what is being written here. */
	const [pending, setPending] = useState('');
	const root = useRef<HTMLDivElement>(null);
	const input = useRef<HTMLTextAreaElement>(null);
	const thread = useRef<HTMLDivElement>(null);
	const historyButton = useRef<HTMLButtonElement>(null);
	/** Documents added with "@". They go with one message, because their whole text does. */
	const [added, setAdded] = useState<readonly CanvasTag[]>([]);
	const [caret, setCaret] = useState(0); const [pick, setPick] = useState(0); const [dismissed, setDismissed] = useState(-1);
	const mention = mentionAt(draft, caret); const looking = mention && mention.from !== dismissed && !agentNamed(state?.mentions ?? [], mention.words) ? mention : undefined; const isLooking = !!looking;
	useEffect(() => { if (isLooking) { post({ type: 'studioRequest', scope, action: 'mentions', value: '', version: state?.version ?? 0 }); } }, [isLooking, scope]);
	useEffect(() => { setPick(0); }, [looking?.words]);
	const onCanvas = looking ? elements() : []; const full = tags.length + added.length >= MAX_CANVAS_TAGS;
	const choices = !looking || full ? [] : mentionsFor([...state?.mentions ?? [], ...onCanvas.map(item => item.tag)].filter(tag => !added.some(item => item.ref === tag.ref) && !tags.some(item => item.tag.ref === tag.ref)), looking.words);
	const choose = (tag: CanvasTag) => {
		const element = onCanvas.find(item => item.tag === tag); if (element) { onTag([element.id], true); } else if (!isAgentTag(tag)) { setAdded(now => [...now, tag]); }
		const start = looking!.from; const name = isAgentTag(tag) ? `@${tag.name} ` : ''; const from = start + name.length; setDraft(draft.slice(0, start) + name + draft.slice(caret)); setCaret(from); requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(from, from); });
	};
	const send = (action: string, value = '') => { const all = [...tags.map(item => item.tag), ...added]; post({ type: 'studioRequest', scope, action, value, version: state?.version ?? 0, ...(action === 'send' && all.length ? { tags: all.slice(0, MAX_CANVAS_TAGS) } : {}) }); if (action === 'send') { setAdded([]); } };
	useEffect(() => { post({ type: 'studioRequest', scope, action: 'open', value: selected, version: 0 }); }, [post, scope, selected]);
	useEffect(() => () => post({ type: 'studioRequest', scope, action: 'close', value: '', version: 0 }), [post, scope]);
	/** Follows the conversation, unless the person scrolled up to read. */
	const atEnd = useRef(true);
	useEffect(() => {
		if (thread.current && (!state?.chatting || atEnd.current)) { thread.current.scrollTop = state?.chatting ? thread.current.scrollHeight : 0; }
	}, [state?.html, state?.parts, state?.chatting, side]);
	useEffect(() => { const box = input.current; if (box) { box.focus(); box.setSelectionRange(box.value.length, box.value.length); } }, []);
	useLayoutEffect(() => { const box = input.current; if (box) { box.style.height = '0'; box.style.height = Math.min(160, box.scrollHeight) + 'px'; } }, [draft, side]);
	// An empty box gives way to the canvas. A conversation, the side panel and unsent words stay.
	const blank = !side && !history && !draft.trim() && !pending && !tags.length && !added.length && !state?.busy && (!state || !!state.parts?.every(part => part.key === 'empty'));
	const shut = useRef(close); shut.current = close;
	useEffect(() => {
		if (!blank) { return undefined; }
		const away = (event: PointerEvent) => { if (event.target instanceof Element && event.target.closest('.canvas') && !root.current?.contains(event.target)) { shut.current(); } };
		document.addEventListener('pointerdown', away, true);
		return () => document.removeEventListener('pointerdown', away, true);
	}, [blank]);
	const tooLong = draft.trim().length > MAX_MESSAGE;
	const submit = () => {
		if (!draft.trim() || tooLong || state?.busy && !state.parts) { return; }
		if (!state?.canSend) { setWaiting(true); return; }
		atEnd.current = true;
		send('send', draft.trim());
		setDraft(''); setWaiting(false);
	};
	useEffect(() => { if (waiting && state?.canSend) { submit(); } }, [waiting, state?.canSend]);
	useEffect(() => {
		if (!ask) { return; }
		if (ask.send) { setPending(ask.text); } else if (ask.text) { setDraft(now => now.trim() ? now.trimEnd() + '\n' + ask.text : ask.text); setWaiting(false); }
		input.current?.focus(); onAsked();
	}, [ask]);
	useEffect(() => {
		if (!pending || !state?.canSend || state.busy && !state.parts) { return; }
		atEnd.current = true; send('send', pending); setPending('');
	}, [pending, state?.canSend, state?.busy]);
	const write = (text: string) => { setDraft(text); setWaiting(false); };
	const press = (e: MouseEvent) => {
		const button = (e.target as Element).closest<HTMLElement>('[data-action]');
		if (!button) { return; }
		e.preventDefault();
		const { action = '', id = '', text, answer } = button.dataset;
		if (action === 'suggest') { write(text ?? ''); input.current?.focus(); return; }
		if (action === 'stop') { send('stop'); return; }
		const fields = action === 'question' ? answersOn(button.closest('[data-form]')) : undefined;
		post({ type: 'studioRequest', scope, action, value: id, version: state?.version ?? 0, ...(answer === undefined ? {} : { answer }), ...(fields ? { fields } : {}) });
	};
	const hideHistory = () => { setHistory(false); historyButton.current?.focus(); };
	const place = () => { const next = !side; setSide(next); try { localStorage.setItem(PLACE, next ? 'side' : 'box'); } catch { /* only for this time */ } };
	return <div ref={root} className={'studio-assistant ' + (side ? 'is-side' : 'is-box')} role="region" aria-label="Studio AI" onPaste={e => e.stopPropagation()}
		onKeyDown={e => {
			e.stopPropagation();
			if (e.key === 'Escape' && !e.nativeEvent.isComposing) { if (history) { hideHistory(); } else { close(); } }
		}}>
		<div className="sa-row sa-head">
			<strong><Brain size={17} aria-hidden="true"/> Studio AI</strong>
			{state?.parts && <button title="New chat" aria-label="New chat" disabled={state.busy} onClick={() => send('new')}><SquarePen size={16}/></button>}
			<button ref={historyButton} title="Chat history" aria-label="Chat history" aria-expanded={state?.parts ? undefined : history} onClick={() => { if (state?.parts) { send('history'); } else { setHistory(!history); } }}><History size={16}/></button>
			<button title={side ? 'Show as a small box' : 'Show as a side panel'} aria-label={side ? 'Show as a small box' : 'Show as a side panel'} onClick={place}>{side ? <PanelBottom size={16}/> : <PanelRight size={16}/>}</button>
			<button title="Close (Escape). The conversation is kept." aria-label="Close the chat" onClick={close}><X size={16}/></button>
		</div>
		{history && <aside aria-label="Conversation history">
			<div className="sa-row"><strong>History</strong><button aria-label="Close history" onClick={hideHistory}><X size={15}/></button></div>
			<small>Current architecture · this session</small>
			{!state?.chatting && <p>Choose “Ask about this architecture” to resume questions.</p>}
			{state?.history.length ? state.history.map(item => <button disabled={state.busy || !state.chatting} key={item.id} onClick={() => {
				send('guide-thread', item.id); setDraft(''); hideHistory();
			}}>{item.title}</button>) : state?.chatting && <p>Send your first question to start a conversation.</p>}
		</aside>}
		{/* Same escaped host renderer as AI Studio. Never interpolate provider output here. */}
		<div className="sa-thread" ref={thread} aria-live="polite" onClick={press} onScroll={e => { const at = e.currentTarget; atEnd.current = at.scrollHeight - at.scrollTop - at.clientHeight < 40; }}>
			{state?.parts ? state.parts.map(part => <Part key={part.key} html={part.html}/>) : <Part html={state?.html ?? '<p class="muted">Starting the AI. You can write already.</p>'}/>}
		</div>
		{(!state || state.parts || state.canSend || state.busy) && <div className="sa-input">
			{offers?.(draft, () => write(''))}
			{(tags.length > 0 || added.length > 0 || offered.length > 0) && <div className="sa-tags" role="group" aria-label="What the message is about">
				{tags.map(({ id, tag }) => <span key={id} className="sa-tag"><button type="button" title={'Show on the canvas · ' + tag.kind} onClick={() => onShowTag(id)}><AtSign size={12} aria-hidden="true"/><span className="sa-tag-name">{tag.name}</span></button>
					<button type="button" aria-label={'Remove ' + tag.name + ' from the message'} title="Remove" onClick={() => { onTag([id], false); input.current?.focus(); }}><X size={12}/></button></span>)}
				{added.map(tag => <span key={tag.ref} className="sa-tag" title={tag.kind}><span className="sa-tag-page"><FileText size={12} aria-hidden="true"/><span className="sa-tag-name">{tag.name}</span></span>
					<button type="button" aria-label={'Remove ' + tag.name + ' from the message'} title="Remove" onClick={() => { setAdded(now => now.filter(item => item !== tag)); input.current?.focus(); }}><X size={12}/></button></span>)}
				{offered.length > 0 && <button type="button" className="sa-tag-offer" title="Make the message about what is selected" onClick={() => { onTag(offered.map(item => item.id), true); input.current?.focus(); }}><Plus size={12} aria-hidden="true"/><span className="sa-tag-name">{offered.length === 1 ? offered[0].tag.name : `${offered.length} selected`}</span></button>}
			</div>}
			{pending && <small role="status">“{pending.length > 60 ? pending.slice(0, 59) + '…' : pending}” is sent as soon as the AI is ready.</small>}
			{(waiting || tooLong) && <small role="status">{tooLong ? 'Too long to send to the AI.' : 'It is sent as soon as the AI is ready.'}</small>}
			{looking && (choices.length > 0 || looking.words === '') && <div className="sa-mentions" role="listbox" id="sa-mentions" aria-label="Agents, pages, notes and elements">
				{choices.map((tag, index) => <button type="button" role="option" id={'sa-mention-' + index} aria-selected={index === pick} key={tag.ref} onPointerDown={e => e.preventDefault()} onPointerMove={() => setPick(index)} onClick={() => choose(tag)}>{onCanvas.some(item => item.tag === tag) ? <MousePointer2 size={14} aria-hidden="true"/> : isAgentTag(tag) ? <Bot size={14} aria-hidden="true"/> : <FileText size={14} aria-hidden="true"/>}<span>{tag.name}</span><small>{tag.kind}</small></button>)}
				{!choices.length && <p>{full ? `A message takes ${MAX_CANVAS_TAGS} of these.` : 'Nothing to add yet. Pages you write in Documents show here.'}</p>}
			</div>}
			<textarea ref={input} rows={1} aria-autocomplete="list" aria-controls={choices.length ? 'sa-mentions' : undefined} aria-activedescendant={choices.length ? 'sa-mention-' + pick : undefined} onSelect={e => setCaret(e.currentTarget.selectionStart)} aria-label="Message Studio AI" placeholder={PROMPT} value={draft} maxLength={200_000} onChange={e => { setCaret(e.target.selectionStart); setDismissed(-1); write(e.target.value); }}
				onKeyDown={e => {
					if (choices.length && !e.nativeEvent.isComposing) {
						if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setPick((pick + (e.key === 'ArrowDown' ? 1 : choices.length - 1)) % choices.length); return; }
						if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(choices[Math.min(pick, choices.length - 1)]); return; }
					}
					if (looking && e.key === 'Escape') { e.stopPropagation(); setDismissed(looking.from); return; }
					if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}/>
			<div className="sa-row">
				<button aria-label="Quick add" title="Quick add one resource or shape" onClick={onQuickAdd}><Plus size={16}/></button>
				{state && <button className="sa-model" title="Choose a model, or connect OpenRouter and others" disabled={state.busy} onClick={() => send('chooseModel')}>
					<span>{state.models.find(m => m.value === state.modelKey)?.label ?? (state.models.length ? 'Choose a model' : 'Connect a model')}</span><ChevronDown size={13} aria-hidden="true"/>
				</button>}
				{state?.context && <ChatMeter fill={state.context} busy={state.busy} show={() => send('showContext')} compact={() => send('compactChat')} fresh={() => send('new')}/>}
				{state?.busy ? <button aria-label="Stop" title="Stop" onClick={() => send('stop')}><Square size={15}/></button> :
					<button className="primary" aria-label="Send" title="Send (Enter)" disabled={!draft.trim() || tooLong} onClick={submit}><ArrowUp size={17}/></button>}
			</div>
		</div>}
	</div>;
}
