import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode } from 'react';
import { AlignCenter, AlignLeft, AlignRight, Bold, Italic, Underline, Baseline, SlidersHorizontal, Ban, Tag, ChevronUp, ChevronDown } from 'lucide-react';
import { fontChoices, fontStack } from './fonts.ts';
import type { Action, BoardItem, Resource } from './model.ts';
import type { TextAppearance } from './canvasOperations.ts';
import { shapeCategories, shapeDefaults, shapeDefinitions, shapeTextColor, type ShapeId } from './shapes.ts';
import { inkDefaults } from './ink.ts';
import { ElementAppearance } from './ElementAppearance.tsx';
import { NoteTagPicker } from './NoteTags.tsx';
import { drawingTextAlign } from './drawingTextFit.ts';

const fillSwatches = ['#fff0b5', '#ffd43b', '#d3f9d8', '#69db7c', '#d0ebff', '#74c0fc', '#e5dbff', '#b197fc', '#ffe3c4', '#ffa94d', '#ffd6e7', '#f783ac', '#f3ead8', '#e9ecef', '#ffffff', '#343a40'];
const inkSwatches = ['#1d2233', '#495057', '#7565bd', '#1f6feb', '#0f9d8a', '#2e7d32', '#e3a008', '#e8590c', '#d6336c', '#ffffff'];
const sizes = [10, 12, 14, 16, 18, 20, 24, 32, 40, 64, 96, 128];
const alignIcons = { left: AlignLeft, center: AlignCenter, right: AlignRight } as const;
const nextAlign = { left: 'center', center: 'right', right: 'left' } as const;

/** A strip button that opens a small panel below; closes on outside click, Escape or a second click. */
export function StripMenu({ label, tip, trigger, children, wide, fromLeft }: { label: string; tip: string; trigger: ReactNode; children: ReactNode; wide?: boolean; /** For a button at the start of the bar: the panel opens to the right, so it stays clear of the toolbar. */ fromLeft?: boolean }) {
	const [open, setOpen] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	const panel = useRef<HTMLDivElement>(null);
	// Open upwards when the canvas has no room below and more above.
	useLayoutEffect(() => {
		if (!open || !root.current || !panel.current) { return; }
		const canvas = root.current.closest('.canvas')?.getBoundingClientRect();
		const area = { top: canvas?.top ?? 0, bottom: Math.min(canvas?.bottom ?? window.innerHeight, window.innerHeight) };
		const anchor = root.current.getBoundingClientRect();
		const above = anchor.bottom + panel.current.offsetHeight + 16 > area.bottom && anchor.top - area.top > area.bottom - anchor.bottom;
		panel.current.classList.toggle('is-above', above);
		const room = (above ? anchor.top - area.top : area.bottom - anchor.bottom) - 16;
		// A list scrolls inside its panel; a panel without one scrolls itself.
		const list = panel.current.querySelector<HTMLElement>('.strip-list');
		if (list) { list.style.maxHeight = Math.min(260, room - 20) + 'px'; }
		else if (panel.current.offsetHeight > room) { panel.current.style.maxHeight = room + 'px'; panel.current.style.overflowY = 'auto'; }
	}, [open]);
	useEffect(() => {
		if (!open) { return; }
		const close = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) { setOpen(false); } };
		document.addEventListener('pointerdown', close, true);
		return () => document.removeEventListener('pointerdown', close, true);
	}, [open]);
	return <div ref={root} className="strip-menu" data-open={open || undefined} onKeyDown={event => { if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); root.current?.querySelector<HTMLButtonElement>('button')?.focus(); } }}>
		<button type="button" className="strip-button" aria-label={label} aria-haspopup="true" aria-expanded={open} data-tip={open ? undefined : tip} onClick={() => setOpen(value => !value)}>{trigger}</button>
		{open && <div ref={panel} className={'strip-panel nowheel' + (wide ? ' is-wide' : '') + (fromLeft ? ' is-from-left' : '')} role="group" aria-label={label}>{children}</div>}
	</div>;
}

