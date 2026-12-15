/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * View model for the deployment globe: resources grouped by provider region (and zone), the
 * links between regions, and what could not be placed. Pure, so the Technical Graph and the
 * Deployment Studio share it and it is tested without WebGL. Nothing here guesses a place: a
 * resource whose region is empty, an expression, `global` or not a known region is listed as
 * unplaced with the reason.
 */

import { CLOUD_REGIONS, PROVIDER_NAMES, providerOf, resolveRegion, zoneLabel, zoneOf, type CloudRegion, type GlobeProvider } from './cloudRegions.ts';

/** `configured` = in the files, no plan or run says more. `drift` = an error or a diagnostic. */
export type GlobeStatus = 'configured' | 'planned' | 'queued' | 'deploying' | 'active' | 'error' | 'drift';

export interface GlobeResourceInput {
	readonly id: string;
	readonly address: string;
	/** Terraform type, `aws_instance`. */
	readonly type: string;
	/** Short readable type for the breakdown ("EC2 instance"); derived from the type when absent. */
	readonly typeLabel?: string;
	readonly label: string;
	/** `aws` | `azure` | `gcp` (or Terraform names); other providers are not placed. */
	readonly provider: string;
	readonly region?: string;
	readonly zone?: string;
	readonly status?: GlobeStatus;
	/** Plan action, for the side list (`create`, `replace` …). */
	readonly action?: string;
}

export interface GlobeLinkInput {
	readonly source: string;
	readonly target: string;
	readonly label?: string;
}

export interface GlobeZone {
	readonly key: string;
	readonly zone: string;
	readonly label: string;
	readonly lat: number;
	readonly lng: number;
	readonly resources: readonly GlobeResourceInput[];
	readonly status: GlobeStatus;
}

export interface GlobeRegion {
	/** `aws:eu-west-2`. */
	readonly key: string;
	readonly provider: GlobeProvider;
	readonly region: CloudRegion;
	/** Drawn position (nudged when two providers share a city, so pins never stack). */
	readonly lat: number;
	readonly lng: number;
	readonly resources: readonly GlobeResourceInput[];
	/** `4× EC2 instance`, most first. */
	readonly breakdown: readonly { readonly label: string; readonly count: number }[];
	readonly status: GlobeStatus;
	readonly counts: Readonly<Partial<Record<GlobeStatus, number>>>;
	/** Zones resources name, around the region; resources with no zone stay on the region pin. */
	readonly zones: readonly GlobeZone[];
	/** Resources not pinned to a zone. */
	readonly regional: number;
}

export type GlobeArcKind = 'peering' | 'replication' | 'failover' | 'reference';

export interface GlobeArc {
	readonly id: string;
	readonly from: string;
	readonly to: string;
	readonly startLat: number;
	readonly startLng: number;
	readonly endLat: number;
	readonly endLng: number;
	readonly kind: GlobeArcKind;
	readonly count: number;
	/** Example resource pairs (up to 4) for the tooltip. */
	readonly examples: readonly string[];
	/** True while either end has a resource deploying. */
	readonly live: boolean;
	readonly providers: readonly [GlobeProvider, GlobeProvider];
}

export type UnplacedReason = 'no-region' | 'unknown-region' | 'global' | 'other-provider';

export interface GlobeModel {
	readonly regions: readonly GlobeRegion[];
	readonly arcs: readonly GlobeArc[];
	readonly unplaced: readonly { readonly resource: GlobeResourceInput; readonly reason: UnplacedReason }[];
	readonly providers: readonly GlobeProvider[];
	readonly total: number;
}

const STATUS_RANK: Readonly<Record<GlobeStatus, number>> = { error: 6, drift: 5, deploying: 4, queued: 3, planned: 2, active: 1, configured: 0 };

export function worstStatus(statuses: Iterable<GlobeStatus>): GlobeStatus {
	let worst: GlobeStatus = 'configured';
	for (const status of statuses) { if (STATUS_RANK[status] > STATUS_RANK[worst]) { worst = status; } }
	return worst;
}

