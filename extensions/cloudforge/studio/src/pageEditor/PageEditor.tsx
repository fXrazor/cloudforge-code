/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowDownAZ, ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUp, ArrowUpAZ, ArrowUpToLine, Baseline, Bold, Calendar, ChevronDown, CodeXml, Columns2, Columns3, Columns4, Copy, CopyPlus, RemoveFormatting, Database, Eraser, ExternalLink, FileText, GitFork, GripVertical, Hash, Heading1, Highlighter, Info, Italic, Link, List, Minus, MousePointer2, MoveVertical, Plus, Rows3, Sigma, Smile, Sparkles, SquareStack, Strikethrough, Table, Trash2, Type, Underline } from 'lucide-react';
import { toggleMark } from 'prosemirror-commands';
import type { MarkType } from 'prosemirror-model';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { CellSelection, isInTable } from 'prosemirror-tables';
import { EditorView } from 'prosemirror-view';
import { calloutKinds, markColours, type Align, type CalloutKind, type MarkColour } from '../markdownBlocks.ts';
import type { PageElement } from '../pageLinks.ts';
import { sampleTables } from '../schemaText.ts';
import { AskPage } from './AskPage.tsx';
import { askedNow, markAsked, pageAround, pagePart, withAnswer, type PagePart } from './pageHelp.ts';
import type { PageHelp } from '../pageAsker.ts';
import { PageDock, type DockMenu } from './PageDock.tsx';
import { fit, Menu, Rows, turns, type Branch, type Item, type Pick, type Place, type Row } from './pageMenu.tsx';
import { asPage, linkInstead, tagBlocks, tagName, tagsIn } from './pageMoves.ts';
import { emoji, findEmoji } from './emoji.ts';
import { addColumn, addLine, caretLine, colourLine, columnsAt, deleteLine, dropLine, dropUnder, duplicateLine, kindOfLine, lineAt, lineUnder, moveCaretLine, moveLine, newColumns, setWidths, stackColumns, turnLine, type Line } from './pageLines.ts';
import { blockAt, clearLook, colourBlocks, copiedText, deleteBlocks, duplicateBlocks, insertBlocks, insertFormula, lineMarkdown, linkAt, linkLooks, type LinkLook, menuWord, pagePlugins, pageViews, pastedText, selectedBlocks, setLink, shiftBlocks, tableAt, turnBlocks, turnInto, type BlockKind } from './pagePlugins.ts';
import { pageDocument, pageMarkdown, pageNodes, pageSchema } from './pageSchema.ts';
import { newBoard, newTable, tableCsv, tableTransaction, type TableEdit } from './tableEdits.ts';

const { marks, nodes } = pageSchema;
interface Choice { key: string; label: string; hint?: string; group: string; icon: ReactNode; words?: string; run: () => void }
type Open = { kind: 'ask'; part: PagePart; at: Place } | { kind: 'block'; pos: number; at: Place } | { kind: 'line'; axis: 'row' | 'column'; pos: number; at: Place; index: number } | { kind: 'turn' } | { kind: 'colour' } | { kind: 'dock'; menu: DockMenu; at: Place } | { kind: 'link'; from: number; to: number; href: string };

const isoDay = (days: number) => { const day = new Date(); day.setDate(day.getDate() + days); return day.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }); };

/** Somewhere else a part of the page can go. Gives back what links to it, or nothing when it did not work and the text has to stay. */
export interface PageMove { readonly label: string; readonly icon: ReactNode; readonly go: (title: string, body: string) => Promise<string | undefined> }

