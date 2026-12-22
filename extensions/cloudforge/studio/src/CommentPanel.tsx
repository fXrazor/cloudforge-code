/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Check, CornerDownLeft, ExternalLink, Layers, LoaderCircle, LocateFixed, MessageSquare, Square, User, X } from 'lucide-react';
import { canvasQuestion, commentTarget } from './canvasAsk.ts';
import { applyEdits, elementName, providerOfType, typesIn, type EditResult, type EditSetup } from './canvasEdits.ts';
import { catalogueReady, loadCatalogue } from './catalogue.ts';
import { ensureTypes } from './cloudlab-core/catalog/index.ts';
import { resourceDefinition } from './fixture.ts';
import type { LiveSchemaMap } from './liveSchema.ts';
import type { Architecture } from './model.ts';
import type { PageElement } from './pageLinks.ts';
import type { HostCanvasComment } from './webviewBridge.ts';

/** A question on its way to the model. */
export interface CanvasAsking { readonly requestId: number; readonly target: string; readonly text: string; readonly again: boolean; readonly question: boolean }
export interface CanvasAnswered extends CanvasAsking { readonly id?: string; readonly problem?: string }

const starters = [{ label: 'Rename', text: 'Rename this to ' }, { label: 'Connect', text: 'Connect this to @' }, { label: 'Note', text: 'Add a sticky note beside this that says ' }, { label: 'Document', text: 'Write a short page about this' }, { label: 'Explain', text: 'What is this for, and what is missing?' }];

/** Loads what new resources in the edits need, then says so. */
function useTypes(edits: readonly unknown[]): boolean {
	const types = typesIn(edits).join(' '); const [ready, setReady] = useState('');
	useEffect(() => { if (!types) { return undefined; } let live = true; const list = types.split(' ');
		void Promise.allSettled([ensureTypes(list), ...[...new Set(list.map(providerOfType))].flatMap(provider => provider ? [loadCatalogue(provider)] : [])]).then(() => { if (live) { setReady(types); } }); return () => { live = false; };
	}, [types]);
	return !types || ready === types;
}

