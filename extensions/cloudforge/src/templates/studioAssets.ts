/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from 'node:fs';
import { Uri } from 'vscode';

/** Studio's staged assets in a build, or its source assets in a development checkout. */
export function studioAssets(extensionUri: Uri): Uri | undefined {
	for (const parts of [['media', 'studio', 'assets'], ['studio', 'assets']]) {
		const uri = Uri.joinPath(extensionUri, ...parts);
		if (uri.scheme === 'file' && existsSync(Uri.joinPath(uri, 'catalogue').fsPath)) {
			return uri;
		}
	}
	return undefined;
}
