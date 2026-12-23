/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight, FileCode2, Link2, ListTree, LockKeyhole, PanelRight, Plus, Sparkles, Waypoints } from 'lucide-react';
import type { PageSummary } from '../../../src/documents/pageLibrary.ts';
import { editorRef, folderOf, joinPath, listOf, nameOf, pageLinks, pictureRef, propertyOf, readPageText, toEditorLinks, wikiRef } from '../../../src/documents/pageModel.ts';
import type { OpenPage } from '../../../src/documents/pageProtocol.ts';
import { MAX_BODY } from '../../../src/documents/pageProtocol.ts';
import { pageTypes, typeOf, workStatus } from '../../../src/documents/pageTypes.ts';
import { linkedName, pageGraph } from '../../../src/documents/pageViews.ts';
import { Markdown } from '../Markdown.tsx';
import type { PageElement } from '../pageLinks.ts';
import { keepPicture, post, remember, remembered, startSending, stopSending, useShown } from './host.ts';
import { keepSource } from './keepSource.ts';
import { kindColour, PageGraph } from './PageGraph.tsx';
import { PageProperties } from './Properties.tsx';

const PageEditor = lazy(() => import('../pageEditor/PageEditor.tsx')); const SendPage = lazy(() => import('./SendPage.tsx'));
const templates = pageTypes.filter(type => type.body.trim()).map(type => ({ label: type.label, body: type.body }));
const isPicture = (target: string) => /\.(?:png|jpe?g|gif|webp)$/i.test(target);
type Side = 'links' | 'outline' | 'graph';
const sides: readonly [Side, string, typeof Link2][] = [['links', 'Links', Link2], ['outline', 'Outline', ListTree], ['graph', 'Graph', Waypoints]];

export function PageView({ dark }: { dark: boolean }) { const { page, ready } = useShown(); return ready && page ? <Page key={page.path} page={page} dark={dark}/> : <p className="documents-wait" role="status">Opening the page…</p>; }

