/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Puts back only the blocks one revision deleted, next to everything written since. A full restore
// goes back to a moment and drops the later edits; this keeps them. Zero vscode imports.

import { scanTerraformBlocks, type TerraformBlock } from '../templates/hclScan.ts';
import { stableStringify, type RevisionResourceChange } from './revisionModel.ts';

export interface BringBackPlan {
	/** Whole new text of every file to write; `created` files do not exist now. */
	readonly files: readonly { readonly name: string; readonly text: string; readonly created: boolean }[];
	readonly addresses: readonly string[];
	/** Deleted then, but declared again now: left alone. */
	readonly alreadyThere: readonly string[];
	/** Deleted then, but not readable in the older file. */
	readonly notFound: readonly string[];
}

/** The address the history uses for a top-level block, or undefined for blocks that have none (locals, terraform, provider). */
export function blockAddress(block: Pick<TerraformBlock, 'kind' | 'labels'>): string | undefined {
	const [first, second] = block.labels;
	switch (block.kind) {
		case 'resource': return first && second ? `${first}.${second}` : undefined;
		case 'data': return first && second ? `data.${first}.${second}` : undefined;
		case 'module': return first ? `module.${first}` : undefined;
		case 'variable': return first ? `var.${first}` : undefined;
		case 'output': return first ? `output.${first}` : undefined;
		default: return undefined;
	}
}

/** What one revision deleted and this can put back. */
export function deletedBlocks(changes: readonly RevisionResourceChange[]): readonly RevisionResourceChange[] {
	return changes.filter(change => change.change === 'removed' && !!change.file && !/^(provider\.|locals@|local\.|terraform)/.test(change.address));
}

/** The block with the comment lines directly above it. */
function withComment(text: string, block: TerraformBlock): string {
	let start = text.lastIndexOf('\n', block.start - 1) + 1;
	while (start > 0) {
		const previous = text.lastIndexOf('\n', start - 2) + 1;
		if (!/^\s*(#|\/\/)/.test(text.slice(previous, start))) {
			break;
		}
		start = previous;
	}
	return text.slice(start, block.end).replace(/\r\n/g, '\n');
}

/** `before` holds the files as they were just before the delete, `now` the files on disk. */
export function planBringBack(changes: readonly RevisionResourceChange[], before: ReadonlyMap<string, string>, now: ReadonlyMap<string, string>): BringBackPlan {
	const declared = new Set<string>();
	for (const [name, text] of now) {
		for (const block of scanTerraformBlocks(text, name)) {
			const address = blockAddress(block);
			if (address) {
				declared.add(address);
			}
		}
	}
	const added = new Map<string, string[]>();
	const addresses: string[] = [], alreadyThere: string[] = [], notFound: string[] = [];
	for (const change of deletedBlocks(changes)) {
		const file = change.file!;
		if (declared.has(change.address)) {
			alreadyThere.push(change.address);
			continue;
		}
		const text = before.get(file);
		const block = text === undefined ? undefined : scanTerraformBlocks(text, file).find(item => blockAddress(item) === change.address);
		if (text === undefined || !block) {
			notFound.push(change.address);
			continue;
		}
		declared.add(change.address);
		addresses.push(change.address);
		added.set(file, [...added.get(file) ?? [], withComment(text, block)]);
	}
	const files = [...added].map(([name, blocks]) => {
		const current = now.get(name);
		const eol = current?.includes('\r\n') ? '\r\n' : '\n';
		const body = blocks.join('\n\n').replace(/\n/g, eol) + eol;
		const kept = (current ?? '').trimEnd();
		return { name, text: kept ? kept + eol + eol + body : body, created: current === undefined };
	});
	return { files, addresses, alreadyThere, notFound };
}

export interface PutBlockPlan extends BringBackPlan {
	/** The design has the block now and its text is replaced; otherwise it is added. */
	readonly replaces: boolean;
	/** Why nothing can be written. */
	readonly problem?: 'same' | 'not-then' | 'twice';
}

/** One block as it was in an older revision, put into the files of now. Nothing else in them changes. */
export function planPutBlock(address: string, then: ReadonlyMap<string, string>, now: ReadonlyMap<string, string>): PutBlockPlan {
	const find = (files: ReadonlyMap<string, string>) => [...files].flatMap(([name, text]) => /\.json$/i.test(name) ? []
		: scanTerraformBlocks(text, name).filter(block => blockAddress(block) === address).map(block => ({ name, text, block })));
	const [old] = find(then);
	const current = find(now);
	const nothing = (problem: PutBlockPlan['problem']): PutBlockPlan => ({ files: [], addresses: [], alreadyThere: problem === 'same' ? [address] : [], notFound: problem === 'not-then' ? [address] : [], replaces: current.length > 0, problem });
	if (!old) {
		return nothing('not-then');
	}
	if (!current.length) {
		return { ...planBringBack([{ address, change: 'removed', file: old.name, attributes: [] }], then, now), replaces: false };
	}
	if (current.length > 1) {
		return nothing('twice');
	}
	const [{ name, text, block }] = current;
	const body = old.text.slice(old.block.start, old.block.end).replace(/\r\n/g, '\n');
	if (text.slice(block.start, block.end).replace(/\r\n/g, '\n') === body) {
		return nothing('same');
	}
	const eol = text.includes('\r\n') ? '\r\n' : '\n';
	return { files: [{ name, text: text.slice(0, block.start) + body.replace(/\n/g, eol) + text.slice(block.end), created: false }], addresses: [address], alreadyThere: [], notFound: [], replaces: true };
}

function parse(document: string | undefined): Record<string, unknown> | undefined {
	try {
		const value: unknown = document ? JSON.parse(document) : undefined;
		return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
	} catch {
		return undefined;
	}
}

/**
 * The canvas as it is now, plus the places the returning resources had. Layout maps are keyed by address or by
 * an element id that `addresses` maps to one; only missing entries are copied, so nothing else moves.
 */
export function mergeReturningLayout(before: string | undefined, now: string | undefined, addresses: readonly string[]): string | undefined {
	const old = parse(before);
	if (!old) {
		return undefined;
	}
	const wanted = new Set(addresses);
	if (typeof old.addresses === 'object' && old.addresses !== null) {
		for (const [id, address] of Object.entries(old.addresses)) {
			if (typeof address === 'string' && addresses.includes(address)) {
				wanted.add(id);
			}
		}
	}
	const merge = (from: Record<string, unknown>, into: Record<string, unknown>, depth: number): Record<string, unknown> => {
		const result = { ...into };
		for (const [key, value] of Object.entries(from)) {
			if (wanted.has(key)) {
				result[key] ??= value;
			} else if (depth < 4 && typeof value === 'object' && value !== null && !Array.isArray(value)) {
				const target = result[key];
				const existing = typeof target === 'object' && target !== null && !Array.isArray(target) ? target as Record<string, unknown> : undefined;
				if (existing || target === undefined) {
					const merged = merge(value as Record<string, unknown>, existing ?? {}, depth + 1);
					if (existing || Object.keys(merged).length) {
						result[key] = merged;
					}
				}
			}
		}
		return result;
	};
	const current = parse(now) ?? {};
	const result: Record<string, unknown> = { ...current };
	for (const key of ['nodePositions', 'appearance', 'addresses', 'graph'] as const) {
		const merged = merge({ [key]: old[key] }, { [key]: current[key] }, 0)[key];
		if (merged !== undefined) {
			result[key] = merged;
		}
	}
	return stableStringify(result);
}
