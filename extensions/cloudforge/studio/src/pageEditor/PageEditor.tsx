/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowDownAZ, ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUp, ArrowUpAZ, ArrowUpToLine, Baseline, Bold, Calendar, ChevronDown, ChevronRight, CodeXml, Columns2, Columns3, Columns4, Copy, CopyPlus, Eraser, ExternalLink, FileText, GitFork, GripVertical, Heading1, Heading2, Heading3, Heading4, Highlighter, Info, Italic, Link, List, ListOrdered, ListTodo, Minus, MousePointer2, Plus, Quote, RemoveFormatting, Rows3, Sigma, Sparkles, SquareStack, Strikethrough, Table, Trash2, Type, Underline } from 'lucide-react';
import { toggleMark } from 'prosemirror-commands';
import type { MarkType } from 'prosemirror-model';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { CellSelection, isInTable } from 'prosemirror-tables';
import { EditorView } from 'prosemirror-view';
import { calloutKinds, markColours, type Align, type CalloutKind, type MarkColour } from '../markdownBlocks.ts';
import type { PageElement } from '../pageLinks.ts';
import { AskPage } from './AskPage.tsx';
import { askedNow, markAsked, pageAround, pagePart, withAnswer, type PagePart } from './pageHelp.ts';
import type { PageHelp } from '../pageAsker.ts';
import { emoji, findEmoji } from './emoji.ts';
import { addColumn, addLine, caretLine, colourLine, columnsAt, deleteLine, dropLine, dropUnder, duplicateLine, kindOfLine, lineAt, lineUnder, moveCaretLine, moveLine, newColumns, setWidths, stackColumns, turnLine, type Line } from './pageLines.ts';
import { blockAt, clearLook, colourBlocks, copiedText, deleteBlocks, duplicateBlocks, insertBlocks, insertFormula, lineMarkdown, linkAt, linkLooks, type LinkLook, menuWord, pagePlugins, pageViews, pastedText, selectedBlocks, setLink, shiftBlocks, tableAt, turnBlocks, turnInto, type BlockKind } from './pagePlugins.ts';
import { pageDocument, pageMarkdown, pageNodes, pageSchema } from './pageSchema.ts';
import { newBoard, newTable, tableCsv, tableTransaction, type TableEdit } from './tableEdits.ts';

const { marks, nodes } = pageSchema;
interface Choice { key: string; label: string; hint?: string; group: string; icon: ReactNode; words?: string; run: () => void }
interface Place { x: number; y: number }
type Open = { kind: 'ask'; part: PagePart; at: Place } | { kind: 'block'; pos: number; at: Place } | { kind: 'line'; axis: 'row' | 'column'; pos: number; at: Place; index: number } | { kind: 'turn' } | { kind: 'colour' } | { kind: 'link'; from: number; to: number; href: string };

const turns: { kind: BlockKind; label: string; icon: ReactNode; hint?: string; words?: string }[] = [
	{ kind: 'text', label: 'Text', icon: <Type/>, words: 'paragraph plain' }, { kind: 'h1', label: 'Heading 1', icon: <Heading1/>, hint: '#', words: 'title h1' }, { kind: 'h2', label: 'Heading 2', icon: <Heading2/>, hint: '##', words: 'h2' }, { kind: 'h3', label: 'Heading 3', icon: <Heading3/>, hint: '###', words: 'h3' }, { kind: 'h4', label: 'Heading 4', icon: <Heading4/>, hint: '####', words: 'h4' },
	{ kind: 'bullets', label: 'Bulleted list', icon: <List/>, hint: '-', words: 'bullet unordered' }, { kind: 'numbers', label: 'Numbered list', icon: <ListOrdered/>, hint: '1.', words: 'ordered' }, { kind: 'tasks', label: 'To-do list', icon: <ListTodo/>, hint: '[]', words: 'task checkbox todo check' },
	{ kind: 'quote', label: 'Quote', icon: <Quote/>, hint: '>' }, { kind: 'toggle', label: 'Toggle', icon: <ChevronRight/>, words: 'fold collapse details hide' }, { kind: 'code', label: 'Code', icon: <CodeXml/>, hint: '```', words: 'terraform hcl json yaml script' }, { kind: 'note', label: 'Callout', icon: <Info/>, words: 'info banner note' }
];
const isoDay = (days: number) => { const day = new Date(); day.setDate(day.getDate() + days); return day.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }); };

