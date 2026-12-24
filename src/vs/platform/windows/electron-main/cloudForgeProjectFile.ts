/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import { basename, dirname, extname, join } from '../../../base/common/path.js';

const PROJECT_FILE_EXTENSION = '.cfproject';
const PROJECT_MARKER = 'cloudforge.project.json';
const WORKSPACE_EXTENSION = '.code-workspace';
const MAX_PROJECT_FILE_BYTES = 1024 * 1024;

/**
 * What to open for a CloudForge project file (`Shop.cfproject`): the workspace file beside it, or its
 * folder when the project has none. Doing this before a window exists means a double-click in Windows
 * opens the project itself, in one step.
 *
 * Returns `undefined` for any other file, and for a project file that is not in its project folder. That
 * one opens as a file, and the built-in CloudForge extension finds the project or downloads it.
 */
export async function resolveCloudForgeProjectFile(path: string): Promise<string | undefined> {
	if (extname(path).toLowerCase() !== PROJECT_FILE_EXTENSION) {
		return undefined;
	}
	const folder = dirname(path);
	if (!await isFile(join(folder, PROJECT_MARKER))) {
		return undefined;
	}
	const named = await readWorkspaceName(path);
	if (named && await isFile(join(folder, named))) {
		return join(folder, named);
	}
	const workspaces = (await fs.promises.readdir(folder)).filter(isWorkspaceName);
	return workspaces.length === 1 ? join(folder, workspaces[0]) : folder;
}

function isWorkspaceName(name: string): boolean {
	return extname(name).toLowerCase() === WORKSPACE_EXTENSION;
}

async function isFile(path: string): Promise<boolean> {
	try {
		return (await fs.promises.stat(path)).isFile();
	} catch {
		return false;
	}
}

/** The file can come from anyone, so only a plain file name in the same folder is accepted. */
async function readWorkspaceName(path: string): Promise<string | undefined> {
	try {
		if ((await fs.promises.stat(path)).size > MAX_PROJECT_FILE_BYTES) {
			return undefined;
		}
		const name: unknown = JSON.parse((await fs.promises.readFile(path, 'utf8')).replace(/^\uFEFF/, ''))?.workspace;
		return typeof name === 'string' && isWorkspaceName(name) && basename(name) === name && !/[\\/:]/.test(name) ? name : undefined;
	} catch {
		return undefined;
	}
}
