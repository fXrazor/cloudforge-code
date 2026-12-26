/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The bar at the bottom of a page. It fits itself to what is chosen: the look of the text at the caret, or what can be done with several blocks.

import type { ReactNode } from 'react';
import { Baseline, Bold, ChevronDown, CodeXml, Copy, Hash, Heading1, Heading2, Heading3, Heading4, Italic, Link, List, ListOrdered, ListTodo, MoveVertical, Plus, Quote, Sparkles, SquareStack, Strikethrough, Trash2, Type, Underline, X } from 'lucide-react';
import type { MarkType } from 'prosemirror-model';
import { pageSchema } from './pageSchema.ts';
import type { BlockKind } from './pagePlugins.ts';

const { marks } = pageSchema;
export type DockMenu = 'heading' | 'list' | 'colour' | 'insert' | 'turn' | 'tag' | 'move' | 'copy';
const headings: Partial<Record<BlockKind, ReactNode>> = { h1: <Heading1/>, h2: <Heading2/>, h3: <Heading3/>, h4: <Heading4/> };
const looks = [['Bold', marks.bold, Bold, 'Ctrl+B', ''], ['Italic', marks.italic, Italic, 'Ctrl+I', ''], ['Underline', marks.underline, Underline, 'Ctrl+U', ''], ['Strikethrough', marks.strike, Strikethrough, 'Ctrl+Shift+S', 'is-spare'], ['Code', marks.code, CodeXml, 'Ctrl+E', 'is-spare']] as const;

export function PageDock({ kind, many, inTable, inCode, open, has, toggle, show, turn, link, ask, tags, remove, close }: {
	kind?: BlockKind; /** How many blocks are chosen, when it is more than one. */ many: number; inTable: boolean; inCode: boolean; /** The menu that is open. */ open?: DockMenu;
	has: (type: MarkType) => boolean; toggle: (type: MarkType) => void; show: (menu: DockMenu, button: HTMLElement) => void; turn: (kind: BlockKind) => void; link: () => void;
	/** Without an AI model there is none. */ ask?: () => void; /** Whether tags in the text mean something here. */ tags: boolean; remove: () => void; close: () => void;
}) {
	const menu = (key: DockMenu, label: string, icon: ReactNode, more: { words?: string; on?: boolean; off?: boolean; name?: string } = {}) => <button type="button" className={(more.words ? 'is-wide' : 'is-menu') + (more.name ? ' ' + more.name : '')} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open === key} aria-pressed={more.on} disabled={more.off} onClick={event => show(key, event.currentTarget)}>{icon}{more.words && <span>{more.words}</span>}<ChevronDown className="page-dock-more"/></button>;
	const block = (label: string, wanted: BlockKind, icon: ReactNode, name?: string) => <button type="button" className={name} aria-label={label} title={label} aria-pressed={kind === wanted} disabled={inTable} onClick={() => turn(kind === wanted ? 'text' : wanted)}>{icon}</button>;
	const text = <>{looks.map(([name, type, Icon, keys, spare]) => <button key={name} type="button" className={spare || undefined} aria-label={name} title={`${name} (${keys})`} aria-pressed={has(type)} disabled={inCode} onClick={() => toggle(type)}><Icon/></button>)}</>;
	return <div className={'page-dock' + (many ? ' is-blocks' : '')}><div role="toolbar" aria-label={many ? `${many} blocks` : 'Formatting'} onMouseDown={event => event.preventDefault()}>
		{many ? <>
			<span className="page-dock-count" role="status">{many} blocks</span>
			<div>{menu('turn', 'Turn these blocks into', <SquareStack/>, { words: 'Turn into' })}{menu('colour', 'Colour', <Baseline/>)}{tags && menu('tag', 'Tag these blocks', <Hash/>, { words: 'Tag' })}{menu('move', 'Move these blocks', <MoveVertical/>, { words: 'Move' })}{menu('copy', 'Copy these blocks', <Copy/>)}<button type="button" className="is-danger" aria-label="Delete these blocks" title="Delete (Backspace)" onClick={remove}><Trash2/></button></div>
		</> : <>
			<div>{text}</div>
			<div>{menu('heading', 'Text or heading', headings[kind ?? 'text'] ?? <Type/>, { on: !!kind && !!headings[kind], off: inTable })}{menu('list', 'List', kind === 'numbers' ? <ListOrdered/> : kind === 'tasks' ? <ListTodo/> : <List/>, { on: kind === 'bullets' || kind === 'numbers' || kind === 'tasks', off: inTable })}{block('Quote', 'quote', <Quote/>, 'is-spare')}</div>
			<div>{menu('colour', 'Text colour and highlight', <Baseline/>, { on: has(marks.colour) || has(marks.highlight), off: inCode })}<button type="button" aria-label="Link" title="Link (Ctrl+K)" aria-pressed={has(marks.link)} disabled={inCode} onClick={link}><Link/></button></div>
			<div>{menu('insert', 'Insert a table, a diagram, a resource and more', <Plus/>, { words: 'Insert', off: inCode })}</div>
		</>}
		{ask && <div><button type="button" className="is-ask" title={many ? 'Ask AI about these blocks (Ctrl+J)' : 'Ask AI (Ctrl+J)'} onClick={ask}><Sparkles/><span>Ask AI</span></button></div>}
		{many > 0 && <button type="button" className="page-dock-close" aria-label="Choose nothing" title="Choose nothing (Esc)" onClick={close}><X/></button>}
	</div></div>;
}
