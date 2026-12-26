/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useMemo, useState, type ReactNode } from 'react';
import { ArrowUpFromLine, CornerDownRight, Link2, Plus } from 'lucide-react';
import type { PageSummary } from '../../../src/documents/pageLibrary.ts';
import { typeOf } from '../../../src/documents/pageTypes.ts';
import { noteBox, noteTree, numberOf, type NoteNode } from '../../../src/documents/zettelkasten.ts';
import { post, useShown } from './host.ts';

type Find = (name: string, from: string) => PageSummary | undefined;
const openPage = (page: PageSummary) => (event: { ctrlKey: boolean; metaKey: boolean }) => post({ type: 'open', path: page.path, beside: event.ctrlKey || event.metaKey });

/** What a note can do next: go on in another note, or become a permanent one. */
export function NoteStrip({ path, type, locked, before }: { path: string; type: string; locked: boolean; /** Sends what was typed last. */ before: () => void }) {
	const { pages, find } = useShown(); const next = useMemo(() => type === 'permanent' ? noteTree(pages, find).byPath.get(path)?.children ?? [] : [], [pages, find, path, type]);
	if (type === 'index' || locked && !next.length) { return null; }
	return <section className="note-strip" aria-label="This note">{next.length > 0 && <><h2>Continued in</h2>{next.map(({ page }) => <NoteLink key={page.path} page={page}/>)}</>}
		{!locked && (type === 'fleeting' ? <p>A quick thought. When it is worth keeping, write it out as one idea.<button type="button" className="quiet-button" onClick={() => { before(); post({ type: 'keep' }); }}><ArrowUpFromLine size={14}/>Make it permanent</button></p>
			: <button type="button" className="note-continue" onClick={() => { before(); post({ type: 'continue' }); }}><CornerDownRight size={14}/>{type === 'literature' ? 'Write a permanent note from this' : 'Continue this note'}</button>)}</section>;
}
const NoteLink = ({ page }: { page: PageSummary }) => <button type="button" className="note-link" title={page.path} onClick={openPage(page)}><b className="note-number">{numberOf(page) || '–'}</b><span>{page.title}</span></button>;

/** Every note of the project: the permanent ones in the order they continue each other, and beside them what still waits. */
export function NoteBoxView({ pages, all, find, searching }: { pages: readonly PageSummary[]; /** Also what a search leaves out. */ all: readonly PageSummary[]; find: Find; searching: boolean }) {
	const [thought, setThought] = useState(''); const tree = useMemo(() => noteTree(all, find), [all, find]); const held = useMemo(() => new Set(pages.map(page => page.path)), [pages]); const box = useMemo(() => noteBox(all), [all]);
	const links = useMemo(() => { const count = new Map<string, number>(); for (const page of all) { for (const link of page.links) { count.set(link, (count.get(link) ?? 0) + 1); } } return count; }, [all]);
	const shown = (list: readonly PageSummary[]) => list.filter(page => held.has(page.path)); const notes = [...tree.byPath.values()].filter(({ page }) => held.has(page.path));
	const row = (node: NoteNode): ReactNode => { const { page, children } = node; const count = (links.get(page.path) ?? 0) + page.links.length; return <li key={page.path}><div className="note-row"><button type="button" className="note-open" onClick={openPage(page)}><b className="note-number">{numberOf(page) || '–'}</b><strong>{page.title}</strong>{page.excerpt && <span>{page.excerpt}</span>}</button>{count > 0 && <small title={count === 1 ? '1 link to or from this note' : count + ' links to or from this note'}><Link2 size={12}/>{count}</small>}<button type="button" className="tab-tool" aria-label={'Continue ' + page.title} title="Continue this note" onClick={() => post({ type: 'continue', path: page.path })}><CornerDownRight size={15}/></button></div>{!searching && children.length > 0 && <ol>{children.map(row)}</ol>}</li>; };
	const group = (name: string, list: readonly PageSummary[], hint: string, more?: (page: PageSummary) => ReactNode, always = false) => (always || list.length > 0) && <section><h2>{name}<small>{list.length}</small></h2>{list.length ? list.slice(0, 50).map(page => <div key={page.path} className="note-side"><button type="button" title={page.excerpt || page.title} onClick={openPage(page)}><i className="type-dot" style={{ background: typeOf(page.type).colour }}/><span>{page.title}</span></button>{more?.(page)}</div>) : <p>{hint}</p>}</section>;
	return <div className="note-box"><div className="note-main">{notes.length ? <ol>{(searching ? notes : tree.top).map(row)}</ol> : <div className="library-empty"><p>{searching ? 'No permanent note matches this search.' : 'A permanent note holds one idea in your own words and links to others. Each one gets a number, and a note that continues 1 becomes 1a.'}</p></div>}</div>
		<aside><form onSubmit={event => { event.preventDefault(); if (thought.trim()) { post({ type: 'create', pageType: 'fleeting', title: thought.trim(), quiet: true }); setThought(''); } }}><Plus size={14} aria-hidden="true"/><input aria-label="Write down a thought" placeholder="Write down a thought" maxLength={200} value={thought} onChange={event => setThought(event.target.value)}/></form>
			{group('Fleeting notes', shown(box.inbox), 'Nothing waits here.', page => <button type="button" className="tab-tool" aria-label={'Make ' + page.title + ' permanent'} title="Make it permanent" onClick={() => post({ type: 'keep', path: page.path })}><ArrowUpFromLine size={14}/></button>, !searching)}
			{group('Index notes', shown(box.index), '')}{group('Literature notes', shown(box.literature), '', page => <button type="button" className="tab-tool" aria-label={'Write a permanent note from ' + page.title} title="Write a permanent note from this" onClick={() => post({ type: 'continue', path: page.path })}><CornerDownRight size={14}/></button>)}{group('Not linked yet', shown(box.loose), '')}</aside></div>;
}
