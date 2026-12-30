/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The papers of a design: pages for the project's documents, and a diagram of how it works. The model writes them at
// the end of its answer, after the build call. The resources are on the canvas by then, so nobody waits for the words,
// and it works with every model, because it needs no tool. No `vscode` import, so the tests run in Node.

import { drawingIn } from '../canvas/drawingRequest.ts';
import { asksForDesign } from './aiStudioModel.ts';

export type PaperType = 'note' | 'decision' | 'runbook';
export interface Paper { readonly type: PaperType; readonly title: string; readonly body: string }
/** A page after it went into the project. `kept`: one with its title was there, and stayed as it was. */
export interface FiledPaper {
	readonly title: string; readonly body: string; readonly path: string; /** The path as a card on the canvas holds it. */ readonly file: string;
	/** What a card calls this kind of page. */ readonly kind: string; readonly state: 'new' | 'changed' | 'kept';
}

/** `asked`: the message names a diagram or documents. `fits`: it asks for a design, and those go with one. */
export type PapersWanted = 'asked' | 'fits';

const PAPERS = String.raw`(?:docs?|documentation|diagrams?|flow ?charts?|run ?books?|decision records?|adrs?)\b(?! (?:db|database|intelligence|store|storage|service|server|api|app)\b)`;
const NOT_WANTED = new RegExp(String.raw`\b(?:no|without|skip|leave out|(?:do not|don'?t)\s+(?:write|add|make|draw|create|need|want|include))\s+(?:(?:me|any|the|a|an|extra|more|project)\s+)*(?:\w+\s+(?:or|and)\s+)?(?:any\s+)?${PAPERS}`, 'i');
const POLITE = String.raw`^\W*(?:(?:hi|hello|hey|please|ok|okay|now|and|then|also)\b[\s,.!]*)*(?:(?:can|could|would|will) you\s+(?:please\s+)?|i(?:'d like| want| need)\s+(?:you )?(?:to\s+)?|let'?s\s+)?(?:please\s+)?`;
const DOCUMENTED = new RegExp(String.raw`${POLITE}document\s+(?:this|the|my|our|it|them|each|all|everything|what)\b|\b(?:and|then)\s+document\s+(?:it|this|them|these|those|each|all|everything|the)\b|\bdocumented\b`, 'i');
const ASKED = new RegExp(String.raw`${POLITE}(?:build|create|add|make|draw|generate|give|write|design|set up|deploy|prepare|update|get)\b[\s\S]*?\b${PAPERS}`, 'i');

/** Whether an answer to this message comes with papers. A question, a small change or "without docs" does not. */
export function papersWanted(text: string): PapersWanted | undefined {
	const message = text.trim();
	if (NOT_WANTED.test(message)) { return undefined; }
	return ASKED.test(message) || DOCUMENTED.test(message) ? 'asked' : asksForDesign(message) ? 'fits' : undefined;
}

const MAX_PAGES = 4;
const MAX_BODY = 20_000;

/** Tells the model what to write, and in which form. */
export function papersGuidance(wanted: PapersWanted): string {
	const when = wanted === 'asked'
		? 'The person asks for documents or a diagram. If the message also asks for a design or a change, build that first. Then write what they ask for, and nothing of these types that they did not ask for or need.'
		: 'If you build a design of four or more resources that work together, close your answer with the papers that go with it. For less than that, for a change to what is there, or when the build did not go through, write none.';
	return `[${when} Write them after your short summary, at the very end, each in this form:
<page type="note" title="How the web shop works">
Markdown
</page>
CloudForge makes a project page of each, shows it on the canvas beside the design, and draws the diagram there. So do not repeat them, do not mention the tags, and do not say that you cannot write files or draw.
- type="note": what the design is for in two or three sentences, then exactly one \`\`\`mermaid block, then the choices you made and why, and what the person still has to fill in or check. The block starts with flowchart and shows how it works, such as the way of a request or of the data, with 4 to 12 steps and words on the arrows. Do not draw which resource is in which: the canvas shows that.
- type="decision": only for a real choice between alternatives with consequences: context, decision, consequences. One page for one decision.
- type="runbook": only when somebody has to do something by hand, such as a step after the first deployment or a restore: when to use it, numbered steps, how to see that it worked, how to go back.
If you build with cloudforge_project, name these pages in its "pages" instead and write none here. Usually one page is enough, never more than three, each under 300 words. Name a resource of the design as [the vault](#azurerm_key_vault.shop), with its address. Say only what follows from the Terraform and the message: no prices, no promises about availability, never a secret. If the project's documents already have such a page, use its exact title, and only when the person wants it changed. This form is for the architecture that is open: for one you made with cloudforge_new_architecture, write the page with cloudforge_write_page instead.]`;
}

/** The start of a page, up to its end or to the end of an answer that is still being written. */
const PAGE = /<page\b(?<head>[^>\n]*)>(?<body>[\s\S]*?)(?:<\/page>|(?<open>$(?![\s\S])))/g;
const attribute = (head: string, name: string) => new RegExp(String.raw`\b${name}\s*=\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(head)?.slice(1).find(value => value !== undefined)?.trim() ?? '';
const titleOf = (head: string) => attribute(head, 'title').replace(/\s+/g, ' ').slice(0, 120);

function typeOf(head: string): PaperType {
	const type = attribute(head, 'type').toLowerCase();
	return type === 'runbook' ? 'runbook' : type === 'decision' || type === 'adr' ? 'decision' : 'note';
}

/** The finished pages in an answer. */
export function papersIn(answer: string): Paper[] {
	const papers = new Map<string, Paper>();
	for (const { groups } of answer.matchAll(PAGE)) {
		const { head, open } = groups!;
		const title = titleOf(head);
		// The page has its title already.
		const body = groups!.body.trim().replace(/^#\s+[^\n]*\n+/, '').trim();
		if (open === undefined && title && body && body.length <= MAX_BODY) { papers.set(title.toLowerCase(), { type: typeOf(head), title, body }); }
	}
	return [...papers.values()].slice(0, MAX_PAGES);
}

/** Whether an answer ends in the middle of a page. */
export const unfinishedPaper = (answer: string) => answer.lastIndexOf('<page') > answer.lastIndexOf('</page>');

/** The diagram for the canvas: the first one on a page. */
export const diagramOf = (papers: readonly Paper[]): string | undefined => papers.map(paper => drawingIn(paper.body)).find(found => found);

/** What puts new pages on the canvas: a card for each, below one another, and the diagram beside them. */
export function papersEdits(filed: readonly FiledPaper[], diagram: string | undefined): object[] {
	const cards = filed.filter(paper => paper.state === 'new');
	return cards.length ? [
		...cards.map((paper, at) => ({ do: 'add_card', as: `page ${at + 1}`, kind: paper.kind, title: paper.title, file: paper.file, ...(at ? { near: `page ${at}`, side: 'below' } : {}) })),
		...(diagram ? [{ do: 'add_diagram', mermaid: diagram }] : [])
	] : [];
}

/** An answer as the chat shows it: the pages are listed below it, so only one that is still being written is named. */
export function withoutPapers(answer: string, listed = true): string {
	return answer.replace(PAGE, (...found) => {
		const { head, open } = found.at(-1) as { head: string; open?: string };
		const title = titleOf(head).replace(/[*_`[\]<>]/g, '');
		return open !== undefined ? `*Writing the page “${title}”…*` : listed ? '' : `*Page “${title}”*`;
	}).replace(/<page\b[^>\n]*$/, '').replace(/\n{3,}/g, '\n\n').trimEnd();
}
