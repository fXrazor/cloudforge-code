/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { createContext, useContext } from 'react';
import { BookOpenText, ClipboardList, FileSymlink, FileWarning, FileText, Gauge, MessageSquare, Plug, Scale, ShieldCheck } from 'lucide-react';
import { docKinds, type DocKind, type ElementDoc } from './elementDocs.ts';
import type { CommentPinView } from './canvasComments.ts';
import { Markdown } from './Markdown.tsx';
import { usePageState } from './projectPages.ts';

/** Opens the comments of an element; absent where no model can be reached. */
export const OpenComments = createContext<((id: string) => void) | undefined>(undefined);
export const DrawingPins = createContext<ReadonlyMap<string, CommentPinView>>(new Map());
/** Opens the page of an element beside the canvas. */
export const OpenDoc = createContext<(id: string) => void>(() => undefined);
export const docIcons: Record<DocKind, typeof FileText> = { note: FileText, adr: Scale, runbook: ClipboardList, api: Plug, slo: Gauge, policy: ShieldCheck };

/** The mark on an element that has a page. */
export function DocBadge({ id, doc }: { id: string; doc?: ElementDoc }) {
	const open = useContext(OpenDoc); const state = usePageState(doc);
	return doc ? <button type="button" className="doc-badge nodrag nopan" aria-label={'Open ' + docKinds[doc.kind].label.toLowerCase()} title={docKinds[doc.kind].label + (state === 'gone' ? ' · the project page was deleted' : state ? ' · project page' : ' · open the page')} style={{ '--doc': docKinds[doc.kind].colour } as React.CSSProperties}
		onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); open(id); }}><BookOpenText size={11}/></button> : null;
}

/** The mark on a drawing that has comments. */
export function DrawingPin({ id }: { id: string }) {
	const pin = useContext(DrawingPins).get(id); const open = useContext(OpenComments);
	return pin && open ? <button type="button" className={'node-comment-pin is-on-drawing nodrag nopan is-' + pin.severity} aria-label={pin.count + (pin.count === 1 ? ' comment' : ' comments')} title={pin.title}
		onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); open(id); }}><MessageSquare size={11}/><span>{pin.count}</span></button> : null;
}

/** A documentation card on the canvas: what it is, its title and the start of its page. */
export function DocCard({ id, title, doc }: { id: string; title: string; doc: ElementDoc }) {
	const Icon = docIcons[doc.kind]; const open = useContext(OpenDoc); const state = usePageState(doc); const gone = state === 'gone';
	return <div className={'doc-card is-' + doc.kind + (gone ? ' is-gone' : '')} style={{ '--doc': docKinds[doc.kind].colour } as React.CSSProperties} onDoubleClick={event => { event.stopPropagation(); open(id); }}>
		<header><Icon size={13} aria-hidden="true"/><span>{docKinds[doc.kind].label}</span>{state && <span className="doc-card-file" title={gone ? `${doc.file} is not in the project any more. This is its last text.` : `Shows the project page ${doc.file}`}>{gone ? <FileWarning size={12} aria-hidden="true"/> : <FileSymlink size={12} aria-hidden="true"/>}{gone ? 'Page deleted' : 'Project page'}</span>}</header><strong>{title || 'Untitled'}</strong><div className="doc-card-page">{doc.body.trim() ? <Markdown text={doc.body}/> : <p>Double-click to write.</p>}</div>
	</div>;
}
