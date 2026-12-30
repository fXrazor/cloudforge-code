/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The menus of a page: rows with a name, rows that open more beside them, small grids and colours.

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronRight, CodeXml, Heading1, Heading2, Heading3, Heading4, Info, List, ListOrdered, ListTodo, Quote, Type } from 'lucide-react';
import { ColourPanel, type Colours } from './ColourPanel.tsx';
import type { BlockKind } from './pagePlugins.ts';

/** What a line can be. */
export const turns: { kind: BlockKind; label: string; icon: ReactNode; hint?: string; words?: string }[] = [
	{ kind: 'text', label: 'Text', icon: <Type/>, words: 'paragraph plain' }, { kind: 'h1', label: 'Heading 1', icon: <Heading1/>, hint: '#', words: 'title h1' }, { kind: 'h2', label: 'Heading 2', icon: <Heading2/>, hint: '##', words: 'h2' }, { kind: 'h3', label: 'Heading 3', icon: <Heading3/>, hint: '###', words: 'h3' }, { kind: 'h4', label: 'Heading 4', icon: <Heading4/>, hint: '####', words: 'h4' },
	{ kind: 'bullets', label: 'Bulleted list', icon: <List/>, hint: '-', words: 'bullet unordered' }, { kind: 'numbers', label: 'Numbered list', icon: <ListOrdered/>, hint: '1.', words: 'ordered' }, { kind: 'tasks', label: 'To-do list', icon: <ListTodo/>, hint: '[]', words: 'task checkbox todo check' },
	{ kind: 'quote', label: 'Quote', icon: <Quote/>, hint: '>' }, { kind: 'toggle', label: 'Toggle', icon: <ChevronRight/>, words: 'fold collapse details hide' }, { kind: 'code', label: 'Code', icon: <CodeXml/>, hint: '```', words: 'terraform hcl json yaml script' }, { kind: 'note', label: 'Callout', icon: <Info/>, words: 'info banner note' }
];

export interface Place { x: number; y: number }
export interface Pick { label: string; icon: ReactNode; run: () => void; on?: boolean; off?: boolean }
export type Row = Pick & { keys?: string; /** Takes something away. */ danger?: boolean };
/** A row that opens more rows beside it. */
export interface Branch { label: string; icon: ReactNode; more: readonly Item[]; on?: boolean; off?: boolean }
export type Item = { head: string; now?: string } | { line: true } | { grid: readonly Pick[] } | { colours: Colours } | { find: string; rows: (search: string) => readonly Row[] } | { ask: string; done: (text: string) => void } | Row | Branch;

/** The rows themselves, for a menu that is placed by what it belongs to. */
export function Rows({ items, open, toggle }: { items: readonly Item[]; /** The row whose own rows are shown. */ open?: number; toggle?: (index: number, row: HTMLElement, by: 'mouse' | 'click' | 'key') => void }) {
	return <>{items.map((item, index) => 'head' in item ? <h6 key={index}>{item.head}{item.now && <span>{item.now}</span>}</h6>
		: 'line' in item ? <hr key={index}/>
		: 'grid' in item ? <div key={index} className="page-picks" role="group">{item.grid.map(pick => <button key={pick.label} type="button" role={pick.on === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={pick.on} aria-label={pick.label} title={pick.label} disabled={pick.off} onClick={pick.run}>{pick.icon}</button>)}</div>
		: 'colours' in item ? <ColourPanel key={index} {...item.colours}/>
		: 'find' in item ? <Finder key={index} item={item}/>
		: 'ask' in item ? <form key={index} className="page-menu-ask" onSubmit={event => { event.preventDefault(); item.done(String(new FormData(event.currentTarget).get('text'))); }}><input name="text" aria-label={item.ask} placeholder={item.ask} maxLength={60} autoComplete="off" onKeyDown={event => { if (event.key !== 'Escape' && event.key !== 'ArrowDown' && event.key !== 'ArrowUp') { event.stopPropagation(); } }}/></form>
		: 'more' in item ? <button key={index} type="button" role="menuitem" className={item.on ? 'is-on' : undefined} aria-haspopup="menu" aria-expanded={open === index} disabled={item.off} onPointerEnter={event => { if (event.pointerType === 'mouse') { toggle?.(index, event.currentTarget, 'mouse'); } }} onClick={event => toggle?.(index, event.currentTarget, event.detail ? 'click' : 'key')} onKeyDown={event => { if (event.key === 'ArrowRight') { event.preventDefault(); event.stopPropagation(); toggle?.(index, event.currentTarget, 'key'); } }}>{item.icon}<span>{item.label}</span><ChevronRight className="page-more"/></button>
		: <button key={index} type="button" role={item.on === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.on} className={item.danger ? 'is-danger' : undefined} disabled={item.off} onPointerEnter={event => { if (event.pointerType === 'mouse') { toggle?.(-1, event.currentTarget, 'mouse'); } }} onClick={item.run}>{item.icon}<span>{item.label}</span>{item.keys && <small>{item.keys}</small>}</button>)}</>;
}

/** Rows that a word narrows down. Enter takes the first. */
function Finder({ item }: { item: Extract<Item, { find: string }> }) {
	const [search, setSearch] = useState(''); const rows = item.rows(search.trim()); const field = useRef<HTMLInputElement>(null); useLayoutEffect(() => { fit(field.current?.closest<HTMLDivElement>('.page-menu') ?? null); }, [rows.length]);
	return <><input ref={field} type="search" className="page-find" aria-label={item.find} placeholder={item.find} value={search} maxLength={60} spellCheck={false} onChange={event => setSearch(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); rows.find(row => !row.off)?.run(); } if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.stopPropagation(); } }}/><div className="page-found">{rows.length ? <Rows items={rows}/> : <p>Nothing found.</p>}</div></>;
}

