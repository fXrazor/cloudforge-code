/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Finding a place on the page that is shown: a heading, or a line that is only known by what it says.

/** The same headings as the outline has: one inside a quote or a callout is part of that block. */
export const headingsIn = (sheet: Element): HTMLElement[] => [...sheet.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')].filter(heading => !heading.closest('blockquote, .callout, .page-toggle, li'));
const plain = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase();
/** The smallest block with this line in it, or else with the part of it that matters. */
export function lineIn(sheet: Element, text: string, words: string): HTMLElement | undefined {
	const blocks = [...sheet.querySelectorAll<HTMLElement>('p, li, h1, h2, h3, h4, h5, h6, td, th, pre')].map(block => ({ block, text: plain(block.textContent ?? '') })); const line = plain(text.replace(/^…|…$/g, ''));
	const smallest = (wanted: string) => wanted ? blocks.filter(item => item.text.includes(wanted)).sort((a, b) => a.text.length - b.text.length)[0]?.block : undefined; return smallest(line) ?? smallest(plain(words.replace(/^!?\[\[(?:[^\]|]*\|)?|^\[|\]\]$|\]\([^)]*\)$/g, '')));
}
/** The page cannot scroll any further down. */
export function atEnd(tab: Element): boolean { const scroll = tab.querySelector('.page-scroll'); return !!scroll && scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2; }
/** The last heading that has reached the top of the page, by its place among them, or -1 above the first one. */
export function readingAt(tab: Element): number { const scroll = tab.querySelector('.page-scroll'); const sheet = tab.querySelector('.page-text, .page-read'); if (!scroll || !sheet) { return -1; } const top = scroll.getBoundingClientRect().top + 90; return headingsIn(sheet).reduce((last, heading, index) => heading.getBoundingClientRect().top <= top ? index : last, -1); }
/** Lights up a moment. The text itself is left alone, so the editor does not see a change. */
export function flash(block: Element): void { block.animate([{ background: 'color-mix(in srgb, var(--accent) 26%, transparent)', borderRadius: '5px' }, { background: 'transparent', borderRadius: '5px' }], { duration: 1600, easing: 'ease-in' }); }
