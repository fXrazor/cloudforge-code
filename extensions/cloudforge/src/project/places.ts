/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The projects to choose from beside the open one. No `vscode` import, tested with `node --test`.

import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, parse } from 'node:path';
import { projectTarget } from '../projectFile/projectFile.ts';

/** A project on this computer, with the architectures in its own folder. */
export interface ProjectPlace {
	/** What to open: its workspace file, or its folder. */
	readonly target: string;
	readonly name: string;
	readonly architectures: readonly string[];
}

/** What to open after the window has changed to another project. */
export interface NextPlace {
	readonly target: string;
	readonly architecture?: string;
	/** Where the person chose it, so that it comes back there. */
	readonly from: 'agents' | 'chat';
	readonly at: number;
}

const MOST_PLACES = 20;
/** A drive that has not given its projects by now is left out of the list. */
const DRIVE_LIMIT_MS = 1500;
/** Drives that still have not answered. Reading from them again would block one more of the few threads that read files. */
const silentDrives = new Set<string>();
/** Long enough for a slow start, too short to surprise anyone later. */
const NEXT_PLACE_MS = 5 * 60 * 1000;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** The folder of a project, from its workspace file or the folder itself. */
export const folderOf = (target: string) => target.toLowerCase().endsWith('.code-workspace') ? dirname(target) : target;

/** Reads one project. One request at a time, see `recentProjects`. */
async function readPlace(folder: string): Promise<ProjectPlace | undefined> {
	const target = await projectTarget(folder).catch(() => undefined);
	if (!target) { return undefined; }
	const marker = await readFile(join(folder, 'cloudforge.project.json'), 'utf8').then(text => JSON.parse(text) as { name?: unknown } | null).catch(() => null);
	const entries = await readdir(join(folder, 'architectures'), { withFileTypes: true }).catch(() => []);
	return {
		target,
		name: typeof marker?.name === 'string' && marker.name ? marker.name : folder.split(/[\\/]/).at(-1) || folder,
		architectures: entries.filter(entry => entry.isDirectory() && !entry.name.startsWith('.')).map(entry => entry.name).sort((a, b) => a.localeCompare(b))
	};
}

/**
 * The CloudForge projects among recently opened folders and workspace files, latest first, without the open one. Looks only in
 * those folders. A drive that hangs would hold every thread that reads files, and with them all extensions: each drive is asked
 * for one thing at a time, and a drive that does not answer is left out until it does.
 */
export async function recentProjects(recent: readonly string[], open: string | undefined, read: (folder: string) => Promise<ProjectPlace | undefined> = readPlace, limitMs = DRIVE_LIMIT_MS): Promise<ProjectPlace[]> {
	const folders: string[] = [];
	for (const folder of recent.map(folderOf)) {
		if (folders.length < MOST_PLACES && !(open && same(folder, open)) && !folders.some(known => same(known, folder))) { folders.push(folder); }
	}
	const places: (ProjectPlace | undefined)[] = [];
	await Promise.all([...Map.groupBy(folders, folder => parse(folder).root.toLowerCase())].map(async ([drive, onDrive]) => {
		if (silentDrives.has(drive)) { return; }
		let late = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const reading = (async () => {
			for (const folder of onDrive) {
				if (late) { break; }
				const place = await read(folder).catch(() => undefined);
				if (!late) { places[folders.indexOf(folder)] = place; }
			}
		})().finally(() => { silentDrives.delete(drive); clearTimeout(timer); });
		await Promise.race([reading, new Promise<void>(resolve => { timer = setTimeout(() => { late = true; silentDrives.add(drive); resolve(); }, limitMs); })]);
	}));
	return places.filter(place => !!place);
}

/** Whether this is what the person chose just now in another window or before the reload. */
export function isNextPlace(value: unknown, folder: string, now: number): value is NextPlace {
	const next = value as Partial<NextPlace> | null | undefined;
	return typeof next?.target === 'string' && typeof next.at === 'number' && now >= next.at && now - next.at < NEXT_PLACE_MS && same(folderOf(next.target), folder);
}
