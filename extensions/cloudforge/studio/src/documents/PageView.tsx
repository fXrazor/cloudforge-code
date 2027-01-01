/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CircleCheckBig, FilePlus2, FileCode2, Folder, Link2, ListTree, LockKeyhole, Plus, Sparkles, Waypoints } from 'lucide-react';
import { headingIndex } from '../../../src/documents/pageAround.ts';
import type { PageSummary } from '../../../src/documents/pageLibrary.ts';
import { editorRef, folderOf, fromEditorLinks, joinPath, listOf, nameOf, pictureRef, propertyOf, readPageText, toEditorLinks, wikiRef } from '../../../src/documents/pageModel.ts';
import type { OpenPage, PaneId } from '../../../src/documents/pageProtocol.ts';
import { MAX_BODY } from '../../../src/documents/pageProtocol.ts';
import { pageTypes, typeOf, workStatus } from '../../../src/documents/pageTypes.ts';
import { linkedName } from '../../../src/documents/pageViews.ts';
import { isNote, numberOf } from '../../../src/documents/zettelkasten.ts';
import type { PageElement } from '../pageLinks.ts';
import type { PageHelp } from '../pageAsker.ts';
import { askAbout, keepPicture, peekAt, post, splitPage, startSending, stopSending, useShown } from './host.ts';
import { keepSource } from './keepSource.ts';
import { Contents } from './Contents.tsx';
import { LinkPreview } from './LinkPreview.tsx';
import { createRoot } from 'react-dom/client';
import { partOf } from '../../../src/documents/pageAround.ts';
import { Markdown, OpenElement } from '../Markdown.tsx';
import type { PageMove } from '../pageEditor/PageEditor.tsx';
import type { LinkLook } from '../pageEditor/pagePlugins.ts';
import { atEnd, flash, headingsIn, lineIn, readingAt } from './places.ts';
import { NoteStrip } from './Notes.tsx';
import { PageProperties } from './Properties.tsx';

const PageEditor = lazy(() => import('../pageEditor/PageEditor.tsx')); const SendPage = lazy(() => import('./SendPage.tsx'));
const templates = pageTypes.filter(type => type.body.trim()).map(type => ({ label: type.label, body: type.body }));
const isPicture = (target: string) => /\.(?:png|jpe?g|gif|webp)$/i.test(target);
const panes: readonly [PaneId, string, typeof Link2][] = [['links', 'links', Link2], ['outline', 'outline', ListTree], ['graph', 'graph', Waypoints]];

export function PageView() { const { page, ready } = useShown(); return ready && page ? <Page key={page.path} page={page}/> : <p className="documents-wait" role="status">Opening the page…</p>; }

/** Another page, or the part of it under a heading, inside this one. To read, not to change: a click on its name opens it. */
function showPage(host: HTMLElement, path: string, heading: string, open: (link: string) => void): () => void {
	const root = createRoot(host); let on = true;
	peekAt(path, body => { if (on) { const text = toEditorLinks(partOf(body, heading)); root.render(text.trim() ? <OpenElement.Provider value={open}><Markdown text={text}/></OpenElement.Provider> : <p>This page has no text yet.</p>); } });
	return () => { on = false; setTimeout(() => root.unmount()); };
}

