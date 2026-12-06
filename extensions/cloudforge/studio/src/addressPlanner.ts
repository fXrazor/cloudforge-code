/*---------------------------------------------------------------------------------------------
 *  Address planner for a network: how much of its address space the subnets use, and which
 *  aligned blocks of a chosen size are still free. Pure functions; the network form draws them.
 *--------------------------------------------------------------------------------------------*/
import type { Architecture, Resource } from './model.ts';
import { addressRanges, formatCidr, networkSubnets, type Ipv4Range } from './networkAddressing.ts';

export type PlannerBlock = { start: number; end: number; prefix: number; cidr: string };
export type PlannerSpace = { cidr: string; range: Ipv4Range; used: PlannerBlock[]; utilisation: number };

/** Block sizes offered in the planner, as prefix lengths. */
export const PLANNER_PREFIXES = [24, 26, 27] as const;
const MAX_FREE_BLOCKS = 64;

/** Each address space of the network, with the subnet ranges that sit inside it. */
export function plannerSpaces(architecture: Architecture, network: Resource): PlannerSpace[] {
	const used = networkSubnets(architecture, network).flatMap(subnet => addressRanges(subnet).flatMap(item => item.range ? [{ ...item.range, cidr: item.value.trim() }] : []));
	return addressRanges(network).flatMap(item => {
		const range = item.range;
		if (!range) { return []; }
		const inside = used
			.filter(block => block.start >= range.start && block.end <= range.end)
			.map(block => ({ start: block.start, end: block.end, prefix: block.prefix, cidr: block.cidr }))
			.sort((a, b) => a.start - b.start);
		const covered = inside.reduce((sum, block) => sum + (block.end - block.start + 1), 0);
		return [{ cidr: item.value.trim(), range, used: inside, utilisation: covered / (range.end - range.start + 1) }];
	});
}

/** Free aligned blocks of the given size inside a space, in address order. */
export function freeBlocks(space: PlannerSpace, prefix: number): PlannerBlock[] {
	const size = 2 ** (32 - prefix);
	if (prefix < space.range.prefix) { return []; }
	const out: PlannerBlock[] = [];
	for (let start = space.range.start; start + size - 1 <= space.range.end && out.length < MAX_FREE_BLOCKS; start += size) {
		const end = start + size - 1;
		if (!space.used.some(block => block.start <= end && block.end >= start)) {
			out.push({ start, end, prefix, cidr: formatCidr(start, prefix) });
		}
	}
	return out;
}
