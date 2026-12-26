/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// "Ask AI" inside a page: what can be asked, what is sent along, and what is done with the answer.

import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import type { Node as PageNode } from 'prosemirror-model';
import { MAX_PAGE_AROUND } from '../../../src/aiStudio/pageAi.ts';
import { writeText } from '../markdownBlocks.ts';
import { pageMarkdown, pageNodes, pageSchema, runsOf } from './pageSchema.ts';

const { nodes } = pageSchema;

// --- What can be asked ----------------------------------------------------------------------------------------

/** `where` is what most people do with the answer: put it in place of the text, or below it. */
export interface PageOption { readonly label: string; readonly task: string; readonly where: 'replace' | 'below'; /** Only fills the message box, to be finished by hand. */ readonly start?: true }
export interface PageOptions { readonly title: string; readonly options: readonly PageOption[] }
const replace = (label: string, task: string): PageOption => ({ label, task, where: 'replace' }); const below = (label: string, task: string): PageOption => ({ label, task, where: 'below' });
export function pageOptions(kind: 'text' | 'code' | 'nothing'): readonly PageOptions[] {
	if (kind === 'code') { return [
		{ title: 'Understand', options: [below('Explain this code', 'Explain what this code does and what matters about it, in plain words. Use a short list when that is clearer.'), below('Find mistakes and risks', 'List the mistakes and the security or cost risks in this code, worst first, each with how to fix it. Say so when you find none.')] },
		{ title: 'Change', options: [replace('Add comments', 'Give the code short comments that say why, not what. Change nothing else. Answer with the whole fenced code block.'), replace('Tidy up', 'Tidy up this code without changing what it does. Answer with the whole fenced code block.')] }
	]; }
	if (kind === 'nothing') { return [{ title: 'Write', options: [below('Continue writing', 'Continue the page from where it stops, in the same style. Write one or two paragraphs, or the next items of a list.'), below('Summarise this page', 'Write a summary of this page in at most five sentences.'), below('Suggest an outline', 'Suggest an outline for this page: headings with one line under each that says what belongs there.'), below('List what is still to do', 'List everything on this page that is still open, as "- [ ]" to-dos. Use only what the page says.')] }]; }
	return [
		{ title: 'Edit', options: [replace('Improve writing', 'Improve the writing: clearer and easier to read, with the same meaning, about the same length and the same formatting.'), replace('Fix spelling and grammar', 'Correct spelling, grammar and punctuation. Change nothing else.'), replace('Make shorter', 'Make this about half as long. Keep every fact that somebody would act on.'), replace('Make longer', 'Work this out in more detail, only with what follows from the page.'), { ...replace('Translate…', 'Translate this into '), start: true }] },
		{ title: 'Turn into', options: [replace('To-do list', 'Turn this into a list of "- [ ]" to-dos, one action each, in the order they have to be done.'), replace('Table', 'Turn this into a Markdown table with columns that fit what it says.'), replace('Step-by-step guide', 'Turn this into numbered steps that somebody can follow under pressure, with how to check each important step.')] },
		{ title: 'Understand', options: [below('Summarise', 'Summarise this in at most three sentences.'), below('Explain', 'Explain this in plain words to an engineer who is new to the project.'), below('What is missing?', 'List what is missing, unclear or risky here, as questions the author should answer.')] }
	];
}

// --- The part it is about -------------------------------------------------------------------------------------

export interface PagePart { readonly from: number; readonly to: number; /** Inside one line of text, so the answer goes into that line. */ readonly inline: boolean; readonly markdown: string; readonly kind: 'text' | 'code' | 'nothing' }
const blocksIn = (doc: PageNode, from: number, to: number) => { const out: PageNode[] = []; doc.nodesBetween(from, to, node => { out.push(node); return false; }); return out; };
/** What a selection covers: part of one line, or else every block it touches, whole. */
export function pagePart(state: EditorState, range: { from: number; to: number } = state.selection): PagePart {
	const $from = state.doc.resolve(range.from); const $to = state.doc.resolve(range.to);
	if (range.from === range.to) { const after = $from.depth ? $from.after(1) : range.from; return { from: after, to: after, inline: false, markdown: '', kind: 'nothing' }; }
	if ($from.sameParent($to) && $from.parent.inlineContent && $from.parent.type !== nodes.code_block) { return { from: range.from, to: range.to, inline: true, markdown: writeText(runsOf($from.parent.cut($from.parentOffset, $to.parentOffset))), kind: 'text' }; }
	const from = $from.depth ? $from.before(1) : range.from; const to = $to.depth ? $to.after(1) : range.to; const blocks = blocksIn(state.doc, from, to);
	return { from, to, inline: false, markdown: pageMarkdown(nodes.doc.create(null, blocks)), kind: blocks.length === 1 && blocks[0].type === nodes.code_block ? 'code' : 'text' };
}
/** The page round a part. A long page is cut to what stands nearest to it. */
export function pageAround(state: EditorState, part: PagePart): string {
	const whole = pageMarkdown(state.doc); if (whole.length <= MAX_PAGE_AROUND) { return whole; }
	const before = pageMarkdown(nodes.doc.create(null, blocksIn(state.doc, 0, Math.max(1, part.from)))); const middle = Math.min(before.length, whole.length); const from = Math.max(0, Math.min(middle - MAX_PAGE_AROUND * .6, whole.length - MAX_PAGE_AROUND + 10)); return (from ? '…\n' : '') + whole.slice(from, from + MAX_PAGE_AROUND - 10);
}

