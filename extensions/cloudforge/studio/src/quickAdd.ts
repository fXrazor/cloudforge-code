import type { BoardItem, CatalogueEntry, Provider } from './model.ts';
import type { ShapeId } from './shapes.ts';

/** One row in the canvas Quick add list: a provider resource type or a drawing. */
export type QuickAddChoice =
	| { key: string; kind: 'resource'; provider: Provider; type: string; label: string; detail: string; icon: string; entry: CatalogueEntry }
	| { key: string; kind: 'drawing'; item: BoardItem['kind']; shape?: ShapeId; label: string; detail: string };

export const quickAddDrawings: readonly Extract<QuickAddChoice, { kind: 'drawing' }>[] = [
	{ key: 'drawing:note', kind: 'drawing', item: 'note', label: 'Sticky note', detail: 'Drawing · N' },
	{ key: 'drawing:text', kind: 'drawing', item: 'text', label: 'Text', detail: 'Drawing · T' },
	{ key: 'drawing:frame', kind: 'drawing', item: 'frame', label: 'Frame', detail: 'Drawing · section around other elements' },
	{ key: 'drawing:rectangle', kind: 'drawing', item: 'shape', shape: 'rectangle', label: 'Rectangle', detail: 'Shape · R' },
	{ key: 'drawing:ellipse', kind: 'drawing', item: 'shape', shape: 'ellipse', label: 'Ellipse', detail: 'Shape · O' },
	{ key: 'drawing:diamond', kind: 'drawing', item: 'shape', shape: 'diamond', label: 'Diamond', detail: 'Shape · D' },
];

const prefixes: Record<string, string> = { azurerm_: 'azure', azuread_: 'azure', aws_: 'aws', google_: 'gcp' };

/**
 * Words people type that the Terraform type or label does not contain. Each alias adds its
 * expansion to the query, so "vm" also finds "virtual machine" and "k8s" finds "kubernetes".
 */
const aliases: Readonly<Record<string, string>> = {
	vm: 'virtual machine|instance', vms: 'virtual machine', ec2: 'instance', vnet: 'virtual network', vpc: 'vpc|compute network',
	nsg: 'network security group', sg: 'security group', k8s: 'kubernetes cluster|eks cluster|container cluster', aks: 'kubernetes cluster', eks: 'eks cluster', gke: 'container cluster',
	db: 'database', postgres: 'postgresql', pg: 'postgresql', kv: 'key vault', vault: 'key vault',
	blob: 'storage container', gcs: 'storage bucket', lb: 'load balancer|lb', alb: 'lb',
	pip: 'public ip', rg: 'resource group', func: 'function', acr: 'container registry', registry: 'container registry',
	mi: 'user assigned identity', iam: 'iam role|iam policy', webapp: 'web app|app service', appservice: 'app service',
	law: 'log analytics workspace', waf: 'firewall policy', fw: 'firewall', redis: 'redis cache', cosmos: 'cosmosdb account', rds: 'db instance', nat: 'nat gateway',
};