/** The comments of one element, with a box that sends to the linked model. What the model wants to change is listed, and applied only when asked. */
export function CommentPanel({ architecture, elementId, comments, model, asking, answered, elements, setup, schemas, onAsk, onAct, onChooseModel, onApply, onClose, onLocate }: {
	architecture: Architecture; elementId: string; comments: readonly HostCanvasComment[]; model?: string; asking?: CanvasAsking; answered?: CanvasAnswered; elements: readonly PageElement[];
	setup: Omit<EditSetup, 'target' | 'catalogue'>; schemas?: LiveSchemaMap;
	/** `prompt` is absent for a comment that is only kept. */
	onAsk: (ask: { target: string; text: string; prompt?: string; id?: string; again?: boolean }) => void;
	onAct: (action: 'open' | 'resolve' | 'dismiss' | 'stop', id: string) => void; onChooseModel: () => void; onApply: (result: EditResult, id: string) => void; onClose: () => void; onLocate: () => void;
}) {
	const [text, setText] = useState(''); const [mention, setMention] = useState<{ at: number; query: string; active: number }>(); const box = useRef<HTMLTextAreaElement>(null); const end = useRef<HTMLDivElement>(null);
	const target = commentTarget(architecture, elementId); const own = useMemo(() => comments.filter(item => item.target === target), [comments, target]); const current = own.at(-1);
	const mine = asking?.target === target; const last = answered?.target === target ? answered : undefined; const resource = architecture.resources.find(item => item.id === elementId); const name = elementName(architecture, elementId);
	useEffect(() => { box.current?.focus(); }, []);
	useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [own.length, current?.replies, mine]);
	const matches = useMemo(() => { if (!mention) { return []; } const query = mention.query.toLowerCase(); return elements.filter(item => item.id !== elementId && item.title.toLowerCase().includes(query)).sort((a, b) => Number(b.title.toLowerCase().startsWith(query)) - Number(a.title.toLowerCase().startsWith(query))).slice(0, 6); }, [mention, elements, elementId]);

	function typed(value: string, caret: number) { setText(value); const found = /(?:^|\s)@([^\n@]{0,40})$/.exec(value.slice(0, caret)); setMention(found ? { at: caret - found[1].length - 1, query: found[1], active: 0 } : undefined); }
	function pick(item: PageElement) { if (!mention) { return; } const before = text.slice(0, mention.at) + '@' + item.title + ' '; setText(before + text.slice(mention.at + 1 + mention.query.length).trimStart()); setMention(undefined); requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(before.length, before.length); }); }
	const history = (comment?: HostCanvasComment) => comment ? [{ author: comment.author, text: comment.text }, ...comment.thread ?? []] : [];
	function send(ask: boolean) {
		const wanted = text.trim(); if (!wanted || asking) { return; }
		onAsk({ target, text: wanted, id: current?.id, ...(ask ? { prompt: canvasQuestion(architecture, { target: elementId, text: wanted, thread: history(current), schemas }) } : {}) }); setText(''); setMention(undefined);
	}
	return <aside className="doc-panel comment-panel nodrag nopan nowheel" aria-label={'Comments on ' + name} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); if (mention && matches.length) { setMention(undefined); } else { onClose(); } } }}>
		<header>
			<div><strong title={name}>{name}</strong><small>{resource ? resourceDefinition(resource).label : 'Drawing'} · comments</small></div>
			<button type="button" aria-label="Show on canvas" title="Show on canvas" onClick={onLocate}><LocateFixed size={15}/></button>
			<button type="button" aria-label="Close comments" title="Close (Esc)" onClick={onClose}><X size={16}/></button>
		</header>
		<div className="comment-list">
			{!own.length && !mine && <div className="comment-empty"><MessageSquare size={22} aria-hidden="true"/><p>Write what should change here, in your own words. Type <kbd>@</kbd> to name another element. You see every change before it is made.</p>
				<div>{starters.map(item => <button key={item.label} type="button" onClick={() => { typed(item.text, item.text.length); requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(item.text.length, item.text.length); }); }}>{item.label}</button>)}</div></div>}
			{own.map(comment => <article key={comment.id} className="comment-thread">
				{history(comment).map((entry, index) => <div key={index} className={'comment-entry' + (entry.author === 'user' ? '' : ' is-model')}><b>{entry.author === 'user' ? <User size={12}/> : <Bot size={12}/>}{entry.author === 'user' ? 'You' : entry.author}</b><p>{entry.text}</p></div>)}
				{!!comment.edits?.length && !(mine && comment === current) && <Proposal architecture={architecture} elementId={elementId} edits={comment.edits} setup={setup} onApply={result => onApply(result, comment.id)} onDismiss={() => onAct('dismiss', comment.id)}
					onWrong={last && last.id === comment.id && !last.problem && !last.again && model && !asking ? problems => onAsk({ target, text: '', id: comment.id, again: true, prompt: canvasQuestion(architecture, { target: elementId, text: last.text, thread: history(comment), schemas, failed: { edits: comment.edits!, problems } }) }) : undefined}/>}
				{!(mine && comment === current) && <footer><button type="button" onClick={() => onAct('resolve', comment.id)}><Check size={12}/>Resolve</button><button type="button" onClick={() => onAct('open', comment.id)}><ExternalLink size={12}/>Open in AI Studio</button></footer>}
			</article>)}
			{mine && asking.question && <div className="comment-busy" role="status"><LoaderCircle size={14} className="comment-spin" aria-hidden="true"/>{asking.again ? 'Putting the changes right…' : (model ?? 'The model') + ' is working on it…'}<button type="button" onClick={() => onAct('stop', current?.id ?? 'c0')}><Square size={10}/>Stop</button></div>}
			{last?.problem && !mine && <p className="comment-problem" role="alert">{last.problem}</p>}
			<div ref={end}/>
		</div>
		<div className="comment-write">
			{mention && matches.length > 0 && <div className="comment-mentions" role="listbox" aria-label="Elements">{matches.map((item, index) => <button key={item.ref} type="button" role="option" aria-selected={index === mention.active} onPointerDown={event => { event.preventDefault(); pick(item); }}>{item.icon ? <img src={item.icon} alt=""/> : <Layers size={14}/>}<span>{item.title}</span><small>{item.type}</small></button>)}</div>}
			<textarea ref={box} aria-label="Comment" rows={3} maxLength={2000} value={text} placeholder={current ? 'Reply…' : 'Rename this, connect it to @…, ask something'} onChange={event => typed(event.target.value, event.target.selectionStart)} onBlur={() => setMention(undefined)}
				onKeyDown={event => {
					if (mention && matches.length && ['ArrowDown', 'ArrowUp', 'Enter', 'Tab'].includes(event.key)) { event.preventDefault(); if (event.key.startsWith('Arrow')) { setMention({ ...mention, active: (mention.active + (event.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length }); } else { pick(matches[mention.active]); } }
					else if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(!!model); }
				}}/>
			<div className="comment-actions"><button type="button" disabled={!text.trim() || !!asking} onClick={() => send(false)}>Only comment</button>
				{model ? <button type="button" className="comment-ask" disabled={!text.trim() || !!asking} onClick={() => send(true)}><CornerDownLeft size={13}/>Ask {model}</button> : <button type="button" className="comment-ask" onClick={onChooseModel}>Choose a model</button>}</div>
			<small className="comment-note">{model ? <>Sends your words, this element’s page, and the names, types and lines in the design to {model}. Setting values stay here. <button type="button" onClick={onChooseModel}>Change model</button></> : 'Choose who answers. Until then, comments are only kept.'}</small>
		</div>
	</aside>;
}

