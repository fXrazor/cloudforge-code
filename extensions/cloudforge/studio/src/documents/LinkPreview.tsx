/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef, useState, type RefObject } from 'react';
import { partOf } from '../../../src/documents/pageAround.ts';
import type { PageSummary } from '../../../src/documents/pageLibrary.ts';
import { propertyOf, toEditorLinks } from '../../../src/documents/pageModel.ts';
import { typeOf, workStatus } from '../../../src/documents/pageTypes.ts';
import { dayOf, valueText } from '../../../src/documents/pageViews.ts';
import { Markdown, OpenElement } from '../Markdown.tsx';
import { peekAt } from './host.ts';

const WAIT = 400; const LEAVE = 250; const WIDTH = 400; const HEIGHT = 340; const EDGE = 8;
interface Peek { readonly page: PageSummary; readonly heading: string; readonly ref: string; readonly body: string; readonly left: number; readonly top?: number; readonly bottom?: number }

/** The page behind a link, shown beside the link while the pointer rests on it. */
export function LinkPreview({ place, pageAt, open }: { place: RefObject<HTMLElement | null>; pageAt: (ref: string) => { page?: PageSummary | undefined; heading: string }; open: (ref: string, from?: string) => void }) {
	const [peek, setPeek] = useState<Peek>(); const look = useRef(pageAt); look.current = pageAt; const card = useRef<HTMLElement>(null);
	useEffect(() => {
		const tab = place.current; if (!tab) { return; } let timer: ReturnType<typeof setTimeout> | undefined; let on: Element | null = null;
		const close = () => { clearTimeout(timer); on = null; setPeek(undefined); };
		const over = (event: PointerEvent) => {
			const target = event.target as Element; if (card.current?.contains(target)) { clearTimeout(timer); return; }
			const link = target.closest('.page-text a.page-ref, .page-read a.page-ref'); if (link && link === on) { return; } clearTimeout(timer); on = link;
			if (!link || event.buttons || event.pointerType === 'touch') { timer = setTimeout(close, LEAVE); return; }
			timer = setTimeout(() => {
				const ref = link.getAttribute('href')?.slice(1) ?? ''; const { page, heading } = look.current(ref); if (!page) { setPeek(undefined); return; }
				peekAt(page.path, body => {
					if (on !== link || !link.isConnected) { return; } const at = link.getBoundingClientRect(); const below = window.innerHeight - at.bottom > HEIGHT + EDGE * 2 || at.top < window.innerHeight / 2;
					setPeek({ page, heading, ref, body: toEditorLinks(partOf(body, heading)), left: Math.max(EDGE, Math.min(at.left, window.innerWidth - WIDTH - EDGE)), ...(below ? { top: at.bottom + 6 } : { bottom: window.innerHeight - at.top + 6 }) });
				});
			}, WAIT);
		};
		const leave = () => { clearTimeout(timer); timer = setTimeout(close, LEAVE); }; const away = (event: Event) => { if (!card.current?.contains(event.target as Node)) { close(); } };
		tab.addEventListener('pointerover', over); tab.addEventListener('pointerleave', leave); tab.addEventListener('scroll', away, true); tab.addEventListener('pointerdown', away); window.addEventListener('keydown', close); window.addEventListener('blur', close);
		return () => { clearTimeout(timer); tab.removeEventListener('pointerover', over); tab.removeEventListener('pointerleave', leave); tab.removeEventListener('scroll', away, true); tab.removeEventListener('pointerdown', away); window.removeEventListener('keydown', close); window.removeEventListener('blur', close); };
	}, [place]);
	if (!peek) { return null; }
	const { page, heading, ref, body, left, top, bottom } = peek; const type = typeOf(page.type || 'note'); const status = propertyOf(page, 'status'); const due = dayOf(page, 'due');
	const facts = [page.type ? type.label : 'Markdown file', page.type === 'work' ? workStatus(status) : valueText(status), due && 'Due ' + due, heading].filter(Boolean);
	return <aside className="link-preview" ref={card} aria-label={'Preview of ' + page.title} style={{ left, top, bottom, width: WIDTH, maxHeight: Math.min(HEIGHT, top === undefined ? window.innerHeight - bottom! - EDGE : window.innerHeight - top - EDGE) }}>
		<header><button type="button" onClick={() => { setPeek(undefined); open(ref); }}><i className="type-dot" style={{ background: type.colour }}/><strong>{page.title}</strong></button><small>{facts.join(' · ')}</small></header>
		<div className="link-preview-text">{body.trim() ? <OpenElement.Provider value={link => { setPeek(undefined); open(link, page.path); }}><Markdown text={body}/></OpenElement.Provider> : <p className="link-preview-empty">This page has no text yet.</p>}</div>
	</aside>;
}
