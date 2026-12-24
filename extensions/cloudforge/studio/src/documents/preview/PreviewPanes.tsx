/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Fragment, useState, type DragEvent, type ReactNode } from 'react';
import { ChevronDown, Link2, Plus } from 'lucide-react';
import { headingTree, type HeadingNode, type LinkedPage, type PageAround, type PageLine } from '../../../../src/documents/pageAround.ts';
import type { PageSummary } from '../../../../src/documents/pageLibrary.ts';
import type { PageHeading } from '../../../../src/documents/pageModel.ts';
import { paneIds, type PaneId } from '../../../../src/documents/pageProtocol.ts';
import { definitionOf, typeOf } from '../../../../src/documents/pageTypes.ts';
import { Documents } from '../Documents.tsx';

// VS Code gives every view a header to drag, a border to pull and a place that is remembered. A browser does not, so
// this does the same for the three panes of the preview.

export type Side = 'left' | 'right' | 'bottom';
export interface PaneLayout { readonly sides: Readonly<Record<Side, readonly PaneId[]>>; readonly size: Readonly<Record<Side, number>>; readonly share: Readonly<Record<PaneId, number>>; readonly folded: readonly PaneId[]; readonly hidden: readonly PaneId[] }
const KEY = 'cloudforge.preview.panes'; const usual: PaneLayout = { sides: { left: [], right: [...paneIds], bottom: [] }, size: { left: 240, right: 300, bottom: 240 }, share: { links: 3, outline: 2, graph: 4 }, folded: [], hidden: [] };
export function usePaneLayout(): [PaneLayout, (next: Partial<PaneLayout>) => void] {
	const [layout, setLayout] = useState((): PaneLayout => { try { const held = JSON.parse(localStorage.getItem(KEY) ?? 'null') as PaneLayout | null; return held && paneIds.every(pane => Object.values(held.sides).flat().includes(pane)) ? held : usual; } catch { return usual; } });
	return [layout, next => setLayout(before => { const after = { ...before, ...next }; try { localStorage.setItem(KEY, JSON.stringify(after)); } catch { /* It is only remembered where the browser allows it. */ } return after; })];
}
const DRAG = 'application/x-cloudforge-pane'; const names: Record<PaneId, string> = { links: 'Links', outline: 'Outline', graph: 'Graph' };
export interface PaneContent { readonly title: string; readonly around?: PageAround; readonly headings: readonly PageHeading[]; readonly reading: number; readonly go: (path: string, place?: { index: number } | { text: string; words: string }) => void; readonly make: (name: string) => void; readonly reveal: (address: string) => void; readonly link: (page: PageSummary, line: PageLine) => void }

function useDrop(drop: (pane: PaneId) => void) { const [over, setOver] = useState(false); return { 'data-over': over || undefined, onDragOver: (event: DragEvent) => { if (event.dataTransfer.types.includes(DRAG)) { event.preventDefault(); event.stopPropagation(); setOver(true); } }, onDragLeave: () => setOver(false), onDrop: (event: DragEvent) => { setOver(false); const pane = event.dataTransfer.getData(DRAG); if (pane) { event.preventDefault(); event.stopPropagation(); drop(pane as PaneId); } } }; }
function pull(event: React.PointerEvent, move: (by: { x: number; y: number }) => void) { event.preventDefault(); const element = event.currentTarget as HTMLElement; element.setPointerCapture(event.pointerId); const { clientX, clientY } = event; const on = (next: PointerEvent) => move({ x: next.clientX - clientX, y: next.clientY - clientY }); const off = () => { element.removeEventListener('pointermove', on); element.removeEventListener('pointerup', off); element.removeEventListener('pointercancel', off); }; element.addEventListener('pointermove', on); element.addEventListener('pointerup', off); element.addEventListener('pointercancel', off); }

