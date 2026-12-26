/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The bar that floats over text that is selected.

import type { ReactNode } from 'react';
import { AtSign, Bold, CodeXml, Italic, Link, ListIndentDecrease, ListIndentIncrease, Palette, Plus, SquareFunction, Sparkles, Strikethrough, Underline } from 'lucide-react';
import type { MarkType } from 'prosemirror-model';
import { pageSchema } from './pageSchema.ts';

const { marks } = pageSchema;
export type StripMenu = 'colour' | 'insert' | 'mention';
export const looks = [['Bold', marks.bold, Bold, 'Ctrl+B'], ['Italic', marks.italic, Italic, 'Ctrl+I'], ['Strikethrough', marks.strike, Strikethrough, 'Ctrl+Shift+S'], ['Underline', marks.underline, Underline, 'Ctrl+U']] as const;

export function PageStrip({ has, toggle, open, show, link, formula, indent, outdent, ask }: {
	has: (type: MarkType) => boolean; toggle: (type: MarkType) => void; /** The menu that is open. */ open?: StripMenu; show: (menu: StripMenu, button: HTMLElement) => void; link: () => void;
	/** What cannot be done here is left out of these. */ formula?: () => void; indent?: () => void; outdent?: () => void; /** Without an AI model there is none. */ ask?: () => void;
}) {
	const act = (label: string, keys: string, icon: ReactNode, run: (() => void) | undefined, on?: boolean) => <button type="button" aria-label={label} title={keys ? `${label} (${keys})` : label} aria-pressed={on} disabled={!run} onClick={run}>{icon}</button>;
	const menu = (key: StripMenu, label: string, icon: ReactNode, on?: boolean) => <button type="button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open === key} aria-pressed={on} onClick={event => show(key, event.currentTarget)}>{icon}</button>;
	return <>
		{looks.map(([label, type, Icon, keys]) => <button key={label} type="button" aria-label={label} title={`${label} (${keys})`} aria-pressed={has(type)} onClick={() => toggle(type)}><Icon/></button>)}<i/>
		{act('Further out', 'Shift+Tab', <ListIndentDecrease/>, outdent)}{act('Further in', 'Tab', <ListIndentIncrease/>, indent)}<i/>
		{act('Link', 'Ctrl+K', <Link/>, link, has(marks.link))}{act('Code', 'Ctrl+E', <CodeXml/>, () => toggle(marks.code), has(marks.code))}{act('Formula', 'Ctrl+Shift+M', <SquareFunction/>, formula)}<i/>
		{menu('colour', 'Colours', <Palette/>, has(marks.colour) || has(marks.highlight))}<i/>
		{menu('insert', 'Insert below', <Plus/>)}{menu('mention', 'Link this text to a page or resource', <AtSign/>)}{ask && <button type="button" className="is-ask" aria-label="Ask AI" title="Ask AI about this text (Ctrl+J)" onClick={ask}><Sparkles/></button>}
	</>;
}