const TYPE_LABELS: readonly [RegExp, string][] = [
	[/^aws_instance$/, 'EC2'], [/^aws_db_instance$|^aws_rds_cluster/, 'RDS'], [/^aws_vpc$/, 'VPC'], [/^aws_subnet$/, 'Subnet'], [/^aws_s3_bucket$/, 'S3'],
	[/^aws_lambda_function$/, 'Lambda'], [/^aws_eks_cluster$/, 'EKS'], [/^aws_lb$|^aws_alb$/, 'Load balancer'], [/^aws_security_group$/, 'Security group'],
	[/^aws_dynamodb_table$/, 'DynamoDB'], [/^aws_nat_gateway$/, 'NAT gateway'],
	[/^azurerm_(linux_|windows_)?virtual_machine$/, 'VM'], [/^azurerm_resource_group$/, 'Resource group'], [/^azurerm_virtual_network$/, 'VNet'], [/^azurerm_subnet$/, 'Subnet'],
	[/^azurerm_kubernetes_cluster$/, 'AKS'], [/^azurerm_storage_account$/, 'Storage account'], [/^azurerm_(mssql|sql)_(server|database)$/, 'SQL'], [/^azurerm_network_security_group$/, 'NSG'],
	[/^azurerm_key_vault$/, 'Key Vault'], [/^azurerm_public_ip$/, 'Public IP'], [/^azurerm_network_interface$/, 'NIC'],
	[/^google_compute_instance$/, 'Compute Engine VM'], [/^google_compute_network$/, 'VPC'], [/^google_compute_subnetwork$/, 'Subnet'], [/^google_container_cluster$/, 'GKE'],
	[/^google_sql_database_instance$/, 'Cloud SQL'], [/^google_storage_bucket$/, 'Cloud Storage'],
];

/** `aws_db_instance` → `RDS`; unknown types read as words (`azurerm_app_service_plan` → `App service plan`). */
export function shortTypeLabel(type: string): string {
	const known = TYPE_LABELS.find(([test]) => test.test(type));
	if (known) { return known[1]; }
	const words = type.replace(/^(aws|azurerm|azapi|google|google-beta)_/, '').replace(/_/g, ' ');
	return words.charAt(0).toUpperCase() + words.slice(1);
}

const PROVIDER_ORDER: readonly GlobeProvider[] = ['aws', 'azure', 'gcp'];
/** Same-city regions of different providers sit side by side, about 70 km apart. */
const NUDGE: Readonly<Record<GlobeProvider, readonly [number, number]>> = { aws: [0, -0.55], azure: [0.45, 0.4], gcp: [-0.45, 0.4] };

function arcKind(a: string, b: string): GlobeArcKind {
	const both = a + ' ' + b;
	if (/peering|transit_gateway|vpn_connection|interconnect|express_?route/.test(both)) { return 'peering'; }
	if (/failover|traffic_manager|route53_health|front_?door|global_accelerator/.test(both)) { return 'failover'; }
	if (/replica|replication|geo_|secondary|backup|global_table|cross_region/.test(both)) { return 'replication'; }
	return 'reference';
}

