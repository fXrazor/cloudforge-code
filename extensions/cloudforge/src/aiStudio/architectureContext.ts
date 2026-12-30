/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { nodeAddress } from './canvasComments.ts';
import type { AiStudioHost } from './aiStudio.ts';

type Graph = NonNullable<ReturnType<AiStudioHost['getGraph']>>;

/** Use the saved graph only. Keep the full inventory local for validation. */
export function architectureContext(graph: Graph, selected: string, question = '') {
	const addresses = new Map<string, string>();
	const words = new Set(question.toLowerCase().match(/[a-z0-9.-]+/g) ?? []);
	const mentions = new Set(question.match(/[\w-]+(?:\.[\w-]+)+/g) ?? []);
	const ranked: { address: string; score: number }[] = [];
	for (const node of graph.nodes) {
		const address = nodeAddress(node);
		if (!address) { continue; }
		if (node.id) { addresses.set(node.id, address); }
		const score = node.id && node.id === selected ? 4 : mentions.has(address) ? 3 :
			address.toLowerCase().split(/[_.-]/).some(word => word.length > 2 && words.has(word)) ? 1 : 0;
		ranked.push({ address, score });
	}
	const focus = addresses.get(selected);
	/** What the question is about, best first. */
	const relevant = ranked.filter(item => item.score > 0).sort((a, b) => b.score - a.score).map(item => item.address);
	const roots = new Set(ranked.filter(item => item.score >= 3 || ranked.length <= 12).map(item => item.address));
	if (!roots.size) {
		for (const item of ranked.sort((a, b) => b.score - a.score).slice(0, 12)) { roots.add(item.address); }
	}
	const links: string[][] = [];
	const neighbors = new Set<string>();
	let omittedLinks = 0;
	for (const edge of graph.edges ?? []) {
		const from = addresses.get(edge.fromId);
		const to = addresses.get(edge.toId);
		if (!from || !to || !(roots.has(from) || roots.has(to))) { continue; }
		if (links.length >= 12) { omittedLinks++; continue; }
		links.push([from, edge.kind, to]);
		neighbors.add(from);
		neighbors.add(to);
	}
	for (const item of ranked) {
		if (neighbors.has(item.address)) { item.score = Math.max(item.score, 2); }
	}
	const list = ranked.sort((a, b) => b.score - a.score).slice(0, 24).map(item => item.address);
	const data = { revision: graph.sourceRevision.slice(0, 12), status: graph.status ?? 'unknown', focus, total: ranked.length, addresses: list, links, omittedLinks };
	const serialize = () => JSON.stringify({ ...data, omitted: ranked.length - list.length });
	while (serialize().length > 3600 && links.length) { links.pop(); data.omittedLinks++; }
	while (serialize().length > 3600 && list.length) { list.pop(); }
	if (serialize().length > 3600) { data.focus = undefined; }
	const text = serialize();
	return { text, tokens: Math.ceil(text.length / 4), focus: data.focus, count: list.length, total: ranked.length, relevant };
}
