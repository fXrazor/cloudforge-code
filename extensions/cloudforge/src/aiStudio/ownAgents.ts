/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

// The agents a person adds: one Markdown file each, in the format of OpenCode's agent files. The engine reads the folder
// each time it starts. What such a file may do is decided there (cloudforge-plugin/own-agents.ts), not by the file.

export function ownAgentsFolder(dataRoot: string): string {
	return path.join(dataRoot, 'my-agents');
}

/** The names of the files that are agents, without `.md`. */
export async function ownAgents(folder: string): Promise<string[]> {
	const files = await readdir(folder).catch(() => [] as string[]);
	return files.filter(file => /\.md$/i.test(file) && !/^(readme|_)/i.test(file)).map(file => file.slice(0, -3)).sort((a, b) => a.localeCompare(b));
}

/** A file name for an agent, or undefined when the name has no letters or digits. */
export function agentFileName(name: string): string | undefined {
	const id = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60).replace(/-$/, '');
	return id && !/^readme/.test(id) ? `${id}.md` : undefined;
}

export function starterAgent(name: string): string {
	return `---
name: ${JSON.stringify(name.trim())}
description: What this agent is for, in one sentence.
---

You are ${name.trim()}.

- Say here what it does first when someone asks it something.
- Say what it always checks, and what it never does.
- Say how its answer looks.
`;
}

/** Makes the file for a new agent and returns its path. A file that is there already is opened, never replaced. */
export async function createAgent(folder: string, name: string): Promise<string | undefined> {
	const file = agentFileName(name);
	if (!file) { return undefined; }
	await mkdir(folder, { recursive: true });
	const full = path.join(folder, file);
	await writeFile(full, starterAgent(name), { encoding: 'utf8', flag: 'wx' }).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'EEXIST') { throw error; } });
	return full;
}
