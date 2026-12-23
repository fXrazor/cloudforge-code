/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { workspace } from 'vscode';

export const DOCS_SETTINGS = 'cloudforge.docs';

/** What the CloudForge MCP server is told about looking things up in the official documentation. */
export function docsEnvironment(): Record<string, string> {
	const settings = workspace.getConfiguration(DOCS_SETTINGS);
	const mode = settings.get<string>('lookup', 'online');
	const megabytes = Number(settings.get('cacheMegabytes', 20));
	return {
		CLOUDFORGE_DOCS_MODE: mode === 'offline' || mode === 'off' ? mode : 'online',
		CLOUDFORGE_DOCS_CACHE_MB: String(Number.isFinite(megabytes) ? Math.min(200, Math.max(1, Math.round(megabytes))) : 20)
	};
}
