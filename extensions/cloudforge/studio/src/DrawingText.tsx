/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type Dispatch } from 'react';
import type { Action, BoardItem } from './model.ts';
import { isOpenShape, shapeDefinition, shapeTextColor } from './shapes.ts';
import { DRAWING_MIN_FONT, DRAWING_PLACEHOLDER, captionsBelow, drawingTargetFontSize, drawingTextAlign, drawingTextBox, drawingVerticalAlign, fitDrawingFontSize, mindTextLines, shapeTextInsets } from './drawingTextFit.ts';

export function drawingTextStyle(item: BoardItem, fittedFontSize?: number): CSSProperties {
	return { fontSize: fittedFontSize ?? drawingTargetFontSize(item), fontWeight: item.bold ? 700 : 400, fontStyle: item.italic ? 'italic' : 'normal', textDecoration: item.underline ? 'underline' : 'none', fontFamily: item.fontFamily === 'mono' ? "'JetBrains Mono', Consolas, monospace" : item.fontFamily === 'serif' ? 'Georgia, serif' : 'inherit', color: item.textColor ?? (item.kind === 'text' || item.kind === 'frame' || item.kind === 'icon' || (item.kind === 'shape' && (isOpenShape(item.shape) || captionsBelow(item.shape))) ? 'var(--on-fill, var(--text))' : item.kind === 'shape' && !item.fill && 'solid' in shapeDefinition(item.shape) ? 'var(--canvas)' : shapeTextColor(item.fill ?? (item.kind === 'note' ? '#fff0b5' : '#eef2ff'))), textAlign: drawingTextAlign(item) };
}

