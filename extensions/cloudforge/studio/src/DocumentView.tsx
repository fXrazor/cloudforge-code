/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type Dispatch } from 'react';
import { BookOpen, Check, ClipboardCopy, Download, FilePenLine, FilePlus2, LockKeyhole, PanelRight, TriangleAlert, X } from 'lucide-react';
import type { Action, Architecture, BoardItem, Resource } from './model.ts';
import { PageEditor, pageTemplates } from './DocPanel.tsx';
import { docKindIds, docKinds, docLimit, documentMarkdown, documentSections, type DocKind, type DocSection } from './elementDocs.ts';
import { Markdown, OpenElement } from './Markdown.tsx';
import { PageBacklinks } from './PageBacklinks.tsx';
import { usePageDraft } from './pageDraft.ts';
import { pageBacklinks, pageElements, pageRef, type PageElement } from './pageLinks.ts';
import { LinkedPages } from './projectPages.ts';
import { documentSecrets, secretsText } from './pageSecrets.ts';

/** Puts the caret in the page once the editor has loaded. */
function FocusPage() { useEffect(() => { document.querySelector<HTMLElement>('.document-writing .page-text')?.focus({ preventScroll: true }); }, []); return null; }

/** One page, written where it is read. */
function PageInPlace({ element, elements, dispatch, onOpenElement, onDone, onBeside }: { element: Resource | BoardItem; elements: readonly PageElement[]; dispatch: Dispatch<Action>; onOpenElement: (ref: string) => void; onDone: () => void; onBeside: () => void }) {
	const { draft, setDraft, kind, write } = usePageDraft(element, dispatch); const drawing = 'provider' in element ? undefined : element; const name = drawing ? drawing.text.trim().split('\n')[0] : '';
	return <div className="document-writing" onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); onDone(); } }} onPaste={event => event.stopPropagation()}>
		<div className="document-writing-bar">
			{drawing?.card && <input key={name} aria-label="Title" className="doc-title" defaultValue={name} placeholder="Untitled" maxLength={200} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.closest('.document-writing')?.querySelector<HTMLElement>('.page-text')?.focus(); } }} onBlur={event => { const next = event.target.value.trim(); if (next !== name) { dispatch({ type: 'canvas', command: { kind: 'doc', id: element.id, title: next } }); } }}/>}
			{!element.doc?.file && <select aria-label="Type of page" value={kind} onChange={event => { const next = event.target.value as DocKind; write(!draft.trim() || draft === docKinds[kind].body ? docKinds[next].body : draft, next); }}>{docKindIds.map(id => <option key={id} value={id}>{docKinds[id].card}</option>)}</select>}
			<span className="spacer"/>
			<button type="button" aria-label="Write beside the canvas" title="Write beside the canvas instead" onClick={onBeside}><PanelRight size={14}/></button><button type="button" className="document-done" title="Done (Esc)" onClick={onDone}><Check size={14}/>Done</button>
		</div>
		<Suspense fallback={<div className="page-editor" aria-busy="true"/>}><PageEditor value={draft} onChange={setDraft} limit={docLimit} label={'Page of ' + (name || 'this element')} elements={elements} onOpenElement={onOpenElement} templates={pageTemplates}/><FocusPage/></Suspense>
	</div>;
}