/** A page of documentation, written the way it looks. What it saves is Markdown. */
export default function PageEditor({ value, onChange, limit, elements, onOpenElement, templates, label, look, onPicture, newPageRef, help, moves = [], tags, onDraw }: {
	/** Other places for a part of the page. */ moves?: readonly PageMove[]; /** The tags the documents have. Without them a tag in the text means nothing here. */ tags?: readonly string[]; /** Draws the text of a diagram on the canvas. */ onDraw?: (text: string) => void;
	/** Whoever can reach an AI model. Without it there is no Ask AI. */ help?: PageHelp;
	value: string; onChange: (markdown: string) => void; limit: number; label: string;
	/** What "@" can link to. */
	elements: readonly PageElement[]; onOpenElement: (ref: string) => void; templates: readonly { label: string; body: string }[];
	/** How links inside the project look. */ look?: LinkLook; /** Keeps a pasted or dropped picture and gives back what links to it. */ onPicture?: (picture: File) => Promise<string | undefined>;
	/** Links to a page by a name that no page has yet. */ newPageRef?: (name: string) => string;
}) {
	const place = useRef<HTMLDivElement>(null); const host = useRef<HTMLDivElement>(null); const view = useRef<EditorView | null>(null); const written = useRef(value);
	const [state, setState] = useState<EditorState | null>(null); const [open, setOpen] = useState<Open | null>(null); const [full, setFull] = useState(false); const [focused, setFocused] = useState(false);
	const [over, setOver] = useState<{ pos: number; top: number; left: number; inner: boolean } | null>(null); const [cell, setCell] = useState<{ pos: number; row: number; column: number; rowBox: DOMRect; columnBox: DOMRect; table: DOMRect } | null>(null);
	const [dismissed, setDismissed] = useState(''); const [pick, setPick] = useState(0); const [drop, setDrop] = useState<{ left: number; top: number; width: number; height: number } | null>(null); const embedding = useRef(false); const [sending, setSending] = useState(false);
	const latest = useRef({ onChange, onOpenElement, limit, look, onPicture, menu: undefined as ((event: KeyboardEvent) => boolean) | undefined }); latest.current.onChange = onChange; latest.current.onOpenElement = onOpenElement; latest.current.limit = limit; latest.current.look = look; latest.current.onPicture = onPicture;

	useEffect(() => {
		const keep = (files: FileList | undefined, at?: number) => {
			const pictures = [...files ?? []].filter(file => file.type.startsWith('image/')); const { onPicture: save } = latest.current; if (!pictures.length || !save) { return false; }
			void (async () => { for (const picture of pictures) { const ref = await save(picture); const now = view.current; if (!ref || !now) { continue; } const name = picture.name.replace(/\.\w+$/, '') || 'Picture'; const { tr } = now.state; const text = pageSchema.text(name, [marks.link.create({ href: '#' + ref })]); now.dispatch((at === undefined ? tr.replaceSelectionWith(text, false) : tr.insert(Math.min(at, tr.doc.content.size), text)).scrollIntoView()); } })(); return true;
		};
		const editor = new EditorView(host.current!, {
			handlePaste: (_, event) => !event.clipboardData?.getData('text/plain') && keep(event.clipboardData?.files), handleDrop: (editor, event, _, moved) => !moved && keep(event.dataTransfer?.files, editor.posAtCoords({ left: event.clientX, top: event.clientY })?.pos),
			state: EditorState.create({ doc: pageDocument(value), plugins: [...pagePlugins(), linkLooks(() => latest.current.look)] }), nodeViews: pageViews, attributes: { class: 'markdown page-text', role: 'textbox', 'aria-multiline': 'true', 'aria-label': label, spellcheck: 'true' },
			clipboardTextParser: (text, context, plain) => context.parent.type.spec.code || plain ? undefined as never : pastedText(text), clipboardTextSerializer: copiedText,
			handleKeyDown: (_, event) => latest.current.menu?.(event) ?? false,
			handleDOMEvents: { focus: () => { setFocused(true); return false; }, blur: () => { setFocused(false); return false; } },
			handleClick: (editor, pos, event) => {
				const link = (event.target as HTMLElement).closest('a'); const href = link?.getAttribute('href'); if (!href || event.button) { return false; }
				if (href[0] === '#') { latest.current.onOpenElement(href.slice(1)); return true; }
				if (event.ctrlKey || event.metaKey) { window.open(href, '_blank', 'noreferrer,noopener'); return true; }
				editor.dispatch(editor.state.tr.setSelection(TextSelection.near(editor.state.doc.resolve(pos)))); return true;
			},
			dispatchTransaction(this: EditorView, tr: Transaction) {
				const next = this.state.apply(tr);
				if (tr.docChanged && tr.getMeta('outside') === undefined) {
					const markdown = pageMarkdown(next.doc);
					// A page that is full takes no more, but can always be made shorter.
					if (markdown.length > latest.current.limit && markdown.length > written.current.length) { setFull(true); return; }
					setFull(false); this.updateState(next); if (markdown !== written.current) { written.current = markdown; latest.current.onChange(markdown); }
				} else { this.updateState(next); }
				setState(next);
			}
		});
		view.current = editor; setState(editor.state); if (!value.trim()) { editor.focus(); }
		return () => { view.current = null; editor.destroy(); };
	}, []);
	// An undo on the canvas, or an edit made elsewhere, shows here too.
	useEffect(() => { const editor = view.current; if (editor && value !== written.current) { written.current = value; const doc = pageDocument(value); editor.dispatch(editor.state.tr.replaceWith(0, editor.state.doc.content.size, doc.content).setMeta('outside', true).setMeta('addToHistory', false)); } }, [value]);

	useEffect(() => { const editor = view.current; if (editor) { editor.dispatch(editor.state.tr.setMeta('looks', true).setMeta('addToHistory', false)); } }, [look]);

	const run = (tr: Transaction | undefined) => { const editor = view.current; if (editor && tr) { editor.dispatch(tr); } setOpen(null); editor?.focus(); };
	const now = () => view.current!.state;
	const word = state && focused ? menuWord(state) : undefined; const wordKey = word ? word.sign + word.from : ''; const searching = word && dismissed !== wordKey ? word : undefined;
	useEffect(() => { setPick(0); }, [searching?.word, wordKey]);
	const inTable = !!state && isInTable(state);
	/** Opens Ask AI for a part of the page, below it. */
	const askHeld = useRef(false);
	const startAsk = (part: PagePart) => { const editor = view.current!; editor.dispatch(markAsked(editor.state, part)); const spot = caret(Math.min(part.inline ? part.to : Math.max(0, part.to - 1), editor.state.doc.content.size)); const start = caret(part.from); setOpen({ kind: 'ask', part, at: { x: part.inline && spot.above === start.above ? start.x : Math.min(start.x, 48), y: spot.y + 8 } }); };
	const endAsk = () => { const editor = view.current; if (editor) { editor.dispatch(markAsked(editor.state, null)); } setOpen(null); editor?.focus(); };
	useEffect(() => { const editor = view.current; if (editor && open?.kind !== 'ask') { editor.dispatch(markAsked(editor.state, null)); } }, [open?.kind === 'ask']);

	const choose = (make: () => Transaction | undefined) => () => { const editor = view.current!; const at = menuWord(editor.state); if (at) { editor.dispatch(editor.state.tr.delete(at.from, at.to)); } run(make()); };
	const turnTo = (line: Line | undefined, kind: BlockKind) => line && turnLine(now(), line.pos, kind, turnInto);
	const say = (text: string) => choose(() => now().tr.insertText(text).scrollIntoView());
	const slash = (): Choice[] => {
		// On an empty line the line itself changes; in the middle of other text a new block goes below it.
		const fresh = (kind: BlockKind) => () => { choose(() => undefined)(); const line = caretLine(now()); if (line?.node.type === nodes.list_item && !line.node.textContent) { run(turnTo(line, kind)); return; } run(insertBlocks(now(), [nodes.paragraph.create()])); if (kind !== 'text') { run(turnTo(caretLine(now()), kind)); } };
		const made = (content: () => ReturnType<typeof pageNodes>) => choose(() => insertBlocks(now(), content())); const table = inTable;
		const dates: Choice[] = [['Today', 0], ['Tomorrow', 1], ['Yesterday', -1]].map(([name, days]) => ({ key: name as string, label: name as string, hint: isoDay(days as number), group: 'Date', icon: <Calendar/>, words: 'date day', run: say(isoDay(days as number)) }));
		dates.push({ key: 'now', label: 'Now', hint: new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }), group: 'Date', icon: <Calendar/>, words: 'time', run: say(new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })) });
		const link: Choice = { key: 'element', label: elements.some(item => item.group === 'Pages') ? 'Link a page or resource' : 'Link an element', hint: '@', group: 'Insert', icon: <MousePointer2/>, words: 'mention reference resource linked', run: say('@') };
		const ask: Choice[] = help ? [{ key: 'ask', label: 'Ask AI', hint: 'Ctrl+J', group: 'AI', icon: <Sparkles/>, words: 'ai write generate summarise continue', run: () => { choose(() => undefined)(); startAsk(pagePart(now())); } }] : [];
		const formula: Choice = { key: 'formula', label: 'Formula in this line', hint: 'Ctrl+Shift+M', group: 'Insert', icon: <Sigma/>, words: 'math equation tex latex inline', run: choose(() => insertFormula(now())) };
		const paint = (type: MarkType, colour: MarkColour | null) => choose(() => { const line = caretLine(now()); if (!line) { return undefined; } const tr = colourLine(now(), line, type, colour); return now().selection.$from.parent.content.size ? tr : colour ? tr.addStoredMark(type.create({ colour })) : tr.removeStoredMark(type); });
		const paints: Choice[] = searching?.word ? markColours.flatMap(colour => { const name = colour[0].toUpperCase() + colour.slice(1); return [{ key: 'ink-' + colour, label: name + ' text', group: 'Colour', icon: <Baseline/>, words: 'colour color letters', run: paint(marks.colour, colour) }, { key: 'back-' + colour, label: name + ' background', group: 'Colour', icon: <Highlighter/>, words: 'colour color highlight mark', run: paint(marks.highlight, colour) }]; }) : [];
		if (table) { return [link, formula, ...dates, ...paints]; }
		const step = (by: number) => choose(() => moveCaretLine(now(), by)); const inColumns = !!columnsAt(now().selection.$from);
		const drawing = (key: string, label: string, text: string, icon: ReactNode, words: string): Choice => ({ key, label, group: 'Insert', icon, words, run: made(() => [nodes.code_block.create({ language: key }, pageSchema.text(text))]) });
		const shown: Choice[] = elements.some(item => item.ref.startsWith('wiki/')) ? [{ key: 'embed', label: 'Show another page here', group: 'Insert', icon: <SquareStack/>, words: 'embed transclude block page inside', run: () => { choose(() => insertBlocks(now(), [nodes.paragraph.create()]))(); embedding.current = true; run(now().tr.insertText('@')); } }] : [];
		return [...ask,
			...turns.map((item): Choice => ({ key: item.kind, label: item.label, hint: item.hint, group: 'Basic', icon: item.icon, words: item.words, run: fresh(item.kind) })),
			...Object.entries(calloutKinds).slice(1).map(([kind, name]): Choice => ({ key: kind, label: name + ' callout', group: 'Basic', icon: <Info/>, words: 'callout', run: fresh(kind as CalloutKind) })),
			{ key: 'table', label: 'Table', group: 'Insert', icon: <Table/>, words: 'grid rows columns', run: made(() => [newTable()]) }, { key: 'board', label: 'Board', hint: 'cards by status', group: 'Insert', icon: <Columns3/>, words: 'kanban database cards', run: made(() => [newBoard()]) },
			{ key: 'rule', label: 'Divider', hint: '---', group: 'Insert', icon: <Minus/>, words: 'line rule', run: made(() => [nodes.horizontal_rule.create()]) }, link, ...shown, formula, drawing('math', 'Formula block', '\\text{cost} = \\text{hours} \\times \\text{rate}', <Sigma/>, 'equation tex latex'), drawing('mermaid', 'Diagram', 'flowchart LR\n  user[User] --> app[App]\n  app --> db[(Database)]', <GitFork/>, 'mermaid flowchart sequence gantt chart'), drawing('dbml', 'Database diagram (ERD)', sampleTables, <Database/>, 'erd entity relationship tables schema sql dbml mermaid'),
			...(inColumns ? [] : [2, 3, 4].map((count): Choice => ({ key: 'columns-' + count, label: count + ' columns', group: 'Insert', icon: count === 2 ? <Columns2/> : count === 3 ? <Columns3/> : <Columns4/>, words: 'layout beside side grid', run: made(() => [newColumns(count)]) }))), ...dates, ...paints,
			...templates.map((item): Choice => ({ key: 'page-' + item.label, label: item.label, group: 'Page', icon: <FileText/>, words: 'template', run: made(() => pageNodes(item.body)) })),
			{ key: 'up', label: 'Move up', hint: 'Ctrl+Shift+↑', group: 'Block', icon: <ArrowUp/>, run: step(-1) }, { key: 'down', label: 'Move down', hint: 'Ctrl+Shift+↓', group: 'Block', icon: <ArrowDown/>, run: step(1) },
			{ key: 'copy', label: 'Duplicate', hint: 'Ctrl+D', group: 'Block', icon: <CopyPlus/>, words: 'copy', run: choose(() => { const line = caretLine(now()); return line && duplicateLine(now(), line.pos); }) }, { key: 'delete', label: 'Delete', group: 'Block', icon: <Trash2/>, words: 'remove', run: choose(() => { const line = caretLine(now()); return line && deleteLine(now(), line.pos); }) }
		];
	};
	const linked = (item: PageElement) => choose(() => { const { state: current } = view.current!; const line = caretLine(current); if (embedding.current && item.ref.startsWith('wiki/') && line && !line.node.textContent) { embedding.current = false; const tr = current.tr.replaceSelectionWith(pageSchema.text(item.title, [marks.link.create({ href: '#embed/' + item.ref.slice(5) })]), false); const end = lineAt(tr.doc.resolve(line.pos + 1))!; const at = line.pos + end.node.nodeSize; if (!tr.doc.resolve(at).nodeAfter) { tr.insert(at, nodes.paragraph.create()); } return tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1))).scrollIntoView(); } embedding.current = false; return current.tr.replaceSelectionWith(pageSchema.text(item.title, [marks.link.create({ href: '#' + item.ref })]), false).insertText(' ').scrollIntoView(); });
	const matches = (text: string, query: string) => query.toLowerCase().split(/\s+/).every(part => text.toLowerCase().includes(part));
	const choices: Choice[] = !searching ? [] : searching.sign === '/' ? slash().filter(item => matches(item.label + ' ' + (item.words ?? '') + ' ' + item.group, searching.word)).sort((a, b) => searching.word ? Number(b.label.toLowerCase().startsWith(searching.word.toLowerCase())) - Number(a.label.toLowerCase().startsWith(searching.word.toLowerCase())) : 0)
		: searching.sign === ':' ? (searching.word.trim() ? findEmoji(searching.word.trim()) : emoji.slice(0, 12)).map(item => ({ key: item.sign, label: item.words.split(' ')[0], hint: item.words.split(' ').slice(1, 3).join(' '), group: 'Emoji', icon: <i className="page-emoji">{item.sign}</i>, run: say(item.sign + ' ') }))
		: elements.filter(item => (searching.sign === '@' || item.group === 'Pages') && matches(item.title + ' ' + item.type + ' ' + item.ref, searching.word)).slice(0, 30).map(item => ({ key: item.ref, label: item.title, hint: item.type, group: item.group ?? 'Elements', icon: item.icon ? <img src={item.icon} alt=""/> : item.group === 'Pages' ? <FileText/> : <MousePointer2/>, run: linked(item) }));
	if (searching && (searching.sign === '@' || searching.sign === '[[') && newPageRef) { const name = searching.word.trim(); if (name && !elements.some(item => item.title.toLowerCase() === name.toLowerCase())) { choices.push({ key: 'new-page', label: `New page “${name}”`, group: 'New', icon: <Plus/>, run: linked({ ref: newPageRef(name), id: name, title: name, type: 'Page' }) }); } }
	const startLink = () => { const { from, to } = now().selection; const whole = linkAt(now()); setOpen({ kind: 'link', from: whole?.from ?? from, to: whole?.to ?? to, href: whole?.href ?? '' }); };
	latest.current.menu = event => {
		if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') { event.preventDefault(); startLink(); return true; }
		if (help && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'j') { event.preventDefault(); startAsk(pagePart(now())); return true; }
		if ((event.ctrlKey || event.metaKey) && !event.altKey && (event.key === '/' || event.shiftKey && event.key.toLowerCase() === 'e')) { const line = lineAt(now().selection.$from); if (line) { event.preventDefault(); const spot = caret(now().selection.from); setOpen({ kind: 'block', pos: line.pos, at: { x: Math.min(spot.x, 48), y: spot.y + 4 } }); return true; } }
		if (!searching || !choices.length || event.isComposing) { if (event.key === 'Escape' && open) { setOpen(null); event.stopPropagation(); return true; } if (event.key === 'Escape' && many) { event.stopPropagation(); run(now().tr.setSelection(TextSelection.near(now().selection.$to, -1))); return true; } return false; }
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { setPick(at => (at + (event.key === 'ArrowDown' ? 1 : choices.length - 1)) % choices.length); return true; }
		if (event.key === 'Enter' || event.key === 'Tab') { choices[Math.min(pick, choices.length - 1)].run(); event.preventDefault(); return true; }
		if (event.key === 'Escape') { setDismissed(wordKey); event.stopPropagation(); return true; }
		return false;
	};

	// Everything floating is placed inside the scrolling page, so it moves along with the text.
	const local = (x: number, y: number): Place => { const box = place.current!.getBoundingClientRect(); return { x: x - box.left + place.current!.scrollLeft, y: y - box.top + place.current!.scrollTop }; };
	const caret = (pos: number) => { try { const box = view.current!.coordsAtPos(pos); return { ...local(box.left, box.bottom), above: local(box.left, box.top).y }; } catch { return { x: 0, y: 0, above: 0 }; } };
	const hover = (event: React.PointerEvent) => {
		const editor = view.current; if (!editor || open || event.buttons) { return; }
		const target = event.target as HTMLElement; if (target.closest('.page-handle, .page-grip')) { return; }
		const line = lineUnder(editor, event.clientX, event.clientY);
		if (line) {
			const { box } = line; const dom = editor.nodeDOM(line.pos) as HTMLElement; const text = line.node.type === nodes.list_item ? dom.querySelector('p') ?? dom : dom; const lead = parseFloat(getComputedStyle(text).lineHeight) || 20; const top = text.getBoundingClientRect().top;
			// Beside the text of its own column; everywhere else in the margin of the page.
			const columns = columnsAt(editor.state.doc.resolve(line.pos)); const column = columns?.index ? dom.closest('.page-column')?.getBoundingClientRect() : undefined;
			setOver({ pos: line.pos, top: local(0, top).y + Math.max(0, Math.min(box.height, lead) / 2 - 11), left: column ? local(column.left, 0).x - 41 : 4, inner: !!column });
		} else { setOver(null); }
		const found = target.closest<HTMLTableCellElement>('td, th'); const table = found?.closest('table');
		if (!found || !table || !editor.dom.contains(table)) { if (!cell || event.clientX < cell.table.left - 22 || event.clientX > cell.table.right + 22 || event.clientY < cell.table.top - 22 || event.clientY > cell.table.bottom + 22) { setCell(null); } return; }
		const pos = tableAt(EditorState.create({ doc: editor.state.doc, selection: TextSelection.near(editor.state.doc.resolve(editor.posAtDOM(found, 0))) }))?.pos; const row = (found.parentElement as HTMLTableRowElement); if (pos === undefined) { return; }
		const first = table.rows[0].cells[found.cellIndex] ?? found; const box = table.parentElement!.getBoundingClientRect(); const all = table.getBoundingClientRect();
		setCell({ pos, row: row.rowIndex, column: found.cellIndex, rowBox: row.getBoundingClientRect(), columnBox: first.getBoundingClientRect(), table: new DOMRect(Math.max(all.left, box.left), all.top, Math.min(all.right, box.right) - Math.max(all.left, box.left), all.height) });
	};
	useEffect(() => { setCell(null); }, [state?.doc]);

	/** Drag a block, a row or a column by its handle. A press that goes nowhere opens the menu. */
	const drag = (event: React.PointerEvent, move: (event: PointerEvent) => void, end: (event: PointerEvent, moved: boolean) => void) => {
		event.preventDefault(); const from = { x: event.clientX, y: event.clientY }; let moved = false; const button = event.currentTarget as HTMLElement; button.setPointerCapture(event.pointerId);
		const step = (next: PointerEvent) => { moved ||= Math.hypot(next.clientX - from.x, next.clientY - from.y) > 5; if (moved) { move(next); } };
		const stop = (next: PointerEvent) => { button.removeEventListener('pointermove', step); button.removeEventListener('pointerup', stop); button.removeEventListener('pointercancel', stop); end(next, moved && next.type !== 'pointercancel'); };
		button.addEventListener('pointermove', step); button.addEventListener('pointerup', stop); button.addEventListener('pointercancel', stop);
	};
	const edit = (pos: number, change: TableEdit, at?: { row: number; column: number }) => run(tableTransaction(now(), pos, change, at));

	/** Blocks that are chosen together; a selection inside one block is about its text. */
	const chosen = state && !state.selection.empty && !(state.selection instanceof CellSelection) ? selectedBlocks(state) : undefined; const many = chosen && chosen.last > chosen.first ? chosen.last - chosen.first + 1 : 0;
	const selection = open?.kind !== 'ask' && !many && state && !state.selection.empty && !(state.selection instanceof CellSelection) && state.selection instanceof TextSelection && state.selection.$from.parent.type !== nodes.code_block ? state.selection : null;
	const link = state && !selection && focused && open?.kind !== 'ask' ? linkAt(state) : undefined; const webLink = link && link.href[0] !== '#' ? link : undefined;
	const has = (type: MarkType) => !!state && (state.selection.empty ? !!type.isInSet(state.storedMarks ?? state.selection.$from.marks()) : state.doc.rangeHasMark(state.selection.from, state.selection.to, type));
	const toggle = (type: MarkType, attrs?: { colour: MarkColour }) => { const editor = view.current!; toggleMark(type, attrs)(editor.state, editor.dispatch); setOpen(null); editor.focus(); };
	const strip = selection ?? (open?.kind === 'link' ? open : null); const spot = strip ? caret(strip.from) : webLink ? caret(webLink.from) : null;
	const count = state ? (state.doc.textBetween(0, state.doc.content.size, ' ', ' ').match(/[\p{L}\p{N}][\p{L}\p{N}'’_.-]*/gu)?.length ?? 0) : 0;
	const current = state && caretLine(state); const kind = current && kindOfLine(state.doc, current);
	/** Every selected block, or only the line the caret is in. */
	const turnSelected = (kind: BlockKind) => { const line = caretLine(now()); const { first, last } = selectedBlocks(now()); run(line ? turnTo(line, kind) : turnBlocks(now(), first, last, kind)); };

	const shut = () => { setOpen(null); view.current?.focus(); };
	/** From the blocks that are chosen, or the one the caret is in, up to this one. */
	const reach = (pos: number) => { const { doc } = now(); const here = doc.resolve(pos).index(0); const held = selectedBlocks(now()); const first = blockAt(doc, Math.min(held.first, here))!; const last = blockAt(doc, Math.max(here > held.last ? here : here < held.first ? held.last : here, 0))!; run(now().tr.setSelection(TextSelection.between(doc.resolve(first.pos + 1), doc.resolve(Math.max(first.pos + 1, last.pos + last.node.nodeSize - 1))))); };

	/** A line, or all chosen blocks when it is one of them. */
	const about = (pos: number) => {
		const { doc } = state!; const node = doc.nodeAt(pos); if (!node) { return undefined; } const $pos = doc.resolve(pos); const line: Line = { pos, node };
		if (!many || !chosen || $pos.depth || $pos.index() < chosen.first || $pos.index() > chosen.last) { return { line, node, $pos, from: pos, to: pos + node.nodeSize, first: $pos.index(0), last: $pos.index(0), size: 1 }; }
		const end = blockAt(doc, chosen.last)!; return { line, node, $pos, from: blockAt(doc, chosen.first)!.pos, to: end.pos + end.node.nodeSize, first: chosen.first, last: chosen.last, size: many };
	};
	type Block = NonNullable<ReturnType<typeof about>>;
	const turned = (block: Block, kind: BlockKind) => block.size > 1 ? turnBlocks(now(), block.first, block.last, kind) : turnTo(block.line, kind);
	const turnRows = (block: Block): Item[] => {
		const is = block.size > 1 ? undefined : kindOfLine(state!.doc, block.line);
		const row = (kind: BlockKind, name?: string): Row => { const item = turns.find(turn => turn.kind === kind); return { label: name ?? item?.label ?? calloutKinds[kind as CalloutKind], icon: item && kind !== 'note' ? item.icon : <Info/>, keys: item?.hint, on: is === kind, off: is !== kind && !turned(block, kind), run: () => run(turned(block, kind)) }; };
		const branch = (label: string, icon: ReactNode, kinds: readonly BlockKind[], names?: Readonly<Record<string, string>>): Branch => ({ label, icon, on: !!is && kinds.includes(is), more: kinds.map(kind => row(kind, names?.[kind])) });
		return [row('text'), branch('Heading', <Heading1/>, ['h1', 'h2', 'h3', 'h4']), branch('List', <List/>, ['bullets', 'numbers']), row('tasks', 'To-do'), row('quote'), row('toggle'), branch('Callout', <Info/>, Object.keys(calloutKinds) as CalloutKind[], calloutKinds), row('code')];
	};
	const colourRows = (block?: Block): Item[] => {
		// At the caret the next words take the colour; words that are chosen take it themselves.
		const paint = (type: MarkType) => (colour: MarkColour | null) => { const { tr, selection: { from, to, empty } } = now(); run(block ? block.size > 1 ? colourBlocks(now(), block.first, block.last, type, colour) : colourLine(now(), block.line, type, colour) : empty ? colour ? tr.addStoredMark(type.create({ colour })) : tr.removeStoredMark(type) : colour ? tr.addMark(from, to, type.create({ colour })) : tr.removeMark(from, to, type)); };
		return [{ head: 'Text' }, { swatches: paint(marks.colour), ink: true }, { head: 'Background' }, { swatches: paint(marks.highlight) }];
	};
	const tagRows = (block: Block): Item[] => { const tag = (name: string | undefined) => run(name ? tagBlocks(now(), block.first, block.last, name) : undefined); return [{ ask: 'New tag', done: text => tag(tagName(text)) }, ...[...new Set([...tagsIn(state!.doc.textBetween(0, state!.doc.content.size, '\n', ' ')), ...tags ?? []])].slice(0, 12).map((name): Row => ({ label: name, icon: <Hash/>, run: () => tag(name) }))]; };
	/** To a page or a card of its own. The text only goes once it is safely there. */
	const send = (block: Block, move: PageMove) => {
		const made = asPage(now(), block.from, block.to); const editor = view.current; setOpen(null); if (!made || !editor) { return; }
		editor.dispatch(markAsked(editor.state, made.part)); setSending(true);
		void move.go(made.title, made.body).catch(() => undefined).then(ref => { const there = view.current; setSending(false); if (!there) { return; } const part = ref === undefined ? undefined : askedNow(there.state, made.part); there.dispatch(part ? linkInstead(there.state, part, made.title, ref!) : markAsked(there.state, null)); if (part) { there.dispatch(markAsked(there.state, null)); } there.focus(); });
	};
	const moveRows = (block: Block): Item[] => {
		const { size, first, last, line, node } = block; const step = (by: number) => size > 1 ? shiftBlocks(state!, first, last, by < 0 ? -1 : 1) : moveLine(state!, line.pos, by); const move = (label: string, icon: ReactNode, by: number, keys?: string): Row => { const tr = step(by); return { label, icon, keys, off: !tr, run: () => run(tr) }; };
		return [move('Up', <ArrowUp/>, -1, 'Ctrl+Shift+↑'), move('Down', <ArrowDown/>, 1, 'Ctrl+Shift+↓'), ...(size > 1 ? [] : [move('To the top', <ArrowUpToLine/>, -Infinity), move('To the bottom', <ArrowDownToLine/>, Infinity)]), ...(node.type === nodes.list_item && size === 1 || !moves.length ? [] : [{ line: true } as const, ...moves.map((item): Row => ({ label: item.label, icon: item.icon, off: sending || !asPage(state!, block.from, block.to), run: () => send(block, item) }))])];
	};
	const copied = (block: Block) => block.size > 1 ? pageMarkdown(nodes.doc.create(null, state!.doc.slice(block.from, block.to).content)) : lineMarkdown(state!.doc, block.line.pos);
	const copyRows = (block: Block): Item[] => { const copy = (text: string) => { void navigator.clipboard.writeText(text).catch(() => undefined); shut(); }; const { line, first, last, size } = block; return [
		{ label: 'Copy as Markdown', keys: 'Ctrl+Shift+C', icon: <Copy/>, run: () => copy(copied(block)) }, { label: 'Copy the words only', icon: <Type/>, run: () => copy(state!.doc.textBetween(block.from, block.to, '\n', ' ').trim()) }, ...(size === 1 && line.node.type === nodes.table ? [{ label: 'Copy as CSV', icon: <Table/>, run: () => copy(tableCsv(line.node)) }] : []),
		{ label: 'Duplicate', keys: 'Ctrl+D', icon: <CopyPlus/>, run: () => run(size > 1 ? duplicateBlocks(now(), first, last) : duplicateLine(now(), line.pos)) }]; };
	const askBlock = ({ node, size, from, to }: Block) => startAsk(pagePart(now(), node.type === nodes.list_item && size === 1 ? { from: from + 2, to: Math.max(from + 3, from + 2 + node.firstChild!.content.size) } : { from, to }));
	const blockMenu = (block: Block): Item[] => {
		const { line, node, $pos, size, first, last } = block; const { pos } = line; const one = size === 1; const is = kindOfLine(state!.doc, line); const plain = one && (node.type === nodes.code_block || node.type === nodes.horizontal_rule); const columns = columnsAt($pos);
		const alone = one && node.type === nodes.paragraph && node.childCount === 1 ? marks.link.isInSet(node.firstChild!.marks)?.attrs.href as string | undefined : undefined; const page = alone && /^#(wiki|embed)\//.exec(alone)?.[1];
		const own: Item[] = [
			...(onDraw && one && node.type === nodes.code_block && /^(?:mermaid|dbml|sql)$/i.test(node.attrs.language ?? '') ? [{ label: 'Draw on the canvas', icon: <GitFork/>, run: () => { onDraw(node.textContent); shut(); } }] : []),
			...(page ? [{ label: page === 'wiki' ? 'Show the page here' : 'Show as a link only', icon: page === 'wiki' ? <SquareStack/> : <Link/>, run: () => run(now().tr.addMark(pos + 1, pos + 1 + node.content.size, marks.link.create({ href: page === 'wiki' ? '#embed/' + alone!.slice(6) : '#wiki/' + alone!.slice(7) }))) }] : []),
			...(node.type === nodes.table && one ? [{ label: 'Add a row', icon: <Plus/>, run: () => edit(pos, { do: 'insert', axis: 'row', at: node.childCount }, { row: node.childCount, column: 0 }) }] : []),
			...(columns ? [{ head: 'Columns' }, { grid: [...(columns.node.childCount === 2 ? [['Wide left column', [2, 1]], ['Equal columns', [1, 1]], ['Wide right column', [1, 2]]] as const : [['Equal columns', columns.node.content.content.map(() => 1)]] as const).map(([label, widths]): Pick => ({ label, icon: <span className="page-widths">{widths.map((width, at) => <i key={at} style={{ flexGrow: width }}/>)}</span>, run: () => run(setWidths(now(), columns.pos, widths)) })), { label: 'Add a column', icon: <Plus/>, off: columns.node.childCount > 3, run: () => run(addColumn(now(), columns.pos, columns.index + 1)) }, { label: 'Put below each other', icon: <Rows3/>, run: () => run(stackColumns(now(), columns.pos)) }] }] : [])];
		return [
			...(help ? [{ label: 'Ask AI', keys: 'Ctrl+J', icon: <Sparkles/>, run: () => askBlock(block) }, { line: true } as const] : []),
			...(is || !one ? [...(one ? [] : [{ head: `Turn ${size} blocks into` }]), ...turnRows(block), { line: true } as const] : []), ...(own.length ? [...own, { line: true } as const] : []),
			...(plain ? [] : [{ label: 'Colour', icon: <Baseline/>, more: colourRows(block) }]), ...(tags && !plain ? [{ label: 'Tag', icon: <Hash/>, more: tagRows(block) }] : []),
			{ label: 'Move', icon: <MoveVertical/>, more: moveRows(block) }, { label: 'Copy', icon: <Copy/>, more: copyRows(block) },
			{ label: 'Delete', icon: <Trash2/>, danger: true, run: () => run(one ? deleteLine(now(), pos) : deleteBlocks(now(), first, last)) }
		];
	};
	/** Everything that can be put in, below the line of the caret. */
	const insertRows = (): Item[] => {
		const sign = (text: string) => () => { const { $from } = now().selection; const before = $from.parent.textBetween(0, $from.parentOffset, ' ', ' '); run(now().tr.insertText((before && !/\s$/.test(before) ? ' ' : '') + text).scrollIntoView()); }; const all = slash(); const one = (key: string): Item[] => { const item = all.find(choice => choice.key === key); return item ? [{ label: item.label, icon: item.icon, run: item.run }] : []; }; const some = (test: (item: Choice) => boolean) => all.filter(test).map((item): Row => ({ label: item.label, icon: item.icon, keys: item.group === 'Date' ? item.hint : undefined, run: item.run }));
		const layout = [...some(item => item.key.startsWith('columns-')), ...one('rule')]; const groups = some(item => item.group === 'Page');
		return [{ label: elements.some(item => item.group === 'Pages') ? 'Link a page or resource' : 'Link an element', keys: '@', icon: <MousePointer2/>, run: sign('@') }, { label: 'Emoji', keys: ':', icon: <Smile/>, run: sign(':') }, { label: 'Date', icon: <Calendar/>, more: some(item => item.group === 'Date') }, { line: true }, ...one('table'), ...one('board'), ...one('mermaid'), ...one('dbml'), ...(inTable ? [] : [{ label: 'Code', icon: <CodeXml/>, run: () => { run(insertBlocks(now(), [nodes.code_block.create()])); } }]), ...one('formula'), ...one('embed'), ...(layout.length ? [{ label: 'Layout', icon: <Columns2/>, more: layout }] : []), ...(inTable ? [] : [{ label: 'Callout', icon: <Info/>, more: some(item => item.key in calloutKinds) }]), ...(groups.length && !inTable ? [{ line: true } as const, { label: 'Template', icon: <FileText/>, more: groups }] : [])];
	};
	const dockMenu = (menu: DockMenu): Item[] => {
		if (menu === 'insert') { return insertRows(); } if (menu === 'colour' && !many) { return colourRows(); }
		if (menu === 'heading' || menu === 'list') { return (menu === 'heading' ? ['text', 'h1', 'h2', 'h3', 'h4'] as const : ['bullets', 'numbers', 'tasks'] as const).map((wanted): Row => { const item = turns.find(turn => turn.kind === wanted)!; return { label: item.label, icon: item.icon, keys: item.hint, on: kind === wanted, run: () => turnSelected(menu === 'list' && kind === wanted ? 'text' : wanted) }; }); }
		const block = chosen && about(blockAt(state!.doc, chosen.first)!.pos); if (!block) { return []; } return menu === 'turn' ? turnRows(block) : menu === 'colour' ? colourRows(block) : menu === 'tag' ? tagRows(block) : menu === 'move' ? moveRows(block) : copyRows(block);
	};
	/** Where the blocks are that a menu or the bar is about. */
	const picked = ((): React.CSSProperties | null => {
		const editor = view.current; if (!editor || !state || open?.kind === 'ask' || open?.kind !== 'block' && !many) { return null; } const block = about(open?.kind === 'block' ? open.pos : blockAt(state.doc, chosen!.first)!.pos); if (!block) { return null; }
		const top = editor.nodeDOM(block.size > 1 ? block.from : block.line.pos); const end = block.size > 1 ? editor.nodeDOM(blockAt(state.doc, block.last)!.pos) : top; if (!(top instanceof HTMLElement) || !(end instanceof HTMLElement)) { return null; }
		const one = top.getBoundingClientRect(); const two = end.getBoundingClientRect(); const spot = local(one.left, one.top); return { left: spot.x - 6, top: spot.y - 3, width: Math.max(one.width, two.width) + 12, height: two.bottom - one.top + 6 };
	})();

	return <div className={'page-editor' + (many ? ' is-choosing' : '')} ref={place} onKeyDown={event => { if (event.defaultPrevented) { event.stopPropagation(); } }} onPointerMove={hover} onPointerLeave={() => { if (!open) { setOver(null); setCell(null); } }} onMouseDown={event => { if (open && !(event.target as HTMLElement).closest('.page-menu, .page-strip, .page-ask') && !(open.kind === 'ask' && askHeld.current) && !(event.target as HTMLElement).closest('.page-dock')) { setOpen(null); } }}>
		<div ref={host} onClick={event => { if (event.target === event.currentTarget) { view.current?.focus(); } }}/>
		{over && state && over.pos < state.doc.content.size && <div className={'page-handle' + (over.inner ? ' is-inner' : '')} style={{ top: over.top, left: over.left, /* The handle holds the pointer for the whole drag. */ opacity: drop ? 0 : undefined }}>
			<button type="button" tabIndex={-1} aria-label="Add a block below" title="Add a line below. Alt+click adds it above" onMouseDown={event => event.preventDefault()} onClick={event => run(addLine(now(), over.pos, event.altKey, '/'))}><Plus size={14}/></button>
			<button type="button" tabIndex={-1} aria-label="Move or change this block" title="Click to change this line. Shift+click chooses the blocks up to here. Drag to move it; at the right edge of another block it goes beside that block" onPointerDown={event => { const { pos } = over; const at = { x: over.left, y: over.top + 24 }; const more = event.shiftKey; const spot = (next: PointerEvent) => dropUnder(view.current!, pos, next.clientX, next.clientY); drag(event, next => { const found = spot(next); setDrop(found && { ...found.line, left: local(found.line.left, 0).x, top: local(0, found.line.top).y } || null); }, (next, moved) => { setDrop(null); if (!moved && more) { reach(pos); return; } if (!moved) { setOpen({ kind: 'block', pos, at }); return; } const found = spot(next); run(found && dropLine(now(), pos, found.drop)); }); }}><GripVertical size={14}/></button>
		</div>}
		{drop && <div className="page-drop" style={drop}/>}
		{cell && !open && (() => { const top = local(cell.columnBox.left, cell.table.top); const side = local(cell.table.left, cell.rowBox.top); const end = local(cell.table.right, cell.table.bottom);
			const grip = (axis: 'row' | 'column') => (event: React.PointerEvent) => { const { pos } = cell; const index = axis === 'row' ? cell.row : cell.column; const at = axis === 'row' ? { x: side.x, y: side.y + 26 } : { x: top.x, y: top.y + 6 };
				drag(event, () => undefined, (next, moved) => { if (!moved) { setOpen({ kind: 'line', axis, pos, index, at }); return; } const over = document.elementFromPoint(axis === 'row' ? cell.table.left + 12 : next.clientX, axis === 'row' ? next.clientY : cell.table.top + 8)?.closest<HTMLTableCellElement>('td, th'); if (!over) { return; } const to = axis === 'row' ? (over.parentElement as HTMLTableRowElement).rowIndex : over.cellIndex; if (to !== index) { edit(pos, { do: 'move', axis, at: index, to }, axis === 'row' ? { row: to, column: cell.column } : { row: cell.row, column: to }); } }); };
			return <>
				<button type="button" tabIndex={-1} className="page-grip is-column" aria-label={'Column ' + (cell.column + 1)} title="Drag to move, click for more" style={{ left: top.x, top: top.y - 9, width: cell.columnBox.width }} onPointerDown={grip('column')}/><button type="button" tabIndex={-1} className="page-grip is-row" aria-label={'Row ' + (cell.row + 1)} title="Drag to move, click for more" style={{ left: side.x - 9, top: side.y, height: cell.rowBox.height }} onPointerDown={grip('row')}/>
				<button type="button" tabIndex={-1} className="page-grip is-add" aria-label="Add a column" title="Add a column" style={{ left: end.x + 2, top: top.y, width: 14, height: cell.table.height }} onMouseDown={event => event.preventDefault()} onClick={() => { const wide = now().doc.nodeAt(cell.pos)!.firstChild!.childCount; edit(cell.pos, { do: 'insert', axis: 'column', at: wide }, { row: 0, column: wide }); }}><Plus size={11}/></button>
				<button type="button" tabIndex={-1} className="page-grip is-add" aria-label="Add a row" title="Add a row" style={{ left: side.x, top: end.y + 2, width: cell.table.width, height: 14 }} onMouseDown={event => event.preventDefault()} onClick={() => { const rows = now().doc.nodeAt(cell.pos)!.childCount; edit(cell.pos, { do: 'insert', axis: 'row', at: rows }, { row: rows, column: 0 }); }}><Plus size={11}/></button>
			</>; })()}

		{spot && (open?.kind !== 'block' && open?.kind !== 'line' && open?.kind !== 'dock') && <div className="page-strip" role="toolbar" aria-label="Text" style={{ left: spot.x, top: spot.above > 46 ? spot.above - 42 : spot.y + 6 }} ref={fit} onMouseDown={event => { if (!(event.target as HTMLElement).closest('input')) { event.preventDefault(); } }}>
			{open?.kind === 'link' ? <form onSubmit={event => { event.preventDefault(); run(setLink(now(), open.from, open.to, String(new FormData(event.currentTarget).get('link')))); }}><input name="link" aria-label="Web address" autoFocus placeholder="https://…" defaultValue={open.href} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(null); view.current?.focus(); } }}/><button type="submit">Apply</button>{open.href && <button type="button" onClick={() => run(setLink(now(), open.from, open.to, ''))}>Remove</button>}</form>
				: webLink && !selection ? <><a href={webLink.href} target="_blank" rel="noreferrer noopener" title={webLink.href}><ExternalLink size={13}/>Open</a><button type="button" onClick={() => setOpen({ kind: 'link', ...webLink })}>Edit link</button></> : <>
					{help && <><button type="button" className="is-ask" title="Ask AI about this text (Ctrl+J)" onClick={() => startAsk(pagePart(now()))}><Sparkles size={14}/>Ask AI</button><i/></>}
					{!inTable && <button type="button" className="is-wide" aria-expanded={open?.kind === 'turn'} onClick={() => setOpen(open?.kind === 'turn' ? null : { kind: 'turn' })}>{turns.find(item => item.kind === kind)?.label ?? (kind && kind in calloutKinds ? 'Callout' : 'Text')}<ChevronDown size={12}/></button>}
					{([['Bold', marks.bold, Bold, 'Ctrl+B'], ['Italic', marks.italic, Italic, 'Ctrl+I'], ['Underline', marks.underline, Underline, 'Ctrl+U'], ['Strikethrough', marks.strike, Strikethrough, 'Ctrl+Shift+S'], ['Code', marks.code, CodeXml, 'Ctrl+E']] as const).map(([name, type, Icon, keys]) => <button key={name} type="button" aria-label={name} title={`${name} (${keys})`} aria-pressed={has(type)} onClick={() => toggle(type)}><Icon size={14}/></button>)}
					<button type="button" aria-label="Colour" title="Text colour and highlight" aria-expanded={open?.kind === 'colour'} aria-pressed={has(marks.highlight) || has(marks.colour)} onClick={() => setOpen(open?.kind === 'colour' ? null : { kind: 'colour' })}><Baseline size={14}/><ChevronDown size={11}/></button>
					<button type="button" aria-label="Link" title="Link (Ctrl+K)" aria-pressed={has(marks.link)} onClick={startLink}><Link size={14}/></button>
				</>}
			{open?.kind === 'turn' && current && <div className="page-menu" role="menu">{turns.map(item => <button key={item.kind} type="button" role="menuitemradio" aria-checked={kind === item.kind} onClick={() => turnSelected(item.kind)}>{item.icon}<span>{item.label}</span></button>)}</div>}
			{open?.kind === 'colour' && <div className="page-menu is-colours" role="menu"><Rows items={colourRows()}/><button type="button" role="menuitem" onClick={() => { const { from, to } = now().selection; run(clearLook(now(), from, to)); }}><RemoveFormatting/><span>Plain text</span><small>Alt+Shift+X</small></button></div>}
		</div>}

		{searching && choices.length > 0 && <div className="page-menu is-search" role="listbox" aria-label={searching.sign === '/' ? 'Blocks' : 'Elements'} style={{ left: caret(searching.from).x, top: caret(searching.from).y + 4 }} ref={fit} onMouseDown={event => event.preventDefault()}>
			{choices.map((item, index) => <div key={item.key + index} role="presentation">{!searching.word && item.group !== choices[index - 1]?.group && <h6>{item.group}</h6>}<button type="button" role="option" aria-selected={index === pick} ref={index === pick ? node => node?.scrollIntoView({ block: 'nearest' }) : undefined} onClick={item.run}>{item.icon}<span>{item.label}</span>{item.hint && <small>{item.hint}</small>}</button></div>)}
		</div>}

		{picked && <div className="page-picked" style={picked}/>}
		{open?.kind === 'block' && state && (() => { const block = about(open.pos); return block && <Menu key={open.pos} at={open.at} close={shut} items={blockMenu(block)}/>; })()}
		{open?.kind === 'dock' && state && <Menu key={open.menu} at={open.at} up close={shut} items={dockMenu(open.menu)}/>}
		{open?.kind === 'ask' && help && state && <AskPage part={open.part} around={() => pageAround(now(), open.part)} help={help} at={open.at} left={(place.current?.clientWidth ?? 460) - 16} fit={fit} held={held => { askHeld.current = held; }} canReplace={() => !!askedNow(state, open.part)} close={endAsk}
			use={(answer, where) => { const there = askedNow(now(), open.part) ?? (where === 'below' ? pagePart(now(), { from: Math.min(open.part.to, now().doc.content.size), to: Math.min(open.part.to, now().doc.content.size) }) : undefined); if (there) { view.current!.dispatch(withAnswer(now(), there, answer, where)); } endAsk(); }}/>}
		{open?.kind === 'line' && state && (() => { const { pos, axis, index: at } = open; const table = state.doc.nodeAt(pos); if (table?.type !== nodes.table) { return null; } const row = axis === 'row'; const last = (row ? table.childCount : table.firstChild!.childCount) - 1; const caret = (to: number) => row ? { row: to, column: 0 } : { row: 0, column: to }; const align = table.firstChild!.maybeChild(at)?.attrs.align as Align;
			return <Menu at={open.at} close={() => { setOpen(null); view.current?.focus(); }} items={[
				...(row ? [] : [{ head: 'Column' }, { label: 'Sort A to Z', icon: <ArrowDownAZ/>, run: () => edit(pos, { do: 'sort', at, down: false }) }, { label: 'Sort Z to A', icon: <ArrowUpAZ/>, run: () => edit(pos, { do: 'sort', at, down: true }) }, { label: 'Show as board by this column', icon: <Columns3/>, off: !table.firstChild!.child(at).textContent.trim(), run: () => edit(pos, { do: 'board', at }) },
					...([['left', 'Align left', <AlignLeft/>], ['center', 'Align centre', <AlignCenter/>], ['right', 'Align right', <AlignRight/>]] as const).map(([side, label, icon]) => ({ label, icon, on: (align ?? 'left') === side, run: () => edit(pos, { do: 'align', at, align: side === 'left' ? null : side }) }))]),
				{ head: row ? 'Row' : 'Place' }, { label: row ? 'Insert above' : 'Insert left', icon: row ? <ArrowUp/> : <ArrowLeft/>, run: () => edit(pos, { do: 'insert', axis, at }, caret(at)) }, { label: row ? 'Insert below' : 'Insert right', icon: row ? <ArrowDown/> : <ArrowRight/>, run: () => edit(pos, { do: 'insert', axis, at: at + 1 }, caret(at + 1)) },
				{ label: row ? 'Move up' : 'Move left', icon: row ? <ArrowUp/> : <ArrowLeft/>, off: !at, run: () => edit(pos, { do: 'move', axis, at, to: at - 1 }, caret(at - 1)) }, { label: row ? 'Move down' : 'Move right', icon: row ? <ArrowDown/> : <ArrowRight/>, off: at >= last, run: () => edit(pos, { do: 'move', axis, at, to: at + 1 }, caret(at + 1)) },
				{ label: 'Duplicate', icon: <CopyPlus/>, run: () => edit(pos, { do: 'duplicate', axis, at }, caret(at + 1)) }, { swatches: colour => edit(pos, { do: 'colour', axis, at, colour }) }, { label: 'Clear', icon: <Eraser/>, run: () => edit(pos, { do: 'clear', axis, at }, caret(at)) }, { label: 'Delete', icon: <Trash2/>, run: () => edit(pos, { do: 'delete', axis, at }, caret(Math.max(0, at - 1))) }
			]}/>; })()}
		<footer className="page-foot"><span>{count} {count === 1 ? 'word' : 'words'}</span>{full && <span role="alert">This page is full. Start another page, or make this one shorter.</span>}</footer>
		{state && <PageDock kind={kind || undefined} many={many} inTable={inTable} inCode={state.selection.$from.parent.type === nodes.code_block} open={open?.kind === 'dock' ? open.menu : undefined} has={has} toggle={toggle} turn={turnSelected} link={() => { if (state.selection.empty && !linkAt(now())) { run(now().tr.insertText('@')); } else { startLink(); } }} tags={!!tags} ask={help && (() => startAsk(pagePart(now())))}
			show={(menu, button) => { const box = button.getBoundingClientRect(); setOpen(open?.kind === 'dock' && open.menu === menu ? null : { kind: 'dock', menu, at: { ...local(box.left, box.top - 8) } }); }}
			remove={() => { if (chosen) { run(deleteBlocks(now(), chosen.first, chosen.last)); } }} close={() => run(now().tr.setSelection(TextSelection.near(now().selection.$to, -1)))}/>}
	</div>;
}
