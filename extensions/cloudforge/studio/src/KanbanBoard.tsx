/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type Dispatch, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, CalendarDays, Columns3, MoreHorizontal, NotebookText, Plus, Trash2, TriangleAlert, UserRound, X } from 'lucide-react';
import { cardsIn, isLate, kanbanColours, kanbanLimits, nextColumn, noteFromCard, tagLabels, type Kanban, type KanbanCard, type KanbanColumn, type KanbanEdit } from './kanban.ts';
import type { Action, BoardItem } from './model.ts';
import { resolveTag, type NoteTag } from './noteTags.ts';
import type { PageElement } from './pageLinks.ts';

/** What a board can point at, and what is wrong with the design now. */
export interface KanbanHost {
	readonly elements: readonly PageElement[];
	/** Selects an element on the canvas. */
	readonly show: (id: string) => void;
	readonly problems: readonly { readonly ref: string; readonly title: string; readonly message: string }[];
	readonly toCanvas: (at: { x: number; y: number }) => { x: number; y: number } | undefined;
	readonly tag: (label: string) => NoteTag;
}
export const KanbanContext = createContext<KanbanHost>({ elements: [], show: () => undefined, problems: [], toCanvas: () => undefined, tag: label => resolveTag([], label) });

const localToday = () => { const now = new Date(); return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-'); };
const shortDate = (due: string) => new Date(due + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const stop = (event: { stopPropagation(): void }) => event.stopPropagation();

/** A small panel beside something on the board. It sits above the canvas and keeps its size when zoomed. */
function BesidePanel({ anchor, label, onClose, children }: { anchor: () => Element | null | undefined; label: string; onClose: () => void; children: ReactNode }) {
	const root = useRef<HTMLDivElement>(null); const close = useRef(onClose); close.current = onClose; const beside = useRef(anchor); beside.current = anchor;
	useLayoutEffect(() => {
		const panel = root.current; const from = beside.current()?.getBoundingClientRect(); if (!panel || !from) { return; }
		if (!panel.matches(':popover-open')) { panel.showPopover(); }
		const fits = from.right + 10 + panel.offsetWidth < innerWidth; const left = fits ? from.right + 10 : from.left - 10 - panel.offsetWidth;
		panel.style.left = Math.max(8, Math.min(left, innerWidth - panel.offsetWidth - 8)) + 'px'; panel.style.top = Math.max(8, Math.min(from.top, innerHeight - panel.offsetHeight - 8)) + 'px';
		// Escape and Tab work in the panel at once, and the keyboard goes back to the card afterwards.
		panel.focus({ preventScroll: true }); return () => { if (document.activeElement === document.body || panel.contains(document.activeElement)) { (beside.current() as HTMLElement | null | undefined)?.focus({ preventScroll: true }); } };
	}, []);
	useEffect(() => {
		const outside = (event: Event) => { if (event.target instanceof Node && !root.current?.contains(event.target)) { close.current(); } };
		document.addEventListener('pointerdown', outside, true); document.addEventListener('wheel', outside, { capture: true, passive: true });
		return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('wheel', outside, true); };
	}, []);
	return <div ref={root} popover="manual" tabIndex={-1} className="kanban-panel nodrag nopan nowheel" role="dialog" aria-label={label} onPointerDown={stop} onClick={stop} onDoubleClick={stop} onContextMenu={stop}
		onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { onClose(); } }}>{children}</div>;
}

