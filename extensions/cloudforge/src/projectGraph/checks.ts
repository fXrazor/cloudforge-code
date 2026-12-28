/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The errors and warnings of a project on its graph. The service checks the files of every architecture. What only the
// desktop knows, such as OpenTofu, TFLint and changes that are not saved yet, comes from the Problems view. Both are
// put together here, and each one goes to the block it is about. No VS Code and no page code, as in the model beside it.

import type { ProjectGraph } from './projectGraphModel.ts';

export const levels = ['error', 'warning'] as const;
export type Level = typeof levels[number];
export interface Check {
	readonly architectureId: string; readonly level: Level; readonly text: string;
	/** Its file in the folder of the architecture, and the line from 1. */ readonly path?: string; readonly line?: number;
	/** The block it is about, when who found it said so. */ readonly address?: string; /** The field of its form. */ readonly field?: string;
	/** Who found it, when it was not CloudForge itself. */ readonly source?: string;
	/** The block on the canvas, whose form can be opened. */ readonly resourceId?: string;
}
export interface PlacedCheck extends Check { readonly id: string; readonly architecture: number; /** The item it is about, by its place in the graph. A provider or a whole file has none. */ readonly at?: number }
export interface Checks {
	/** Errors first. */ readonly all: readonly PlacedCheck[]; /** The worst of each item that has any. */ readonly worst: ReadonlyMap<number, Level>;
	/** Architectures nobody looked at. That is not the same as nothing wrong. */ readonly unchecked: readonly number[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
/** Checks what was sent. Nothing when nobody looked. */
export function readChecks(value: unknown, architectureId?: string): Check[] | undefined {
	if (!Array.isArray(value)) { return undefined; }
	return value.filter(isRecord).flatMap((item): Check[] => {
		const text = (key: string) => typeof item[key] === 'string' && item[key] ? { [key]: item[key] } : {}; const owner = architectureId ?? item.architectureId; const level = item.level ?? item.severity;
		if (typeof owner !== 'string' || !levels.includes(level as Level) || typeof item.text !== 'string' || !item.text) { return []; }
		return [{ architectureId: owner, level: level as Level, text: item.text, ...text('path'), ...(typeof item.line === 'number' && item.line > 0 ? { line: item.line } : {}), ...text('address'), ...text('field'), ...text('source'), ...text('resourceId') }];
	});
}

/** The path of a file inside a folder, or nothing when it is elsewhere or hidden. Windows writes the same path in several ways. */
export function pathInside(folder: string, file: string): string | undefined {
	const root = folder.replace(/\/+$/, '') + '/'; if (!file.toLowerCase().startsWith(root.toLowerCase())) { return undefined; }
	const path = file.slice(root.length); return !path || path.split('/').some(part => part.startsWith('.')) ? undefined : path;
}

/** What the code of a Problems row says: `azurerm_subnet.app › name`, sometimes with a code and a dot before it. */
export function rowSubject(code: string): Pick<Check, 'address' | 'field'> {
	const [address, field] = code.split(' · ').at(-1)!.split(' › '); return /^[\w-]+(\.[\w-]+)+$/.test(address) ? { address, ...(field ? { field } : {}) } : {};
}

/** What the service says of any reference it cannot follow. */ const UNRESOLVED = 'A Terraform reference could not be resolved statically.';
/** All errors and warnings, each at the item it is about. `live` is what the desktop shows now. */
export function placeChecks(graph: ProjectGraph, live: readonly Check[], open?: string): Checks {
	const places = new Map(graph.architectures.map((item, at) => [item.architectureId, at])); const byAddress = new Map<string, number>(); const byFile = new Map<string, number[]>();
	const add = (at: number, architecture: number) => { const { path, address } = graph.items[at]; if (address) { byAddress.set(`${architecture}/${address}`, at); } const key = `${architecture}/${path.toLowerCase()}`; const held = byFile.get(key); if (held) { held.push(at); } else { byFile.set(key, [at]); } };
	graph.items.forEach((item, at) => { if (item.architecture !== undefined && (item.kind === 'block' || item.kind === 'value')) { add(at, item.architecture); } });
	const itemOf = (architecture: number, { address, path, line }: Check): number | undefined => {
		const named = address && byAddress.get(`${architecture}/${address}`); if (named !== undefined && named !== '') { return named; } if (!path || !line) { return undefined; }
		// The last block that starts before the line, unless it ended before it too.
		const found = (byFile.get(`${architecture}/${path.toLowerCase()}`) ?? []).reduce((best, at) => graph.items[at].line <= line && (best < 0 || graph.items[at].line > graph.items[best].line) ? at : best, -1);
		return found < 0 || line > (graph.items[found].end ?? Infinity) ? undefined : found;
	};
	// The index names what is missing. The check of the files only says that some reference is wrong.
	const gone = graph.architectures.flatMap(({ architectureId, points }) => points.filter(point => point.kind === 'missing').map((point): Check & { readonly at?: number } => { const at = point.about.at(0); const item = at === undefined ? undefined : graph.items[at]; return { architectureId, level: 'error', text: point.text, ...(item ? { at, path: item.path, line: item.line } : {}) }; })); const named = new Set(gone.map(check => check.at));
	// The desktop says the same as the service about the architecture that is open, and knows more about it.
	const seen = new Map<string, PlacedCheck>(); for (const check of [...gone, ...live, ...graph.architectures.flatMap(item => item.checks ?? [])]) {
		const architecture = places.get(check.architectureId); if (architecture === undefined) { continue; } const id = [check.architectureId, check.level, check.path ?? '', check.line ?? '', check.text].join('|'); if (seen.has(id)) { continue; }
		const at = (check as { at?: number }).at ?? itemOf(architecture, check); if (check.text === UNRESOLVED && at !== undefined && named.has(at)) { continue; } seen.set(id, { ...check, id, architecture, ...(at === undefined ? {} : { at }) });
	}
	const all = [...seen.values()].sort((a, b) => levels.indexOf(a.level) - levels.indexOf(b.level) || a.architecture - b.architecture || (a.path ?? '').localeCompare(b.path ?? '') || (a.line ?? 0) - (b.line ?? 0));
	const worst = new Map<number, Level>(); for (const { at, level } of all) { if (at !== undefined && !worst.has(at)) { worst.set(at, level); } }
	return { all, worst, unchecked: graph.architectures.flatMap((item, at) => item.checks || item.architectureId === open || live.some(check => check.architectureId === item.architectureId) ? [] : [at]) };
}

export const countOf = (checks: readonly Pick<Check, 'level'>[], level: Level): number => checks.reduce((sum, check) => sum + (check.level === level ? 1 : 0), 0);
/** `2 errors, 1 warning`, or nothing. */
export const inWords = (checks: readonly Pick<Check, 'level'>[]): string => levels.flatMap(level => { const count = countOf(checks, level); return count ? [`${count.toLocaleString('en-GB')} ${level}${count === 1 ? '' : 's'}`] : []; }).join(', ');

const MAX_TASK = 25;
/** A message for an agent that works on one architecture. The person reads it before it is sent. */
export function fixTask(checks: readonly Check[]): string {
	if (!checks.length) { return ''; } const line = ({ path, line, address, field, text }: Check) => `- ${[path && path + (line ? `:${line}` : ''), address && address + (field ? ` › ${field}` : '')].filter(Boolean).join(', ')}${path || address ? ': ' : ''}${text}`;
	const parts = levels.flatMap(level => { const own = checks.filter(check => check.level === level); return own.length ? [`${level === 'error' ? 'Errors' : 'Warnings'}:\n${own.slice(0, MAX_TASK).map(line).join('\n')}${own.length > MAX_TASK ? `\n- and ${own.length - MAX_TASK} more` : ''}`] : []; });
	return `Please fix what is wrong in this architecture. Look up each block with cloudforge_explore first. Change only what the message is about, and ask me when there is more than one good answer.\n\n${parts.join('\n\n')}`;
}