/** A page of documentation, written the way it looks. What it saves is Markdown. */
export default function PageEditor({ value, onChange, limit, elements, onOpenElement, templates, label, look, onPicture, newPageRef, help }: {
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
	const [dismissed, setDismissed] = useState(''); const [pick, setPick] = useState(0); const [drop, setDrop] = useState<{ left: number; top: number; width: number; height: number } | null>(null); const embedding = useRef(false);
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
			{ key: 'rule', label: 'Divider', hint: '---', group: 'Insert', icon: <Minus/>, words: 'line rule', run: made(() => [nodes.horizontal_rule.create()]) }, link, ...shown, formula, drawing('math', 'Formula block', '\\text{cost} = \\text{hours} \\times \\text{rate}', <Sigma/>, 'equation tex latex'), drawing('mermaid', 'Diagram', 'flowchart LR\n  user[User] --> app[App]\n  app --> db[(Database)]', <GitFork/>, 'mermaid flowchart sequence gantt chart'),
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
		if (!searching || !choices.length || event.isComposing) { if (event.key === 'Escape' && open) { setOpen(null); event.stopPropagation(); return true; } return false; }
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

	const selection = open?.kind !== 'ask' && state && !state.selection.empty && !(state.selection instanceof CellSelection) && state.selection instanceof TextSelection && state.selection.$from.parent.type !== nodes.code_block ? state.selection : null;
	const link = state && !selection && focused && open?.kind !== 'ask' ? linkAt(state) : undefined; const webLink = link && link.href[0] !== '#' ? link : undefined;
	const has = (type: MarkType) => !!state && (state.selection.empty ? !!type.isInSet(state.storedMarks ?? state.selection.$from.marks()) : state.doc.rangeHasMark(state.selection.from, state.selection.to, type));
	const toggle = (type: MarkType, attrs?: { colour: MarkColour }) => { const editor = view.current!; toggleMark(type, attrs)(editor.state, editor.dispatch); setOpen(null); editor.focus(); };
	const strip = selection ?? (open?.kind === 'link' ? open : null); const spot = strip ? caret(strip.from) : webLink ? caret(webLink.from) : null;
	const count = state ? (state.doc.textBetween(0, state.doc.content.size, ' ', ' ').match(/[\p{L}\p{N}][\p{L}\p{N}'’_.-]*/gu)?.length ?? 0) : 0;
	const current = state && caretLine(state); const kind = current && kindOfLine(state.doc, current);
	/** Every selected block, or only the line the caret is in. */
	const turnSelected = (kind: BlockKind) => { const line = caretLine(now()); const { first, last } = selectedBlocks(now()); run(line ? turnTo(line, kind) : turnBlocks(now(), first, last, kind)); };

	return <div className="page-editor" ref={place} onKeyDown={event => { if (event.defaultPrevented) { event.stopPropagation(); } }} onPointerMove={hover} onPointerLeave={() => { if (!open) { setOver(null); setCell(null); } }} onMouseDown={event => { if (open && !(event.target as HTMLElement).closest('.page-menu, .page-strip, .page-ask') && !(open.kind === 'ask' && askHeld.current)) { setOpen(null); } }}>
		{state && <div className="page-toolbar" role="toolbar" aria-label="Formatting" onMouseDown={event => { if (!(event.target as HTMLElement).closest('select')) { event.preventDefault(); } }}>
			<select aria-label="Block type" value={kind ?? 'text'} disabled={inTable} onChange={event => turnSelected(event.target.value as BlockKind)}>{turns.map(item => <option key={item.kind} value={item.kind}>{item.label}</option>)}{kind && !turns.some(item => item.kind === kind) && <option value={kind}>Callout</option>}</select>
			{([['Bold', marks.bold, <Bold/>], ['Italic', marks.italic, <Italic/>], ['Code', marks.code, <CodeXml/>]] as const).map(([name, type, icon]) => <button key={name} type="button" aria-label={name} title={name} aria-pressed={has(type)} onClick={() => toggle(type)}>{icon}</button>)}
			{turns.filter(item => item.kind === 'bullets' || item.kind === 'numbers' || item.kind === 'tasks').map(item => <button key={item.kind} type="button" aria-label={item.label} title={item.label} aria-pressed={kind === item.kind} disabled={inTable} onClick={() => turnSelected(kind === item.kind ? 'text' : item.kind)}>{item.icon}</button>)}
			<button type="button" aria-label="Table" title="Insert a table" disabled={inTable} onClick={() => run(insertBlocks(now(), [newTable()]))}><Table/></button>
			<button type="button" aria-label="Add link" title="Link the selected text (Ctrl+K)" disabled={state.selection.empty} onClick={startLink}><Link/></button>
		</div>}
		<div ref={host} onClick={event => { if (event.target === event.currentTarget) { view.current?.focus(); } }}/>
		{over && state && over.pos < state.doc.content.size && <div className={'page-handle' + (over.inner ? ' is-inner' : '')} style={{ top: over.top, left: over.left, /* The handle holds the pointer for the whole drag. */ opacity: drop ? 0 : undefined }}>
			<button type="button" tabIndex={-1} aria-label="Add a block below" title="Add a line below. Alt+click adds it above" onMouseDown={event => event.preventDefault()} onClick={event => run(addLine(now(), over.pos, event.altKey, '/'))}><Plus size={14}/></button>
			<button type="button" tabIndex={-1} aria-label="Move or change this block" title="Click to change this line. Drag to move it; at the right edge of another block it goes beside that block" onPointerDown={event => { const { pos } = over; const at = { x: over.left, y: over.top + 24 }; const spot = (next: PointerEvent) => dropUnder(view.current!, pos, next.clientX, next.clientY); drag(event, next => { const found = spot(next); setDrop(found && { ...found.line, left: local(found.line.left, 0).x, top: local(0, found.line.top).y } || null); }, (next, moved) => { setDrop(null); if (!moved) { setOpen({ kind: 'block', pos, at }); return; } const found = spot(next); run(found && dropLine(now(), pos, found.drop)); }); }}><GripVertical size={14}/></button>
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

		{spot && (open?.kind !== 'block' && open?.kind !== 'line') && <div className="page-strip" role="toolbar" aria-label="Text" style={{ left: spot.x, top: spot.above > 46 ? spot.above - 42 : spot.y + 6 }} ref={fit} onMouseDown={event => { if (!(event.target as HTMLElement).closest('input')) { event.preventDefault(); } }}>
			{open?.kind === 'link' ? <form onSubmit={event => { event.preventDefault(); run(setLink(now(), open.from, open.to, String(new FormData(event.currentTarget).get('link')))); }}><input name="link" aria-label="Web address" autoFocus placeholder="https://…" defaultValue={open.href} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(null); view.current?.focus(); } }}/><button type="submit">Apply</button>{open.href && <button type="button" onClick={() => run(setLink(now(), open.from, open.to, ''))}>Remove</button>}</form>
				: webLink && !selection ? <><a href={webLink.href} target="_blank" rel="noreferrer noopener" title={webLink.href}><ExternalLink size={13}/>Open</a><button type="button" onClick={() => setOpen({ kind: 'link', ...webLink })}>Edit link</button></> : <>
					{help && <><button type="button" className="is-ask" title="Ask AI about this text (Ctrl+J)" onClick={() => startAsk(pagePart(now()))}><Sparkles size={14}/>Ask AI</button><i/></>}
					{!inTable && <button type="button" className="is-wide" aria-expanded={open?.kind === 'turn'} onClick={() => setOpen(open?.kind === 'turn' ? null : { kind: 'turn' })}>{turns.find(item => item.kind === kind)?.label ?? (kind && kind in calloutKinds ? 'Callout' : 'Text')}<ChevronDown size={12}/></button>}
					{([['Bold', marks.bold, Bold, 'Ctrl+B'], ['Italic', marks.italic, Italic, 'Ctrl+I'], ['Underline', marks.underline, Underline, 'Ctrl+U'], ['Strikethrough', marks.strike, Strikethrough, 'Ctrl+Shift+S'], ['Code', marks.code, CodeXml, 'Ctrl+E']] as const).map(([name, type, Icon, keys]) => <button key={name} type="button" aria-label={name} title={`${name} (${keys})`} aria-pressed={has(type)} onClick={() => toggle(type)}><Icon size={14}/></button>)}
					<button type="button" aria-label="Colour" title="Text colour and highlight" aria-expanded={open?.kind === 'colour'} aria-pressed={has(marks.highlight) || has(marks.colour)} onClick={() => setOpen(open?.kind === 'colour' ? null : { kind: 'colour' })}><Baseline size={14}/><ChevronDown size={11}/></button>
					<button type="button" aria-label="Link" title="Link (Ctrl+K)" aria-pressed={has(marks.link)} onClick={startLink}><Link size={14}/></button>
				</>}
			{open?.kind === 'turn' && current && <div className="page-menu" role="menu">{turns.map(item => <button key={item.kind} type="button" role="menuitemradio" aria-checked={kind === item.kind} onClick={() => turnSelected(item.kind)}>{item.icon}<span>{item.label}</span></button>)}</div>}
			{open?.kind === 'colour' && <div className="page-menu is-colours" role="menu"><Palette clear={() => { const { from, to } = now().selection; run(clearLook(now(), from, to)); }} onPick={(type, colour) => { const { from, to } = now().selection; run(colour ? now().tr.addMark(from, to, type.create({ colour })) : now().tr.removeMark(from, to, type)); }}/></div>}
		</div>}

		{searching && choices.length > 0 && <div className="page-menu is-search" role="listbox" aria-label={searching.sign === '/' ? 'Blocks' : 'Elements'} style={{ left: caret(searching.from).x, top: caret(searching.from).y + 4 }} ref={fit} onMouseDown={event => event.preventDefault()}>
			{choices.map((item, index) => <div key={item.key + index} role="presentation">{!searching.word && item.group !== choices[index - 1]?.group && <h6>{item.group}</h6>}<button type="button" role="option" aria-selected={index === pick} ref={index === pick ? node => node?.scrollIntoView({ block: 'nearest' }) : undefined} onClick={item.run}>{item.icon}<span>{item.label}</span>{item.hint && <small>{item.hint}</small>}</button></div>)}
		</div>}

		{open?.kind === 'block' && state && (() => {
			const node = state.doc.nodeAt(open.pos); if (!node) { return null; } const line: Line = { pos: open.pos, node }; const { pos } = line; const $pos = state.doc.resolve(pos); const is = kindOfLine(state.doc, line);
			// With several blocks selected, the menu of one of them is for all of them.
			const chosen = selectedBlocks(state); const many = !$pos.depth && !state.selection.empty && chosen.last > chosen.first && $pos.index() >= chosen.first && $pos.index() <= chosen.last; const { first, last } = chosen; const size = many ? last - first + 1 : 1;
			const from = many ? blockAt(state.doc, first)!.pos : pos; const end = many ? blockAt(state.doc, last)! : line; const to = end.pos + end.node.nodeSize; const plain = !many && (node.type === nodes.code_block || node.type === nodes.horizontal_rule); const columns = columnsAt($pos);
			const turned = (kind: BlockKind) => many ? turnBlocks(now(), first, last, kind) : turnTo(line, kind); const paint = (type: MarkType) => (colour: MarkColour | null) => run(many ? colourBlocks(now(), first, last, type, colour) : colourLine(now(), line, type, colour));
			const step = (by: number) => many ? shiftBlocks(state, first, last, by < 0 ? -1 : 1) : moveLine(state, pos, by); const move = (label: string, icon: ReactNode, by: number) => { const tr = step(by); return { label, icon, off: !tr, run: () => run(tr) }; };
			const alone = !many && node.type === nodes.paragraph && node.childCount === 1 ? marks.link.isInSet(node.firstChild!.marks)?.attrs.href as string | undefined : undefined; const page = alone && /^#(wiki|embed)\//.exec(alone)?.[1];
			const word = is && (turns.find(item => item.kind === is)?.label ?? 'Callout');
			return <Menu at={open.at} close={() => { setOpen(null); view.current?.focus(); }} items={[
				...(help ? [{ label: 'Ask AI', icon: <Sparkles/>, run: () => startAsk(pagePart(now(), node.type === nodes.list_item && !many ? { from: pos + 2, to: Math.max(pos + 3, pos + 2 + node.firstChild!.content.size) } : { from, to })) }] : []),
				...(is ? [{ head: many ? `Turn ${size} blocks into` : 'Turn into', now: many ? undefined : word }, { grid: turns.map(item => ({ label: item.label, icon: item.icon, on: !many && is === item.kind, off: !many && is !== item.kind && !turned(item.kind), run: () => run(turned(item.kind)) })) }] : []),
				...(plain ? [] : [{ head: 'Text colour' }, { swatches: paint(marks.colour), ink: true }, { head: 'Background' }, { swatches: paint(marks.highlight) }]),
				...(page ? [{ head: 'Link' }, { label: page === 'wiki' ? 'Show the page here' : 'Show as a link only', icon: page === 'wiki' ? <SquareStack/> : <Link/>, run: () => run(now().tr.addMark(pos + 1, pos + 1 + node.content.size, marks.link.create({ href: page === 'wiki' ? '#embed/' + alone!.slice(6) : '#wiki/' + alone!.slice(7) }))) }] : []),
				...(node.type === nodes.table && !many ? [{ head: 'Table' }, { label: 'Add a row', icon: <Plus/>, run: () => edit(pos, { do: 'insert', axis: 'row', at: node.childCount }, { row: node.childCount, column: 0 }) }, { label: 'Copy as CSV', icon: <Table/>, run: () => { void navigator.clipboard.writeText(tableCsv(node)).catch(() => undefined); setOpen(null); } }] : []),
				...(columns ? [{ head: 'Columns' }, { grid: [...(columns.node.childCount === 2 ? [['Wide left column', [2, 1]], ['Equal columns', [1, 1]], ['Wide right column', [1, 2]]] as const : [['Equal columns', columns.node.content.content.map(() => 1)]] as const).map(([label, widths]) => ({ label, icon: <span className="page-widths">{widths.map((width, at) => <i key={at} style={{ flexGrow: width }}/>)}</span>, run: () => run(setWidths(now(), columns.pos, widths)) })), { label: 'Add a column', icon: <Plus/>, off: columns.node.childCount > 3, run: () => run(addColumn(now(), columns.pos, columns.index + 1)) }, { label: 'Put below each other', icon: <Rows3/>, run: () => run(stackColumns(now(), columns.pos)) }] }] : []),
				{ head: many ? `${size} blocks` : 'Line' }, move('Move up', <ArrowUp/>, -1), move('Move down', <ArrowDown/>, 1), ...(many ? [] : [move('Move to the top', <ArrowUpToLine/>, -Infinity), move('Move to the bottom', <ArrowDownToLine/>, Infinity)]),
				{ label: 'Duplicate', keys: 'Ctrl+D', icon: <CopyPlus/>, run: () => run(many ? duplicateBlocks(now(), first, last) : duplicateLine(now(), pos)) },
				{ label: 'Copy as Markdown', keys: 'Ctrl+Shift+C', icon: <Copy/>, run: () => { void navigator.clipboard.writeText(many ? pageMarkdown(nodes.doc.create(null, state.doc.slice(from, to).content)) : lineMarkdown(state.doc, pos)).catch(() => undefined); setOpen(null); } }, { label: 'Delete', icon: <Trash2/>, run: () => run(many ? deleteBlocks(now(), first, last) : deleteLine(now(), pos)) }
			]}/>;
		})()}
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
	</div>;
}

interface Pick { label: string; icon: ReactNode; run: () => void; on?: boolean; off?: boolean }
type Item = { head: string; now?: string } | { grid: readonly Pick[] } | { swatches: (colour: MarkColour | null) => void; ink?: boolean } | Pick & { keys?: string };
function Menu({ at, items, close }: { at: Place; items: readonly Item[]; close: () => void }) {
	const box = useRef<HTMLDivElement>(null); useLayoutEffect(() => { fit(box.current); box.current?.querySelector('button')?.focus(); }, []);
	return <div className="page-menu is-floating" role="menu" ref={box} style={{ left: at.x, top: at.y }} onKeyDown={event => {
		if (event.key === 'Escape') { event.stopPropagation(); close(); return; }
		const by = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0; if (!by) { return; }
		event.preventDefault(); const all = [...box.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]; all[(all.indexOf(document.activeElement as HTMLButtonElement) + (by > 0 ? 1 : all.length - 1)) % all.length]?.focus();
	}}>{items.map((item, index) => 'head' in item ? <h6 key={index}>{item.head}{item.now && <span>{item.now}</span>}</h6> : 'grid' in item ? <div key={index} className="page-picks" role="group">{item.grid.map(pick => <button key={pick.label} type="button" role={pick.on === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={pick.on} aria-label={pick.label} title={pick.label} disabled={pick.off} onClick={pick.run}>{pick.icon}</button>)}</div> : 'swatches' in item ? <Swatches key={index} onPick={item.swatches} ink={item.ink}/> : <button key={index} type="button" role={item.on === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.on} disabled={item.off} onClick={item.run}>{item.icon}<span>{item.label}</span>{item.keys && <small>{item.keys}</small>}</button>)}</div>;
}
const Palette = ({ onPick, clear }: { onPick: (type: MarkType, colour: MarkColour | null) => void; clear: () => void }) => <><h6>Text</h6><Swatches ink onPick={colour => onPick(marks.colour, colour)}/><h6>Highlight</h6><Swatches onPick={colour => onPick(marks.highlight, colour)}/><button type="button" role="menuitem" onClick={clear}><RemoveFormatting/><span>Plain text</span><small>Alt+Shift+X</small></button></>;
const Swatches = ({ onPick, ink }: { onPick: (colour: MarkColour | null) => void; /** Colours for the letters. */ ink?: boolean }) => <div className={'page-swatches' + (ink ? ' is-ink' : '')} role="group" aria-label={ink ? 'Text colour' : 'Colour'}><button type="button" aria-label="No colour" title="No colour" onClick={() => onPick(null)}/>{markColours.map(colour => <button key={colour} type="button" className={colour} aria-label={colour[0].toUpperCase() + colour.slice(1)} title={colour[0].toUpperCase() + colour.slice(1)} onClick={() => onPick(colour)}>{ink && 'A'}</button>)}</div>;

/** Keeps something floating inside the part of the page that shows. */
function fit(box: HTMLDivElement | null) {
	const page = box?.closest('.page-editor'); if (!box || !page) { return; }
	box.style.translate = ''; const inner = box.getBoundingClientRect(); const outer = page.getBoundingClientRect();
	const x = Math.max(outer.left + 6 - inner.left, Math.min(0, outer.right - 8 - inner.right)); const y = Math.max(outer.top + 4 - inner.top, Math.min(0, outer.bottom - 8 - inner.bottom)); box.style.translate = `${x}px ${y}px`;
}
