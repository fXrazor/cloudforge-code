/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check, RemoveFormatting } from 'lucide-react';
import { colourName, findColours, keepPaint, lastPaint, type MarkColour, type Paint } from '../pageColours.ts';
import { fit } from './pageMenu.tsx';

export interface Colours {
	/** The colours the text has now. `null` is none, and nothing is text with more than one. */ readonly text?: string | null; readonly background?: string | null;
	readonly pick: (on: Paint['on'], colour: MarkColour | null) => void; /** For what has no letters of its own, such as a row of a table. */ readonly only?: 'background'; /** Takes every look off the text. */ readonly clear?: () => void;
}

/** From the button that has the focus to the nearest one in that direction, across both palettes. */
function step(event: KeyboardEvent<HTMLElement>) {
	const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]; if (!by) { return; } const typing = event.target instanceof HTMLInputElement; if (typing && by[0]) { event.stopPropagation(); return; }
	event.preventDefault(); event.stopPropagation(); const all = [...event.currentTarget.querySelectorAll<HTMLElement>('input, button')]; const now = all.indexOf(event.target as HTMLElement); if (by[0]) { all[now + by[0]]?.focus(); return; }
	const here = all[now].getBoundingClientRect(); const rows = all.map(item => ({ item, box: item.getBoundingClientRect() })).filter(({ box }) => by[1] > 0 ? box.top >= here.bottom - 2 : box.bottom <= here.top + 2); if (!rows.length) { return; }
	const near = by[1] > 0 ? Math.min(...rows.map(({ box }) => box.top)) : Math.max(...rows.map(({ box }) => box.top)); const x = typing ? 0 : here.left; rows.filter(({ box }) => Math.abs(box.top - near) < 4).sort((a, b) => Math.abs(a.box.left - x) - Math.abs(b.box.left - x))[0].item.focus();
}

/** Every colour for letters and for what is behind them. */
export function ColourPanel({ text, background, pick, only, clear }: Colours) {
	const [search, setSearch] = useState(''); const panel = useRef<HTMLDivElement>(null); useLayoutEffect(() => { fit(panel.current?.closest<HTMLDivElement>('.page-menu') ?? null); }, [search]); const last = lastPaint(); const choose = (on: Paint['on'], colour: MarkColour | null) => { if (colour) { keepPaint({ on, colour }); } pick(on, colour); };
	const grid = (on: Paint['on'], title: string, now: string | null | undefined) => {
		const found = findColours(on, search); if (!found.length) { return null; } const none = on === 'text' ? 'Normal text colour' : 'No background';
		return <div role="group" aria-label={title} className={'page-palette is-' + on}><h6>{title}</h6><div>{!search.trim() && <button type="button" className="is-none" aria-label={none} title={none} aria-pressed={now === null} onClick={() => choose(on, null)}>{on === 'text' && (now === null ? <Check/> : 'A')}</button>}
			{found.map(colour => <button key={colour} type="button" className={colour} aria-label={`${colourName(colour)} ${on === 'text' ? 'text' : 'background'}`} title={colourName(colour)} aria-pressed={now === colour} onClick={() => choose(on, colour)}>{now === colour ? <Check/> : on === 'text' && 'A'}</button>)}</div></div>;
	};
	const texts = only ? null : grid('text', 'Text', text); const backs = grid('background', 'Background', background); const first = () => { const on = !only && findColours('text', search).length ? 'text' : 'background'; const colour = findColours(on, search)[0]; if (search.trim() && colour) { choose(on, colour); } };
	return <div className="page-colours" ref={panel} onKeyDown={step}>
		<input type="search" aria-label="Search colours" placeholder="Search" value={search} maxLength={40} spellCheck={false} onChange={event => setSearch(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); first(); } }}/>
		{!search.trim() && !only && <button type="button" className="page-last" onClick={() => choose(last.on, last.colour)}><i className={`is-${last.on} ${last.colour}`}>{last.on === 'text' && 'A'}</i><span>Last used</span><small>Ctrl+Shift+H</small></button>}
		{texts}{backs}{!texts && !backs && <p>No colour with that name.</p>}
		{clear && !search.trim() && <button type="button" className="page-plain" onClick={clear}><RemoveFormatting/><span>Remove all formatting</span><small>Alt+Shift+X</small></button>}
	</div>;
}