function Page({ page }: { page: OpenPage }) {
	const { pages, byPath, find, root, resources, sending, panes: shown, place: wanted } = useShown(); const { path, rev } = page; const [text, setText] = useState(() => toEditorLinks(page.body)); const base = useRef({ rev, source: page.body, sent: '' }); const waiting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined); const latest = useRef(text); const place = useRef<HTMLElement>(null);
	const send = () => { if (waiting.current === undefined) { return; } clearTimeout(waiting.current); waiting.current = undefined; const body = keepSource(base.current.source, latest.current); if (body.length <= MAX_BODY) { base.current.sent = body; post({ type: 'edit', rev: base.current.rev, body }); } };
	const write = (next: string) => { latest.current = next; setText(next); clearTimeout(waiting.current); waiting.current = setTimeout(send, 300); };
	// The file changed outside this tab: what it holds now counts.
	useEffect(() => { if (rev === base.current.rev) { return; } clearTimeout(waiting.current); waiting.current = undefined; base.current = { rev, source: page.body, sent: '' }; const next = toEditorLinks(page.body); latest.current = next; setText(next); }, [rev, page.body]);
	useEffect(() => { const leave = () => send(); window.addEventListener('blur', leave); document.addEventListener('visibilitychange', leave); window.addEventListener('pagehide', leave); return () => { window.removeEventListener('blur', leave); document.removeEventListener('visibilitychange', leave); window.removeEventListener('pagehide', leave); }; }, []);

	const type = typeOf(page.type || 'note'); const read = useMemo(() => readPageText(text), [text]);
	const elements = useMemo((): PageElement[] => [
		...pages.filter(item => item.path !== path).map(item => { const name = nameOf(item.path); return { ref: wikiRef(find(name, path)?.path === item.path ? name : item.path.replace(/\.[^.]+$/, '')), id: item.path, title: item.title, type: item.type ? typeOf(item.type).label : 'Markdown file', group: 'Pages' }; }),
		...resources.map(item => ({ ref: item.address, id: item.address, title: item.label, type: item.type, group: 'Resources' }))], [pages, resources, path, find]);
	const look = useMemo(() => (ref: string): ReturnType<LinkLook> => { const { kind, target } = editorRef(ref); if (kind === 'embed' && !isPicture(target)) { const [name, ...rest] = target.replace(/\|.*$/, '').split('#'); const there = find(name, path); const heading = rest.join('#'); return !there ? { missing: true } : there.path === path ? undefined : { embed: { key: [there.path, heading, there.updated].join('\n'), show: host => showPage(host, there.path, heading, link => opener.current(link, there.path)) } }; }
		if (kind === 'wiki') { return find(target.replace(/#.*$/, ''), path) ? undefined : { missing: true }; } if ((kind === 'picture' || kind === 'embed') && isPicture(target) && root && !/^[a-z][a-z0-9+.-]*:|^\//i.test(target)) { try { return { picture: new URL(target.split('/').map(part => encodeURIComponent(decodeURIComponent(part))).join('/'), root).href }; } catch { return undefined; } } return undefined; }, [find, path, root]);
	/** Scrolls there once the text is on the page, which takes a moment for a page that is still opening. */
	const goTo = (find: (sheet: Element) => Element | undefined) => { let tries = 0; let timer: ReturnType<typeof setTimeout> | undefined; const attempt = () => { const sheet = place.current?.querySelector('.page-text, .page-read'); const target = sheet && find(sheet); if (target) { target.scrollIntoView({ behavior: tries ? 'auto' : 'smooth', block: target.matches('h1, h2, h3, h4, h5, h6') ? 'start' : 'center' }); flash(target); } else if (++tries < 60) { timer = setTimeout(attempt, 50); } }; attempt(); return () => clearTimeout(timer); };
	const goToHeading = (name: string) => { const index = headingIndex(read.headings, name); if (index >= 0) { goToIndex(index); } };
	/** What a link means, seen from the page it is on. */
	const aim = (ref: string, from = path) => { const { kind, target } = editorRef(ref); const at = target.indexOf('#'); const name = at < 0 ? target : target.slice(0, at); const heading = at < 0 ? '' : target.slice(at + 1); const named = kind === 'wiki' || kind === 'embed' && !isPicture(target); const full = named || kind === 'resource' ? undefined : joinPath(folderOf(from), name); const page = named ? name.trim() ? find(name, from) : byPath.get(from) : kind === 'file' && full ? byPath.get(full) : undefined; return { kind, target, name, heading, named, page }; };
	const opener = useRef((_ref: string, _from?: string) => { });
	const open = (ref: string, from = path) => {
		const { kind, target, name, heading, named, page: there } = aim(ref, from); const part = heading ? { heading } : {}; send();
		if (kind === 'resource') { if (/^[a-z]\w*\.[\w-]/i.test(target)) { post({ type: 'resource', address: target }); } else { goToHeading(target); } }
		else if (there?.path === path) { goToHeading(heading); } else if (there) { post({ type: 'open', path: there.path, ...part }); } else if (named) { if (name.trim()) { post({ type: 'open', name, ...part }); } } else { post({ type: 'file', link: target }); }
	};
	opener.current = open;
	// The outline and the contents mark the heading that is being read. One near the end cannot come up to the top, so there the one that was asked for counts.
	const chosen = useRef(-1); const goToIndex = (index: number) => { chosen.current = index; if (place.current && atEnd(place.current)) { tellReading(); } return goTo(sheet => headingsIn(sheet)[index]); };
	const [at, setAt] = useState(-1); const [scrolled, setScrolled] = useState(false); const reading = useRef(-2); const tellReading = () => { const box = place.current?.querySelector('.page-scroll'); if (box) { setScrolled(box.scrollTop > 8); } const now = !place.current ? -1 : atEnd(place.current) && chosen.current >= 0 ? chosen.current : readingAt(place.current); if (now !== reading.current) { reading.current = now; setAt(now); post({ type: 'at', heading: now }); } };
	useEffect(() => wanted && (wanted.action === 'heading' ? goToIndex(wanted.index) : goTo(sheet => lineIn(sheet, wanted.text, wanted.words))), [wanted]);
	useEffect(() => { const again = () => { reading.current = -2; tellReading(); }; window.addEventListener('focus', again); return () => window.removeEventListener('focus', again); }, []);

	const help = useMemo((): PageHelp => ({ ask: (question, signal) => { send(); return askAbout(page.title, question, signal); }, chat: (text, task) => { send(); post({ type: 'chat', text: text.slice(0, 24_000), task }); } }), [page.title]);
	/** Blocks can go to a page of their own; a link to it stays here. The last text goes to the file first. */
	const moves = useMemo((): PageMove[] => { const go = (type: string) => async (title: string, body: string) => { send(); const made = await splitPage(type, title, fromEditorLinks(body)); return made && wikiRef(find(nameOf(made), path) ? made.replace(/\.[^.]+$/, '') : nameOf(made)); };
		return [{ label: 'To a page of its own', icon: <FilePlus2/>, go: go('note') }, { label: 'To a new work item', icon: <CircleCheckBig/>, go: go('work') }]; }, [find, path]);
	const tags = useMemo(() => { const count = new Map<string, number>(); for (const tag of pages.flatMap(item => item.tags)) { count.set(tag, (count.get(tag) ?? 0) + 1); } return [...count].sort((a, b) => b[1] - a[1]).map(([tag]) => tag); }, [pages]);
	const parts = pages.filter(item => listOf(propertyOf(item, 'part of')).some(name => find(linkedName(name), item.path)?.path === path)); const done = read.tasks.filter(task => task.done).length;
	const rename = (title: string) => { const next = title.replace(/\s+/g, ' ').trim(); if (next && next !== page.title) { send(); post({ type: 'rename', title: next }); } };
	const titleRef = useRef<HTMLTextAreaElement>(null);
	const fitTitle = (el: HTMLTextAreaElement | null) => { if (!el) { return; } el.style.height = '0px'; el.style.height = `${el.scrollHeight}px`; };
	useLayoutEffect(() => {
		const el = titleRef.current;
		fitTitle(el);
		if (!el || typeof ResizeObserver === 'undefined') { return undefined; }
		const ro = new ResizeObserver(() => fitTitle(el));
		ro.observe(el);
		return () => ro.disconnect();
	}, [page.title]);
	const choices = [...new Set([...pageTypes.map(item => item.id), ...pages.map(item => item.type).filter(Boolean), type.id])];

	return <main className={'page-tab' + (scrolled ? ' is-scrolled' : '')} ref={place} onKeyDown={event => {
		const key = event.key.toLowerCase(); if (!(event.ctrlKey || event.metaKey)) { return; }
		if (key === 's' && !event.shiftKey && !event.altKey) { event.preventDefault(); event.stopPropagation(); (document.activeElement as HTMLElement | null)?.matches('input, textarea') && (document.activeElement as HTMLElement).blur(); send(); post({ type: 'save' }); return; }
		// The page editor has its own undo and formatting keys. VS Code would answer the same keys a second time.
		if ((event.target as HTMLElement).closest('.page-editor, input, textarea') && ['a', 'z', 'y', 'b', 'i', 'u', 'e', 'k', 'd', 'j'].includes(key)) { event.stopPropagation(); }
	}}>
		<header className="page-head"><label className="page-kind" style={{ '--kind': type.colour } as React.CSSProperties}><i className="type-dot" style={{ background: type.colour }}/><select aria-label="Type of page" value={type.id} disabled={page.readOnly} onChange={event => { const next = typeOf(event.target.value); post({ type: 'property', key: 'type', value: next.id }); if (!latest.current.trim() && next.body.trim()) { write(next.body.trimEnd()); } }}>{choices.map(id => <option key={id} value={id}>{typeOf(id).label}</option>)}</select></label><button type="button" className="page-place" title="Move to another folder" disabled={page.readOnly} onClick={() => { send(); post({ type: 'move' }); }}><Folder size={13}/><span>{folderOf(path) || 'Project folder'}</span></button><p className="page-count">{[read.tasks.length > 0 && `${done} of ${read.tasks.length} to-dos done`, page.updated > 0 && 'Changed ' + new Date(page.updated).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })].filter(Boolean).join(' · ')}</p>
			<button type="button" className="tab-tool" aria-label="Give this page to AI Studio" title={type.id === 'work' ? 'Let AI Studio do this work' : 'Ask AI Studio about this page'} onClick={() => { send(); post({ type: 'ask' }); }}><Sparkles size={16}/></button><button type="button" className="tab-tool" aria-label="Send this page encrypted" title="Send this page as an encrypted file" disabled={!page.body.trim()} onClick={() => { send(); startSending(); }}><LockKeyhole size={16}/></button><button type="button" className="tab-tool" aria-label="Open as text" title="Open the Markdown text" onClick={() => { send(); post({ type: 'text' }); }}><FileCode2 size={16}/></button><i className="page-divide"/>{panes.map(([id, name, Icon]) => { const on = shown.includes(id); const label = (on ? 'Hide ' : 'Show ') + name; return <button key={id} type="button" className="tab-tool" aria-label={label} title={label} aria-pressed={on} onClick={() => { send(); post({ type: 'pane', pane: id }); }}><Icon size={16}/></button>; })}</header>
		<div className="page-scroll" onScroll={tellReading} onWheel={() => { chosen.current = -1; }}><article className="page-sheet">
			<div className="page-title">{type.id === 'permanent' && numberOf(page) && <span className="note-number" title="The number of this note">{numberOf(page)}</span>}
				<textarea ref={titleRef} key={page.title} rows={1} aria-label="Title" placeholder="Untitled" defaultValue={page.title} maxLength={200} disabled={page.readOnly} onInput={event => fitTitle(event.currentTarget)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); place.current?.querySelector<HTMLElement>('.page-text')?.focus(); } else if (event.key === 'Escape') { event.currentTarget.value = page.title; fitTitle(event.currentTarget); event.currentTarget.blur(); } }} onBlur={event => rename(event.target.value)}/></div>
			<PageProperties key={page.type} type={type.id} path={path} properties={page.properties} locked={page.readOnly} save={(key, value) => { send(); post({ type: 'property', key, ...(value === undefined ? {} : { value }) }); }}/>
			{(type.id === 'work' || parts.length > 0) && <Parts parts={parts} name={nameOf(path)} locked={page.readOnly}/>}
			{isNote(type.id) && <NoteStrip path={path} type={type.id} locked={page.readOnly} before={send}/>}
			<Contents headings={read.headings} reading={at} go={goToIndex}/>
			{page.readOnly ? <div className="page-read"><p className="page-notice" role="status">{page.body.length >= MAX_BODY ? 'This page is too long to edit here. Open it as text to change it.' : 'This page cannot be changed here.'}</p><OpenElement.Provider value={open}><Markdown text={text}/></OpenElement.Provider></div>
				: <Suspense fallback={<div className="page-editor" aria-busy="true"/>}><PageEditor value={text} onChange={write} limit={MAX_BODY - 2000} label={'Text of ' + page.title} elements={elements} onOpenElement={open} templates={templates} look={look} newPageRef={wikiRef} help={help} moves={moves} tags={tags} onPicture={async file => { const link = await keepPicture(file); return link && pictureRef(link); }}/></Suspense>}
		</article></div>
		<LinkPreview place={place} pageAt={aim} open={open}/>
		{sending && <Suspense fallback={null}><SendPage page={{ ...page, body: keepSource(base.current.source, latest.current) }} onClose={stopSending}/></Suspense>}
	</main>;
}

