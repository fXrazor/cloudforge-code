/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Brain, Code, LayoutTemplate, NotebookPen, PackagePlus, Plus, Sparkles, Workflow } from 'lucide-react';
import { commandChoices, type Catalogues, type CommandChoice } from './canvasCommand.ts';
import { loadCatalogue } from './catalogue.ts';
import type { Architecture, Provider } from './model.ts';

const icons = { pattern: LayoutTemplate, card: NotebookPen, mind: Workflow, code: Code, diagram: Sparkles, real: PackagePlus };
const ideas = ['users to front door to aks to sql database', 'runbook for failed deployments', 'mind map about landing zone', 'zero-trust network'];

/** The bar at the bottom of the canvas: say or paste what to draw, or hand it to Studio AI. */
export function CommandBar({ provider, sketch, onDraw, onAddTerraform, onAsk, onQuickAdd }: {
	provider?: Provider; onDraw: (drawing: Pick<Architecture, 'items' | 'connections'>) => void;
	/** A quick sketch keeps Terraform until it becomes a project. */
	sketch?: boolean;
	/** Present when pasted Terraform can be added. False keeps the text, because nothing was added. */
	onAddTerraform?: (text: string) => Promise<boolean>;
	/** Present when Studio AI can take the words. */
	onAsk?: (text: string) => void; onQuickAdd: () => void;
}) {
	const [text, setText] = useState(''); const [open, setOpen] = useState(false); const [active, setActive] = useState(0); const [catalogues, setCatalogues] = useState<Catalogues>({}); const [adding, setAdding] = useState(false);
	const root = useRef<HTMLDivElement>(null); const input = useRef<HTMLTextAreaElement>(null);
	// The catalogues are large; they load when the bar is first used.
	useEffect(() => { if (!open) { return undefined; } let live = true; for (const cloud of ['azure', 'aws', 'gcp'] as const) { void loadCatalogue(cloud).then(({ entries }) => { if (live) { setCatalogues(now => now[cloud] ? now : { ...now, [cloud]: entries }); } }, () => undefined); } return () => { live = false; }; }, [open]);
	useEffect(() => { if (!open) { return undefined; } const away = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) { setOpen(false); } }; document.addEventListener('pointerdown', away, true); return () => document.removeEventListener('pointerdown', away, true); }, [open]);
	useEffect(() => { const box = input.current; if (box) { box.style.height = '0'; box.style.height = Math.min(160, box.scrollHeight) + 'px'; } }, [text]);
	const choices = useMemo(() => commandChoices(text, catalogues, provider, () => crypto.randomUUID(), onAddTerraform ? sketch ? 'sketch' : true : false), [text, catalogues, provider, !!onAddTerraform, sketch]);
	const rows: (CommandChoice | 'ai')[] = [...choices, ...(onAsk && text.trim() ? ['ai' as const] : [])]; const at = Math.min(active, rows.length - 1);
	const pick = (row: CommandChoice | 'ai' | undefined) => {
		if (!row || adding || row !== 'ai' && row.blocked) { return; }
		if (row !== 'ai' && row.terraform) {
			setAdding(true); setOpen(false);
			void onAddTerraform?.(row.terraform).then(added => { setAdding(false); if (added) { setText(now => now === text ? '' : now); setActive(0); } }); return;
		}
		if (row === 'ai') { onAsk?.(text.trim()); } else { const drawing = row.draw?.(); if (!drawing) { return; } onDraw(drawing); }
		setText(''); setOpen(false); setActive(0); input.current?.blur();
	};
	return <div ref={root} className="command-bar nodrag nopan" role="search" aria-label="Create" onKeyDown={event => event.stopPropagation()} onPaste={event => event.stopPropagation()}>
		{open && <div className="command-list" role="listbox" id="command-list" aria-label="What to create">
			{!text.trim() ? <><span>Try</span>{ideas.map(idea => <button key={idea} type="button" onClick={() => { setText(idea); setActive(0); input.current?.focus(); }}>{idea}</button>)}<p>{onAddTerraform && !sketch ? 'Paste Terraform to add it as real resources, or Mermaid or CloudFormation to draw it.' : 'You can also paste Mermaid, Terraform or CloudFormation.'}</p></>
				: rows.length ? rows.map((row, index) => { const Icon = row === 'ai' ? Brain : icons[row.icon]; return <button key={row === 'ai' ? 'ai' : row.id} id={'command-' + index} type="button" role="option" aria-selected={index === at} aria-disabled={row !== 'ai' && row.blocked || undefined} onPointerMove={() => setActive(index)} onClick={() => pick(row)}><Icon size={16}/><span><strong>{row === 'ai' ? 'Ask Studio AI' : row.title}</strong><small>{row === 'ai' ? 'Design it as real resources, or ask about this architecture' : row.detail}</small></span></button>; })
					: <p role="status">Nothing to draw from that yet. Name services such as “vnet, app gateway to aks”, or a template, runbook or mind map.</p>}
		</div>}
		<div className="command-row">
			<button type="button" aria-label="Quick add" title="Quick add one resource or shape (/)" onClick={onQuickAdd}><Plus size={17}/></button>
			<textarea ref={input} rows={1} aria-label="Describe what to create" role="combobox" aria-expanded={open} aria-controls="command-list" aria-activedescendant={open && rows.length ? 'command-' + at : undefined} placeholder="Where shall we start?" maxLength={200_000} value={text} onFocus={() => setOpen(true)} onChange={event => { setText(event.target.value); setActive(0); setOpen(true); }}
				onKeyDown={event => {
					if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); pick(rows[at]); }
					else if (event.key === 'Escape') { event.preventDefault(); setOpen(false); event.currentTarget.blur(); }
					else if (rows.length && !text.includes('\n') && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) { event.preventDefault(); setActive((at + (event.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length); }
				}}/>
			<button type="button" className="command-go" aria-label="Create" title="Create (Enter)" disabled={!rows.length || adding} aria-busy={adding || undefined} onClick={() => pick(rows[at])}><ArrowUp size={16}/></button>
		</div>
	</div>;
}