function Proposal({ architecture, elementId, edits, setup, onApply, onDismiss, onWrong }: { architecture: Architecture; elementId: string; edits: readonly unknown[]; setup: Omit<EditSetup, 'target' | 'catalogue'>; onApply: (result: EditResult) => void; onDismiss: () => void; /** Lets the model put its own mistakes right, once. */ onWrong?: (problems: readonly string[]) => void }) {
	const ready = useTypes(edits);
	const result = useMemo(() => ready ? applyEdits(architecture, edits, { ...setup, target: elementId, catalogue: type => { const provider = providerOfType(type); const entry = provider && catalogueReady(provider)?.entries.find(item => item.type === type && item.blockKind !== 'data'); return provider && entry ? { entry, provider } : undefined; } }) : undefined, [ready, architecture, edits, setup, elementId]);
	const asked = useRef(false); useEffect(() => { if (result?.problems.length && onWrong && !asked.current) { asked.current = true; onWrong(result.problems); } }, [result, onWrong]);
	if (!result) { return <div className="comment-busy" role="status"><LoaderCircle size={14} className="comment-spin" aria-hidden="true"/>Checking the changes…</div>; }
	const terraform = result.lines.some(line => line.terraform);
	return <section className="comment-proposal" aria-label="Proposed changes">
		<h4>{result.lines.length ? result.lines.length + (result.lines.length === 1 ? ' change' : ' changes') : 'No change can be made'}</h4>
		<ul>{result.lines.map((line, index) => <li key={index}>{line.text}{line.terraform && <em title="Also changes the Terraform code">Terraform</em>}</li>)}</ul>
		{result.problems.length > 0 && <ul className="comment-left-out" aria-label="Left out">{result.problems.map((problem, index) => <li key={index}>{problem}</li>)}</ul>}
		<div>{result.lines.length > 0 && <button type="button" className="comment-ask" onClick={() => onApply(result)}><Check size={13}/>Apply</button>}<button type="button" onClick={onDismiss}>Dismiss</button></div>
		{result.lines.length > 0 && <small>{terraform ? 'This changes the design and its Terraform code. Nothing is deployed, and Ctrl+Z takes it back.' : 'This only changes the drawing. Ctrl+Z takes it back.'}</small>}
	</section>;
}