export const PageLink = ({ page }: { page: PageSummary }) => <button type="button" className="side-link" title={page.path} onClick={event => post({ type: 'open', path: page.path, beside: event.ctrlKey || event.metaKey })}><i className="type-dot" style={{ background: page.type ? typeOf(page.type).colour : '#868e96' }}/><span>{page.title}</span>{page.type === 'work' && <small>{workStatus(propertyOf(page, 'status'))}</small>}</button>;

/** The smaller pieces of a piece of work, and how many of them are done. */
function Parts({ parts, name, locked }: { parts: readonly PageSummary[]; name: string; locked: boolean }) {
	const counted = parts.filter(part => workStatus(propertyOf(part, 'status')) !== 'Cancelled'); const done = counted.filter(part => workStatus(propertyOf(part, 'status')) === 'Done').length; const [title, setTitle] = useState('');
	return <section className="page-parts" aria-label="Parts of this work">{counted.length > 0 && <p><progress value={done} max={counted.length} aria-label="Parts that are done"/>{done} of {counted.length} parts done</p>}{parts.map(part => <PageLink key={part.path} page={part}/>)}
		{!locked && <form onSubmit={event => { event.preventDefault(); if (title.trim()) { post({ type: 'create', pageType: 'work', title: title.trim(), properties: { 'part of': `[[${name}]]` }, quiet: true }); setTitle(''); } }}><Plus size={13} aria-hidden="true"/><input aria-label="Add a part" placeholder="Add a part of this work" maxLength={200} value={title} onChange={event => setTitle(event.target.value)}/></form>}</section>;
}