function CardPanel({ kanban, card, anchor, edit, onClose }: { kanban: Kanban; card: KanbanCard; anchor: () => Element | null | undefined; edit: (change: KanbanEdit) => void; onClose: () => void }) {
	const { elements, tag } = useContext(KanbanContext);
	const [draft, setDraft] = useState({ title: card.title, note: card.note ?? '', owner: card.owner ?? '', tags: card.tags?.map(item => item.label).join(', ') ?? '' });
	// Text is written once, on leaving a field or closing, so typing is one undo step.
	const write = () => { const { tags, ...words } = draft; edit({ op: 'card', id: card.id, patch: { ...words, tags: tagLabels(tags).map(label => card.tags?.find(item => item.label === label) ?? tag(label)) } }); };
	const field = (key: keyof typeof draft) => ({ value: draft[key], onChange: (event: { target: { value: string } }) => setDraft(now => ({ ...now, [key]: event.target.value })), onBlur: write });
	const lost = card.about && !elements.some(item => item.ref === card.about);
	return <BesidePanel anchor={anchor} label="Card" onClose={() => { write(); onClose(); }}>
		<header><strong>Card</strong><button type="button" aria-label="Close card" title="Close (Esc)" onClick={() => { write(); onClose(); }}><X size={15}/></button></header>
		<label>Title<textarea aria-label="Card title" rows={2} maxLength={kanbanLimits.title} {...field('title')}/></label>
		<div className="kanban-pair">
			<label>Column<select aria-label="Card column" value={card.column} onChange={event => edit({ op: 'move', id: card.id, column: event.target.value })}>{kanban.columns.map(column => <option key={column.id} value={column.id}>{column.title || 'Untitled'}</option>)}</select></label>
			<label>Due<input type="date" aria-label="Card due date" value={card.due ?? ''} onChange={event => edit({ op: 'card', id: card.id, patch: { due: event.target.value } })}/></label>
		</div>
		<label>About<select aria-label="What the card is about" value={card.about ?? ''} onChange={event => edit({ op: 'card', id: card.id, patch: { about: event.target.value } })}>
			<option value="">Nothing in the design</option>{lost && <option value={card.about}>{card.about} (no longer here)</option>}{elements.map(item => <option key={item.ref} value={item.ref}>{item.title} · {item.type}</option>)}
		</select></label>
		<div className="kanban-pair"><label>Owner<input aria-label="Card owner" maxLength={80} placeholder="Name" {...field('owner')}/></label><label>Tags<input aria-label="Card tags" placeholder="security, cost" {...field('tags')}/></label></div>
		<label>Notes<textarea aria-label="Card notes" rows={4} maxLength={kanbanLimits.note} {...field('note')}/></label>
		<button type="button" className="kanban-delete" onClick={() => { edit({ op: 'remove', id: card.id }); onClose(); }}><Trash2 size={14} aria-hidden="true"/>Delete card</button>
	</BesidePanel>;
}

function ColumnPanel({ kanban, column, anchor, edit, onClose }: { kanban: Kanban; column: KanbanColumn; anchor: () => Element | null | undefined; edit: (change: KanbanEdit) => void; onClose: () => void }) {
	const [title, setTitle] = useState(column.title); const at = kanban.columns.indexOf(column); const write = () => edit({ op: 'column', id: column.id, patch: { title } });
	return <BesidePanel anchor={anchor} label="Column" onClose={() => { write(); onClose(); }}>
		<header><strong>Column</strong><button type="button" aria-label="Close column" title="Close (Esc)" onClick={() => { write(); onClose(); }}><X size={15}/></button></header>
		<label>Name<input aria-label="Column name" maxLength={kanbanLimits.name} value={title} onChange={event => setTitle(event.target.value)} onBlur={write}/></label>
		<label title="The number turns red when the column holds more">Most cards at once<input type="number" aria-label="Most cards at once" min={1} max={99} placeholder="No limit" value={column.limit ?? ''} onChange={event => edit({ op: 'column', id: column.id, patch: { limit: event.target.value ? Number(event.target.value) : undefined } })}/></label>
		<div className="kanban-colours" role="group" aria-label="Column colour">{kanbanColours.map(colour => <button key={colour} type="button" aria-label={'Column colour ' + colour} aria-pressed={column.colour === colour} style={{ background: colour }} onClick={() => edit({ op: 'column', id: column.id, patch: { colour } })}/>)}</div>
		<div className="kanban-pair"><button type="button" disabled={at === 0} onClick={() => edit({ op: 'moveColumn', id: column.id, by: -1 })}><ArrowLeft size={14} aria-hidden="true"/>Left</button><button type="button" disabled={at === kanban.columns.length - 1} onClick={() => edit({ op: 'moveColumn', id: column.id, by: 1 })}>Right<ArrowRight size={14} aria-hidden="true"/></button></div>
		<button type="button" className="kanban-delete" disabled={kanban.columns.length < 2} title="Its cards go to the column beside it" onClick={() => { edit({ op: 'removeColumn', id: column.id }); onClose(); }}><Trash2 size={14} aria-hidden="true"/>Delete column</button>
	</BesidePanel>;
}

