/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, CloudDownload, Code, GraduationCap, LayoutTemplate, NotebookPen, PackagePlus, Plus, ShieldCheck, Sparkles, Workflow, X } from 'lucide-react';
import { commandChoices, type Catalogues, type CommandChoice } from './canvasCommand.ts';
import { loadCatalogue } from './catalogue.ts';
import type { Architecture, Provider } from './model.ts';

const icons = { pattern: LayoutTemplate, card: NotebookPen, mind: Workflow, code: Code, diagram: Sparkles, real: PackagePlus };
export const PROMPT = 'What shall we work on today?';
const ideas = ['users to front door to aks to sql database', 'runbook for failed deployments', 'mind map about landing zone', 'zero-trust network'];

/** What the bar suggests while it is closed. The words go into the chat, where the person can change them before sending. */
const starts = [
	{ icon: Sparkles, label: 'Build something', text: 'Build ' },
	{ icon: GraduationCap, label: 'Explain this design', text: 'Explain this architecture to me in plain words.' },
	{ icon: ShieldCheck, label: 'Find problems', text: 'What is wrong or missing in this architecture? Only tell me, change nothing.' }
];
const HIDDEN = 'cloudforge.canvas.hideStarts';
const remembered = () => { try { return localStorage.getItem(HIDDEN) === '1'; } catch { return false; } };

/** The closed chat on the canvas. A click opens the chat in its place; it never draws anything itself. */
export function ChatBar({ onOpen, onQuickAdd, onImportCloud }: { onOpen: (text: string) => void; onQuickAdd: () => void; /** Offered while the design is empty. */ onImportCloud?: () => void }) {
	const [hidden, setHidden] = useState(remembered);
	return <div className="command-bar is-chat nodrag nopan" role="region" aria-label="Studio AI">
		{!hidden && <div className="command-starts">
			{starts.map(({ icon: Icon, label, text }) => <button key={label} type="button" onClick={() => onOpen(text)}><Icon size={15}/> {label}</button>)}
			{onImportCloud && <button type="button" onClick={onImportCloud}><CloudDownload size={15}/> Import from your cloud</button>}
			<button type="button" aria-label="Hide these suggestions" title="Hide these suggestions" onClick={() => { setHidden(true); try { localStorage.setItem(HIDDEN, '1'); } catch { /* only for this time */ } }}><X size={15}/></button>
		</div>}
		<div className="command-row">
			<button type="button" aria-label="Quick add" title="Quick add one resource or shape (/)" onClick={onQuickAdd}><Plus size={17}/></button>
			<button type="button" className="command-open" onClick={() => onOpen('')}>{PROMPT}</button>
			<button type="button" className="command-go" aria-label="Open the chat" title="Open the chat" onClick={() => onOpen('')}><ArrowUp size={16}/></button>
		</div>
	</div>;
}

interface DrawProps {
	provider?: Provider; onDraw: (drawing: Pick<Architecture, 'items' | 'connections'>) => void;
	/** The open design, for a mind map or board of it. */
	design?: Architecture;
	/** A quick sketch keeps Terraform until it becomes a project. */
	sketch?: boolean;
	/** Present when pasted Terraform can be added. False keeps the text, because nothing was added. */
	onAddTerraform?: (text: string) => Promise<boolean>;
}

/** What the text can become without AI. */
function useChoices(text: string, open: boolean, { provider, sketch, onAddTerraform, design }: DrawProps): CommandChoice[] {
	const [catalogues, setCatalogues] = useState<Catalogues>({}); const canAdd = onAddTerraform ? sketch ? 'sketch' : true : false;
	// The catalogues are large; they load when they are first needed.
	useEffect(() => { if (!open) { return undefined; } let live = true; for (const cloud of ['azure', 'aws', 'gcp'] as const) { void loadCatalogue(cloud).then(({ entries }) => { if (live) { setCatalogues(now => now[cloud] ? now : { ...now, [cloud]: entries }); } }, () => undefined); } return () => { live = false; }; }, [open]);
	return useMemo(() => open ? commandChoices(text, catalogues, provider, () => crypto.randomUUID(), canAdd, design) : [], [text, open, catalogues, provider, canAdd, design]);
}

