/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { scanTerraformBlocks } from '../templates/hclScan.ts';

/** One resource of a design the model is still writing. */
export interface DraftNode { readonly address: string; readonly dependsOn: readonly string[] }
export interface Draft { readonly title: string; readonly nodes: readonly DraftNode[] }

const ESCAPES: Readonly<Record<string, string>> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' };

/** The text values at the top level of a JSON object that may stop anywhere. The last one can be cut off. */
export function partialTexts(json: string): Record<string, string> {
	const out: Record<string, string> = {};
	let at = json.indexOf('{') + 1;
	if (!at) { return out; }
	const text = (): string | undefined => {
		let value = '';
		for (at++; at < json.length; at++) {
			const c = json[at];
			if (c === '"') { at++; return value; }
			if (c !== '\\') { value += c; continue; }
			const next = json[at + 1];
			if (next === 'u') {
				const hex = json.slice(at + 2, at + 6);
				if (!/^[0-9a-f]{4}$/i.test(hex)) { break; }
				value += String.fromCharCode(parseInt(hex, 16));
				at += 5;
			} else if (next === undefined) { break; } else {
				value += ESCAPES[next] ?? next;
				at++;
			}
		}
		at = json.length;
		cut = value;
		return undefined;
	};
	let cut = '';
	while (at < json.length) {
		while (at < json.length && json[at] !== '"') { at++; }
		if (at >= json.length) { break; }
		const key = text();
		while (at < json.length && /[\s:]/.test(json[at])) { at++; }
		if (key === undefined || at >= json.length) { break; }
		if (json[at] === '"') {
			out[key] = text() ?? cut;
			continue;
		}
		for (let depth = 0; at < json.length; at++) {
			const c = json[at];
			if (c === '"') { text(); at--; continue; }
			if (c === '{' || c === '[') { depth++; }
			if (c === '}' || c === ']') { depth--; }
			if (c === ',' && depth <= 0) { break; }
		}
	}
	return out;
}

const DRAWN = new Set(['resource', 'data', 'module']);

/** The finished blocks in a tool call's input, and those of the library pieces it names. `known` are the addresses the architecture already has. */
export function readDraft(json: string, known: ReadonlySet<string> = new Set(), pieces: ReadonlyMap<string, string> = new Map()): Draft {
	const texts = partialTexts(json);
	const { title = '', hcl = '' } = texts;
	// A reference counts once something follows it: until then it can still grow into another one.
	const finished = texts.use !== undefined && 'hcl' in texts || /"use"\s*:\s*"[^"]*"/.test(json) ? texts.use : texts.use?.replace(/[^\s,]*$/, '');
	const used = (finished ?? '').split(/[\s,]+/).map(ref => pieces.get(ref) ?? '').filter(text => text).join('\n\n');
	const taken = new Set<string>();
	const blocks = scanTerraformBlocks(`${hcl}\n\n${used}`, 'main.tf').flatMap(block => {
		if (!DRAWN.has(block.kind) || block.labels.length !== (block.kind === 'module' ? 1 : 2)) { return []; }
		const address = (block.kind === 'resource' ? block.labels : [block.kind, ...block.labels]).join('.');
		if (taken.has(address)) { return []; }
		taken.add(address);
		return [{ address, body: block.body }];
	});
	const here = new Set([...known, ...blocks.map(block => block.address)]);
	return {
		title: title.trim(),
		nodes: blocks.map(({ address, body }) => {
			const found = body.match(/\b(?:data\.)?[a-z][a-z0-9_]*\.[A-Za-z_][\w-]*/g) ?? [];
			return { address, dependsOn: [...new Set(found)].filter(other => other !== address && here.has(other)) };
		})
	};
}

/** Follows one tool call. `add` answers only when another block is finished, so the canvas is not redrawn for each word. */
export class DraftReader {
	private json = '';
	private count = -1;
	private seen = 0;
	private readonly known: ReadonlySet<string>;

	private readonly pieces: ReadonlyMap<string, string>;

	constructor(known: ReadonlySet<string>, pieces: ReadonlyMap<string, string> = new Map()) { this.known = known; this.pieces = pieces; }

	add(text: string): Draft | undefined {
		this.json += text;
		// A block can only have ended when a closing brace arrived, and a reference when a quote or a space did.
		if (this.count >= 0 && !/[}", ]/.test(this.json.slice(this.seen))) { this.seen = this.json.length; return undefined; }
		this.seen = this.json.length;
		const draft = readDraft(this.json, this.known, this.pieces);
		if (draft.nodes.length === this.count) { return undefined; }
		this.count = draft.nodes.length;
		return draft;
	}
}
