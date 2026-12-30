/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Diagrams (Mermaid and DBML) and formulas (TeX) drawn from their text. Both libraries load the first time a page needs them.

/** Languages of a code block that can be shown as a picture. */
export const drawn = (language: string) => language === 'mermaid' || language === 'math' || language === 'dbml';

let formulas: Promise<typeof import('katex')> | undefined; let diagrams: Promise<typeof import('mermaid')> | undefined; let count = 0;
/** MathML needs no fonts or styles of its own. A mistake in the formula shows as its text, in red. */
export async function drawFormula(host: HTMLElement, tex: string, block = false): Promise<void> {
	const { default: katex } = await (formulas ??= import('katex')); host.innerHTML = katex.renderToString(tex, { output: 'mathml', displayMode: block, throwOnError: false, strict: 'ignore', trust: false, maxExpand: 200, maxSize: 20 });
}
/** Database tables look in a page as they do on the canvas. */
async function drawTables(host: HTMLElement, text: string): Promise<string | undefined> {
	const { schemaPicture } = await import('../schemaPicture.ts'); const made = schemaPicture(text, 'page-tables-' + ++count); if (!made) { return 'No tables can be read here. A table looks like this: Table customers { id integer [pk] }'; } host.innerHTML = made.svg; return made.notes[0];
}
async function drawDiagram(host: HTMLElement, text: string): Promise<void> {
	// Mermaid's own tables are hard to read in the dark; ours have the colours of the page. What we cannot read is Mermaid's.
	if (/^\s*erDiagram\b/.test(text)) { const { schemaPicture } = await import('../schemaPicture.ts'); const made = schemaPicture(text, 'page-tables-' + ++count); if (made && !made.notes.length) { host.innerHTML = made.svg; return; } }
	const { default: mermaid } = await (diagrams ??= import('mermaid')); const dark = !!host.closest('.theme-dark');
	mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true, theme: dark ? 'dark' : 'default', fontFamily: 'Inter, system-ui, sans-serif', maxTextSize: 30_000 });
	const { svg } = await mermaid.render('page-diagram-' + ++count, text); host.innerHTML = svg;
}
/** Draws the text of a code block. Gives back what is wrong with it, when it cannot be drawn. */
export async function draw(host: HTMLElement, language: string, text: string): Promise<string | undefined> {
	if (!text.trim()) { host.replaceChildren(); return 'Nothing to show yet.'; }
	try { if (language === 'dbml') { return await drawTables(host, text); } await (language === 'math' ? drawFormula(host, text, true) : drawDiagram(host, text)); return undefined; } catch (error) { return error instanceof Error ? error.message.split('\n').slice(0, 4).join('\n') : String(error); }
}
