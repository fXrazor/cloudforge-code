/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useMemo, useState } from 'react';
import { BookOpen, Check, ClipboardCopy, Download, FilePenLine, X } from 'lucide-react';
import type { Architecture } from './model.ts';
import { docKinds, documentMarkdown, documentSections, type DocSection } from './elementDocs.ts';
import { Markdown } from './Markdown.tsx';

/** The design read as a document: a table of contents from its frames and containers, and every page in order. */
export function DocumentView({ architecture, onClose, onShow, onEdit }: { architecture: Architecture; onClose: () => void; onShow: (id: string) => void; onEdit: (id: string) => void }) {
	const all = useMemo(() => documentSections(architecture), [architecture]); const [written, setWritten] = useState(false); const [copied, setCopied] = useState(false);
	const sections = useMemo(() => { const keep = (list: readonly DocSection[]): DocSection[] => list.flatMap(item => { const children = keep(item.children); return children.length || item.doc?.body.trim() ? [{ ...item, children }] : []; }); return written ? keep(all) : all; }, [all, written]);
	const go = (id: string) => document.getElementById('doc-section-' + id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
	const contents = (list: readonly DocSection[]) => <ul>{list.map(item => <li key={item.id}><button type="button" className={item.container ? 'is-section' : undefined} onClick={() => go(item.id)}>{item.title}{item.doc?.body.trim() && <i style={{ background: docKinds[item.doc.kind].colour }}/>}</button>{item.children.length > 0 && contents(item.children)}</li>)}</ul>;
	const pages = (list: readonly DocSection[], level: number) => list.map(item => { const Tag = ('h' + Math.min(6, level + 2)) as 'h2'; return <section key={item.id} id={'doc-section-' + item.id} data-level={level}>
		<header><Tag><button type="button" title="Show on canvas" onClick={() => onShow(item.id)}>{item.title}</button></Tag><small>{item.type}</small><button type="button" className="document-edit" aria-label={'Edit the page of ' + item.title} title="Edit this page" onClick={() => onEdit(item.id)}><FilePenLine size={14}/></button></header>
		{item.doc?.body.trim() && <Markdown text={item.doc.body}/>}
		{pages(item.children, level + 1)}
	</section>; });
	const markdown = () => documentMarkdown(architecture);
	return <div className="document-view" role="region" aria-label="Document view" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
		<nav aria-label="Contents"><h2>Contents</h2>{sections.length ? contents(sections) : <p>Nothing here yet.</p>}</nav>
		<div className="document-pages">
			<div className="document-tools"><label><input type="checkbox" checked={written} onChange={event => setWritten(event.target.checked)}/>Only what has been written</label><span className="spacer"/>
				<button type="button" onClick={() => { void navigator.clipboard.writeText(markdown()).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }, () => undefined); }}>{copied ? <Check size={14}/> : <ClipboardCopy size={14}/>}{copied ? 'Copied' : 'Copy Markdown'}</button>
				<button type="button" onClick={() => { const url = URL.createObjectURL(new Blob([markdown()], { type: 'text/markdown' })); const link = document.createElement('a'); link.href = url; link.download = (architecture.name.replace(/[^\w -]+/g, '').trim() || 'architecture') + '.md'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }}><Download size={14}/>Download</button>
				<button type="button" autoFocus aria-label="Close document view" title="Back to the canvas (Esc)" onClick={onClose}><X size={16}/></button></div>
			<article><h1>{architecture.name}</h1>{sections.length ? pages(sections, 0) : <p className="document-empty"><BookOpen size={18}/>Frames and containers become sections here. Add a frame, a documentation card, or a page to any resource.</p>}</article>
		</div>
	</div>;
}
