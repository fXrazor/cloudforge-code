/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readAttributes, scanTerraformBlocks } from '../templates/hclScan.ts';

/** One resource of a design the model is still writing. */
export interface DraftNode { readonly address: string; readonly dependsOn: readonly string[]; /** How many it makes, when that is written down and more than one. */ readonly copies?: number }
/** The helpers of a team build, and which of them writes which block, as the agent that planned it handed them out. */
export function teamOf(input: unknown): { readonly names: readonly string[]; readonly writer: ReadonlyMap<string, string> } {
	const parts = (input as { parts?: unknown } | undefined)?.parts;
	const read = (Array.isArray(parts) ? parts : []).flatMap((part: { name?: unknown; blocks?: unknown } | null) => typeof part?.name === 'string' ? [{ name: part.name, blocks: Array.isArray(part.blocks) ? part.blocks.map(String) : [] }] : []);
	return { names: [...new Set(read.map(part => part.name))], writer: new Map(read.flatMap(part => part.blocks.map(address => [address, part.name] as const))) };
}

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

/**
 * The architecture a call names, once its name is complete. Agents build in architectures they made themselves too, and
 * those designs do not belong on the canvas that is open. Inside a text every quote has a backslash, so only the name of
 * an argument can match.
 */
export function architectureIn(json: string): string | undefined {
	const text = /"architecture"\s*:\s*(?<name>"(?:[^"\\]|\\.)*")/.exec(json)?.groups?.name;
	try { return text && (JSON.parse(text) as string).trim() || undefined; } catch { return undefined; }
}

/** Whether a call's input is for another architecture than the open one. Without a name it is for the open one. */
export const isElsewhere = (input: string | undefined, open: string | undefined): boolean => input !== undefined && input.toLowerCase() !== open?.toLowerCase();

const DRAWN = new Set(['resource', 'data', 'module']);

interface Written { readonly address: string; readonly names: readonly string[]; readonly copies?: number }

const MACHINE = /^(?:azurerm_(?:linux|windows)_virtual_machine|aws_instance|google_compute_instance)$/;

/** The number the call asks for, by type. The engine writes it into the one block that makes the thing. */
function wanted(json: string, blocks: readonly Written[]): ReadonlyMap<string, number> {
	const text = /"quantities"\s*:\s*(?<all>\{[^{}]*\})/.exec(json)?.groups?.all;
	const out = new Map<string, number>();
	if (!text) { return out; }
	let asked: Record<string, unknown>;
	try { asked = JSON.parse(text) as Record<string, unknown>; } catch { return out; }
	for (const [what, many] of Object.entries(asked)) {
		const makes = blocks.filter(({ address }) => { const type = address.split('.')[0]; return type === what || what === 'machine' && MACHINE.test(type); });
		if (makes.length === 1 && !makes[0].copies && Number.isInteger(many) && (many as number) > 1) { out.set(makes[0].address, many as number); }
	}
	return out;
}

/** The finished blocks in a tool call's input, and those of the library pieces it names, with every address they mention. */
function readBlocks(json: string, pieces: ReadonlyMap<string, string>): { readonly title: string; readonly blocks: readonly Written[] } {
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
		const count = readAttributes(block.body).get('count')?.trim();
		return [{ address, ...(count && /^\d{1,4}$/.test(count) && Number(count) > 1 ? { copies: Number(count) } : {}), names: [...new Set(block.body.match(/\b(?:data\.)?[a-z][a-z0-9_]*\.[A-Za-z_][\w-]*/g) ?? [])] }];
	});
	const many = wanted(json, blocks);
	return { title: title.trim(), blocks: many.size ? blocks.map(block => many.has(block.address) ? { ...block, copies: many.get(block.address)! } : block) : blocks };
}

function connect(blocks: readonly Written[], known: ReadonlySet<string>): DraftNode[] {
	const here = new Set([...known, ...blocks.map(block => block.address)]);
	return blocks.map(({ address, names, copies }) => ({ address, dependsOn: names.filter(other => other !== address && here.has(other)), ...(copies ? { copies } : {}) }));
}

/** The design in one tool call. `known` are the addresses the architecture already has. */
export function readDraft(json: string, known: ReadonlySet<string> = new Set(), pieces: ReadonlyMap<string, string> = new Map()): Draft {
	const { title, blocks } = readBlocks(json, pieces);
	return { title, nodes: connect(blocks, known) };
}

/**
 * Follows the tool calls that write one design: a single one, the parts several Builders write at the same time, and
 * corrections after them. `add` answers only when another block is finished, so the canvas is not redrawn for each word.
 */
