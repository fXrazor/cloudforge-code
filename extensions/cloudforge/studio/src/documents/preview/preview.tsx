/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { bridge } from './bridge.ts';
import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ChevronDown, FilePlus2, LayoutDashboard, Moon, Sun, X } from 'lucide-react';
import { headingIndex, pageAround, withMention } from '../../../../src/documents/pageAround.ts';
import { pageLibrary, readFile, type PageSummary } from '../../../../src/documents/pageLibrary.ts';
import { nameOf, newPageText, pageBody, pageFileName, propertyOf, readProperties, relinkPage, withBody, withProperty, withStatus, withTask } from '../../../../src/documents/pageModel.ts';
import { fromPage, MAX_PEEK, paneIds, type ToPage } from '../../../../src/documents/pageProtocol.ts';
import { firstProperties, pageTypes, typeOf, workStatus } from '../../../../src/documents/pageTypes.ts';
import { addDays, byUrgency, localDay, valueText } from '../../../../src/documents/pageViews.ts';
import { Documents } from '../Documents.tsx';
import { Dock, usePaneLayout, type PaneContent } from './PreviewPanes.tsx';
import { sampleFiles, sampleResources } from './sample.ts';
import './preview.css';

const today = localDay(new Date()); const dated = (text: string) => text.replace(/\{(-?\d+)\}/g, (_, days: string) => addDays(today, Number(days)));
interface Held { readonly text: string; readonly updated: number; readonly rev: number }
let files = new Map<string, Held>(Object.entries(sampleFiles).map(([path, text], at) => [dated(path), { text: dated(text), updated: Date.now() - at * 3_600_000, rev: 1 }]));
const tell = (message: ToPage) => window.postMessage(message, '*'); const BOARD = '';
const library = () => { const read = [...files].map(([path, file]) => readFile({ path, text: file.text, created: file.updated, updated: file.updated })); return { read: new Map(read.map(file => [file.path, file])), ...pageLibrary(read, 'docs') }; };