/** Under a message that is still being written: pasted code or a known drawing can go on the canvas without AI, but only with a click. */
export function DrawOffers({ text, onDone, ...draw }: DrawProps & { text: string; onDone: () => void }) {
	const choices = useChoices(text, !!text.trim(), draw).slice(0, 2); const [adding, setAdding] = useState(false);
	if (!choices.length) { return null; }
	const pick = (choice: CommandChoice) => {
		if (adding || choice.blocked) { return; }
		if (choice.terraform) {
			setAdding(true); void draw.onAddTerraform?.(choice.terraform).then(added => { setAdding(false); if (added) { onDone(); } }, () => setAdding(false)); return;
		}
		const drawing = choice.draw?.(); if (drawing) { draw.onDraw(drawing); onDone(); }
	};
	return <div className="sa-offers"><small>Or without AI</small>{choices.map(choice => { const Icon = icons[choice.icon]; return <button key={choice.id} type="button" title={choice.detail} aria-disabled={choice.blocked || adding || undefined} onClick={() => pick(choice)}><Icon size={14}/> <span>{choice.title}</span></button>; })}</div>;
}

/** The bar where there is no Studio AI, such as a quick sketch: say or paste what to draw. Enter draws only a row the person has chosen. */
export function CommandBar({ onDraw, onAddTerraform, onQuickAdd, ...rest }: DrawProps & { onQuickAdd: () => void }) {
	const { sketch } = rest;
	const [text, setText] = useState(''); const [open, setOpen] = useState(false); const [active, setActive] = useState(-1); const [adding, setAdding] = useState(false);
	const root = useRef<HTMLDivElement>(null); const input = useRef<HTMLTextAreaElement>(null);
	useEffect(() => { if (!open) { return undefined; } const away = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) { setOpen(false); } }; document.addEventListener('pointerdown', away, true); return () => document.removeEventListener('pointerdown', away, true); }, [open]);
	useEffect(() => { const box = input.current; if (box) { box.style.height = '0'; box.style.height = Math.min(160, box.scrollHeight) + 'px'; } }, [text]);
	const rows = useChoices(text, open, { ...rest, onDraw, onAddTerraform }); const at = Math.min(active, rows.length - 1);
	const pick = (row: CommandChoice | undefined) => {
		if (adding) { return; }
		if (!row) { if (rows.length) { setActive(0); } return; }
		if (row.blocked) { return; }
		if (row.terraform) {
			setAdding(true); setOpen(false);
			void onAddTerraform?.(row.terraform).then(added => { setAdding(false); if (added) { setText(now => now === text ? '' : now); setActive(-1); } }); return;
		}
		const drawing = row.draw?.(); if (!drawing) { return; } onDraw(drawing);
		setText(''); setOpen(false); setActive(-1); input.current?.blur();
	};
	return <div ref={root} className="command-bar nodrag nopan" role="search" aria-label="Create" onKeyDown={event => event.stopPropagation()} onPaste={event => event.stopPropagation()}>
		{open && <div className="command-list" role="listbox" id="command-list" aria-label="What to create">
			{!text.trim() ? <><span>Try</span>{ideas.map(idea => <button key={idea} type="button" onClick={() => { setText(idea); setActive(-1); input.current?.focus(); }}>{idea}</button>)}<p>{onAddTerraform && !sketch ? 'Paste Terraform to add it as real resources, or Mermaid or CloudFormation to draw it.' : 'You can also paste Mermaid, Terraform or CloudFormation.'}</p></>
				: rows.length ? rows.map((row, index) => { const Icon = icons[row.icon]; return <button key={row.id} id={'command-' + index} type="button" role="option" aria-selected={index === at} aria-disabled={row.blocked || undefined} onPointerMove={() => setActive(index)} onClick={() => pick(row)}><Icon size={16}/><span><strong>{row.title}</strong><small>{row.detail}</small></span></button>; })
					: <p role="status">Nothing to draw from that yet. Name services such as “vnet, app gateway to aks”, or a template, runbook or mind map.</p>}
		</div>}
		<div className="command-row">
			<button type="button" aria-label="Quick add" title="Quick add one resource or shape (/)" onClick={onQuickAdd}><Plus size={17}/></button>
			<textarea ref={input} rows={1} aria-label="Describe what to create" role="combobox" aria-expanded={open} aria-controls="command-list" aria-activedescendant={open && at >= 0 ? 'command-' + at : undefined} placeholder={PROMPT} maxLength={200_000} value={text} onFocus={() => setOpen(true)} onChange={event => { setText(event.target.value); setActive(-1); setOpen(true); }}
				onKeyDown={event => {
					if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); pick(rows[at]); }
					else if (event.key === 'Escape') { event.preventDefault(); setOpen(false); event.currentTarget.blur(); }
					else if (rows.length && !text.includes('\n') && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) { event.preventDefault(); setActive(event.key === 'ArrowDown' ? (at + 1) % rows.length : at <= 0 ? rows.length - 1 : at - 1); }
				}}/>
			<button type="button" className="command-go" aria-label="Create" title="Create (Enter)" disabled={!rows.length || adding} aria-busy={adding || undefined} onClick={() => pick(rows[at])}><ArrowUp size={16}/></button>
		</div>
	</div>;
}