export class DraftReader {
	private readonly calls = new Map<string, { json: string; seen: number; title: string; blocks: readonly Written[]; read: boolean }>();
	/** Calls that write another architecture than the open one. */
	private readonly away = new Set<string>();
	private readonly known: ReadonlySet<string>;
	private readonly pieces: ReadonlyMap<string, string>;
	private readonly open: string | undefined;

	constructor(known: ReadonlySet<string>, pieces: ReadonlyMap<string, string> = new Map(), /** The name of the open architecture. */ open?: string) { this.known = known; this.pieces = pieces; this.open = open; }

	add(text: string, id = ''): Draft | undefined {
		if (this.away.has(id)) { return undefined; }
		let call = this.calls.get(id);
		if (!call) { this.calls.set(id, call = { json: '', seen: 0, title: '', blocks: [], read: false }); }
		call.json += text;
		if (isElsewhere(architectureIn(call.json), this.open)) {
			this.away.add(id);
			this.calls.delete(id);
			// Some models name the architecture last. What was drawn until then goes away again.
			return call.read ? this.draft() : undefined;
		}
		// A block can only have ended when a closing brace arrived, and a reference when a quote or a space did.
		const ended = !call.read || /[}", ]/.test(call.json.slice(call.seen));
		call.seen = call.json.length;
		if (!ended) { return undefined; }
		const { title, blocks } = readBlocks(call.json, this.pieces);
		if (call.read && blocks.length === call.blocks.length && blocks.every((block, at) => block.copies === call.blocks[at].copies)) { return undefined; }
		Object.assign(call, { title, blocks, read: true });
		return this.draft();
	}

	has(id: string): boolean { return this.calls.has(id) || this.away.has(id); }

	isAway(id: string): boolean { return this.away.has(id); }

	/** No call writes the open architecture. */
	get isEmpty(): boolean { return !this.calls.size; }

	/**
	 * The whole input of one call. A design that is neither a part nor a correction replaces what was written before it.
	 * `isPart` is for a Builder's call: the name of its part is put in by the engine and is not in the input seen here.
	 */
	settle(id: string, input: unknown, isPart = false): Draft | undefined {
		if (this.away.has(id)) { return undefined; }
		const { part, finish, remove } = (input ?? {}) as { part?: unknown; finish?: unknown; remove?: unknown };
		const gone = new Set(Array.isArray(remove) ? remove : []);
		const alone = !isPart && !part && finish !== true;
		let changed = false;
		for (const [other, call] of this.calls) {
			if (other === id) { continue; }
			if (alone) { this.calls.delete(other); changed = true; continue; }
			const blocks = call.blocks.filter(block => !gone.has(block.address));
			changed ||= blocks.length !== call.blocks.length;
			call.blocks = blocks;
		}
		return changed ? this.draft() : undefined;
	}

	private draft(): Draft {
		const calls = [...this.calls.values()];
		const blocks = new Map(calls.flatMap(call => call.blocks).map(block => [block.address, block]));
		return { title: calls.at(-1)?.title ?? '', nodes: connect([...blocks.values()], this.known) };
	}
}

/** What agents in CloudForge Agents write at this moment. Several can write at once, each its own design. */
export class AgentDrafts {
	private readonly calls = new Map<string, { readonly agent: string; readonly reader: DraftReader; draft?: Draft }>();

	/** The next piece of a build call. True when there is something new to draw. */
	write(id: string, agent: string, text: string, known: () => ReadonlySet<string>, pieces: ReadonlyMap<string, string>, open?: string): boolean {
		let call = this.calls.get(id);
		if (!call) { this.calls.set(id, call = { agent, reader: new DraftReader(known(), pieces, open) }); }
		const found = call.reader.add(text, id);
		call.draft = found ?? call.draft;
		return !!found;
	}

	/** The call is over: what it wrote is on the canvas now, or was refused. */
	end(id: string): boolean { return this.calls.delete(id); }

	clear(): void { this.calls.clear(); }

	/** Everything being written now, and who writes it. */
	shown(): Draft & { readonly nodes: readonly (DraftNode & { readonly by: string })[]; readonly team: readonly string[] } | undefined {
		const calls = [...this.calls].filter(([id, call]) => !call.reader.isAway(id)).map(([, call]) => call);
		if (!calls.length) { return undefined; }
		const nodes = new Map(calls.flatMap(({ agent, draft }) => (draft?.nodes ?? []).map(node => [node.address, { ...node, by: agent }] as const)));
		return { title: calls.at(-1)!.draft?.title ?? '', nodes: [...nodes.values()], team: [...new Set(calls.map(call => call.agent))] };
	}
}