function words(value: string): string[] {
	return value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function bareType(type: string): string {
	const prefix = Object.keys(prefixes).find(item => type.startsWith(item));
	return prefix ? type.slice(prefix.length) : type;
}

/**
 * Score one candidate against the typed terms. Every typed term must match some word (prefix
 * match) or its alias expansion must; otherwise the candidate is out. Label hits outrank type and
 * service hits, whole-word hits outrank prefix hits, and curated entries lead ties.
 */
function score(terms: readonly string[], label: string, type: string, service: string, curated: boolean, full: string): number {
	if (!terms.length) { return curated ? 2 : 1; }
	const labelWords = words(label);
	const typeWords = words(type);
	const serviceWords = words(service);
	let total = 0;
	const fields = [[labelWords, 10], [typeWords, 8], [serviceWords, 5]] as const;
	const hit = (option: string) => {
		let best = 0;
		for (const [list, base] of fields) {
			for (const word of list) {
				if (word === option) { best = Math.max(best, base); }
				else if (word.startsWith(option)) { best = Math.max(best, base - 2); }
			}
		}
		return best;
	};
	for (const term of terms) {
		let best = hit(term);
		// An alias counts only when every word of one of its phrases matches.
		for (const phrase of aliases[term]?.split('|') ?? []) {
			const parts = words(phrase).map(hit);
			if (parts.every(Boolean)) { best = Math.max(best, 0.8 * parts.reduce((sum, part) => sum + part, 0) / parts.length); }
		}
		if (!best) { return 0; }
		total += best;
	}
	// The exact Terraform type typed in full always wins.
	if (full === type.toLowerCase() || full === bareType(type).toLowerCase()) { total += 100; }
	// Shorter names are the more general type ("virtual network" before "virtual network peering").
	total -= Math.min(4, Math.max(0, labelWords.length - terms.length)) * 0.5;
	return total + (curated ? 3 : 0);
}

/**
 * The Quick add list for a query. `catalogues` holds the palette entries per provider (already
 * filtered to the downloaded schema). With an empty query, recently added types come first,
 * then the curated starters and drawings.
 */
export function quickAddMatches(query: string, catalogues: Partial<Record<Provider, readonly CatalogueEntry[]>>, options: { provider?: Provider; recent?: readonly string[]; limit?: number } = {}): QuickAddChoice[] {
	const limit = options.limit ?? 40;
	const full = query.trim().toLowerCase();
	const terms = words(full);
	const recent = options.recent ?? [];
	const scored: { choice: QuickAddChoice; score: number }[] = [];
	for (const [provider, entries] of Object.entries(catalogues) as [Provider, readonly CatalogueEntry[]][]) {
		if (options.provider && options.provider !== provider) { continue; }
		for (const entry of entries) {
			const key = provider + ':' + entry.type;
			const recentAt = recent.indexOf(key);
			let value = score(terms, entry.label, entry.type, entry.service, !!entry.curated, full);
			if (!value) { continue; }
			if (!terms.length && recentAt < 0 && !entry.curated) { continue; }
			if (recentAt >= 0) { value += terms.length ? 2 : 50 - recentAt; }
			scored.push({ score: value, choice: { key, kind: 'resource', provider, type: entry.type, label: entry.label, detail: entry.type + ' · ' + entry.service, icon: entry.icon, entry } });
		}
	}
	for (const drawing of quickAddDrawings) {
		const value = terms.length ? score(terms, drawing.label + ' drawing ' + (drawing.item === 'shape' ? 'shape' : ''), '', '', false, full) : 0.5;
		if (value) { scored.push({ score: value - 1, choice: drawing }); }
	}
	return scored
		.sort((a, b) => b.score - a.score || a.choice.label.localeCompare(b.choice.label))
		.slice(0, limit)
		.map(item => item.choice);
}

const recentKey = 'cloudforge.quickAdd.recent';

/** Types added from Quick add, newest first (stored in the webview's local storage). */
export function readQuickAddRecent(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): string[] {
	try {
		const value: unknown = JSON.parse(storage?.getItem(recentKey) ?? '[]');
		return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && /^(azure|aws|gcp):[a-z0-9_]{1,128}$/.test(item)).slice(0, 8) : [];
	} catch { return []; }
}

export function rememberQuickAdd(key: string, storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage): string[] {
	const next = [key, ...readQuickAddRecent(storage).filter(item => item !== key)].slice(0, 8);
	try { storage?.setItem(recentKey, JSON.stringify(next)); } catch { /* Storage may be unavailable in a sandboxed webview. */ }
	return next;
}

/** The provider Quick add starts on: the one most resources on the canvas use. */
export function quickAddDefaultProvider(providers: readonly Provider[]): Provider | undefined {
	const counts = new Map<Provider, number>();
	for (const provider of providers) { counts.set(provider, (counts.get(provider) ?? 0) + 1); }
	return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}
