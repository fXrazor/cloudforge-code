/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The colours of a page. The Markdown only holds their names; how each one looks on a light and on a dark page is here.
// styles.css and the encrypted page hold the rules that `colourRules` writes, and a test compares them.

/** Letters on a light page, letters on a dark page, background on a light page, background on a dark page. */
const table = {
	grey: ['#5f6672', '#a9a5a4', '#e2e4e9', '#3f3f42'], rose: ['#c81e45', '#f45a73', '#ffd5dc', '#982b46'], pink: ['#c01c6f', '#ec5fa7', '#fbd3e7', '#99305c'], fuchsia: ['#a91fc0', '#de62f0', '#f6d3fb', '#84308c'],
	purple: ['#8a2fd6', '#b47af6', '#ead7fd', '#7339a5'], violet: ['#6d35dd', '#a283f6', '#dfd7fd', '#6b3fb0'], indigo: ['#4a42d6', '#8287f5', '#d9dcfd', '#4f48a5'], blue: ['#1d5bd0', '#5a99f5', '#d0e2fe', '#3655aa'],
	sky: ['#0369a1', '#26aeeb', '#c8eafd', '#1a587b'], cyan: ['#0b6e86', '#19bed8', '#c2f1f8', '#1f5b6b'], teal: ['#0c716a', '#25c0af', '#c1f3ea', '#1e5f5a'], emerald: ['#04724f', '#26c18b', '#c5f3dc', '#16614c'],
	green: ['#167338', '#3ace70', '#cdf4d9', '#266d40'], lime: ['#47700b', '#92d22a', '#def5b2', '#44611e'], yellow: ['#855d00', '#ecbc13', '#fdeb93', '#7e561e'], amber: ['#985300', '#f2ad1d', '#fddf98', '#945424'],
	orange: ['#b5420a', '#f4832d', '#fdd9b8', '#9c4a28'], red: ['#c32020', '#f26a6a', '#fdd3d3', '#963232']
} as const satisfies Record<string, readonly [string, string, string, string]>;

export type MarkColour = keyof typeof table;
/** In the order they are shown. */
export const markColours = Object.keys(table) as readonly MarkColour[];
export const pageColours: Readonly<Record<MarkColour, readonly [string, string, string, string]>> = table;
/** Other words somebody may look for a colour with. */
const words: Partial<Record<MarkColour, string>> = { grey: 'gray', rose: 'red pink', fuchsia: 'magenta pink', violet: 'purple', indigo: 'blue purple', sky: 'light blue', cyan: 'turquoise blue', teal: 'turquoise green', emerald: 'green', lime: 'light green', amber: 'yellow orange gold' };
export const colourName = (colour: MarkColour) => colour[0].toUpperCase() + colour.slice(1);

export interface Paint { readonly on: 'text' | 'background'; readonly colour: MarkColour }
/** The colours that a search finds, such as "blue", "background" or "blue text". */
export function findColours(on: Paint['on'], search: string): readonly MarkColour[] {
	const parts = search.toLowerCase().split(/\s+/).filter(Boolean); const place = on === 'text' ? 'text letters' : 'background highlight';
	return markColours.filter(colour => { const all = `${colour} ${words[colour] ?? ''} ${place}`.split(' '); return parts.every(part => all.some(word => word.startsWith(part))); });
}

/** One rule for each colour. `within` goes in front of the selectors, for the dark theme. */
export function colourRules(dark: boolean, within = ''): string {
	return markColours.map(colour => { const [ink, darkInk, back, darkBack] = table[colour]; return `${within}:is(.ink-${colour}, mark.${colour}, .page-colours .${colour}, .markdown [data-colour="${colour}"]) { --ink: ${dark ? darkInk : ink}; --back: ${dark ? darkBack : back}; }`; }).join('\n');
}

// --- The last one used ----------------------------------------------------------------------------------------

const KEY = 'cloudforge.page.colour';
let last: Paint | undefined;
/** What Ctrl+Shift+H gives to the text. A yellow marker until somebody has picked a colour. */
export function lastPaint(): Paint {
	if (!last) { last = { on: 'background', colour: 'yellow' }; try { const [on, colour] = (localStorage.getItem(KEY) ?? '').split(' '); if ((on === 'text' || on === 'background') && markColours.includes(colour as MarkColour)) { last = { on, colour: colour as MarkColour }; } } catch { /* Nothing is kept where storage is off. */ } }
	return last;
}
export function keepPaint(paint: Paint): void { last = paint; try { localStorage.setItem(KEY, `${paint.on} ${paint.colour}`); } catch { /* It still holds until the page closes. */ } }
