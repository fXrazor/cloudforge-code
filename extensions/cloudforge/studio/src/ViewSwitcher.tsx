/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Check, ChevronDown, Layers, Minus, Pencil, Plus, Trash2, X } from 'lucide-react';
import { canvasElements } from './canvasOperations.ts';
import type { Architecture } from './model.ts';
import { architectureInView, savedViewLimit, suggestedViews, uniqueViewName, withContents, withView, type SavedView } from './savedViews.ts';

/** Switches between saved views of one design, and keeps them: what each shows, its name, and whether it stays. */
export function ViewSwitcher({ design, active, selectedIds, onOpen, onChange }: { design: Architecture; active?: SavedView; selectedIds: string[]; onOpen: (id: string) => void; onChange: (views: SavedView[]) => void }) {
	const [open, setOpen] = useState(false); const [renaming, setRenaming] = useState('');
	const views = design.views ?? []; const picked = open ? withContents(design, selectedIds) : []; const full = views.length >= savedViewLimit;
	const suggestions = open && !views.length ? suggestedViews(design).slice(0, 6) : [];
	const total = canvasElements(design).length; const count = (view: SavedView) => canvasElements(architectureInView(design, view)).length;
	function add(name: string, shown: string[]) { const view = { id: crypto.randomUUID(), name: uniqueViewName(views, name), shown }; onChange(withView(views, view)); onOpen(view.id); return view.id; }
	function show(view: SavedView) { onChange(withView(views, { ...view, shown: [...new Set([...view.shown, ...picked])] })); }
	function hide(view: SavedView) { const gone = new Set(picked); onChange(withView(views, { ...view, shown: view.shown.filter(id => !gone.has(id)) })); }
	function rename(view: SavedView, name: string) { setRenaming(''); if (name.trim() && name.trim() !== view.name) { onChange(withView(views, { ...view, name: uniqueViewName(views.filter(item => item.id !== view.id), name) })); } }
	return <Dialog.Root modal={false} open={open} onOpenChange={next => { setOpen(next); setRenaming(''); }}>
		<Dialog.Trigger type="button" className={'canvas-view-trigger view-switcher' + (active ? ' is-filtered' : '')} title={active ? `This view shows part of the design. The rest is still there.` : 'Saved views: the same design, showing only part of it'}><Layers size={15} aria-hidden="true"/><span>{active?.name ?? 'Everything'}</span><ChevronDown size={13} aria-hidden="true"/></Dialog.Trigger>
		<Dialog.Content className="canvas-view-panel saved-views" aria-describedby={undefined} onPaste={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()} onInteractOutside={event => { if ((event.target as Element).closest?.('.react-flow')) { event.preventDefault(); } }}>
			<header><Dialog.Title>Saved views</Dialog.Title><Dialog.Close type="button" aria-label="Close saved views"><X size={16} aria-hidden="true"/></Dialog.Close></header>
			<ul>
				<li><button type="button" className="saved-view" aria-pressed={!active} onClick={() => onOpen('')}><Check size={15} aria-hidden="true"/><span>Everything</span><small>{total}</small></button></li>
				{views.map(view => <li key={view.id}>
					{renaming === view.id ? <input aria-label="View name" autoFocus maxLength={60} defaultValue={view.name} onFocus={event => event.target.select()} onBlur={event => rename(view, event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { rename(view, event.currentTarget.value); } else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setRenaming(''); } }}/> :
						<button type="button" className="saved-view" aria-pressed={view.id === active?.id} onClick={() => onOpen(view.id)}><Check size={15} aria-hidden="true"/><span>{view.name}</span><small>{count(view)}</small></button>}
					{picked.some(id => !view.shown.includes(id)) && <button type="button" aria-label={'Show the selection in ' + view.name} title={'Show the selection in ' + view.name} onClick={() => show(view)}><Plus size={14}/></button>}
					{view.id === active?.id && picked.length > 0 && <button type="button" aria-label={'Hide the selection from ' + view.name} title="Hide the selection from this view. It stays in the design." onClick={() => hide(view)}><Minus size={14}/></button>}
					<button type="button" aria-label={'Rename ' + view.name} title="Rename" onClick={() => setRenaming(view.id)}><Pencil size={13}/></button>
					<button type="button" aria-label={'Delete the view ' + view.name} title="Delete this view. The design does not change." onClick={() => { onChange(views.filter(item => item.id !== view.id)); if (view.id === active?.id) { onOpen(''); } }}><Trash2 size={13}/></button>
				</li>)}
			</ul>
			<button type="button" className="saved-view-new" disabled={!picked.length || full} onClick={() => setRenaming(add('New view', picked))}><Plus size={15} aria-hidden="true"/>New view from selection</button>
			<p>{full ? `A design holds up to ${savedViewLimit} views.` : picked.length ? 'What you add while a view is open joins that view.' : 'Select what a view should show, then save it here. Networks and frames bring their contents.'}</p>
			{suggestions.length > 0 && <><h3>Start from</h3><div className="saved-view-suggestions">{suggestions.map(item => <button type="button" key={item.name} onClick={() => add(item.name, item.shown)}>{item.name}<small>{item.shown.length}</small></button>)}</div></>}
		</Dialog.Content>
	</Dialog.Root>;
}