const askedKey = new PluginKey<{ from: number; to: number } | null>('asked');
/** Keeps the part marked and in sight while the message box has the focus, and follows it when the page changes. */
export const askedPart = new Plugin<{ from: number; to: number } | null>({
	key: askedKey,
	state: { init: () => null, apply: (tr, held) => { const next = tr.getMeta(askedKey) as { from: number; to: number } | null | undefined; if (next !== undefined) { return next; } if (!held || !tr.docChanged) { return held; } const from = tr.mapping.map(held.from, 1); return { from, to: Math.max(from, tr.mapping.map(held.to, -1)) }; } },
	props: { decorations: state => { const held = askedKey.getState(state); return held && held.to > held.from ? DecorationSet.create(state.doc, [Decoration.inline(held.from, held.to, { class: 'is-asked' })]) : null; } }
});
export const markAsked = (state: EditorState, part: PagePart | null) => state.tr.setMeta(askedKey, part && { from: part.from, to: part.to }).setMeta('addToHistory', false);
/** Where the part is now, or nothing when somebody changed it in the meantime. */
export function askedNow(state: EditorState, part: PagePart): PagePart | undefined {
	const held = askedKey.getState(state); if (!held || held.to > state.doc.content.size) { return undefined; }
	if (part.kind === 'nothing') { return { ...part, ...held }; } if (held.from === held.to) { return undefined; }
	const now = pagePart(state, held); return now.inline === part.inline && now.markdown === part.markdown ? now : undefined;
}

// --- The answer -----------------------------------------------------------------------------------------------

/** The page with the answer in it. One step for undo. */
export function withAnswer(state: EditorState, part: Pick<PagePart, 'from' | 'to' | 'inline'>, answer: string, where: 'replace' | 'below'): Transaction {
	const made = pageNodes(answer); const { tr } = state; const [only] = made;
	if (where === 'replace' && part.to > part.from) {
		const plain = made.length === 1 && only.isTextblock && only.type !== nodes.code_block;
		if (part.inline && plain) { tr.replaceWith(part.from, part.to, only.content); }
		else if (part.inline) {
			// Blocks cannot stand inside a line, so the whole line makes room when the answer is about all of it.
			const $from = state.doc.resolve(part.from); const whole = $from.depth === 1 && part.from === $from.start() && part.to === $from.end();
			if (whole) { tr.replaceWith($from.before(1), $from.after(1), made); } else { tr.delete(part.from, part.to); tr.insert(tr.doc.resolve(part.from).after(1), made); }
		} else { tr.replaceWith(part.from, part.to, made); }
		return tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(tr.doc.content.size, part.from + 1)))).scrollIntoView();
	}
	const $to = state.doc.resolve(Math.min(part.to, state.doc.content.size)); const at = $to.depth ? $to.after(1) : $to.pos; const before = $to.depth ? $to.node(1) : $to.nodeBefore;
	// An empty line that waits for text is where the answer goes.
	const from = before?.type === nodes.paragraph && !before.content.size ? at - before.nodeSize : at; tr.replaceWith(from, at, made);
	return tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(tr.doc.content.size, from + 1)))).scrollIntoView();
}

export interface WordChange { readonly kind: 'same' | 'gone' | 'new'; readonly text: string }
/** What changed between two texts, word by word. Nothing when they are too long, or have too little in common to compare. */
export function wordChanges(before: string, after: string): readonly WordChange[] | undefined {
	const a = before.match(/\s+|[^\s]+/g) ?? []; const b = after.match(/\s+|[^\s]+/g) ?? []; if (!a.length || !b.length || a.length * b.length > 4_000_000) { return undefined; }
	const width = b.length + 1; const longest = new Uint16Array((a.length + 1) * width);
	for (let x = a.length - 1; x >= 0; x--) { for (let y = b.length - 1; y >= 0; y--) { longest[x * width + y] = a[x] === b[y] ? longest[(x + 1) * width + y + 1] + 1 : Math.max(longest[(x + 1) * width + y], longest[x * width + y + 1]); } }
	const out: { kind: WordChange['kind']; text: string }[] = []; const add = (kind: WordChange['kind'], text: string) => { const last = out.at(-1); if (last?.kind === kind) { last.text += text; } else { out.push({ kind, text }); } }; let kept = 0;
	for (let x = 0, y = 0; x < a.length || y < b.length;) {
		if (x < a.length && y < b.length && a[x] === b[y]) { add('same', a[x]); if (a[x].trim()) { kept++; } x++; y++; } else if (y >= b.length || x < a.length && longest[(x + 1) * width + y] >= longest[x * width + y + 1]) { add('gone', a[x++]); } else { add('new', b[y++]); }
	}
	return kept >= Math.max(1, a.filter(word => word.trim()).length * .3) ? out : undefined;
}