/** The part of the editor around the documents: the list at the side and the tabs, with files that only live here. */
function Shell() {
	const [tabs, setTabs] = useState<readonly string[]>([BOARD, 'docs/work/Move the shop to Azure.md']); const [tab, setTab] = useState(BOARD); const [turn, setTurn] = useState(0); const [closed, setClosed] = useState<ReadonlySet<string>>(new Set()); const [dark, setDark] = useState(matchMedia('(prefers-color-scheme: dark)').matches); const [note, setNote] = useState(''); const [asking, setAsking] = useState<{ type?: string; title?: string } | null>(null);
	const held = useMemo(library, [turn]); const [layout, setLayout] = usePaneLayout(); const [reading, setReading] = useState(-1); const [last, setLast] = useState('docs/work/Move the shop to Azure.md'); useEffect(() => { document.body.classList.toggle('vscode-dark', dark); document.body.classList.toggle('vscode-light', !dark); }, [dark]); useEffect(() => { if (!note) { return undefined; } const timer = setTimeout(() => setNote(''), 4000); return () => clearTimeout(timer); }, [note]);
	const put = (path: string, text: string, outside = false) => { const before = files.get(path); files = new Map(files).set(path, { text, updated: Date.now(), rev: (before?.rev ?? 0) + (outside && before && pageBody(before.text) !== pageBody(text) ? 1 : before ? 0 : 1) }); setTurn(now => now + 1); };
	const open = (path: string) => { setTabs(before => before.includes(path) ? before : [...before, path]); setTab(path); };
	/** The panes keep the page that was in front last, as they do in the app. */ const front = tab !== BOARD ? tab : tabs.includes(last) ? last : undefined; useEffect(() => { if (tab !== BOARD) { setLast(tab); } }, [tab]); const facing = held.pages.find(page => page.path === front); const shown = paneIds.filter(pane => !layout.hidden.includes(pane) && !layout.folded.includes(pane));
	const go = (path: string, message: ToPage) => { open(path); setTimeout(() => tell(message), 60); }; const goToHeading = (path: string, name: string | undefined) => { const index = name ? headingIndex(held.read.get(path)?.read.headings ?? [], name) : -1; if (index >= 0) { go(path, { type: 'do', action: 'heading', index }); } else { open(path); } };
	const make = (id: string, title: string, properties = {}, quiet = false) => { const type = typeOf(id); const name = pageFileName(title); let path = ''; for (let count = 1; ; count++) { path = ['docs', type.folder, name + (count > 1 ? ' ' + count : '') + '.md'].filter(Boolean).join('/'); if (!files.has(path)) { break; } } put(path, newPageText(title, { ...firstProperties(type, today), ...properties }, type.body)); if (!quiet) { open(path); } };
	const send = () => { const file = files.get(tab); tell({ type: 'library', pages: held.pages, folder: 'docs', resources: sampleResources, root: '', project: 'Shop' }); tell({ type: 'panes', shown }); tell({ type: 'around', ...(front === undefined ? {} : { path: front }) }); const page = held.pages.find(item => item.path === tab); if (file && page) { tell({ type: 'page', page: { rev: file.rev, path: tab, title: page.title, type: page.type, body: pageBody(file.text), properties: readProperties(file.text), created: page.created, updated: page.updated, readOnly: false } }); } };
	useEffect(send, [turn, tab]); useEffect(() => { tell({ type: 'panes', shown }); }, [shown.join()]);
	const content: PaneContent = { title: facing?.title ?? '', headings: front === undefined ? [] : held.read.get(front)?.read.headings ?? [], reading, ...(facing ? { around: pageAround(facing, held.read, held.pages, held.names) } : {}), go: (path, place) => { const to = path || front; if (!to) { return; } if (!place) { open(to); } else { go(to, 'index' in place ? { type: 'do', action: 'heading', index: place.index } : { type: 'do', action: 'line', text: place.text, words: place.words }); } }, make: title => setAsking({ title }), reveal: address => setNote(`In the app, this selects ${address} on the canvas.`), link: (page, line) => { put(page.path, withMention(files.get(page.path)!.text, page.path, line, front!, held.names), true); } };
	bridge.receive = raw => {
		const message = fromPage(raw); const at = message && 'path' in message && message.path !== undefined ? message.path : tab; const text = files.get(at)?.text ?? ''; if (!message) { return; }
		switch (message.type) {
			case 'ready': send(); return;
			case 'edit': if (message.rev === files.get(tab)?.rev) { put(tab, withBody(text, message.body)); } return;
			case 'property': put(at, message.key.toLowerCase() === 'status' ? withStatus(text, valueText(message.value), today) : withProperty(text, message.key, message.value === '' ? undefined : message.value)); return;
			case 'tick': put(at, withTask(text, { line: message.line, text: message.text, done: !message.done }, message.done), true); return;
			case 'open': { const path = message.path ?? held.pages.find(page => page.path === held.names.find({ kind: 'page', target: message.name!, wiki: true }, tab))?.path; if (path) { goToHeading(path, message.heading); } else { setAsking({ title: message.name }); } return; }
			case 'peek': { const file = files.get(message.path); if (file) { tell({ type: 'peek', path: message.path, body: pageBody(file.text).slice(0, MAX_PEEK) }); } return; }
			case 'pane': { const hide = shown.includes(message.pane); setLayout({ hidden: hide ? [...layout.hidden, message.pane] : layout.hidden.filter(pane => pane !== message.pane), folded: layout.folded.filter(pane => pane !== message.pane) }); return; }
			case 'at': setReading(message.heading); return;
			case 'search': setNote(`In the app, this searches the pages for ${message.query}.`); return;
			case 'create': if (message.title) { make(message.pageType, message.title, message.properties, message.quiet); } else { setAsking({ type: message.pageType }); } return;
			case 'rename': { const name = pageFileName(message.title); const to = tab.replace(/[^/]*$/, name + '.md'); if (to !== tab && files.has(to)) { setNote('There is already a page with this name.'); return; } const next = new Map<string, Held>(); for (const [path, file] of files) { const linked = relinkPage(file.text, path, { before: tab, after: to }, held.names); next.set(path === tab ? to : path, { ...file, text: path === tab ? withProperty(linked, 'title', name === message.title ? undefined : message.title) : linked, rev: linked === file.text ? file.rev : file.rev + 1 }); } files = next; setTabs(before => before.map(path => path === tab ? to : path)); setTab(to); setTurn(now => now + 1); return; }
			case 'resource': setNote(`In the app, this selects ${message.address} on the canvas.`); return;
			case 'download': { const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([message.html], { type: 'text/html' })); link.download = pageFileName(message.name) + '.html'; link.click(); return; }
			case 'ask': setNote('In the app, this opens AI Studio with a message about this page.'); return;
			case 'text': setNote('In the app, this opens the Markdown text of the file.'); return;
			case 'picture': tell({ type: 'picture', id: message.id }); setNote('In the app, the picture is saved in docs/assets.'); return;
		}
	};
	const types = [...new Set(held.pages.map(page => page.type))].sort((a, b) => { const order = pageTypes.map(type => type.id); return a === '' ? 1 : b === '' ? -1 : order.indexOf(a) - order.indexOf(b); }); const title = (path: string) => path === BOARD ? 'Project documents' : held.pages.find(page => page.path === path)?.title ?? nameOf(path); const rank = (page: PageSummary) => ['In progress', 'To do', 'Backlog', 'Done', 'Cancelled'].indexOf(workStatus(propertyOf(page, 'status')));
	return <div className="shell"><nav aria-label="Documents"><header><b>Documents</b><button type="button" aria-label="New page" title="New page" onClick={() => setAsking({})}><FilePlus2 size={16}/></button><button type="button" aria-label="Work board" title="Work board" onClick={() => open(BOARD)}><LayoutDashboard size={16}/></button><button type="button" aria-label={dark ? 'Light theme' : 'Dark theme'} title={dark ? 'Light theme' : 'Dark theme'} onClick={() => setDark(!dark)}>{dark ? <Sun size={16}/> : <Moon size={16}/>}</button></header>
		<div>{types.map(id => { const pages = held.pages.filter(page => page.type === id); return <section key={id}><button type="button" aria-expanded={!closed.has(id)} onClick={() => setClosed(before => { const next = new Set(before); if (!next.delete(id)) { next.add(id); } return next; })}><ChevronDown size={14}/>{id ? typeOf(id).plural : 'Other Markdown files'}<small>{pages.length}</small></button>{!closed.has(id) && (id === 'work' ? pages.sort((a, b) => rank(a) - rank(b) || byUrgency(a, b)) : pages).map(page => <button key={page.path} type="button" className="shell-page" aria-current={tab === page.path || undefined} onClick={() => open(page.path)}><i style={{ background: typeOf(page.type || 'note').colour }}/><span>{page.title}</span><small>{valueText(propertyOf(page, 'status'))}</small></button>)}</section>; })}</div></nav>
		<Dock side="left" layout={layout} change={setLayout} content={content}/><div className="shell-main"><div className="shell-tabs" role="tablist">{tabs.map(path => <span key={path} aria-selected={path === tab} role="tab" tabIndex={0} onClick={() => setTab(path)} onKeyDown={event => { if (event.key === 'Enter') { setTab(path); } }}>{title(path)}<button type="button" aria-label={'Close ' + title(path)} onClick={event => { event.stopPropagation(); const left = tabs.filter(item => item !== path); const next = left.length ? left : [BOARD]; setTabs(next); if (tab === path) { setTab(next.at(-1)!); } }}><X size={13}/></button></span>)}</div>
			<div className="shell-body"><Documents key={tab} view={tab === BOARD ? 'library' : 'page'}/></div><Dock side="bottom" layout={layout} change={setLayout} content={content}/>{note && <p className="shell-note" role="status">{note}</p>}</div><Dock side="right" layout={layout} change={setLayout} content={content}/>
		{asking && <form className="shell-ask" onSubmit={event => { event.preventDefault(); const data = new FormData(event.currentTarget); const name = String(data.get('title')).trim(); if (name) { make(String(data.get('type')), name); setAsking(null); } }} onKeyDown={event => { if (event.key === 'Escape') { setAsking(null); } }}><select name="type" aria-label="Type of page" defaultValue={asking.type ?? 'note'}>{pageTypes.map(type => <option key={type.id} value={type.id}>{type.label}</option>)}</select><input name="title" aria-label="Title" placeholder="Title" autoFocus defaultValue={asking.title}/><button type="submit" className="primary-button">Make</button></form>}</div>;
}
createRoot(document.getElementById('root')!).render(<Shell/>);
