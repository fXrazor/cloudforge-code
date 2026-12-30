/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The project file (`Shop.cfproject`): one file in the project folder that opens the whole project. No
// runtime `vscode` import, so `node --test` can load it directly.
//
// It names things and holds the window layout. It never holds Terraform, values or secrets, and never a
// path outside its own folder, so it is safe to send and to keep in Git. The desktop's main process reads
// `workspace` too, to open the project straight away: src/vs/platform/windows/electron-main/cloudForgeProjectFile.ts.

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { isPathComponent, sanitizeRemoteUrl } from '../project/model.ts';
import { parseWindowLayout, type WindowLayout } from './windowLayout.ts';

export const PROJECT_FILE_EXTENSION = '.cfproject';
export const PROJECT_FILE_FORMAT = 'cloudforge.project';
export const PROJECT_FILE_VERSION = 1;
const PROJECT_MARKER = 'cloudforge.project.json';
const WORKSPACE_EXTENSION = '.code-workspace';
const MAX_BYTES = 1024 * 1024;

export interface ProjectFile {
	/** Finds the project on this computer when the file was copied out of its folder. */
	readonly id: string;
	readonly name: string;
	/** The workspace file beside it. */
	readonly workspace?: string;
	/** Where the project is shared, without a user name or password. */
	readonly repository?: string;
	readonly layout?: WindowLayout;
}

export type ProjectFileProblem = 'missing' | 'invalid' | 'newer' | 'io';

export interface ReadProjectFile {
	readonly project: ProjectFile;
	readonly hash: string;
}

export const newProjectFileId = (): string => randomUUID();
export const hashText = (text: string): string => createHash('sha256').update(text).digest('hex');

export function isProjectFile(path: string): boolean {
	return path.toLowerCase().endsWith(PROJECT_FILE_EXTENSION);
}

/** Project names are already Windows folder names, so the file takes the name as it is. */
export function projectFileName(name: string): string {
	return (isPathComponent(name) ? name : 'Project') + PROJECT_FILE_EXTENSION;
}

export function serializeProjectFile(project: ProjectFile): string {
	const { id, name, workspace, repository, layout } = project;
	return JSON.stringify({ format: PROJECT_FILE_FORMAT, version: PROJECT_FILE_VERSION, id, name, workspace, repository, layout }, null, '\t') + '\n';
}

export function parseProjectFile(text: string, fallbackName: string): ProjectFile | ProjectFileProblem {
	let value: unknown;
	try {
		value = JSON.parse(text.replace(/^\uFEFF/, ''));
	} catch {
		return 'invalid';
	}
	const file = value as Record<string, unknown> | null;
	if (typeof file !== 'object' || file?.format !== PROJECT_FILE_FORMAT || typeof file.version !== 'number') {
		return 'invalid';
	}
	if (file.version > PROJECT_FILE_VERSION) {
		return 'newer';
	}
	if (typeof file.id !== 'string' || !/^[\w-]{8,64}$/.test(file.id)) {
		return 'invalid';
	}
	const repository = typeof file.repository === 'string' && file.repository.length <= 2048 ? sanitizeRemoteUrl(file.repository) : undefined;
	const layout = parseWindowLayout(file.layout);
	return {
		id: file.id,
		name: isPathComponent(file.name) ? file.name : fallbackName,
		...(isPathComponent(file.workspace) && file.workspace.toLowerCase().endsWith(WORKSPACE_EXTENSION) ? { workspace: file.workspace } : {}),
		...(repository ? { repository } : {}),
		...(layout ? { layout } : {}),
	};
}

export async function readProjectFile(path: string): Promise<ReadProjectFile | ProjectFileProblem> {
	try {
		if ((await stat(path)).size > MAX_BYTES) {
			return 'invalid';
		}
		const text = await readFile(path, 'utf8');
		const project = parseProjectFile(text, basename(path).slice(0, -PROJECT_FILE_EXTENSION.length));
		return typeof project === 'string' ? project : { project, hash: hashText(text) };
	} catch (error) {
		return (error as { code?: unknown }).code === 'ENOENT' ? 'missing' : 'io';
	}
}

/** Writes the whole file or nothing. Leaves the file alone when it already says the same. */
export async function writeProjectFile(path: string, project: ProjectFile): Promise<{ readonly hash: string } | 'io'> {
	const text = serializeProjectFile(project);
	const hash = hashText(text);
	try {
		if (await readFile(path, 'utf8').then(now => now === text, () => false)) {
			return { hash };
		}
		const temporary = join(dirname(path), `.${basename(path)}.${randomBytes(4).toString('hex')}.tmp`);
		try {
			await writeFile(temporary, text, 'utf8');
			await rename(temporary, path);
		} catch (error) {
			await rm(temporary, { force: true }).catch(() => undefined);
			throw error;
		}
		return { hash };
	} catch {
		return 'io';
	}
}

const isFile = (path: string): Promise<boolean> => stat(path).then(item => item.isFile(), () => false);

/** The project file of a folder: the one named after the project, or the only one there. */
export async function findProjectFile(folder: string, name: string): Promise<string | undefined> {
	const files = (await readdir(folder).catch(() => [])).filter(isProjectFile);
	const own = projectFileName(name).toLowerCase();
	const found = files.find(file => file.toLowerCase() === own) ?? (files.length === 1 ? files[0] : undefined);
	return found && join(folder, found);
}

/** What to open for a project folder: its workspace file, or the folder. Undefined when it is no project. */
export async function projectTarget(folder: string, workspaceName?: string): Promise<string | undefined> {
	if (!await isFile(join(folder, PROJECT_MARKER))) {
		return undefined;
	}
	if (workspaceName && await isFile(join(folder, workspaceName))) {
		return join(folder, workspaceName);
	}
	const workspaces = (await readdir(folder).catch(() => [])).filter(file => file.toLowerCase().endsWith(WORKSPACE_EXTENSION));
	return workspaces.length === 1 ? join(folder, workspaces[0]) : folder;
}

/** Whether Git keeps this folder, on its own or as part of a larger repository. */
export async function isInGit(folder: string): Promise<boolean> {
	for (let current = folder; ; current = dirname(current)) {
		if (await stat(join(current, '.git')).then(() => true, () => false)) {
			return true;
		}
		if (dirname(current) === current) {
			return false;
		}
	}
}
