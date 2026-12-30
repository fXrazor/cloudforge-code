/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FileType, Uri, workspace } from 'vscode';

/** Ready-made rules and their settings, in `resources/policies`. */
const starterFiles = ['company.rego', 'company.json'];

async function filesIn(folder: Uri): Promise<string[]> {
	try {
		return (await workspace.fs.readDirectory(folder)).filter(([, type]) => type === FileType.File).map(([name]) => name);
	} catch {
		return [];
	}
}

/**
 * The file to open for a project's company rules. A project without rules gets the ready-made ones;
 * rules that are already there are left as they are.
 */
export async function openableRules(project: Uri, extension: Uri): Promise<{ readonly settings: Uri; readonly added: boolean }> {
	const folder = Uri.joinPath(project, 'policies');
	const present = await filesIn(folder);
	const own = present.find(name => name.endsWith('.rego'));
	if (own) {
		return { settings: Uri.joinPath(folder, present.includes('company.json') ? 'company.json' : own), added: false };
	}
	for (const name of starterFiles.filter(name => !present.includes(name))) {
		await workspace.fs.copy(Uri.joinPath(extension, 'resources', 'policies', name), Uri.joinPath(folder, name), { overwrite: false });
	}
	return { settings: Uri.joinPath(folder, 'company.json'), added: true };
}
