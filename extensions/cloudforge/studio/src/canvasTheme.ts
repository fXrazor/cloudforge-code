/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** `workbench` follows the colour theme of CloudForge. The others were chosen for the canvas and stay. */
export type CanvasThemeChoice = 'workbench' | 'light' | 'dark';

/** The look of the workbench, from the classes that a webview gets on its body. */
export function workbenchTheme(classes: Pick<DOMTokenList, 'contains'>): 'light' | 'dark' {
	return classes.contains('vscode-dark') || classes.contains('vscode-high-contrast') && !classes.contains('vscode-high-contrast-light') ? 'dark' : 'light';
}

/** A choice that is the same as the workbench is no exception, so the canvas follows again. */
export function chooseTheme(theme: 'light' | 'dark', workbench: 'light' | 'dark'): CanvasThemeChoice {
	return theme === workbench ? 'workbench' : theme;
}
