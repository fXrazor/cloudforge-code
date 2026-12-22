/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Eraser, Highlighter, LassoSelect, PenLine, Sparkles } from 'lucide-react';
import { inkDefaults, normaliseInkStyle, type InkStyle } from './ink.ts';
import { penStyleKind, type PenSettings, type PenTool } from './penSettings.ts';

const tools: readonly { id: PenTool; label: string; icon: ReactNode }[] = [
	{ id: 'pen', label: 'Pen', icon: <PenLine/> },
	{ id: 'highlighter', label: 'Highlighter', icon: <Highlighter/> },
	{ id: 'smart', label: 'Smart drawing · turns sketches into shapes and arrows', icon: <Sparkles/> },
	{ id: 'eraser', label: 'Eraser · removes whole strokes', icon: <Eraser/> },
	{ id: 'precision-eraser', label: 'Precision eraser · rubs out part of a stroke', icon: <><Eraser/><i aria-hidden="true"/></> },
	{ id: 'lasso', label: 'Lasso select', icon: <LassoSelect/> },
];
const colours = ['#ffffff', '#6b7285', '#1f6feb', '#22b8cf', '#0f9d8a', '#2fc75c', '#ffd43b', '#ff922b', '#ff6464', '#d6336c', '#7950f2'];

/** Miro's pen strip: the drawing tools, then three colours. Picking the colour in use again opens its settings. */
export function PenOptions({ pen, onChange }: { pen: PenSettings; onChange: (pen: PenSettings) => void }) {
	const [editing, setEditing] = useState(false); const root = useRef<HTMLDivElement>(null);
	const kind = penStyleKind(pen.tool);
	useEffect(() => {
		if (!editing) { return; }
		const close = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) { setEditing(false); } };
		document.addEventListener('pointerdown', close, true); return () => document.removeEventListener('pointerdown', close, true);
	}, [editing]);
	const presets = kind ? pen.presets[kind] : []; const chosen = kind ? pen.chosen[kind] : 0; const current = presets[chosen];
	const style = (patch: Partial<InkStyle>) => { if (kind) { onChange({ ...pen, presets: { ...pen.presets, [kind]: presets.map((item, index) => index === chosen ? normaliseInkStyle({ ...item, ...patch }) : item) } }); } };
	return <div ref={root} className="pen-options" role="toolbar" aria-label="Pen tools" onKeyDown={event => { if (event.key === 'Escape' && editing) { event.stopPropagation(); setEditing(false); } }}>
		{tools.map(tool => <button key={tool.id} type="button" className={tool.id === 'precision-eraser' ? 'is-precision' : undefined} aria-label={tool.label.split(' · ')[0]} title={tool.label} aria-pressed={pen.tool === tool.id} onClick={() => { setEditing(false); onChange({ ...pen, tool: tool.id }); }}>{tool.icon}</button>)}
		{kind && <><span className="tool-divider"/>
			{presets.map((preset, index) => <button key={index} type="button" className="pen-preset" aria-label={'Colour ' + (index + 1) + (index === chosen ? ', edit' : '')} title={index === chosen ? 'Change colour and thickness' : 'Use this colour'} aria-pressed={index === chosen} onClick={() => { if (index === chosen) { setEditing(value => !value); } else { setEditing(false); onChange({ ...pen, chosen: { ...pen.chosen, [kind]: index } }); } }}>
				<span style={{ background: preset.strokeColor ?? 'var(--text)', width: Math.min(18, 4 + preset.strokeWidth), height: Math.min(18, 4 + preset.strokeWidth) }}/></button>)}
			{editing && <div className="pen-preset-panel" role="group" aria-label="Colour and thickness">
				<label className="line-type-width"><input type="range" aria-label="Thickness" min={1} max={inkDefaults.maxWidth} step={1} value={current.strokeWidth} onChange={event => style({ strokeWidth: Number(event.target.value) })}/><span>{current.strokeWidth} px</span></label>
				<div className="line-bar-swatches">
					<button type="button" className="is-automatic" aria-label="Automatic colour" title="Automatic: black on light, light on dark" aria-pressed={!current.strokeColor} onClick={() => style({ strokeColor: '' })}/>
					{colours.map(colour => <button key={colour} type="button" aria-label={'Colour ' + colour} aria-pressed={current.strokeColor === colour} style={{ background: colour }} onClick={() => style({ strokeColor: colour })}/>)}
					<label className="line-bar-custom" title="Custom colour"><input aria-label="Custom colour" type="color" value={current.strokeColor ?? '#1d2233'} onChange={event => style({ strokeColor: event.target.value })}/></label>
				</div>
			</div>}</>}
	</div>;
}
