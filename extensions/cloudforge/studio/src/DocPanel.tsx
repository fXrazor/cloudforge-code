/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { lazy, Suspense, useState, type Dispatch } from 'react';
import { BookPlus, FileCode2, FileSymlink, FileText, LocateFixed, LockKeyhole, Maximize2, Minimize2, PencilLine, SquareArrowOutUpRight, Trash2, X } from 'lucide-react';
import type { Action, BoardItem, Resource } from './model.ts';
import { docKindIds, docKinds, docLimit, type DocKind } from './elementDocs.ts';
import { resourceDefinition } from './fixture.ts';
import { usePageDraft } from './pageDraft.ts';
import { PageBacklinks } from './PageBacklinks.tsx';
import type { PageHelp } from './pageAsker.ts';
import { projectPage, type PageElement, type ProjectPage } from './pageLinks.ts';
import { Markdown } from './Markdown.tsx';
import { usePageState } from './projectPages.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { resourceTitle } from './resourceNaming.ts';

// The editor is only fetched once somebody opens a page.
export const PageEditor = lazy(() => import('./pageEditor/PageEditor.tsx'));
export const pageTemplates = docKindIds.filter(id => docKinds[id].body).map(id => ({ label: docKinds[id].card, body: docKinds[id].body }));

/** The page beside the canvas: the Markdown documentation of one element. */
export function DocPanel({ element, elements, backlinks, dispatch, onClose, onLocate, onOpenElement, onSend, onKeep, onOpenFile, help, onSplit, onDraw }: { /** A part of the page becomes a card of its own; gives back its id. */ onSplit?: (title: string, body: string) => Promise<string | undefined>; /** Draws the text of a diagram on the canvas. */ onDraw?: (text: string) => void; /** Opens the project page in a tab of its own. */ onOpenFile?: (file: string) => void; /** The writing help. */ help?: PageHelp; element: Resource | BoardItem; dispatch: Dispatch<Action>; onClose: () => void; onLocate: () => void;
	/** What a page can link to, and what following such a link does. */
	elements: readonly PageElement[]; onOpenElement: (ref: string) => void;
	/** The pages and boards that mention this element. */
	backlinks: readonly PageElement[]; onSend: () => void; /** Writes this page as a file of the project. */ onKeep?: (page: ProjectPage, element: string) => void }) {
	const { draft, setDraft, saved, kind, card, flush, write, remove } = usePageDraft(element, dispatch); const file = element.doc?.file; const state = usePageState(element.doc); const locked = state === 'gone' || state === 'long'; const resource = 'provider' in element ? element : undefined;
	const [source, setSource] = useState(false); const [wide, setWide] = useState(false); const title = resource ? elements.find(item => item.id === resource.id)?.title ?? resourceTitle(resource) : (element as BoardItem).text;
	return <aside className={'doc-panel nodrag nopan nowheel' + (wide ? ' is-wide' : '')} aria-label="Documentation" onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); onClose(); } }} onPaste={event => event.stopPropagation()}>
		<header>
			<div>{resource ? <strong title={title}>{title || 'Unnamed resource'}</strong> : <input key={title} aria-label="Title" className="doc-title" defaultValue={title} placeholder="Untitled" maxLength={200} disabled={locked} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.closest('.doc-panel')?.querySelector<HTMLElement>('.page-text, .doc-editor')?.focus(); } }} onBlur={event => { const next = event.target.value.trim(); if (next !== title) { dispatch({ type: 'canvas', command: { kind: 'doc', id: element.id, title: next } }); } }}/>}
				<small>{resource ? resourceDefinition(resource).label : card ? file ? docKinds[kind].label : 'Documentation card' : (element as BoardItem).kind === 'frame' ? 'Frame' : 'Drawing'}</small></div>
			<button type="button" aria-label={wide ? 'Make the page narrow' : 'Make the page wide'} title={wide ? 'Beside the canvas' : 'Over the canvas'} aria-pressed={wide} onClick={() => setWide(!wide)}>{wide ? <Minimize2 size={14}/> : <Maximize2 size={14}/>}</button>
			{onKeep && !file && <button type="button" aria-label="Keep as a project page" title="Make it a page of the project. The canvas goes on showing it." disabled={!draft.trim()} onClick={() => { flush(); onKeep(projectPage(kind, title.trim() || 'Untitled', draft, resource && resourceIdentity(resource)), element.id); }}><BookPlus size={14}/></button>}
			<button type="button" aria-label="Send this page encrypted" title="Send this page as an encrypted file" disabled={!draft.trim()} onClick={() => { flush(); onSend(); }}><LockKeyhole size={14}/></button>
			<button type="button" aria-label="Show on canvas" title="Show on canvas" onClick={onLocate}><LocateFixed size={15}/></button>
			<button type="button" aria-label="Close documentation" title="Close (Esc)" onClick={onClose}><X size={16}/></button>
		</header>
		{file && <div className={'doc-file' + (state === 'gone' ? ' is-gone' : '')}>
			<p>{state === 'gone' ? <><strong>This page was deleted from the project.</strong> This is the last text the canvas has of it.</> : state === 'long' ? <><strong>This page is too long to edit here.</strong> The canvas shows how it starts.</> : <><FileSymlink size={13} aria-hidden="true"/><span title={file}>{file}</span></>}</p>
			{state === 'gone' ? <>{onKeep && <button type="button" onClick={() => onKeep(projectPage(kind, title.trim() || 'Untitled', draft, resource && resourceIdentity(resource)), element.id)}>Make the page again</button>}<button type="button" onClick={() => dispatch({ type: 'canvas', command: { kind: 'doc', id: element.id, doc: { kind, body: saved }, unlink: true } })}>Keep as a note here</button></>
				: onOpenFile && <button type="button" onClick={() => { flush(); onOpenFile(file); }}><FileText size={13}/>Open in Documents</button>}
		</div>}
		{!locked && <div className="doc-bar">
			{!file && <select aria-label="Type of page" value={kind} onChange={event => { const next = event.target.value as DocKind; const fresh = !draft.trim() || draft === docKinds[kind].body; const body = fresh ? docKinds[next].body : draft; write(body, next); }}>{docKindIds.map(id => <option key={id} value={id}>{docKinds[id].card}</option>)}</select>}
			<div className="doc-mode" role="group" aria-label="How to write"><button type="button" aria-pressed={!source} onClick={() => { flush(); setSource(false); }}><PencilLine size={13}/>Page</button><button type="button" aria-pressed={source} onClick={() => setSource(true)}><FileCode2 size={13}/>Markdown</button></div>
			{/* Keeps its place while there is nothing to remove: saving on a click must not move the buttons beside it. */ !card && <button type="button" className="doc-remove" style={saved ? undefined : { visibility: 'hidden' }} aria-label={file ? 'Take the page off this element' : 'Remove documentation'} title={file ? 'Take it off this element. The page stays in the project documents.' : 'Remove documentation'} onClick={remove}><Trash2 size={14}/></button>}
		</div>}
		{locked ? <div className="doc-read"><Markdown text={saved}/></div> : source ? <textarea className="doc-editor" aria-label="Documentation in Markdown" autoFocus spellCheck maxLength={docLimit} value={draft} onChange={event => setDraft(event.target.value)} onBlur={flush}/>
			: <Suspense fallback={<div className="page-editor" aria-busy="true"/>}><PageEditor value={draft} onChange={setDraft} limit={docLimit} label={'Page of ' + (title || 'this element')} elements={elements} onOpenElement={onOpenElement} templates={pageTemplates} help={help} onDraw={onDraw} moves={onSplit && [{ label: 'To a card of its own', icon: <SquareArrowOutUpRight/>, go: onSplit }]}/></Suspense>}
		<PageBacklinks pages={backlinks} onOpen={onOpenElement}/>
		{!draft.trim() && !file && <div className="doc-starters"><span>Start from</span>{docKindIds.filter(id => id !== 'note' && id !== 'slo').map(id => <button key={id} type="button" onClick={() => write(docKinds[id].body, id)}>{docKinds[id].label}</button>)}</div>}
	</aside>;
}