function Swatches({ colours, value, label, onPick, custom }: { colours: readonly string[]; value: string; label: string; onPick: (hex: string) => void; custom: string }) {
	return <div className="strip-swatches">
		{colours.map(hex => <button key={hex} type="button" className="strip-swatch" aria-label={label + ' ' + hex} aria-pressed={value.toLowerCase() === hex} style={{ background: hex }} onClick={() => onPick(hex)}/>)}
		<label className="strip-custom" data-tip="Custom colour"><input aria-label={custom} type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#7565bd'} onChange={event => onPick(event.target.value)}/></label>
	</div>;
}

/** Fill and border of real container boxes, such as a network. The colours are for the canvas only, never for Terraform. */
export function ContainerColours({ boxes, dispatch }: { boxes: readonly Resource[]; dispatch: Dispatch<Action> }) {
	const { containerFill: fill, containerBorder: border } = boxes[0]; const ids = boxes.map(box => box.id);
	const style = (patch: Partial<TextAppearance>) => dispatch({ type: 'canvas', command: { kind: 'style', ids, patch } });
	return <div className="appearance-strip" role="group" aria-label="Container colours">
		<StripMenu label="Container fill" tip="Fill" trigger={<span className={'strip-dot' + (fill ? '' : ' is-empty')} style={fill ? { background: fill } : undefined}/>}>
			<Swatches colours={fillSwatches} value={fill ?? ''} label="Container fill" custom="Custom container fill" onPick={hex => style({ fill: hex })}/>
			<button type="button" className="strip-wide-button" aria-pressed={!fill} disabled={!fill} onClick={() => style({ fill: 'transparent' })}><Ban size={14}/>No fill</button>
		</StripMenu>
		<StripMenu label="Container border" tip="Border" trigger={<span className="strip-ring" style={{ borderColor: border ?? 'var(--muted)' }}/>}>
			<Swatches colours={inkSwatches} value={border ?? ''} label="Container border" custom="Custom container border" onPick={hex => style({ strokeColor: hex })}/>
			<button type="button" className="strip-wide-button" disabled={!border} onClick={() => style({ strokeColor: 'transparent' })}><Ban size={14}/>Standard border</button>
		</StripMenu>
	</div>;
}

/** The size number with up and down steps, and the preset list behind the number. A note can size itself. */
function FontSize({ item, onChange }: { item: BoardItem; onChange: (size: number | undefined) => void }) {
	const value = item.fontSize ?? (item.kind === 'note' ? undefined : item.kind === 'text' ? 20 : item.kind === 'frame' ? 12 : 16);
	const from = value ?? 16; const up = sizes.find(size => size > from); const down = [...sizes].reverse().find(size => size < from);
	return <div className="strip-stepper">
		<StripMenu label="Element font size" tip="Font size" trigger={<span className="strip-size-value">{value === undefined ? 'Auto' : Math.round(value)}</span>}>
			<div className="strip-list">
				{item.kind === 'note' && <button type="button" className="strip-list-item" aria-pressed={value === undefined} onClick={() => onChange(undefined)}>Auto</button>}
				{sizes.map(size => <button key={size} type="button" className="strip-list-item" aria-pressed={value === size} onClick={() => onChange(size)}>{size}</button>)}
			</div>
		</StripMenu>
		<span className="strip-steps">
			<button type="button" aria-label="Larger text" disabled={up === undefined} onClick={() => onChange(up)}><ChevronUp size={12}/></button>
			<button type="button" aria-label="Smaller text" disabled={down === undefined} onClick={() => onChange(down)}><ChevronDown size={12}/></button>
		</span>
	</div>;
}

function Divider() { return <span className="strip-divider" aria-hidden="true"/>; }

/**
 * Miro-style one-line edit bar for drawings: type, font, size, B/I/U, alignment, text colour,
 * fill and border sit on the strip; rarer settings stay behind the sliders button.
 */