export function DrawingText({ item, dispatch, editToken = 0, after, onDraft, onAdd, keepEmpty }: { /** What has been typed so far; undefined when typing ends. */ onDraft?: (text: string | undefined) => void; /** Mind maps: Enter and Tab finish this node and start the next one. */ onAdd?: (as: 'child' | 'sibling') => void; /** Left empty, the text stays. */ keepEmpty?: boolean; item: BoardItem; dispatch: Dispatch<Action>; editToken?: number; /** Sits beside the text, as a frame's box switch does. */ after?: ReactNode }) {
	const [editing, setEditing] = useState(false); const [draft, setDraft] = useState(''); const done = useRef(false);
	const editor = useRef<HTMLTextAreaElement>(null);
	const container = useRef<HTMLDivElement>(null);
	const measure = useRef<HTMLSpanElement>(null);
	const autoFits = item.kind === 'note' || item.kind === 'shape';
	const activeText = editing ? draft : item.text;
	const targetFont = drawingTargetFontSize({ ...item, text: activeText });
	const box = drawingTextBox(item);
	const estimatedFont = autoFits
		? fitDrawingFontSize(activeText, box.width, box.height, { maxFont: targetFont, fontFamily: item.fontFamily, bold: item.bold }).fontSize
		: targetFont;
	const [fittedFont, setFittedFont] = useState(estimatedFont);
	const [boxTick, setBoxTick] = useState(0);

	// Re-measure smoothly during live resize drags (e.g., React Flow NodeResizer mutating node size before state commit).
	useEffect(() => {
		const element = container.current;
		if (!autoFits || !element || typeof ResizeObserver === 'undefined') { return; }
		const observer = new ResizeObserver(() => setBoxTick(tick => tick + 1));
		observer.observe(element);
		// Text measured before the page font arrived has the wrong width.
		let gone = false; void document.fonts?.ready.then(() => { if (!gone) { setBoxTick(tick => tick + 1); } });
		return () => { gone = true; observer.disconnect(); };
	}, [autoFits]);

	// Exact real-font binary search inside the rendered container so text scales like Miro sticky notes and never overflows.
	useLayoutEffect(() => {
		if (!autoFits) { setFittedFont(targetFont); return; }
		const element = container.current;
		const probe = measure.current;
		if (!element || !probe) { setFittedFont(estimatedFont); return; }
		const availableW = element.clientWidth;
		const availableH = element.clientHeight;
		if (availableW < 8 || availableH < 8) { setFittedFont(estimatedFont); return; }

		const minFont = Math.min(DRAWING_MIN_FONT, targetFont);
		const maxFont = Math.max(minFont, targetFont);
		const prevSize = probe.style.fontSize;
		const prevWrap = probe.style.overflowWrap;
		const prevMaxHeight = probe.style.maxHeight;
		probe.style.overflowWrap = 'normal';
		probe.style.maxHeight = 'none';
		// scrollWidth is a rounded number. A line that only just fits would wrap when it is drawn, so keep 2px spare.
		const lineWidth = availableW - 2;
		probe.style.width = lineWidth + 'px';

		const fits = (size: number) => {
			probe.style.fontSize = size + 'px';
			return probe.scrollHeight <= availableH + 1 && probe.scrollWidth <= lineWidth;
		};

		let best = minFont;
		if (fits(maxFont)) {
			best = maxFont;
		} else {
			let lo = minFont;
			let hi = maxFont;
			while (lo <= hi) {
				const mid = Math.floor((lo + hi) / 2);
				if (fits(mid)) { best = mid; lo = mid + 1; } else { hi = mid - 1; }
			}
		}
		probe.style.fontSize = prevSize;
		probe.style.overflowWrap = prevWrap;
		probe.style.maxHeight = prevMaxHeight;
		probe.style.width = '';
		setFittedFont(best);
	}, [autoFits, activeText, targetFont, estimatedFont, item.fontFamily, item.bold, item.italic, item.width, item.height, box.insetBottom, editing, boxTick]);

	const start = () => { if (item.canvasLocked) { return; } done.current = false; setDraft(item.text); setEditing(true); };
	useEffect(() => { if (editToken) { start(); } }, [editToken]);
	// A new node stays hidden until React Flow has measured it, and a hidden textarea cannot take
	// focus, so keep trying for a few frames until typing goes into the note.
	useEffect(() => {
		if (!editing) { return; }
		let frame = 0; let tries = 0;
		const focus = () => {
			const element = editor.current;
			if (!element || document.activeElement === element || tries++ > 20) { return; }
			element.focus({ preventScroll: true });
			const end = element.value.length; element.setSelectionRange(end, end);
			frame = requestAnimationFrame(focus);
		};
		frame = requestAnimationFrame(focus);
		return () => cancelAnimationFrame(frame);
	}, [editing]);
	useEffect(() => { onDraft?.(editing ? draft : undefined); }, [editing, draft]);
	const finish = (cancel = false, restoreFocus = false) => {
		if (done.current) { return; } done.current = true;
		const node = editor.current?.closest<HTMLElement>('.react-flow__node');
		const surface = editor.current?.closest<HTMLElement>('main.canvas');
		// Like Miro, a text box left empty is removed; notes and shapes stay as they are.
		if (!cancel && item.kind === 'text' && !keepEmpty && !draft.trim() && !item.text.trim()) { dispatch({ type: 'deleteItem', id: item.id }); setEditing(false); if (restoreFocus) { requestAnimationFrame(() => surface?.focus({ preventScroll: true })); } return; }
		if (!cancel && draft !== item.text) { dispatch({ type: 'updateItem', id: item.id, patch: { text: draft } }); }
		setEditing(false); if (restoreFocus) { requestAnimationFrame(() => { node?.focus({ preventScroll: true }); if (document.activeElement !== node) { surface?.focus({ preventScroll: true }); } }); }
	};
	const vertical = drawingVerticalAlign(item);
	// A mind-map node is exactly as wide as its lines, so the browser must not break them again.
	const displayText = item.mind ? mindTextLines(item).join('\n') : activeText || DRAWING_PLACEHOLDER;
	const shapeInsetStyle: CSSProperties | undefined = item.kind === 'shape'
		? (() => { const [t, r, b, l] = shapeTextInsets(item.shape); return { inset: `${t * 100}% ${r * 100}% ${b * 100}% ${l * 100}%` }; })()
		: item.kind === 'note' && item.tags?.length ? { bottom: box.insetBottom } : undefined;
	return <div ref={container} className={'drawing-content' + (item.kind === 'frame' ? ' frame-label' : '')} style={{ ...drawingTextStyle(item, autoFits ? fittedFont : targetFont), ...shapeInsetStyle, ...(item.fill === 'transparent' && !item.textColor ? { color: 'var(--on-fill, var(--text))' } : {}), justifyContent: vertical === 'top' ? 'flex-start' : vertical === 'bottom' ? 'flex-end' : 'center' }} onDoubleClick={event => { event.stopPropagation(); start(); }}>
		{autoFits && <span ref={measure} className="drawing-text-measure" aria-hidden="true">{displayText}</span>}
		{editing ? <textarea ref={editor} className="drawing-inline-editor nodrag nopan" aria-label="Edit drawing text" aria-keyshortcuts="Escape Control+Enter" autoFocus value={draft} placeholder={item.kind === 'note' ? 'Type something' : 'Add text'} rows={1}
			onFocus={event => { const end = event.currentTarget.value.length; event.currentTarget.setSelectionRange(end, end); }}
			onChange={event => setDraft(event.target.value)} onBlur={() => finish()}
			onKeyDown={event => {
				event.stopPropagation();
				if (onAdd && !event.nativeEvent.isComposing && !event.ctrlKey && !event.metaKey && (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey))) {
					event.preventDefault(); const next = draft.trim() && !(event.key === 'Tab' && event.shiftKey); finish(false, !next);
					if (next) { onAdd(event.key === 'Tab' ? 'child' : 'sibling'); }
					return;
				}
				// Miro: Enter starts a new line; Escape or Ctrl/Cmd+Enter keeps the text and leaves editing.
				if (event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey))) { event.preventDefault(); finish(false, true); }
			}}/> : <span className={item.text ? undefined : 'drawing-placeholder'}>{displayText}</span>}
		{after}
	</div>;
}
