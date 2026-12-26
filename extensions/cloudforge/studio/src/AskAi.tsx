/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowUp, BookOpenText, CloudCog, Lightbulb, ListOrdered, MessageCircle, Network, PackagePlus, ShieldCheck, SlidersHorizontal, Sparkles, Wrench, type LucideIcon } from 'lucide-react';
import { askGroups, type AskIcon } from './askAi.ts';
import type { Architecture } from './model.ts';
import './askAi.css';

export interface AskAiHost {
	/** Tags the elements in the chat and opens it. `send` sends the words at once; else they wait in the message box. */
	readonly ask: (ids: readonly string[], text: string, send: boolean) => void;
	/** The errors CloudForge found in these elements. */
	readonly problems: (ids: readonly string[]) => readonly string[];
}
/** Absent where no model can be reached. */
export const AskAi = createContext<AskAiHost | undefined>(undefined);

const icons: Record<AskIcon, LucideIcon> = { explain: Lightbulb, links: Network, shield: ShieldCheck, fix: Wrench, tune: SlidersHorizontal, add: PackagePlus, write: BookOpenText, real: CloudCog, ideas: Sparkles, steps: ListOrdered };
const WIDTH = 400; const GAP = 16; const EDGE = 12;

/** Beside what is selected: to the right, else to the left, else wherever it still fits in the canvas. */
function placeBeside(ids: readonly string[], trigger: HTMLElement, panel: HTMLElement): CSSProperties {
	const area = (trigger.closest('.canvas') ?? document.documentElement).getBoundingClientRect();
	const boxes = ids.flatMap(id => { const node = trigger.closest('.canvas')?.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`); return node ? [node.getBoundingClientRect()] : []; });
	const all = boxes.length ? boxes : [trigger.getBoundingClientRect()];
	const left = Math.min(...all.map(box => box.left)); const right = Math.max(...all.map(box => box.right)); const top = boxes.length ? Math.min(...all.map(box => box.top)) : all[0].bottom + 8;
	const width = Math.min(WIDTH, area.width - EDGE * 2); const last = area.right - EDGE - width;
	const x = !boxes.length ? left : right + GAP <= last ? right + GAP : left - GAP - width >= area.left + EDGE ? left - GAP - width : last;
	const height = Math.min(panel.scrollHeight, area.height - EDGE * 2);
	return { left: Math.max(area.left + EDGE, Math.min(x, last)), top: Math.max(area.top + EDGE, Math.min(top, area.bottom - EDGE - height)), width, maxHeight: area.height - EDGE * 2 };
}

/** "Ask AI" for what is selected: a message box with the questions that fit it, and the way into the chat. */
export function AskAiButton({ architecture, ids, className }: { architecture: Architecture; ids: readonly string[]; className?: string }) {
	const host = useContext(AskAi); const trigger = useRef<HTMLButtonElement>(null); const [panel, setPanel] = useState<HTMLDivElement | null>(null); const box = useRef<HTMLTextAreaElement>(null);
	const [open, setOpen] = useState(false); const [text, setText] = useState(''); const [place, setPlace] = useState<CSSProperties>({}); const key = ids.join('\n');
	useEffect(() => { setOpen(false); setText(''); }, [key]);
	useLayoutEffect(() => {
		// The panel is there a moment after it was opened, so this waits for the panel itself.
		if (!panel) { return undefined; }
		const measure = () => { if (trigger.current) { setPlace(placeBeside(key.split('\n'), trigger.current, panel)); } };
		measure();
		// The canvas can still be moved with the wheel while the panel is open.
		const view = trigger.current?.closest('.canvas')?.querySelector('.react-flow__viewport'); const moved = new MutationObserver(measure);
		if (view) { moved.observe(view, { attributes: true, attributeFilter: ['style'] }); }
		addEventListener('resize', measure);
		return () => { moved.disconnect(); removeEventListener('resize', measure); };
	}, [panel, key]);
	if (!host) { return null; }
	const words = text.trim();
	const ask = (message: string, send: boolean) => { setOpen(false); setText(''); host.ask(ids, message, send); };
	const walk = (event: KeyboardEvent) => {
		event.stopPropagation();
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') { return; }
		const rows = [...panel?.querySelectorAll<HTMLButtonElement>('.ask-ai-list button') ?? []]; const at = rows.indexOf(document.activeElement as HTMLButtonElement);
		if (at < 0 && (event.key === 'ArrowUp' || text.includes('\n'))) { return; }
		event.preventDefault();
		const next = at + (event.key === 'ArrowDown' ? 1 : -1);
		if (next < 0) { box.current?.focus(); } else { rows[Math.min(next, rows.length - 1)]?.focus(); }
	};
	return <Dialog.Root modal={false} open={open} onOpenChange={setOpen}>
		<Dialog.Trigger ref={trigger} type="button" className={'ask-ai-trigger' + (className ? ' ' + className : '')} title="Ask AI about this, or let it change it"><Sparkles size={15} aria-hidden="true"/>Ask AI</Dialog.Trigger>
		<Dialog.Portal container={trigger.current?.closest<HTMLElement>('.studio')}>
			<Dialog.Content ref={setPanel} className="ask-ai nowheel" style={place} aria-describedby={undefined} onKeyDown={walk} onOpenAutoFocus={event => { event.preventDefault(); box.current?.focus({ preventScroll: true }); }}>
				<Dialog.Title className="sr-only">Ask AI about the selection</Dialog.Title>
				<div className="ask-ai-write"><Sparkles size={17} aria-hidden="true"/>
					<textarea ref={box} rows={1} maxLength={8000} aria-label="Ask AI about the selection" placeholder="Ask something, or say what to change" value={text} onChange={event => setText(event.target.value)}
						onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); if (words) { ask(words, true); } } }}/>
					<button type="button" aria-label="Send" title="Send (Enter)" disabled={!words} onClick={() => ask(words, true)}><ArrowUp size={16}/></button>
				</div>
				<div className="ask-ai-list">
					{/* Own words take the place of the ready questions. */}
					{!words && askGroups(architecture, ids, host.problems(ids)).map(group => <section key={group.title} aria-label={group.title}><h3>{group.title}</h3>
						{group.options.map(option => { const Icon = icons[option.icon]; return <button key={option.id} type="button" onClick={() => ask(option.text, true)}><Icon size={16} aria-hidden="true"/>{option.label}</button>; })}
					</section>)}
					<section aria-label="Chat">{!words && <h3>Chat</h3>}<button type="button" onClick={() => ask(words, false)}><MessageCircle size={16} aria-hidden="true"/>Continue in chat</button></section>
				</div>
			</Dialog.Content>
		</Dialog.Portal>
	</Dialog.Root>;
}
