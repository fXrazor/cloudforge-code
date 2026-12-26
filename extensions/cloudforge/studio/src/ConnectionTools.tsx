import { Fragment, useEffect, useRef, useState, type Dispatch, type ReactNode } from 'react';
import { ArrowRightLeft, CopyPlus, MoreHorizontal, RotateCcw, Shapes, Trash2, Type, X } from 'lucide-react';
import { MAX_LINE_WIDTH, type Action, type DesignConnection } from './model.ts';
import { shapeDefinition, type ShapeId } from './shapes.ts';
import { rememberLineWidth } from './lineLook.ts';
import { arrowHead, arrowHeadGroups, coversLine, lineHead, type ArrowHeadId } from './arrowHeads.ts';

/** Miro-style single edit bar for a line: type, colour, style, weight, arrows, label, then less common options behind menus. */
export function ConnectionTools({ connection, dispatch, onDuplicate, onInsert, onClose, ask, relation, children }: { /** What the line says about two tables. */ relation?: ReactNode; /** "Ask AI" about the line. */ ask?: ReactNode; /** Put a shape in the middle of the line. */ onInsert?: (shape: ShapeId) => void; connection: DesignConnection; dispatch: Dispatch<Action>; onDuplicate: () => void; onClose: () => void; children?: ReactNode }) {
	const update = (patch: Partial<DesignConnection>) => dispatch({ type: 'updateConnection', id: connection.id, patch });
	const service = !!connection.origin;
	return <section className="connection-tools line-bar nodrag nopan" role="toolbar" aria-label="Edit design connection" aria-description={service ? 'Source graph connection · ' + connection.origin!.edgeKind + ' · appearance only' : 'Design connection · visual link, no Terraform dependency'}
		onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
		{ask}{relation}
		<LineStyleControls prefix="Connection" value={connection} onChange={update}/>
		<span className="line-bar-divider" aria-hidden="true"/>
		{(['start', 'end'] as const).map(end => <HeadMenu key={end} end={end} connection={connection} onChange={update}/>)}
		<span className="line-bar-divider" aria-hidden="true"/>
		<label className="line-bar-label"><Type size={14} aria-hidden="true"/><input aria-label="Connection label" maxLength={200} value={connection.label ?? ''} placeholder="Add label" onChange={event => update({ label: event.target.value })}/></label>
		<details className="line-bar-menu connection-label-options"><summary aria-label="Label formatting" data-tip="Label formatting">Aa</summary><div className="line-bar-panel">
			<label>Size<select aria-label="Connection label size" value={connection.labelFontSize ?? 11} onChange={event => update({ labelFontSize: Number(event.target.value) })}>{[10, 11, 12, 14, 16, 20, 24, 32].map(size => <option key={size}>{size}</option>)}</select></label>
			<label>Position<select aria-label="Connection label position" value={connection.labelPosition ?? 'center'} onChange={event => update({ labelPosition: event.target.value as DesignConnection['labelPosition'] })}><option value="above">Above line</option><option value="center">On line</option><option value="below">Below line</option></select></label>
			<label>Text colour<input aria-label="Connection label colour" type="color" value={connection.labelColor ?? '#1d2233'} onChange={event => update({ labelColor: event.target.value })}/></label>
		</div></details>
		<span className="line-bar-divider" aria-hidden="true"/>
		{connection.routing !== 'curve' && !service && <button type="button" className="line-bar-icon" aria-label="Line jumps" aria-pressed={!!connection.jumps} data-tip="Hop over crossing lines" onClick={() => update({ jumps: !connection.jumps })}><svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M2 12H6A4 4 0 0 1 14 12H18M10 3V6M10 11V17"/></svg></button>}
		{!service && !relation && onInsert && <LineMenu label="Insert a shape" trigger={<Shapes size={15} aria-hidden="true"/>}><div className="line-bar-panel line-insert-panel">{insertable.map(id => { const shape = shapeDefinition(id); return <button key={id} type="button" aria-label={'Insert ' + shape.label.toLowerCase()} title={shape.label} onClick={() => onInsert(id)}><svg viewBox="-6 -6 112 112" width="22" height="22" aria-hidden="true"><path d={shape.path} fill="none" stroke="currentColor" strokeWidth="1.6" vectorEffect="non-scaling-stroke"/></svg></button>; })}</div></LineMenu>}
		{!service && !relation && <button type="button" className="line-bar-icon" aria-label="Reverse connection direction" data-tip="Reverse direction" onClick={() => dispatch({ type: 'reverseConnection', id: connection.id })}><ArrowRightLeft size={15}/></button>}
		{(connection.waypoint || connection.points) && <button type="button" className="line-bar-icon" aria-label="Reset connection bend" data-tip="Reset bend" onClick={() => update({ waypoint: undefined, points: undefined })}><RotateCcw size={15}/></button>}
		{children && !relation && <details className="line-bar-menu connection-endpoint-fields"><summary aria-label="Endpoints" data-tip="Endpoints and ports"><MoreHorizontal size={16}/></summary><div className="line-bar-panel">{children}</div></details>}
		{!service && !relation && <button type="button" className="line-bar-icon" aria-label="Duplicate line" data-tip="Duplicate (Ctrl+D)" onClick={onDuplicate}><CopyPlus size={15}/></button>}
		{!service && <button type="button" className="line-bar-icon line-bar-danger" aria-label="Delete design connection" data-tip="Delete (Del)" onClick={() => { dispatch({ type: 'deleteConnection', id: connection.id }); onClose(); }}><Trash2 size={15}/></button>}
		<button type="button" className="line-bar-icon" aria-label="Close connection tools" data-tip="Close (Esc)" onClick={onClose}><X size={15}/></button>
	</section>;
}

const insertable: readonly ShapeId[] = ['rectangle', 'rounded', 'diamond', 'ellipse', 'terminator', 'document', 'database', 'hexagon'];

const paths: { value: NonNullable<DesignConnection['routing']>; label: string; d: string }[] = [
	{ value: 'straight', label: 'Straight', d: 'M3 15L17 5' },
	{ value: 'elbow', label: 'Elbow', d: 'M3 15H10V5H17' },
	{ value: 'curve', label: 'Curve', d: 'M3 15C10 15 10 5 17 5' },
];
const patterns: { value: NonNullable<DesignConnection['pattern']>; label: string; dash?: string }[] = [
	{ value: 'solid', label: 'Solid' }, { value: 'dashed', label: 'Dashed', dash: '5 3.5' }, { value: 'dotted', label: 'Dotted', dash: '0.1 3.2' },
	{ value: 'long-dash', label: 'Long dashes', dash: '8.5 3.5' }, { value: 'dash-dot', label: 'Dash and dot', dash: '7 3.2 0.1 3.2' }, { value: 'dash-dot-dot', label: 'Dash and two dots', dash: '6 3 0.1 3 0.1 3' },
];

const swatches = ['#1d2233', '#6b7285', '#1f6feb', '#0f9d8a', '#2e7d32', '#e3a008', '#e8590c', '#d6336c', '#7565bd', '#ffffff'];

/** One "Line type" box (thickness, route, stroke style) and the colour menu: shared by design connections and dependency lines. */
export function LineStyleControls({ prefix, value, fallbackColour, defaultPattern = 'solid', onChange }: {
	prefix: 'Connection' | 'Dependency'; value: Pick<DesignConnection, 'routing' | 'stroke' | 'pattern' | 'width'>;
	/** Colour shown while none is chosen. Without it the line follows the theme: black on light, light on dark. */
	fallbackColour?: string; defaultPattern?: NonNullable<DesignConnection['pattern']>;
	onChange: (patch: Pick<DesignConnection, 'routing' | 'stroke' | 'pattern' | 'width'>) => void;
}) {
	const colour = value.stroke ?? fallbackColour ?? 'var(--text)';
	const pattern = value.pattern ?? defaultPattern; const routing = value.routing ?? 'elbow'; const width = value.width ?? 1.5;
	const [sliding, setSliding] = useState<number>();
	// The slider previews its number and writes once, on release, so a drag is one undo step.
	const commit = () => { if (sliding !== undefined && sliding !== width) { onChange({ width: sliding }); if (prefix === 'Connection') { rememberLineWidth(sliding); } } setSliding(undefined); };
	return <>
		<LineMenu className="line-type-menu" label="Line type" trigger={<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d={paths.find(path => path.value === routing)!.d} fill="none" stroke="currentColor" strokeWidth={Math.min(4, Math.max(1.4, width))} strokeDasharray={patterns.find(item => item.value === pattern)!.dash} strokeLinecap="round" strokeLinejoin="round"/></svg>}>
			<div className="line-bar-panel line-type-panel">
				<label className="line-type-width"><input type="range" aria-label={prefix + ' weight'} min={1} max={MAX_LINE_WIDTH} step={0.5} value={sliding ?? width} onChange={event => setSliding(Number(event.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit}/><span>{sliding ?? width} px</span></label>
				<div className="line-type-row" role="radiogroup" aria-label={prefix + ' path'}>{paths.map(path => <button key={path.value} type="button" role="radio" aria-checked={routing === path.value} aria-label={path.label} title={path.label} onClick={() => onChange({ routing: path.value })}>
					<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d={path.d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg></button>)}</div>
				<div className="line-type-row" role="radiogroup" aria-label={prefix + ' stroke style'}>{patterns.map(item => <button key={item.value} type="button" role="radio" aria-checked={pattern === item.value} aria-label={item.label} title={item.label} onClick={() => onChange({ pattern: item.value })}>
					<svg viewBox="0 0 24 20" width="24" height="20" aria-hidden="true"><path d="M2 10H22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeDasharray={item.dash} strokeLinecap="round"/></svg></button>)}</div>
			</div>
		</LineMenu>
		<LineMenu label="Line colour" tip="Colour" trigger={<span className="line-bar-swatch" style={{ background: colour }}/>}><div className="line-bar-panel line-bar-swatches">
			{!fallbackColour && <button type="button" className="is-automatic" aria-label="Automatic colour" title="Automatic: black on light, light on dark" aria-pressed={!value.stroke} onClick={() => onChange({ stroke: undefined })}/>}
			{swatches.map(swatch => <button key={swatch} type="button" aria-label={'Colour ' + swatch} aria-pressed={value.stroke?.toLowerCase() === swatch} style={{ background: swatch }} onClick={() => onChange({ stroke: swatch })}/>)}
			<label className="line-bar-custom" title="Custom colour"><input aria-label={prefix + ' colour'} type="color" value={value.stroke ?? fallbackColour ?? '#1d2233'} onChange={event => onChange({ stroke: event.target.value })}/></label>
		</div></LineMenu>
	</>;
}

function HeadGlyph({ head, flip }: { head?: ReturnType<typeof lineHead>; flip: boolean }) {
	return <svg viewBox="0 0 24 14" width="24" height="14" aria-hidden="true" style={flip ? { scale: '-1 1' } : undefined}><path d={head ? `M2 7H${coversLine(head) || head.hollow ? 14 : 22}` : 'M2 7H22'} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
		{head && <path d={head.d} transform="translate(12.5 2)" fill={head.filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round"/>}</svg>;
}

/** What one end of the line looks like: plain, or one of the heads. */
function HeadMenu({ end, connection, onChange }: { end: 'start' | 'end'; connection: DesignConnection; onChange: (patch: Partial<DesignConnection>) => void }) {
	const head = lineHead(connection, end); const flip = end === 'start'; const name = flip ? 'Start of line' : 'End of line';
	const pick = (id?: ArrowHeadId) => { const chosen = id === 'triangle' ? undefined : id; onChange(flip ? { startArrow: !!id, startHead: chosen } : { endArrow: !!id, endHead: chosen }); };
	return <LineMenu label={name} trigger={<HeadGlyph head={head} flip={flip}/>}><div className="line-bar-panel line-head-panel" role="radiogroup" aria-label={name}>
		<button type="button" role="radio" aria-checked={!head} aria-label="Plain" title="Plain" onClick={() => pick()}><HeadGlyph flip={flip}/></button>
		{arrowHeadGroups.map(group => <Fragment key={group.label}><h6>{group.label}</h6>{group.ids.map(id => { const item = arrowHead(id); return <button key={id} type="button" role="radio" aria-checked={head?.id === id} aria-label={item.label} title={item.label} onClick={() => pick(id)}><HeadGlyph head={item} flip={flip}/></button>; })}</Fragment>)}
	</div></LineMenu>;
}

/** A menu on the line bar that closes on a click outside or Escape. */
export function LineMenu({ label, tip = label, trigger, className = '', children }: { label: string; tip?: string; trigger: ReactNode; className?: string; children: ReactNode }) {
	const root = useRef<HTMLDetailsElement>(null);
	useEffect(() => {
		const close = (event: PointerEvent) => { if (root.current?.open && !root.current.contains(event.target as Node)) { root.current.open = false; } };
		document.addEventListener('pointerdown', close, true);
		return () => document.removeEventListener('pointerdown', close, true);
	}, []);
	return <details ref={root} className={('line-bar-menu ' + className).trim()} onKeyDown={event => { if (event.key === 'Escape' && root.current?.open) { event.stopPropagation(); root.current.open = false; root.current.querySelector('summary')?.focus(); } }}>
		<summary aria-label={label} data-tip={tip}>{trigger}</summary>{children}</details>;
}
