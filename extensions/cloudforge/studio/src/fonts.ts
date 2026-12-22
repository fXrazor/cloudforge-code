/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Fonts for drawing text. Beyond the three bundled choices these ship with Windows, so nothing is
 * downloaded. `sans`, `serif` and `mono` are the ids older files hold.
 */
export const fontChoices: readonly { id: string; label: string; office: string; fallback: string }[] = [
	{ id: 'sans', label: 'Mona Sans', office: 'Segoe UI', fallback: "'Segoe UI', sans-serif" },
	{ id: 'serif', label: 'Georgia', office: 'Georgia', fallback: 'serif' },
	{ id: 'mono', label: 'Monospace', office: 'Consolas', fallback: "Consolas, monospace" },
	...([
		['sans-serif', ['Arial', 'Arial Black', 'Bahnschrift', 'Calibri', 'Candara', 'Corbel', 'Franklin Gothic Medium', 'Impact', 'Lucida Sans Unicode', 'Segoe UI', 'Tahoma', 'Trebuchet MS', 'Verdana']],
		['serif', ['Cambria', 'Constantia', 'Palatino Linotype', 'Sitka Text', 'Times New Roman']],
		['monospace', ['Cascadia Code', 'Courier New', 'Lucida Console']],
		['cursive', ['Comic Sans MS', 'Gabriola', 'Ink Free', 'Segoe Print', 'Segoe Script']],
	] as const).flatMap(([fallback, names]) => names.map(name => ({ id: name, label: name, office: name, fallback })))
];

const byId = new Map(fontChoices.map(font => [font.id, font]));
/** Average glyph width per point of size, for wrapping text where it cannot be measured. Slightly generous. */
const widths: Record<string, number> = {
	mono: 0.62, 'Cascadia Code': 0.62, 'Courier New': 0.62, 'Lucida Console': 0.62, serif: 0.57,
	'Arial Black': 0.68, 'Segoe Print': 0.68, 'Segoe Script': 0.68, Verdana: 0.64, 'Lucida Sans Unicode': 0.62, 'Comic Sans MS': 0.6
};
export const fontWidth = (id: string | undefined) => widths[id ?? 'sans'] ?? 0.56;
export const isFont = (id: string) => byId.has(id);
/** The CSS family list; `undefined` and unknown ids are the default face. */
export function fontStack(id: string | undefined): string {
	const font = byId.get(id ?? 'sans') ?? fontChoices[0];
	if (font.id === 'sans') { return "'Mona Sans', " + font.fallback; }
	if (font.id === 'serif') { return 'Georgia, serif'; }
	return "'" + (font.id === 'mono' ? 'JetBrains Mono' : font.office) + "', " + font.fallback;
}
export const officeFont = (id: string | undefined) => (byId.get(id ?? 'sans') ?? fontChoices[0]).office;
