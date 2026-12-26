/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The menus of a page: rows with a name, rows that open more beside them, small grids and colours.

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronRight, CodeXml, Heading1, Heading2, Heading3, Heading4, Info, List, ListOrdered, ListTodo, Quote, Type } from 'lucide-react';
import { markColours, type MarkColour } from '../markdownBlocks.ts';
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
export type Item = { head: string; now?: string } | { line: true } | { grid: readonly Pick[] } | { swatches: (colour: MarkColour | null) => void; ink?: boolean } | { ask: string; done: (text: string) => void } | Row | Branch;

/** The rows themselves, for a menu that is placed by what it belongs to. */
export function Rows({ items, open, toggle }: { items: readonly Item[]; /** The row whose own rows are shown. */ open?: number; toggle?: (index: number, row: HTMLElement, by: 'mouse' | 'click' | 'key') => void }) {
	return <>{items.map((item, index) => 'head' in item ? <h6 key={index}>{item.head}{item.now && <span>{item.now}</span>}</h6>
		: 'line' in item ? <hr key={index}/>
		: 'grid' in item ? <div key={index} className="page-picks" role="group">{item.grid.map(pick => <button key={pick.label} type="button" role={pick.on === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={pick.on} aria-label={pick.label} title={pick.label} disabled={pick.off} onClick={pick.run}>{pick.icon}</button>)}</div>
		: 'swatches' in item ? <Swatches key={index} onPick={item.swatches} ink={item.ink}/>
		: 'ask' in item ? <form key={index} className="page-menu-ask" onSubmit={event => { event.preventDefault(); item.done(String(new FormData(event.currentTarget).get('text'))); }}><input name="text" aria-label={item.ask} placeholder={item.ask} maxLength={60} autoComplete="off" onKeyDown={event => { if (event.key !== 'Escape' && event.key !== 'ArrowDown' && event.key !== 'ArrowUp') { event.stopPropagation(); } }}/></form>
		: 'more' in item ? <button key={index} type="button" role="menuitem" className={item.on ? 'is-on' : undefined} aria-haspopup="menu" aria-expanded={open === index} disabled={item.off} onPointerEnter={event => { if (event.pointerType === 'mouse') { toggle?.(index, event.currentTarget, 'mouse'); } }} onClick={event => toggle?.(index, event.currentTarget, event.detail ? 'click' : 'key')} onKeyDown={event => { if (event.key === 'ArrowRight') { event.preventDefault(); event.stopPropagation(); toggle?.(index, event.currentTarget, 'key'); } }}>{item.icon}<span>{item.label}</span><ChevronRight className="page-more"/></button>
		: <button key={index} type="button" role={item.on === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.on} className={item.danger ? 'is-danger' : undefined} disabled={item.off} onPointerEnter={event => { if (event.pointerType === 'mouse') { toggle?.(-1, event.currentTarget, 'mouse'); } }} onClick={item.run}>{item.icon}<span>{item.label}</span>{item.keys && <small>{item.keys}</small>}</button>)}</>;
}

/** Up and down through the rows of a menu. */
function walk(event: React.KeyboardEvent, box: HTMLElement | null) {
	const by = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0; if (!by || !box) { return; }
	event.preventDefault(); event.stopPropagation(); const all = [...box.querySelectorAll<HTMLElement>('button:not(:disabled), input')]; all[(all.indexOf(document.activeElement as HTMLElement) + (by > 0 ? 1 : all.length - 1)) % all.length]?.focus();
}

/** A menu somewhere in the page. `up` opens it above its place, for the bar at the bottom. */
export function Menu({ at, items, close, back, up, still }: { at: Place; items: readonly Item[]; close: () => void; /** For the rows of a row: back to that row. */ back?: () => void; up?: boolean; /** Opened by the mouse passing by, so the row it belongs to keeps the focus. */ still?: boolean }) {
	const box = useRef<HTMLDivElement>(null); const [sub, setSub] = useState<{ index: number; at: Place; row: HTMLElement; still: boolean } | null>(null); const later = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	useLayoutEffect(() => { fit(box.current); if (!still) { box.current?.querySelector<HTMLElement>('button:not(:disabled), input')?.focus({ preventScroll: true }); } return () => clearTimeout(later.current); }, []);
	const toggle = (index: number, row: HTMLElement, by: 'mouse' | 'click' | 'key') => {
		clearTimeout(later.current); if (index === sub?.index && by === 'mouse') { return; }
		const show = () => { if (index < 0) { setSub(null); return; } const editor = box.current!.closest('.page-editor')!; const page = editor.getBoundingClientRect(); const menu = box.current!.getBoundingClientRect(); const line = row.getBoundingClientRect(); const right = menu.right + 236 < page.right || menu.left - page.left < 236;
			setSub({ index, row, still: by === 'mouse', at: { x: (right ? menu.right - 3 : menu.left - 229) - page.left + editor.scrollLeft, y: line.top - 6 - page.top + editor.scrollTop } }); };
		// On the way to the rows beside it the mouse passes other rows.
		if (by === 'mouse') { later.current = setTimeout(show, sub ? 160 : 70); } else { show(); }
	};
	const shown = sub && items[sub.index]; const leave = () => { const row = sub?.row; setSub(null); row?.focus(); };
	return <><div className="page-menu is-floating" role="menu" ref={box} style={{ left: at.x, ...(up ? { bottom: `calc(100% - ${at.y}px)` } : { top: at.y }) }} onPointerEnter={() => clearTimeout(later.current)} onKeyDown={event => {
		if (event.key === 'Escape') { event.stopPropagation(); (back ?? close)(); return; } if (event.key === 'ArrowLeft' && back) { event.preventDefault(); event.stopPropagation(); back(); return; } walk(event, box.current);
	}}><Rows items={items} open={sub?.index} toggle={toggle}/></div>
		{shown && 'more' in shown && <Menu key={sub.index} at={sub.at} items={shown.more} close={close} back={leave} still={sub.still}/>}</>;
}
export const Swatches = ({ onPick, ink }: { onPick: (colour: MarkColour | null) => void; /** Colours for the letters. */ ink?: boolean }) => <div className={'page-swatches' + (ink ? ' is-ink' : '')} role="group" aria-label={ink ? 'Text colour' : 'Colour'}><button type="button" aria-label="No colour" title="No colour" onClick={() => onPick(null)}/>{markColours.map(colour => <button key={colour} type="button" className={colour} aria-label={colour[0].toUpperCase() + colour.slice(1)} title={colour[0].toUpperCase() + colour.slice(1)} onClick={() => onPick(colour)}>{ink && 'A'}</button>)}</div>;

/** Keeps something floating inside the part of the page that shows. */
export function fit(box: HTMLDivElement | null) {
	const page = box?.closest('.page-editor'); if (!box || !page) { return; }
	box.style.translate = ''; const inner = box.getBoundingClientRect(); const outer = page.getBoundingClientRect(); const scroll = page.closest('.page-scroll')?.getBoundingClientRect(); const top = Math.max(outer.top, scroll?.top ?? 0, 0); const bottom = Math.min(outer.bottom, scroll?.bottom ?? innerHeight, innerHeight);
	const x = Math.max(outer.left + 6 - inner.left, Math.min(0, outer.right - 8 - inner.right)); const y = Math.max(top + 4 - inner.top, Math.min(0, bottom - 8 - inner.bottom)); box.style.translate = `${x}px ${y}px`;
}