export function Dock({ side, layout, change, content }: { side: Side; layout: PaneLayout; change: (next: Partial<PaneLayout>) => void; content: PaneContent }) {
	const panes = layout.sides[side].filter(pane => !layout.hidden.includes(pane)); const size = layout.size[side];
	const place = (pane: PaneId, before?: PaneId) => { if (pane === before) { return; } const sides = Object.fromEntries(Object.entries(layout.sides).map(([key, held]) => [key, held.filter(item => item !== pane)])) as Record<Side, PaneId[]>; const at = before ? sides[side].indexOf(before) : -1; sides[side].splice(at < 0 ? sides[side].length : at, 0, pane); change({ sides }); };
	const drop = useDrop(pane => place(pane)); if (!panes.length) { return <div className={`dock dock-${side} is-empty`} {...drop}><span>Drop the pane here</span></div>; }
	const wide = side === 'bottom'; const open = panes.filter(pane => !layout.folded.includes(pane));
	return <div className={`dock dock-${side}`} style={wide ? { height: size } : { width: size }} {...drop}>
		<i className="dock-edge" role="separator" title="Drag to resize" onPointerDown={event => pull(event, by => change({ size: { ...layout.size, [side]: Math.min(700, Math.max(140, size + (side === 'right' ? -by.x : side === 'left' ? by.x : -by.y))) } }))}/>
		{panes.map((pane, at) => { const folded = layout.folded.includes(pane); const before = panes.slice(0, at).reverse().find(item => !layout.folded.includes(item)); return <Fragment key={pane}>
			{at > 0 && !folded && before && <i className={'pane-edge' + (wide ? ' is-wide' : '')} role="separator" title="Drag to resize" onPointerDown={event => { const box = event.currentTarget.parentElement!.getBoundingClientRect(); const total = open.reduce((sum, item) => sum + layout.share[item], 0); const both = layout.share[pane] + layout.share[before]; const first = layout.share[before]; pull(event, by => { const next = Math.min(both - .4, Math.max(.4, first + (wide ? by.x / box.width : by.y / box.height) * total)); change({ share: { ...layout.share, [before]: next, [pane]: both - next } }); }); }}/>}
			<Pane pane={pane} folded={folded} share={layout.share[pane]} title={content.title} onFold={() => change({ folded: folded ? layout.folded.filter(item => item !== pane) : [...layout.folded, pane] })} onPlace={other => place(other, pane)}>{pane === 'links' ? <Links {...content}/> : pane === 'outline' ? <Outline {...content}/> : <Documents view="graph"/>}</Pane></Fragment>; })}</div>;
}
function Pane({ pane, folded, share, title, onFold, onPlace, children }: { pane: PaneId; folded: boolean; share: number; title: string; onFold: () => void; onPlace: (pane: PaneId) => void; children: ReactNode }) {
	const drop = useDrop(onPlace); return <section className="pane" aria-label={names[pane]} style={folded ? { flex: 'none' } : { flex: `${share} 1 0` }} {...drop}><button type="button" className="pane-head" aria-expanded={!folded} title="Drag to move this pane" draggable onDragStart={event => { event.dataTransfer.setData(DRAG, pane); event.dataTransfer.effectAllowed = 'move'; document.body.classList.add('is-moving-pane'); }} onDragEnd={() => document.body.classList.remove('is-moving-pane')} onClick={onFold}><ChevronDown size={14}/>{names[pane]}<small>{title}</small></button>{!folded && <div className="pane-body">{children}</div>}</section>;
}

const Marked = ({ line }: { line: PageLine }) => <>{line.text.slice(0, line.mark[0])}<mark>{line.text.slice(...line.mark)}</mark>{line.text.slice(line.mark[1])}</>;
function Links({ title, around, go, make, reveal, link }: PaneContent) {
	if (!around) { return <p>Open a page to see its links.</p>; }
	const page = ({ page: other, lines, properties }: LinkedPage, mention = false) => <div key={other.path}><button type="button" className="pane-row" title={other.path} onClick={() => go(other.path)}><i style={{ background: typeOf(other.type || 'note').colour }}/><span>{other.title}</span><small>{properties.map(key => definitionOf(key, undefined, other.type).label).join(', ')}</small></button>{lines.map(line => <div key={line.line} className="pane-line"><button type="button" onClick={() => go(other.path, line)}><Marked line={line}/></button>{mention && <button type="button" className="pane-link" aria-label="Turn into a link" title={'Link to ' + title} onClick={() => link(other, line)}><Link2 size={14}/></button>}</div>)}</div>;
	const group = (name: string, count: number, children: ReactNode) => count > 0 && <><h3>{name}<small>{count}</small></h3>{children}</>;
	return <>{!around.from.length && <p>No page links here yet. Type [[ on another page to link to this one.</p>}{group('Linked from', around.from.length, around.from.map(item => page(item)))}{group('Named without a link', around.mentions.length, around.mentions.map(item => page(item, true)))}{group('Links to', around.to.length, around.to.map(item => page({ page: item, lines: [], properties: [] })))}
		{group('Not written yet', around.missing.length, around.missing.map(name => <button key={name} type="button" className="pane-row" title="Make this page" onClick={() => make(name)}><Plus size={13}/><span>{name}</span></button>))}{group('Resources', around.resources.length, around.resources.map(address => <button key={address} type="button" className="pane-row" title="Show on the canvas" onClick={() => reveal(address)}><i style={{ background: '#0078d4', borderRadius: 2 }}/><span>{address}</span></button>))}</>;
}
function Outline({ around, headings, reading, go }: PaneContent) {
	const row = (node: HeadingNode, depth: number): ReactNode => <Fragment key={node.index}><button type="button" className="pane-row" aria-current={node.index === reading || undefined} style={{ paddingLeft: 12 + depth * 14 }} onClick={() => go('', { index: node.index })}><span>{node.text || 'Untitled'}</span></button>{node.children.map(child => row(child, depth + 1))}</Fragment>;
	return headings.length ? <>{headingTree(headings).top.map(node => row(node, 0))}</> : <p>{around ? 'This page has no headings yet. Type # and a space to make one.' : 'Open a page to see its headings.'}</p>;
}