/** Up and down through the rows of a menu. */
function walk(event: React.KeyboardEvent, box: HTMLElement | null) {
	const by = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0; if (!by || !box) { return; }
	event.preventDefault(); event.stopPropagation(); const all = [...box.querySelectorAll<HTMLElement>('button:not(:disabled), input')]; all[(all.indexOf(document.activeElement as HTMLElement) + (by > 0 ? 1 : all.length - 1)) % all.length]?.focus();
}

/** A menu somewhere in the page. `up` opens it above its place, for the bar at the bottom. */
export function Menu({ at, items, close, back, up, still, keys }: { /** Keys that mean something while the menu is open, such as Delete. Says whether it used the key. */ keys?: (event: React.KeyboardEvent) => boolean; at: Place; items: readonly Item[]; close: () => void; /** For the rows of a row: back to that row. */ back?: () => void; up?: boolean; /** Opened by the mouse passing by, so the row it belongs to keeps the focus. */ still?: boolean }) {
	const box = useRef<HTMLDivElement>(null); const [sub, setSub] = useState<{ index: number; at: Place; row: HTMLElement; still: boolean } | null>(null); const later = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	useLayoutEffect(() => { fit(box.current); if (!still) { box.current?.querySelector<HTMLElement>('button:not(:disabled), input')?.focus({ preventScroll: true }); } return () => clearTimeout(later.current); }, []);
	const toggle = (index: number, row: HTMLElement, by: 'mouse' | 'click' | 'key') => {
		clearTimeout(later.current); if (index === sub?.index && by === 'mouse') { return; }
		const show = () => { if (index < 0) { setSub(null); return; } const room = roomOf(box.current!)!; const page = room.root.getBoundingClientRect(); const menu = box.current!.getBoundingClientRect(); const line = row.getBoundingClientRect(); const item = items[index]; const wide = item && 'more' in item && item.more.some(more => 'colours' in more) ? 294 : 236; const right = menu.right + wide < room.right || menu.left - room.left < wide;
			setSub({ index, row, still: by === 'mouse', at: { x: (right ? menu.right - 3 : menu.left - wide + 7) - page.left + room.root.scrollLeft, y: line.top - 6 - page.top + room.root.scrollTop } }); };
		// On the way to the rows beside it the mouse passes other rows.
		if (by === 'mouse') { later.current = setTimeout(show, sub ? 160 : 70); } else { show(); }
	};
	const shown = sub && items[sub.index]; const leave = () => { const row = sub?.row; setSub(null); row?.focus(); };
	return <><div className={'page-menu is-floating' + (items.some(item => 'colours' in item) ? ' is-colours' : '')} role="menu" ref={box} style={{ left: at.x, ...(up ? { bottom: `calc(100% - ${at.y}px)` } : { top: at.y }) }} onPointerEnter={() => clearTimeout(later.current)} onKeyDown={event => {
		if (event.key === 'Escape') { event.stopPropagation(); (back ?? close)(); return; } if (event.key === 'ArrowLeft' && back) { event.preventDefault(); event.stopPropagation(); back(); return; } if (!(event.target instanceof HTMLInputElement) && keys?.(event)) { event.preventDefault(); event.stopPropagation(); return; } walk(event, box.current);
	}}><Rows items={items} open={sub?.index} toggle={toggle}/></div>
		{shown && 'more' in shown && <Menu key={sub.index} at={sub.at} items={shown.more} close={close} keys={keys} back={leave} still={sub.still}/>}</>;
}
/** What something floating is placed in, and the part of it that shows: the page as it is scrolled, or the whole tab for the bar at the bottom. */
export function roomOf(box: HTMLElement): { readonly root: HTMLElement; readonly left: number; readonly right: number; readonly top: number; readonly bottom: number } | undefined {
	const root = box.closest<HTMLElement>('.page-float'); if (!root) { return undefined; } const outer = (root.classList.contains('page-dock') ? root.parentElement! : root.closest<HTMLElement>('.page-scroll') ?? root).getBoundingClientRect(); const scroll = root.classList.contains('page-dock') ? undefined : root.closest('.document-pages > article')?.getBoundingClientRect();
	return { root, left: outer.left, right: outer.right, top: Math.max(outer.top, scroll?.top ?? 0, 0), bottom: Math.min(outer.bottom, scroll?.bottom ?? innerHeight, innerHeight) };
}
/** Keeps something floating inside the part of the page that shows. */
export function fit(box: HTMLDivElement | null) {
	const room = box && roomOf(box); if (!box || !room) { return; }
	box.style.translate = ''; if (box.classList.contains('is-floating')) { box.style.maxHeight = Math.max(140, room.bottom - room.top - 12) + 'px'; } const inner = box.getBoundingClientRect();
	const x = Math.max(room.left + 6 - inner.left, Math.min(0, room.right - 8 - inner.right)); const y = Math.max(room.top + 4 - inner.top, Math.min(0, room.bottom - 8 - inner.bottom)); box.style.translate = `${x}px ${y}px`;
}