/** The design as a document to read and to write: a table of contents from its frames and containers, and every page in order. */
export function DocumentView({ architecture, dispatch, onClose, onShow, onEdit, onNewPage, onSend, onDownload, onLink }: { /** Follows a link to a project page or a file. */ onLink?: (ref: string) => void; architecture: Architecture; dispatch: Dispatch<Action>; onClose: () => void; onShow: (id: string) => void;
	/** Opens the page beside the canvas; '' closes it. */
	onEdit: (id: string) => void; onNewPage: (kind: DocKind) => string | undefined; onSend: () => void; onDownload: (markdown: string) => void }) {
	const all = useMemo(() => documentSections(architecture), [architecture]); const [written, setWritten] = useState(false); const [copied, setCopied] = useState(false); const [writing, setWriting] = useState(''); const [plain, setPlain] = useState<'copy' | 'download'>();
	const sections = useMemo(() => { const keep = (list: readonly DocSection[]): DocSection[] => list.flatMap(item => { const children = keep(item.children); return children.length || item.doc?.body.trim() || item.id === writing ? [{ ...item, children }] : []; }); return written ? keep(all) : all; }, [all, written, writing]);
	const elements = useMemo(() => pageElements(architecture), [architecture]); const backlinks = useMemo(() => pageBacklinks(architecture), [architecture]); const byId = useMemo(() => new Map<string, Resource | BoardItem>([...architecture.resources, ...architecture.items].map(item => [item.id, item])), [architecture]); const secrets = useMemo(() => documentSecrets(all), [all]);
	const go = useCallback((id: string) => document.getElementById('doc-section-' + id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }), []);
	const write = (id: string) => { onEdit(''); setWriting(id); }; const fresh = useRef(''); useEffect(() => { if (fresh.current && writing === fresh.current) { fresh.current = ''; go(writing); } }, [writing, go]);
	// A link in the document leads to its place in the document; one to a plain drawing leads to the canvas.
	const follow = useCallback((ref: string) => { const element = elements.find(item => item.ref === ref); if (!element) { onLink?.(ref); return; } if (document.getElementById('doc-section-' + element.id)) { go(element.id); } else { onShow(element.id); } }, [elements, go, onShow, onLink]); const states = useContext(LinkedPages);
	const contents = (list: readonly DocSection[]) => <ul>{list.map(item => <li key={item.id}><button type="button" className={item.container ? 'is-section' : undefined} onClick={() => go(item.id)}>{item.title}{item.doc?.body.trim() && <i style={{ background: docKinds[item.doc.kind].colour }}/>}</button>{item.children.length > 0 && contents(item.children)}</li>)}</ul>;
	const pages = (list: readonly DocSection[], level: number) => list.map(item => { const Tag = ('h' + Math.min(6, level + 2)) as 'h2'; const element = byId.get(item.id); const here = writing === item.id && element; const edit = () => item.drawn || item.doc?.file && ['gone', 'long'].includes(states.get(item.doc.file) ?? '') ? onEdit(item.id) : write(item.id); return <section key={item.id} id={'doc-section-' + item.id} data-level={level}>
		<header><Tag><button type="button" title="Show on canvas" onClick={() => onShow(item.id)}>{item.title}</button></Tag><small>{item.type}</small>{!here && <button type="button" className="document-edit" aria-label={'Edit the page of ' + item.title} title={item.doc?.body.trim() ? 'Edit this page' : 'Write a page'} onClick={edit}><FilePenLine size={14}/></button>}</header>
		{here ? <PageInPlace key={item.id} element={element} elements={elements} dispatch={dispatch} onOpenElement={follow} onDone={() => setWriting('')} onBeside={() => { setWriting(''); onEdit(item.id); }}/> : item.doc?.body.trim() && <div onDoubleClick={item.drawn ? undefined : event => { if (!(event.target as HTMLElement).closest('a')) { edit(); } }}><Markdown text={item.doc.body}/></div>}
		{element && <PageBacklinks pages={backlinks.get(pageRef(element)) ?? []} onOpen={follow}/>}
		{pages(item.children, level + 1)}
	</section>; });
	const share = (how: 'copy' | 'download') => { setPlain(undefined); const markdown = documentMarkdown(architecture); if (how === 'download') { onDownload(markdown); } else { void navigator.clipboard.writeText(markdown).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }, () => undefined); } };
	const ask = (how: 'copy' | 'download') => { if (secrets.length) { setPlain(how); } else { share(how); } };
	return <OpenElement.Provider value={follow}><div className="document-view" role="region" aria-label="Document view" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
		<nav aria-label="Contents"><h2>Contents</h2>{sections.length ? contents(sections) : <p>Nothing here yet.</p>}</nav>
		<div className="document-pages">
			<div className="document-tools"><label><input type="checkbox" checked={written} onChange={event => setWritten(event.target.checked)}/>Only what has been written</label><span className="spacer"/>
				<button type="button" onClick={() => ask('copy')}>{copied ? <Check size={14}/> : <ClipboardCopy size={14}/>}{copied ? 'Copied' : 'Copy Markdown'}</button>
				<button type="button" title="Download as Markdown, readable by anyone" onClick={() => ask('download')}><Download size={14}/>Download</button>
				<button type="button" title="Make one encrypted file that opens in any browser with a password" onClick={onSend}><LockKeyhole size={14}/>Send encrypted…</button>
				<button type="button" autoFocus aria-label="Close document view" title="Back to the canvas (Esc)" onClick={onClose}><X size={16}/></button></div>
			{plain && <div className="secure-note" role="alert"><TriangleAlert size={15} aria-hidden="true"/><span>This document seems to hold {secretsText(secrets)}. Markdown can be read by anyone who gets it.</span><button type="button" className="quiet-button" onClick={() => { setPlain(undefined); onSend(); }}>Send encrypted…</button><button type="button" className="quiet-button" onClick={() => share(plain)}>{plain === 'copy' ? 'Copy anyway' : 'Download anyway'}</button></div>}
			<article><h1>{architecture.name}</h1>{sections.length ? pages(sections, 0) : <p className="document-empty"><BookOpen size={18}/>Frames and containers become sections here. Add a page below, a frame on the canvas, or a page to any resource.</p>}
				<div className="document-add"><button type="button" className="quiet-button" onClick={() => { const id = onNewPage('note'); if (id) { fresh.current = id; write(id); } }}><FilePlus2 size={15}/>New page</button><select aria-label="New page of another type" value="" onChange={event => { const id = onNewPage(event.target.value as DocKind); if (id) { fresh.current = id; write(id); } }}><option value="" disabled>From a template</option>{docKindIds.filter(id => docKinds[id].body).map(id => <option key={id} value={id}>{docKinds[id].card}</option>)}</select></div></article>
		</div>
	</div></OpenElement.Provider>;
}
