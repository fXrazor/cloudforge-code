/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { workspace } from 'vscode';

export const DOCS_SETTINGS = 'cloudforge.docs';

/** How to look things up in the official documentation. The service checks the values again. */
export function docsSettings(): { readonly mode: 'online' | 'offline' | 'off'; readonly cacheMegabytes: number; readonly tokens: number } {
	const settings = workspace.getConfiguration(DOCS_SETTINGS);
	const mode = settings.get<string>('lookup', 'online');
	const whole = (key: string, fallback: number, least: number, most: number) => {
		const value = Number(settings.get(key, fallback));
		return Number.isFinite(value) ? Math.min(most, Math.max(least, Math.round(value))) : fallback;
	};
	return {
		mode: mode === 'offline' || mode === 'off' ? mode : 'online',
		cacheMegabytes: whole('cacheMegabytes', 20, 1, 200),
		tokens: whole('tokens', 1000, 200, 6000)
	};
}

/** The same settings as the CloudForge MCP server reads them. */
export function docsEnvironment(): Record<string, string> {
	const { mode, cacheMegabytes, tokens } = docsSettings();
	return { CLOUDFORGE_DOCS_MODE: mode, CLOUDFORGE_DOCS_CACHE_MB: String(cacheMegabytes), CLOUDFORGE_DOCS_TOKENS: String(tokens) };
}