function CardFace({ kanban, card }: { kanban: Kanban; card: KanbanCard }) {
	const { elements, show } = useContext(KanbanContext); const about = card.about ? elements.find(item => item.ref === card.about) : undefined; const late = isLate(kanban, card, localToday());
	return <>
		{!!card.tags?.length && <span className="kanban-tags">{card.tags.map(tag => <span key={tag.label} style={{ background: tag.color }}>{tag.label}</span>)}</span>}
		<span className="kanban-title">{card.title}</span>
		{card.about && (about
			? <button type="button" className="kanban-about" title={'Show ' + about.title + ' on the canvas'} onPointerDown={stop} onClick={event => { event.stopPropagation(); show(about.id); }}>{about.icon && <img src={about.icon} alt="" draggable={false}/>}<span>{about.title}</span></button>
			: <span className="kanban-about is-lost" title={card.about + ' is no longer in this design'}><span>{card.about}</span></span>)}
		{(card.owner || card.due || card.note) && <span className="kanban-meta">
			{card.owner && <span><UserRound size={12} aria-hidden="true"/>{card.owner}</span>}{card.due && <span className={late ? 'is-late' : undefined}><CalendarDays size={12} aria-hidden="true"/>{shortDate(card.due)}{late ? ' · late' : ''}</span>}{card.note && <span title="Has notes"><NotebookText size={12} aria-label="Has notes"/></span>}
		</span>}
	</>;
}

type Dragging = { id: string; x: number; y: number; column?: string; at: number; out: boolean };