export function buildGlobeModel(resources: readonly GlobeResourceInput[], links: readonly GlobeLinkInput[] = []): GlobeModel {
	const unplaced: { resource: GlobeResourceInput; reason: UnplacedReason }[] = [];
	const groups = new Map<string, { region: CloudRegion; provider: GlobeProvider; items: { resource: GlobeResourceInput; zone?: string }[] }>();
	const regionOfId = new Map<string, string>();
	for (const resource of resources) {
		const provider = providerOf(resource.provider) ?? providerOf(resource.type);
		if (!provider) { unplaced.push({ resource, reason: 'other-provider' }); continue; }
		const raw = resource.region?.trim() ?? '';
		const resolved = resolveRegion(provider, raw) ?? (resource.zone ? resolveRegion(provider, resource.zone) : undefined);
		if (!resolved) {
			unplaced.push({ resource, reason: !raw ? 'no-region' : raw.toLowerCase() === 'global' ? 'global' : 'unknown-region' });
			continue;
		}
		const key = provider + ':' + resolved.region.code;
		let group = groups.get(key);
		if (!group) { group = { region: resolved.region, provider, items: [] }; groups.set(key, group); }
		const zone = zoneOf(resolved.region, resource.zone) ?? resolved.zone;
		group.items.push({ resource, ...(zone ? { zone } : {}) });
		regionOfId.set(resource.id, key);
	}
	// Providers sharing a city: nudge each so its pin stays clickable.
	const cityCount = new Map<string, number>();
	for (const group of groups.values()) { const city = group.region.lat.toFixed(0) + ',' + group.region.lng.toFixed(0); cityCount.set(city, (cityCount.get(city) ?? 0) + 1); }
	const regions: GlobeRegion[] = [...groups.entries()].map(([key, group]) => {
		const shared = (cityCount.get(group.region.lat.toFixed(0) + ',' + group.region.lng.toFixed(0)) ?? 0) > 1;
		const [dLat, dLng] = shared ? NUDGE[group.provider] : [0, 0];
		const lat = group.region.lat + dLat; const lng = group.region.lng + dLng;
		const items = group.items.map(item => item.resource);
		const byType = new Map<string, number>();
		for (const item of items) { const label = item.typeLabel && item.typeLabel.length <= 28 ? item.typeLabel : shortTypeLabel(item.type); byType.set(label, (byType.get(label) ?? 0) + 1); }
		const counts: Partial<Record<GlobeStatus, number>> = {};
		for (const item of items) { const s = item.status ?? 'configured'; counts[s] = (counts[s] ?? 0) + 1; }
		const zoneNames = [...new Set(group.items.map(item => item.zone).filter((z): z is string => !!z))].sort();
		// Zone chips sit in a row just south of the region (the region's name label sits above it).
		const zones: GlobeZone[] = zoneNames.map((zone, index) => {
			const scale = Math.max(0.3, Math.cos(lat * Math.PI / 180));
			const at = { lat: lat - 3.2, lng: lng + (index - (zoneNames.length - 1) / 2) * 7.5 / scale };
			const members = group.items.filter(item => item.zone === zone).map(item => item.resource);
			return { key: key + '/' + zone, zone, label: zoneLabel(group.region, zone), lat: at.lat, lng: at.lng, resources: members, status: worstStatus(members.map(m => m.status ?? 'configured')) };
		});
		return {
			key, provider: group.provider, region: group.region, lat, lng, resources: items,
			breakdown: [...byType.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
			status: worstStatus(items.map(item => item.status ?? 'configured')), counts, zones,
			regional: group.items.filter(item => !item.zone).length,
		};
	}).sort((a, b) => PROVIDER_ORDER.indexOf(a.provider) - PROVIDER_ORDER.indexOf(b.provider) || b.resources.length - a.resources.length || a.key.localeCompare(b.key));

	const byKey = new Map(regions.map(region => [region.key, region]));
	const byId = new Map(resources.map(resource => [resource.id, resource]));
	const arcs = new Map<string, { from: GlobeRegion; to: GlobeRegion; kind: GlobeArcKind; count: number; examples: string[]; live: boolean }>();
	for (const link of links) {
		const a = regionOfId.get(link.source); const b = regionOfId.get(link.target);
		if (!a || !b || a === b) { continue; }
		const [from, to] = a < b ? [byKey.get(a)!, byKey.get(b)!] : [byKey.get(b)!, byKey.get(a)!];
		const source = byId.get(link.source)!; const target = byId.get(link.target)!;
		const kind = arcKind(source.type, target.type);
		const id = from.key + '>' + to.key;
		const live = source.status === 'deploying' || target.status === 'deploying';
		const existing = arcs.get(id);
		const example = source.address + ' → ' + target.address;
		if (existing) {
			existing.count++; existing.live ||= live;
			if (existing.examples.length < 4) { existing.examples.push(example); }
			if (existing.kind === 'reference') { existing.kind = kind; }
		} else {
			arcs.set(id, { from, to, kind, count: 1, examples: [example], live });
		}
	}
	return {
		regions,
		arcs: [...arcs.entries()].map(([id, arc]) => ({ id, from: arc.from.key, to: arc.to.key, startLat: arc.from.lat, startLng: arc.from.lng, endLat: arc.to.lat, endLng: arc.to.lng, kind: arc.kind, count: arc.count, examples: arc.examples, live: arc.live, providers: [arc.from.provider, arc.to.provider] as const })),
		unplaced,
		providers: PROVIDER_ORDER.filter(provider => regions.some(region => region.provider === provider)),
		total: resources.length,
	};
}

/** A provider's centre of gravity, for the switcher's camera move: its busiest region. */
export function providerFocus(model: GlobeModel, provider: GlobeProvider | 'all'): { lat: number; lng: number } | undefined {
	const regions = provider === 'all' ? model.regions : model.regions.filter(region => region.provider === provider);
	if (!regions.length) { return undefined; }
	if (provider !== 'all') {
		const busiest = [...regions].sort((a, b) => b.resources.length - a.resources.length)[0];
		return { lat: busiest.lat, lng: busiest.lng };
	}
	// Mean direction on the sphere, so regions either side of the antimeridian average correctly.
	let x = 0, y = 0, z = 0;
	for (const region of regions) {
		const la = region.lat * Math.PI / 180; const lo = region.lng * Math.PI / 180; const w = region.resources.length;
		x += Math.cos(la) * Math.cos(lo) * w; y += Math.cos(la) * Math.sin(lo) * w; z += Math.sin(la) * w;
	}
	return { lat: Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI, lng: Math.atan2(y, x) * 180 / Math.PI };
}

export const STATUS_LABELS: Readonly<Record<GlobeStatus, string>> = { configured: 'Configured', planned: 'Planned', queued: 'Queued', deploying: 'Deploying', active: 'Deployed', error: 'Failed', drift: 'Needs attention' };

export const UNPLACED_LABELS: Readonly<Record<UnplacedReason, string>> = {
	'no-region': 'No region in the files',
	'unknown-region': 'Region is an expression or not a known region',
	global: 'Global service',
	'other-provider': 'Not an AWS, Azure or Google Cloud resource',
};

export function regionTitle(region: GlobeRegion): string {
	return PROVIDER_NAMES[region.provider] + ' · ' + region.region.name;
}

export { CLOUD_REGIONS };
