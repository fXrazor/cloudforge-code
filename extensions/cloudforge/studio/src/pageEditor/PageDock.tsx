/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The bar at the bottom of the tab while blocks are chosen. Everything in it is about those blocks, whole.

import { useState, type ReactNode, type Ref } from 'react';
import { ArrowUpDown, ChartNoAxesColumn, ChevronDown, Heading, Heading1, Heading2, Heading3, Heading4, List, ListOrdered, Palette, Play, Quote, Redo, Smile, Sparkles, SquareCheck, SquareDashed, Tag, Trash2, X } from 'lucide-react';
import type { MarkType } from 'prosemirror-model';
import type { Counts } from './blockChoice.ts';
import { pageSchema } from './pageSchema.ts';
import type { BlockKind } from './pagePlugins.ts';
import { looks } from './PageStrip.tsx';

const { marks } = pageSchema;
export type DockMenu = 'heading' | 'list' | 'emoji' | 'colour' | 'turn' | 'tag' | 'move';
const headings: Partial<Record<BlockKind, ReactNode>> = { h1: <Heading1/>, h2: <Heading2/>, h3: <Heading3/>, h4: <Heading4/> };
const measures = [['words', 'word', 'words'], ['characters', 'character', 'characters'], ['sentences', 'sentence', 'sentences']] as const;

export function PageDock({ bar, size, counts, kind, plain, turns, open, has, toggle, show, turn, ask, tags, remove, close, children }: {
	bar: Ref<HTMLDivElement>; size: number; counts: Counts; /** What the blocks are, when they are all the same. */ kind?: BlockKind; /** Code, a line or a drawing: nothing about the look of its text. */ plain: boolean; /** Whether they can become another kind. */ turns: boolean; /** The menu that is open. */ open?: DockMenu;
	has: (type: MarkType) => boolean; toggle: (type: MarkType) => void; show: (menu: DockMenu, button: HTMLElement) => void; turn: (kind: BlockKind) => void; /** Without an AI model there is none. */ ask?: () => void; /** Whether tags in the text mean something here. */ tags: boolean; remove: () => void; close: () => void; /** The menu itself. */ children?: ReactNode;
}) {
	const [measure, setMeasure] = useState(0); const [key, one, more] = measures[measure]; const count = counts[key];
	const menu = (name: DockMenu, label: string, icon: ReactNode, { words, on, off }: { words?: string; on?: boolean; off?: boolean } = {}) => <button type="button" className={words ? 'is-wide' : undefined} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open === name} aria-pressed={on} disabled={off} onClick={event => show(name, event.currentTarget)}>{icon}{words && <span>{words}</span>}<ChevronDown className="page-dock-more"/></button>;
	const block = (label: string, wanted: BlockKind, icon: ReactNode) => <button type="button" aria-label={label} title={label} aria-pressed={kind === wanted} disabled={!turns} onClick={() => turn(kind === wanted ? 'text' : wanted)}>{icon}</button>;
	return <div className="page-dock page-float" ref={bar}><div className="page-dock-bar" role="toolbar" aria-label={size === 1 ? 'The chosen block' : 'The chosen blocks'} onMouseDown={event => event.preventDefault()}>
		<div className="page-dock-count"><span role="status"><SquareDashed/>{size} {size === 1 ? 'block' : 'blocks'}</span><button type="button" title="Count something else" aria-label={`${count} ${count === 1 ? one : more}. Count something else`} onClick={() => setMeasure((measure + 1) % measures.length)}><ChartNoAxesColumn/>{count} {count === 1 ? one : more}<ArrowUpDown className="page-dock-more"/></button></div>
		<div className="page-dock-middle">
			<div>{looks.map(([label, type, Icon, keys]) => <button key={label} type="button" aria-label={label} title={`${label} (${keys})`} aria-pressed={has(type)} disabled={plain} onClick={() => toggle(type)}><Icon/></button>)}</div>
			<div>{menu('heading', 'Heading', headings[kind ?? 'text'] ?? <Heading/>, { on: !!kind && !!headings[kind], off: !turns })}{menu('list', 'List', kind === 'numbers' ? <ListOrdered/> : <List/>, { on: kind === 'bullets' || kind === 'numbers', off: !turns })}{block('Toggle', 'toggle', <Play className="page-dock-toggle"/>)}{block('Quote', 'quote', <Quote/>)}{block('To-do', 'tasks', <SquareCheck/>)}{menu('emoji', 'Emoji in front', <Smile/>, { off: plain })}</div>
			<div>{menu('colour', 'Colours', <Palette/>, { on: has(marks.colour) || has(marks.highlight), off: plain })}</div>
		</div>
		<div className="page-dock-end">
			{menu('turn', size === 1 ? 'Turn this block into' : 'Turn these blocks into', <Redo/>, { words: size === 1 ? 'Turn block into' : 'Turn blocks into' })}{tags && menu('tag', 'Tag', <Tag/>, { words: 'Tag', off: plain })}{menu('move', 'Move', <ArrowUpDown/>, { words: 'Move' })}
			<button type="button" className="is-danger" aria-label="Remove" title="Remove (Backspace)" onClick={remove}><Trash2/></button>{ask && <button type="button" className="is-ask" aria-label="Ask AI" title="Ask AI (Ctrl+J)" onClick={ask}><Sparkles/></button>}<button type="button" aria-label="Choose nothing" title="Choose nothing (Esc)" onClick={close}><X/></button>
		</div>
	</div>{children}</div>;
}
