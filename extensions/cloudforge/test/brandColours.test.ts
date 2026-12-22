/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const root = join(import.meta.dirname, '..');
const themes = join(root, '..', 'theme-tokyo-night', 'themes');

function sourceFiles(folder: string): string[] {
	return readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter(file => /\.(ts|css)$/.test(file)).map(file => join(folder, file));
}

/** The workbench colours of a theme. The files have comments, so only the simple `"key": "#hex"` lines are read. */
function themeColours(file: string): Map<string, string> {
	const text = readFileSync(join(themes, file), 'utf8');
	const section = text.slice(text.indexOf('"colors": {'), text.indexOf('"tokenColors"'));
	return new Map([...section.matchAll(/^\s*"([\w.]+)":\s*"(#[0-9a-fA-F]{6})"/gm)].map(match => [match[1], match[2]]));
}

function luminance(hex: string): number {
	const [r, g, b] = [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255).map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
	const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
	return (high + 0.05) / (low + 0.05);
}

test('CloudForge pages use the brand button colour, never the grey secondary one', () => {
	const grey = [...sourceFiles(join(root, 'src')), ...sourceFiles(join(root, 'resources'))].filter(file => readFileSync(file, 'utf8').includes('--vscode-button-secondary'));
	assert.deepEqual(grey, []);
});

test('text, errors and buttons are readable in every CloudForge theme', () => {
	const pairs: [string, string][] = [
		['foreground', 'editor.background'], ['descriptionForeground', 'editor.background'], ['errorForeground', 'editor.background'],
		['foreground', 'editorWidget.background'], ['descriptionForeground', 'editorWidget.background'], ['errorForeground', 'editorWidget.background'], ['editorWarning.foreground', 'editorWidget.background'],
		['sideBar.foreground', 'sideBar.background'], ['descriptionForeground', 'sideBar.background'],
		['button.foreground', 'button.background'], ['button.foreground', 'button.hoverBackground'],
		['button.secondaryForeground', 'button.secondaryBackground'], ['button.secondaryForeground', 'button.secondaryHoverBackground'],
	];
	const faint: string[] = [];
	for (const file of readdirSync(themes)) {
		const colours = themeColours(file);
		for (const [text, background] of pairs) {
			const [a, b] = [colours.get(text), colours.get(background)];
			assert.ok(a && b, `${file} sets ${text} and ${background}`);
			const ratio = contrast(a, b);
			if (ratio < 4.5) {
				faint.push(`${file}: ${text} on ${background} is ${ratio.toFixed(2)}:1`);
			}
		}
	}
	assert.deepEqual(faint, []);
});
