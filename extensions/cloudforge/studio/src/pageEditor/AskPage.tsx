/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowUp, Check, Copy, CornerDownLeft, MessageCircle, RotateCcw, Sparkles, Square, X } from 'lucide-react';
import { MAX_PAGE_TASK } from '../../../src/aiStudio/pageAi.ts';
import type { PageHelp } from '../pageAsker.ts';
import { Markdown } from '../Markdown.tsx';
import { pageOptions, wordChanges, type PageOption, type PagePart } from './pageHelp.ts';

interface Answered { readonly task: string; readonly where: 'replace' | 'below'; readonly text: string; readonly model?: string }

/** The box beside a part of the page: ask, look at the answer, then choose what happens with it. */
export function AskPage({ part, around, help, at, left, fit, held, canReplace, use, close }: {
	part: PagePart; around: () => string; help: PageHelp; at: { x: number; y: number }; /** How much room there is, so that it never goes past the edge. */ left: number; fit: (box: HTMLDivElement | null) => void;
	/** Hears whether there is something to lose, so that a click beside the box does not close it. */ held: (held: boolean) => void;
	/** False once the text it was about has changed. */ canReplace: () => boolean; use: (answer: string, where: 'replace' | 'below') => void; close: () => void;
}) {
	const panel = useRef<HTMLDivElement>(null); const box = useRef<HTMLTextAreaElement>(null); const work = useRef<AbortController | undefined>(undefined);
	const [text, setText] = useState(''); const [busy, setBusy] = useState(''); const [problem, setProblem] = useState(''); const [answer, setAnswer] = useState<Answered>(); const [plain, setPlain] = useState(false); const [copied, setCopied] = useState(false); const last = useRef<PageOption | undefined>(undefined);
	useEffect(() => { box.current?.focus({ preventScroll: true }); return () => { work.current?.abort(); held(false); }; }, []);
	useLayoutEffect(() => { fit(panel.current); }, [busy, answer, problem, plain]);
	useEffect(() => { held(!!busy || !!answer); }, [busy, answer]);

	const ask = async ({ task, where }: PageOption, before?: string) => {
		const controller = new AbortController(); work.current = controller; last.current = { label: '', task, where }; setBusy(task); setProblem(''); setCopied(false);
		const got = await help.ask({ task: task.slice(0, MAX_PAGE_TASK), text: part.markdown, around: around(), ...(before ? { before } : {}) }, controller.signal);
		if (controller.signal.aborted) { return; }
		setBusy(''); if (got.text) { setAnswer({ task, where, text: got.text, model: got.model }); setText(''); setPlain(false); } else { setProblem(got.problem ?? 'The AI gave no answer. Try again.'); } box.current?.focus({ preventScroll: true });
	};
	const stop = () => { work.current?.abort(); setBusy(''); box.current?.focus({ preventScroll: true }); };
	const words = text.trim(); const own = () => { if (words && !busy) { void ask({ label: '', task: words, where: answer?.where ?? (part.kind === 'nothing' ? 'below' : 'replace') }, answer?.text); } };
	const choose = (option: PageOption) => { if (option.start) { setText(option.task); box.current?.focus(); } else { void ask(option); } };
	const free = canReplace(); const changes = answer?.where === 'replace' && !plain ? wordChanges(part.markdown, answer.text) : undefined; const compared = answer?.where === 'replace' && !!wordChanges(part.markdown, answer.text);
	const walk = (event: KeyboardEvent) => {
		event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); if (busy) { stop(); } else { close(); } return; }
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') { return; } const rows = [...panel.current?.querySelectorAll<HTMLButtonElement>('.page-ask-list button') ?? []]; const now = rows.indexOf(document.activeElement as HTMLButtonElement);
		if (!rows.length || now < 0 && (event.key === 'ArrowUp' || text.includes('\n'))) { return; } event.preventDefault(); const next = now + (event.key === 'ArrowDown' ? 1 : -1); if (next < 0) { box.current?.focus(); } else { rows[Math.min(next, rows.length - 1)]?.focus(); }
	};
	return <div className="page-ask" role="dialog" aria-label="Ask AI" ref={panel} style={{ left: at.x, top: at.y, width: Math.min(440, left) }} onKeyDown={walk}>
		{(busy || problem || answer) && <div className="page-ask-answer" aria-live="polite">
			{busy ? <p className="page-ask-busy" role="status"><Sparkles size={14}/>Writing…<button type="button" onClick={stop}><Square size={11}/>Stop</button></p>
				: problem ? <p role="alert">{problem}{last.current && <button type="button" onClick={() => { void ask(last.current!, answer?.text); }}>Try again</button>}</p>
				: answer && <><div className="page-ask-text">{changes ? <p className="page-ask-changes">{changes.map((change, index) => change.kind === 'same' ? change.text : change.kind === 'gone' ? <del key={index}>{change.text}</del> : <ins key={index}>{change.text}</ins>)}</p> : <Markdown text={answer.text}/>}</div>
					<div className="page-ask-do">
						{part.kind !== 'nothing' && <button type="button" className={answer.where === 'replace' ? 'is-main' : ''} disabled={!free} title={free ? undefined : 'The text has changed since you asked'} onClick={() => use(answer.text, 'replace')}><Check size={13}/>Replace</button>}
						<button type="button" className={answer.where === 'below' ? 'is-main' : ''} onClick={() => use(answer.text, 'below')}><CornerDownLeft size={13}/>Insert below</button>
						{compared && <button type="button" aria-pressed={!plain} onClick={() => setPlain(!plain)}>Show changes</button>}<span/>
						<button type="button" aria-label="Copy the answer" title={copied ? 'Copied' : 'Copy'} onClick={() => { void navigator.clipboard.writeText(answer.text).then(() => setCopied(true), () => undefined); }}>{copied ? <Check size={13}/> : <Copy size={13}/>}</button><button type="button" aria-label="Try again" title="Try again" onClick={() => { void ask({ label: '', task: answer.task, where: answer.where }); }}><RotateCcw size={13}/></button>
					</div>{answer.model && <small>Written by {answer.model}. Check facts before you rely on them.</small>}</>}
		</div>}
		<div className="page-ask-write"><Sparkles size={15} aria-hidden="true"/><textarea ref={box} rows={1} maxLength={MAX_PAGE_TASK} aria-label="Ask AI about this part of the page" placeholder={answer ? 'Ask for a change to this answer' : part.kind === 'nothing' ? 'What should AI write?' : 'Ask AI to edit, explain or write'} value={text} disabled={!!busy} onChange={event => setText(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); own(); } }}/>
			<button type="button" aria-label="Send" title="Send (Enter)" disabled={!words || !!busy} onClick={own}><ArrowUp size={14}/></button><button type="button" className="is-quiet" aria-label="Close" title="Close (Esc)" onClick={close}><X size={14}/></button></div>
		{!busy && <div className="page-ask-list">{!answer && !words && pageOptions(part.kind).map(group => <section key={group.title} aria-label={group.title}><h6>{group.title}</h6>{group.options.map(option => <button key={option.label} type="button" onClick={() => choose(option)}>{option.label}</button>)}</section>)}
			<section aria-label="Chat"><button type="button" onClick={() => { help.chat(answer?.text ?? part.markdown, words); close(); }}><MessageCircle size={14}/>Continue in chat</button></section></div>}
	</div>;
}