export function AppearanceStrip({ item, items, ids, dispatch }: { item: BoardItem; items: readonly BoardItem[]; ids: string[]; dispatch: Dispatch<Action> }) {
	const style = (patch: Partial<TextAppearance>) => dispatch({ type: 'canvas', command: { kind: 'style', ids, patch } });
	const more = <StripMenu label="More style options" tip="More: font, size, rotation, opacity" trigger={<SlidersHorizontal size={16}/>} wide={item.kind === 'icon'}><ElementAppearance item={item} ids={ids} dispatch={dispatch} extrasOnly/></StripMenu>;
	if (item.kind === 'ink') {
		const colour = item.strokeColor ?? '#1d2233';
		return <div className="appearance-strip" role="group" aria-label="Drawing appearance">
			<StripMenu label="Pen colour" tip="Colour" trigger={<span className="strip-dot" style={{ background: colour }}/>}><Swatches colours={inkSwatches} value={colour} label="Pen colour" custom="Custom pen colour" onPick={hex => style({ strokeColor: hex })}/></StripMenu>
			<select className="strip-select" aria-label="Pen weight" data-tip="Thickness" value={item.strokeWidth ?? inkDefaults.strokeWidth} onChange={event => style({ strokeWidth: Number(event.target.value) })}>{[...new Set([1, 2, 3, 4, 6, 8, 12, 16, 24, item.strokeWidth ?? inkDefaults.strokeWidth])].sort((a, b) => a - b).map(width => <option key={width} value={width}>{width} px</option>)}</select>
			<select className="strip-select" aria-label="Pen line style" value={item.strokeStyle ?? 'solid'} onChange={event => style({ strokeStyle: event.target.value as BoardItem['strokeStyle'] })}><option value="solid">━ Solid</option><option value="dashed">╍ Dashed</option><option value="dotted">┄ Dotted</option></select>
			<Divider/>{more}
		</div>;
	}
	if (item.kind === 'icon') { return <div className="appearance-strip" role="group" aria-label="Icon appearance">{more}</div>; }
	const convertible = !item.mind && !item.table && !item.kanban && (item.kind === 'note' || item.kind === 'shape' || item.kind === 'text');
	const shapeLook = shapeDefaults(item.shape, '#1d2233');
	const defaultFill = item.kind === 'note' ? '#fff0b5' : item.kind === 'shape' ? shapeLook.fill : '#eef2ff';
	const fill = item.fill ?? (item.kind === 'text' || item.kind === 'frame' ? 'transparent' : defaultFill);
	const textColour = item.textColor ?? (fill === 'transparent' ? '#203049' : shapeTextColor(fill));
	const align = drawingTextAlign(item);
	const AlignIcon = alignIcons[align];
	const border = item.strokeColor ?? (item.kind === 'shape' ? shapeLook.stroke : '#7565bd');
	return <div className="appearance-strip" role="group" aria-label="Drawing appearance">
		{convertible && <select className="strip-select" aria-label="Switch element type" data-tip="Type" value={item.kind === 'shape' ? 'shape:' + (item.shape ?? 'rectangle') : item.kind} onChange={event => {
			const value = event.target.value;
			if (value.startsWith('shape:')) { dispatch({ type: 'canvas', command: { kind: 'convertItem', ids, targetKind: 'shape', shape: value.slice(6) as ShapeId } }); }
			else if (value === 'note' || value === 'text') { dispatch({ type: 'canvas', command: { kind: 'convertItem', ids, targetKind: value } }); }
		}}><option value="note">Sticky note</option><option value="text">Text</option>{shapeCategories.map(category => <optgroup key={category} label={category}>{shapeDefinitions.filter(shape => shape.category === category).map(shape => <option key={shape.id} value={'shape:' + shape.id}>{shape.label}</option>)}</optgroup>)}</select>}
		{convertible && <Divider/>}
		<StripMenu label="Element font family" tip="Font" trigger={<span className="strip-font-name" style={{ fontFamily: fontStack(item.fontFamily) }}>Aa</span>}>
			<div className="strip-list">{fontChoices.map(font => <button key={font.id} type="button" className="strip-list-item" aria-pressed={(item.fontFamily ?? 'sans') === font.id} style={{ fontFamily: fontStack(font.id) }} onClick={() => style({ fontFamily: font.id })}>{font.label}</button>)}</div>
		</StripMenu>
		<FontSize item={item} onChange={fontSize => style({ fontSize })}/>
		<Divider/>
		<button type="button" className="strip-button" aria-label="Bold element text" aria-pressed={!!item.bold} data-tip="Bold" onClick={() => style({ bold: !item.bold })}><Bold size={16}/></button>
		<button type="button" className="strip-button" aria-label="Italic element text" aria-pressed={!!item.italic} data-tip="Italic" onClick={() => style({ italic: !item.italic })}><Italic size={16}/></button>
		<button type="button" className="strip-button" aria-label="Underline element text" aria-pressed={!!item.underline} data-tip="Underline" onClick={() => style({ underline: !item.underline })}><Underline size={16}/></button>
		<button type="button" className="strip-button" aria-label={'Text alignment: ' + align} data-tip="Alignment" onClick={() => style({ textAlign: nextAlign[align] })}><AlignIcon size={16}/></button>
		<StripMenu label="Text colour" tip="Text colour" trigger={<span className="strip-text-colour"><Baseline size={16}/><span style={{ background: textColour }}/></span>}>
			<Swatches colours={inkSwatches} value={textColour} label="Text colour" custom="Custom text colour" onPick={hex => style({ textColor: hex })}/>
		</StripMenu>
		<Divider/>
		<StripMenu label="Fill colour" tip="Fill" trigger={<span className={'strip-dot' + (fill === 'transparent' ? ' is-empty' : '')} style={fill === 'transparent' ? undefined : { background: fill }}/>}>
			<Swatches colours={fillSwatches} value={fill} label="Fill" custom="Custom fill colour" onPick={hex => style({ fill: hex })}/>
			<button type="button" className="strip-wide-button" aria-pressed={fill === 'transparent'} onClick={() => style({ fill: fill === 'transparent' ? defaultFill : 'transparent' })}><Ban size={14}/>No fill</button>
		</StripMenu>
		{(item.kind !== 'text' || item.mind) && <StripMenu label={item.mind ? 'Line' : 'Border'} tip={item.mind ? 'Line and border' : 'Border'} trigger={<span className="strip-ring" style={{ borderColor: border, borderStyle: item.strokeStyle === 'dashed' ? 'dashed' : item.strokeStyle === 'dotted' ? 'dotted' : 'solid' }}/>}>
			<Swatches colours={inkSwatches} value={border} label="Border colour" custom="Shape border colour" onPick={hex => style({ strokeColor: hex })}/>
			<div className="strip-row">
				<select aria-label="Shape border weight" value={item.strokeWidth ?? 1.5} onChange={event => style({ strokeWidth: Number(event.target.value) })}>{[1, 1.5, 2, 3, 4, 6].map(width => <option key={width} value={width}>{width} px</option>)}</select>
				<select aria-label="Shape border style" value={item.strokeStyle ?? 'solid'} onChange={event => style({ strokeStyle: event.target.value as BoardItem['strokeStyle'] })}><option value="solid">━ Solid</option><option value="dashed">╍ Dashed</option><option value="dotted">┄ Dotted</option></select>
			</div>
		</StripMenu>}
		{item.kind === 'note' && <><Divider/><StripMenu label="Tags" tip="Tags" trigger={<Tag size={16}/>}><NoteTagPicker items={items} ids={ids} dispatch={dispatch}/></StripMenu></>}
		<Divider/>{more}
	</div>;
}