function Page({ page, dark }: { page: OpenPage; dark: boolean }) {
	const { pages, byPath, find, root, resources, sending } = useShown(); const { path, rev } = page; const [text, setText] = useState(() => toEditorLinks(page.body)); const base = useRef({ rev, source: page.body, sent: '' }); const waiting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined); const latest = useRef(text); const place = useRef<HTMLElement>(null);
	const [side, setSide] = useState<Side | null>(() => remembered({ side: 'links' as Side | null }).side); const showSide = (next: Side | null) => { setSide(next); remember({ side: next }); };
	const send = () => { if (waiting.current === undefined) { return; } clearTimeout(waiting.current); waiting.current = undefined; const body = keepSource(base.current.source, latest.current); if (body.length <= MAX_BODY) { base.current.sent = body; post({ type: 'edit', rev: base.current.rev, body }); } };
	const write = (next: string) => { latest.current = next; setText(next); clearTimeout(waiting.current); waiting.current = setTimeout(send, 300); };
	// The file changed outside this tab: what it holds now counts.
	useEffect(() => { if (rev === base.current.rev) { return; } clearTimeout(waiting.current); waiting.current = undefined; base.current = { rev, source: page.body, sent: '' }; const next = toEditorLinks(page.body); latest.current = next; setText(next); }, [rev, page.body]);
	useEffect(() => { const leave = () => send(); window.addEventListener('blur', leave); document.addEventListener('visibilitychange', leave); window.addEventListener('pagehide', leave); return () => { window.removeEventListener('blur', leave); document.removeEventListener('visibilitychange', leave); window.removeEventListener('pagehide', leave); }; }, []);

	const summary = byPath.get(path); const type = typeOf(page.type || 'note'); const read = useMemo(() => readPageText(text), [text]);
	const elements = useMemo((): PageElement[] => [
		...pages.filter(item => item.path !== path).map(item => { const name = nameOf(item.path); return { ref: wikiRef(find(name, path)?.path === item.path ? name : item.path.replace(/\.[^.]+$/, '')), id: item.path, title: item.title, type: item.type ? typeOf(item.type).label : 'Markdown file', group: 'Pages' }; }),
		...resources.map(item => ({ ref: item.address, id: item.address, title: item.label, type: item.type, group: 'Resources' }))], [pages, resources, path, find]);
	const look = useMemo(() => (ref: string) => { const { kind, target } = editorRef(ref); if (kind === 'wiki') { return find(target.replace(/#.*$/, ''), path) ? undefined : { missing: true }; } if ((kind === 'picture' || kind === 'embed') && isPicture(target) && root && !/^[a-z][a-z0-9+.-]*:|^\//i.test(target)) { try { return { picture: new URL(target.split('/').map(part => encodeURIComponent(decodeURIComponent(part))).join('/'), root).href }; } catch { return undefined; } } return undefined; }, [find, path, root]);
	const open = (ref: string) => { const { kind, target } = editorRef(ref); send(); if (kind === 'resource') { post({ type: 'resource', address: target }); } else if (kind === 'wiki' || kind === 'embed' && !isPicture(target)) { post({ type: 'open', name: target.replace(/#.*$/, '') || page.title }); } else { const full = joinPath(folderOf(path), target.replace(/#.*$/, '')); if (kind === 'file' && full && byPath.has(full)) { post({ type: 'open', path: full }); } else { post({ type: 'file', link: target }); } } };

	const linkedFrom = pages.filter(item => item.links.includes(path)); const mentions = page.mentions.flatMap(item => byPath.get(item) ?? []); const parts = pages.filter(item => listOf(propertyOf(item, 'part of')).some(name => find(linkedName(name), item.path)?.path === path));
	const written = useMemo(() => pageLinks(page.body), [page.body]); const linksTo = (summary?.links ?? []).flatMap(item => byPath.get(item) ?? []); const missing = [...new Set(written.flatMap(link => link.kind === 'page' && link.wiki && !find(link.target, path) ? [link.target] : []))];
	const graph = useMemo(() => side === 'graph' ? pageGraph(pages, { around: path, depth: 2 }) : { nodes: [], edges: [] }, [side, pages, path]);
	const goTo = (index: number) => { place.current?.querySelectorAll<HTMLElement>('.page-text :is(h1,h2,h3,h4,h5,h6), .page-read :is(h1,h2,h3,h4,h5,h6)')[index]?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
	const rename = (title: string) => { if (title.trim() && title.trim() !== page.title) { send(); post({ type: 'rename', title: title.trim() }); } };
	const choices = [...new Set([...pageTypes.map(item => item.id), ...pages.map(item => item.type).filter(Boolean), type.id])];

	return <main className={'page-tab' + (side ? ' has-side' : '')} ref={place} onKeyDown={event => {
		const key = event.key.toLowerCase(); if (!(event.ctrlKey || event.metaKey)) { return; }
		if (key === 's' && !event.shiftKey && !event.altKey) { event.preventDefault(); event.stopPropagation(); (document.activeElement as HTMLElement | null)?.matches('input, textarea') && (document.activeElement as HTMLElement).blur(); send(); post({ type: 'save' }); return; }
		// The page editor has its own undo and formatting keys. VS Code would answer the same keys a second time.
		if ((event.target as HTMLElement).closest('.page-editor, input, textarea') && ['a', 'z', 'y', 'b', 'i', 'u', 'e', 'k', 'd'].includes(key)) { event.stopPropagation(); }
	}}>
		<header className="page-head"><label className="page-kind" style={{ '--kind': type.colour } as React.CSSProperties}><i className="type-dot" style={{ background: type.colour }}/><select aria-label="Type of page" value={type.id} disabled={page.readOnly} onChange={event => { const next = typeOf(event.target.value); post({ type: 'property', key: 'type', value: next.id }); if (!latest.current.trim() && next.body.trim()) { write(next.body.trimEnd()); } }}>{choices.map(id => <option key={id} value={id}>{typeOf(id).label}</option>)}</select></label>
			<button type="button" className="tab-tool" aria-label="Give this page to AI Studio" title={type.id === 'work' ? 'Let AI Studio do this work' : 'Ask AI Studio about this page'} onClick={() => { send(); post({ type: 'ask' }); }}><Sparkles size={16}/></button><button type="button" className="tab-tool" aria-label="Send this page encrypted" title="Send this page as an encrypted file" disabled={!page.body.trim()} onClick={() => { send(); startSending(); }}><LockKeyhole size={16}/></button><button type="button" className="tab-tool" aria-label="Open as text" title="Open the Markdown text" onClick={() => { send(); post({ type: 'text' }); }}><FileCode2 size={16}/></button><button type="button" className="tab-tool" aria-label={side ? 'Hide links and outline' : 'Show links and outline'} title={side ? 'Hide links and outline' : 'Show links and outline'} aria-pressed={!!side} onClick={() => showSide(side ? null : 'links')}><PanelRight size={16}/></button></header>
		<div className="page-scroll"><article className="page-sheet">
			<div className="page-title">
				<input key={page.title} aria-label="Title" defaultValue={page.title} maxLength={200} disabled={page.readOnly} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); place.current?.querySelector<HTMLElement>('.page-text')?.focus(); } else if (event.key === 'Escape') { event.currentTarget.value = page.title; event.currentTarget.blur(); } }} onBlur={event => rename(event.target.value)}/></div>
			<PageProperties key={page.type} type={type.id} path={path} properties={page.properties} locked={page.readOnly} save={(key, value) => { send(); post({ type: 'property', key, ...(value === undefined ? {} : { value }) }); }}/>
			{(type.id === 'work' || parts.length > 0) && <Parts parts={parts} name={nameOf(path)} locked={page.readOnly}/>}
			{page.readOnly ? <div className="page-read" onClickCapture={event => { const ref = (event.target as HTMLElement).closest('a.page-ref')?.getAttribute('href'); if (ref) { event.preventDefault(); event.stopPropagation(); open(ref.slice(1)); } }}><p className="page-notice" role="status">{page.body.length >= MAX_BODY ? 'This page is too long to edit here. Open it as text to change it.' : 'This page cannot be changed here.'}</p><Markdown text={text}/></div>
				: <Suspense fallback={<div className="page-editor" aria-busy="true"/>}><PageEditor value={text} onChange={write} limit={MAX_BODY - 2000} label={'Text of ' + page.title} elements={elements} onOpenElement={open} templates={templates} look={look} newPageRef={wikiRef} onPicture={async file => { const link = await keepPicture(file); return link && pictureRef(link); }}/></Suspense>}
		</article></div>
		{side && <aside className="page-side" aria-label="About this page"><div className="side-tabs" role="tablist">{sides.map(([id, name, Icon]) => <button key={id} type="button" role="tab" aria-selected={side === id} onClick={() => showSide(id)}><Icon size={14}/>{name}</button>)}</div>
			{side === 'links' && <div className="side-body" role="tabpanel"><Linked title="Linked from" empty="No page links here yet. Type [[ on another page to link to this one." pages={linkedFrom}/>{mentions.length > 0 && <Linked title="Mentioned without a link" pages={mentions}/>}<Linked title="Links to" empty="Type [[ for a page, or @ for a page or a resource." pages={linksTo}/>
				{missing.length > 0 && <section><h2>Not written yet</h2>{missing.map(name => <button key={name} type="button" className="side-link is-missing" title="Make this page" onClick={() => { send(); post({ type: 'open', name }); }}><Plus size={13}/><span>{name}</span></button>)}</section>}
				{!!summary && written.some(link => link.kind === 'resource') && <section><h2>Resources</h2>{written.filter(link => link.kind === 'resource').map(link => <button key={link.target} type="button" className="side-link" title="Show on the canvas" onClick={() => post({ type: 'resource', address: link.target })}><ArrowUpRight size={13}/><span>{resources.find(item => item.address === link.target)?.label ?? link.target}</span></button>)}</section>}</div>}
			{side === 'outline' && <nav className="side-body side-outline" role="tabpanel" aria-label="Outline">{read.headings.length ? read.headings.map((heading, index) => <button key={index} type="button" style={{ paddingLeft: 8 + (heading.level - Math.min(...read.headings.map(item => item.level))) * 14 }} onClick={() => goTo(index)}>{heading.text || 'Untitled'}</button>) : <p>Headings show here.</p>}</nav>}
			{side === 'graph' && <PageGraph graph={graph} around={path} dark={dark} label="Links around this page" onOpen={(id, _kind, _title, beside) => { if (id !== path) { post({ type: 'open', path: id, beside }); } }}/>}
			<footer>{read.tasks.length > 0 && `${read.tasks.filter(task => task.done).length} of ${read.tasks.length} to-dos done · `}{page.updated > 0 && 'Changed ' + new Date(page.updated).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</footer></aside>}
		{sending && <Suspense fallback={null}><SendPage page={{ ...page, body: keepSource(base.current.source, latest.current) }} onClose={stopSending}/></Suspense>}
	</main>;
}

const Linked = ({ title, pages, empty }: { title: string; pages: readonly PageSummary[]; empty?: string }): ReactNode => pages.length || empty ? <section><h2>{title}{pages.length > 0 && <small>{pages.length}</small>}</h2>{pages.length ? pages.map(item => <PageLink key={item.path} page={item}/>) : <p>{empty}</p>}</section> : null;
export const PageLink = ({ page }: { page: PageSummary }) => <button type="button" className="side-link" title={page.path} onClick={event => post({ type: 'open', path: page.path, beside: event.ctrlKey || event.metaKey })}><i className="type-dot" style={{ background: kindColour(page.type || 'file') }}/><span>{page.title}</span>{page.type === 'work' && <small>{workStatus(propertyOf(page, 'status'))}</small>}</button>;

/** The smaller pieces of a piece of work, and how many of them are done. */
function Parts({ parts, name, locked }: { parts: readonly PageSummary[]; name: string; locked: boolean }) {
	const counted = parts.filter(part => workStatus(propertyOf(part, 'status')) !== 'Cancelled'); const done = counted.filter(part => workStatus(propertyOf(part, 'status')) === 'Done').length; const [title, setTitle] = useState('');
	return <section className="page-parts" aria-label="Parts of this work">{counted.length > 0 && <p><progress value={done} max={counted.length} aria-label="Parts that are done"/>{done} of {counted.length} parts done</p>}{parts.map(part => <PageLink key={part.path} page={part}/>)}
		{!locked && <form onSubmit={event => { event.preventDefault(); if (title.trim()) { post({ type: 'create', pageType: 'work', title: title.trim(), properties: { 'part of': `[[${name}]]` }, quiet: true }); setTitle(''); } }}><Plus size={13} aria-hidden="true"/><input aria-label="Add a part" placeholder="Add a part of this work" maxLength={200} value={title} onChange={event => setTitle(event.target.value)}/></form>}</section>;
}