/** The board itself: drag cards between columns, click one to fill it in, drag the title bar to move the whole board. */
export function KanbanBoard({ item, editable, dispatch }: { item: BoardItem; editable: boolean; dispatch: Dispatch<Action> }) {
	const kanban = item.kanban!; const host = useContext(KanbanContext); const root = useRef<HTMLDivElement>(null);
	const [adding, setAdding] = useState<string>(); const [openCard, setOpenCard] = useState<string>(); const [openColumn, setOpenColumn] = useState<string>(); const [naming, setNaming] = useState(false); const [drag, setDrag] = useState<Dragging>();
	const press = useRef<{ id: string; x: number; y: number; scale: number; moved: boolean }>(undefined); const cancelled = useRef(false);
	const edit = (change: KanbanEdit) => dispatch({ type: 'canvas', command: { kind: 'kanban', id: item.id, edit: change } });
	const card = kanban.cards.find(entry => entry.id === openCard); const column = kanban.columns.find(entry => entry.id === openColumn);
	const known = new Set(kanban.cards.map(entry => entry.about)); const problems = host.problems.filter(problem => !known.has(problem.ref));

	const target = (event: ReactPointerEvent, id: string): Pick<Dragging, 'column' | 'at' | 'out'> => {
		const board = root.current!.getBoundingClientRect(); const out = event.clientX < board.left || event.clientX > board.right || event.clientY < board.top || event.clientY > board.bottom; if (out) { return { at: 0, out }; }
		const lists = [...root.current!.querySelectorAll<HTMLElement>('.kanban-column')]; const list = lists.find(entry => event.clientX <= entry.getBoundingClientRect().right + 5) ?? lists.at(-1)!;
		const cards = [...list.querySelectorAll<HTMLElement>('.kanban-card')].filter(entry => entry.dataset.card !== id); const below = cards.findIndex(entry => { const box = entry.getBoundingClientRect(); return event.clientY < box.top + box.height / 2; });
		return { column: list.dataset.column, at: below < 0 ? cards.length : below, out };
	};
	const down = (event: ReactPointerEvent<HTMLElement>, id: string) => {
		if (!editable || event.button !== 0) { return; }
		event.stopPropagation(); const box = event.currentTarget.getBoundingClientRect(); press.current = { id, x: event.clientX, y: event.clientY, scale: box.width / event.currentTarget.offsetWidth || 1, moved: false };
	};
	const move = (event: ReactPointerEvent<HTMLElement>) => {
		const from = press.current; if (!from) { return; }
		const x = event.clientX - from.x; const y = event.clientY - from.y; if (!from.moved && Math.hypot(x, y) < 5) { return; }
		if (!from.moved) { from.moved = true; event.currentTarget.setPointerCapture(event.pointerId); }
		setDrag({ id: from.id, x: x / from.scale, y: y / from.scale, ...target(event, from.id) });
	};
	const up = (event: ReactPointerEvent<HTMLElement>) => {
		const from = press.current; press.current = undefined; if (!from?.moved || !drag) { return; }
		setDrag(undefined); const moved = kanban.cards.find(entry => entry.id === from.id); const at = drag.out ? host.toCanvas({ x: event.clientX, y: event.clientY }) : undefined;
		if (moved && at) { dispatch({ type: 'canvas', command: { kind: 'kanbanOut', id: item.id, card: moved.id, item: noteFromCard(moved, crypto.randomUUID(), { x: Math.round(at.x - 110), y: Math.round(at.y - 30) }) } }); }
		else if (drag.column) { edit({ op: 'move', id: from.id, column: drag.column, at: drag.at }); }
	};
	const keys = (event: ReactKeyboardEvent, entry: KanbanCard) => {
		if (event.target !== event.currentTarget) { return; }
		if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); setOpenCard(entry.id); return; }
		if (!editable) { return; }
		if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); event.stopPropagation(); edit({ op: 'remove', id: entry.id }); return; }
		if (!event.altKey || !event.key.startsWith('Arrow')) { return; }
		event.preventDefault(); event.stopPropagation(); const place = cardsIn(kanban, entry.column).indexOf(entry); const columnAt = kanban.columns.findIndex(other => other.id === entry.column); const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
		if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { if (place + step >= 0) { edit({ op: 'move', id: entry.id, column: entry.column, at: place + step }); } } else if (kanban.columns[columnAt + step]) { edit({ op: 'move', id: entry.id, column: kanban.columns[columnAt + step].id }); }
	};
	const finishName = (value: string) => { setNaming(false); if (!cancelled.current && value.trim() && value.trim() !== item.text) { dispatch({ type: 'updateItem', id: item.id, patch: { text: value.trim().slice(0, kanbanLimits.name) } }); } cancelled.current = false; };
	const find = (key: 'card' | 'column', id: string) => () => root.current?.querySelector(`[data-${key}="${CSS.escape(id)}"]`);

	return <div ref={root} className="kanban" style={{ background: item.fill, borderColor: item.strokeColor }}>
		<header className="kanban-head">
			<Columns3 size={16} aria-hidden="true"/>
			{naming ? <input className="nodrag nopan" aria-label="Board name" autoFocus defaultValue={item.text} maxLength={kanbanLimits.name} onFocus={event => event.target.select()} onBlur={event => finishName(event.target.value)} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') { event.currentTarget.blur(); } else if (event.key === 'Escape') { cancelled.current = true; event.currentTarget.blur(); } }}/>
				: <strong onDoubleClick={event => { event.stopPropagation(); if (editable) { setNaming(true); } }}>{item.text || 'Kanban board'}</strong>}
			{editable && <span className="kanban-tools nodrag nopan" onDoubleClick={stop}>
				{problems.length > 0 && <button type="button" title="Adds a card for each resource with something to fix, linked to it" onClick={event => { event.stopPropagation(); edit({ op: 'addMany', cards: problems.map(problem => ({ id: crypto.randomUUID(), column: kanban.columns[0].id, title: `Fix ${problem.title}: ${problem.message}`.slice(0, kanbanLimits.title), about: problem.ref, tags: [host.tag('Issue')] })) }); }}><TriangleAlert size={13} aria-hidden="true"/>Add {problems.length} {problems.length === 1 ? 'issue' : 'issues'}</button>}
				{kanban.columns.length < kanbanLimits.columns && <button type="button" onClick={event => { event.stopPropagation(); const next = nextColumn(kanban, 'New column', crypto.randomUUID()); edit({ op: 'addColumn', column: next }); }}><Plus size={13} aria-hidden="true"/>Column</button>}
			</span>}
		</header>
		<div className="kanban-columns">{kanban.columns.map(entry => { const cards = cardsIn(kanban, entry.id); const over = !!entry.limit && cards.length > entry.limit; const rest = cards.filter(other => other.id !== drag?.id); const line = drag?.column === entry.id ? drag.at : -1; return <section key={entry.id} className="kanban-column" data-column={entry.id} data-drop={line >= 0 || undefined} aria-label={entry.title} style={{ '--column': entry.colour } as CSSProperties}>
			<div className="kanban-column-head"><i aria-hidden="true"/><strong title={entry.title}>{entry.title || 'Untitled'}</strong><span className={'kanban-count' + (over ? ' is-over' : '')} title={entry.limit ? `${cards.length} of at most ${entry.limit}` : undefined}>{cards.length}{entry.limit ? '/' + entry.limit : ''}</span>
				{editable && <button type="button" className="nodrag nopan" aria-label={'Column options for ' + entry.title} title="Column options" onDoubleClick={stop} onClick={event => { event.stopPropagation(); setOpenColumn(entry.id); }}><MoreHorizontal size={15}/></button>}</div>
			<div className="kanban-cards nowheel">{cards.map(other => { const at = rest.indexOf(other); return <article key={other.id} className="kanban-card nodrag nopan" data-card={other.id} data-before={line >= 0 && at === line || undefined} data-after={line >= rest.length && at === rest.length - 1 && at >= 0 || undefined} data-dragging={drag?.id === other.id || undefined} tabIndex={0} role="button" aria-label={other.title}
				style={drag?.id === other.id ? { translate: `${drag.x}px ${drag.y}px` } : undefined}
				onPointerDown={event => down(event, other.id)} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { press.current = undefined; setDrag(undefined); }} onDoubleClick={stop} onKeyDown={event => keys(event, other)}
				onClick={() => { if (editable && !drag) { setOpenCard(other.id); } }}><CardFace kanban={kanban} card={other}/></article>; })}
				{adding === entry.id && <textarea className="kanban-new nodrag nopan" aria-label="New card" autoFocus rows={2} placeholder="What needs doing? Enter adds it" onPointerDown={stop} onDoubleClick={stop}
					onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { cancelled.current = true; setAdding(undefined); } else if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); edit({ op: 'add', card: { id: crypto.randomUUID(), column: entry.id, title: event.currentTarget.value } }); event.currentTarget.value = ''; } }}
					onBlur={event => { if (!cancelled.current && event.target.value.trim()) { edit({ op: 'add', card: { id: crypto.randomUUID(), column: entry.id, title: event.target.value } }); } cancelled.current = false; setAdding(undefined); }}/>}
			</div>
			{editable && adding !== entry.id && <button type="button" className="kanban-add nodrag nopan" onDoubleClick={stop} onClick={event => { event.stopPropagation(); setAdding(entry.id); }}><Plus size={14} aria-hidden="true"/>Add card</button>}
		</section>; })}</div>
		{card && <CardPanel key={card.id} kanban={kanban} card={card} anchor={find('card', card.id)} edit={edit} onClose={() => setOpenCard(undefined)}/>}
		{column && <ColumnPanel key={column.id} kanban={kanban} column={column} anchor={find('column', column.id)} edit={edit} onClose={() => setOpenColumn(undefined)}/>}
	</div>;
}
