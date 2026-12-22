/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef, useState, type Dispatch } from 'react';
import { Eye, LocateFixed, PencilLine, Trash2, X } from 'lucide-react';
import type { Action, BoardItem, Resource } from './model.ts';
import { docKindIds, docKinds, docLimit, type DocKind } from './elementDocs.ts';
import { resourceDefinition } from './fixture.ts';
import { Markdown } from './Markdown.tsx';

/** The page beside the canvas: the Markdown documentation of one element. */
export function DocPanel({ element, dispatch, onClose, onLocate }: { element: Resource | BoardItem; dispatch: Dispatch<Action>; onClose: () => void; onLocate: () => void }) {
	const saved = element.doc?.body ?? ''; const card = 'card' in element && !!element.card; const resource = 'provider' in element ? element : undefined;
	const [draft, setDraft] = useState(saved); const [reading, setReading] = useState(!!saved.trim());
	const kind = element.doc?.kind ?? 'note'; const title = resource ? resource.label || resource.name : (element as BoardItem).text;
	const now = useRef({ draft, saved, kind }); now.current = { draft, saved, kind };
	const save = (body: string, as: DocKind = kind) => { dispatch({ type: 'canvas', command: { kind: 'doc', id: element.id, doc: body.trim() || card ? { kind: as, body } : undefined } }); };
	// An undo, or a change made elsewhere, shows here too.
	const last = useRef(saved); useEffect(() => { if (saved !== last.current) { last.current = saved; setDraft(saved); } }, [saved]);
	useEffect(() => { if (draft === saved) { return undefined; } const timer = setTimeout(() => { last.current = draft; save(draft); }, 1200); return () => clearTimeout(timer); }, [draft, saved]);
	useEffect(() => () => { const { draft: body, saved: before } = now.current; if (body !== before) { save(body, now.current.kind); } }, []);
	const flush = () => { if (draft !== saved) { last.current = draft; save(draft); } };
	return <aside className="doc-panel nodrag nopan nowheel" aria-label="Documentation" onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); onClose(); } }} onPaste={event => event.stopPropagation()}>
		<header>
			<div>{resource ? <strong title={title}>{title || 'Unnamed resource'}</strong> : <input key={title} aria-label="Title" className="doc-title" defaultValue={title} placeholder="Untitled" maxLength={200} onKeyDown={event => { if (event.key === 'Enter') { event.currentTarget.blur(); } }} onBlur={event => { const next = event.target.value.trim(); if (next !== title) { dispatch({ type: 'canvas', command: { kind: 'doc', id: element.id, title: next } }); } }}/>}
				<small>{resource ? resourceDefinition(resource).label : card ? 'Documentation card' : (element as BoardItem).kind === 'frame' ? 'Frame' : 'Drawing'}</small></div>
			<button type="button" aria-label="Show on canvas" title="Show on canvas" onClick={onLocate}><LocateFixed size={15}/></button>
			<button type="button" aria-label="Close documentation" title="Close (Esc)" onClick={onClose}><X size={16}/></button>
		</header>
		<div className="doc-bar">
			<select aria-label="Type of page" value={kind} onChange={event => { const next = event.target.value as DocKind; const fresh = !draft.trim() || draft === docKinds[kind].body; const body = fresh ? docKinds[next].body : draft; last.current = body; setDraft(body); save(body, next); }}>{docKindIds.map(id => <option key={id} value={id}>{docKinds[id].card}</option>)}</select>
			<div className="doc-mode" role="group" aria-label="Read or edit"><button type="button" aria-pressed={!reading} onClick={() => setReading(false)}><PencilLine size={13}/>Edit</button><button type="button" aria-pressed={reading} onClick={() => { flush(); setReading(true); }}><Eye size={13}/>Read</button></div>
			{!card && !!saved && <button type="button" className="doc-remove" aria-label="Remove documentation" title="Remove documentation" onClick={() => { last.current = ''; setDraft(''); save(''); setReading(false); }}><Trash2 size={14}/></button>}
		</div>
		{reading
			? <div className="doc-body" onDoubleClick={() => setReading(false)}>{draft.trim() ? <Markdown text={draft} onTask={(line, done) => { const lines = draft.split('\n'); lines[line] = lines[line].replace(/\[[ xX]\]/, done ? '[x]' : '[ ]'); const body = lines.join('\n'); last.current = body; setDraft(body); save(body); }}/> : <p className="doc-empty">Nothing written yet.</p>}</div>
			: <textarea className="doc-editor" aria-label="Documentation in Markdown" autoFocus spellCheck maxLength={docLimit} value={draft} placeholder={'Write in Markdown.\n\n# Heading\n- [ ] A step to tick\n**bold**, `code`, [link](https://…)'} onChange={event => setDraft(event.target.value)} onBlur={flush}/>}
		{!reading && !draft.trim() && <div className="doc-starters"><span>Start from</span>{docKindIds.filter(id => id !== 'note' && id !== 'slo').map(id => <button key={id} type="button" onClick={() => { const { body } = docKinds[id]; last.current = body; setDraft(body); save(body, id); }}>{docKinds[id].label}</button>)}</div>}
	</aside>;
}
