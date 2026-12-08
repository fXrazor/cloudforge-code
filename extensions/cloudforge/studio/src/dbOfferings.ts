import type { ResourceBlock } from './model.ts';
import type {
	HostAwsRdsInstanceClassInfo,
	HostAwsRdsOfferingsPayload,
	HostAzurePostgresSkuInfo,
	HostAzurePostgresSkusPayload,
	HostGcpSqlTierInfo,
	HostGcpSqlTiersPayload,
} from './webviewBridge.ts';

const ALLOWED_AWS_RDS_ENGINES = new Set([
	'postgres',
	'mysql',
	'mariadb',
	'aurora-postgresql',
	'aurora-mysql',
	'sqlserver-ee',
	'sqlserver-se',
	'sqlserver-ex',
	'sqlserver-web',
	'oracle-ee',
]);

export function normalizeAwsRdsEngine(raw: string | undefined): string {
	const cleaned = (raw ?? '').trim().toLowerCase();
	return ALLOWED_AWS_RDS_ENGINES.has(cleaned) ? cleaned : 'postgres';
}

export function awsRdsCacheKey(region: string, engine: string): string {
	return `${region.trim().toLowerCase()}|${normalizeAwsRdsEngine(engine)}`;
}

export function filterAzurePostgresSkus(
	skus: readonly HostAzurePostgresSkuInfo[],
	query: string,
	limit = 60,
): readonly HostAzurePostgresSkuInfo[] {
	const needle = query.trim().toLowerCase();
	const filtered = needle
		? skus.filter(s => s.skuName.toLowerCase().includes(needle) || s.tier.toLowerCase().includes(needle))
		: skus;
	return filtered.slice(0, limit);
}

export function formatAzurePostgresSkuSpecs(sku: HostAzurePostgresSkuInfo): string {
	const parts: string[] = [sku.tier];
	if (sku.vCores !== undefined) { parts.push(`${sku.vCores} vCores`); }
	if (sku.memoryGb !== undefined) { parts.push(`${sku.memoryGb} GB RAM`); }
	if (sku.zoneRedundantHa) { parts.push('Zone-redundant HA'); }
	return parts.join(' · ');
}

export function azurePostgresStatusNotice(payload: HostAzurePostgresSkusPayload | undefined): string | undefined {
	if (!payload) { return undefined; }
	if (payload.status !== 'ok') { return payload.detail ?? 'Could not query Azure PostgreSQL SKUs.'; }
	const trunc = payload.truncated ? ' (capped at 200)' : '';
	return `${payload.skus.length} PostgreSQL SKUs and ${payload.versions.length} versions in ${payload.location}${trunc} · session-only · does not guarantee deployment capacity.`;
}

export function filterAwsRdsClasses(
	classes: readonly HostAwsRdsInstanceClassInfo[],
	query: string,
	limit = 60,
): readonly HostAwsRdsInstanceClassInfo[] {
	const needle = query.trim().toLowerCase();
	const filtered = needle ? classes.filter(c => c.name.toLowerCase().includes(needle)) : classes;
	return filtered.slice(0, limit);
}

export function awsRdsStatusNotice(payload: HostAwsRdsOfferingsPayload | undefined): string | undefined {
	if (!payload) { return undefined; }
	if (payload.status !== 'ok') { return payload.detail ?? 'Could not query AWS RDS offerings.'; }
	const trunc = payload.truncated ? ' (capped)' : '';
	return `${payload.instanceClasses.length} ${payload.engine} instance classes and ${payload.versions.length} versions in ${payload.region}${trunc} · session-only · does not guarantee deployment capacity.`;
}

export function filterGcpSqlTiers(
	tiers: readonly HostGcpSqlTierInfo[],
	query: string,
	limit = 60,
): readonly HostGcpSqlTierInfo[] {
	const needle = query.trim().toLowerCase();
	const filtered = needle ? tiers.filter(t => t.name.toLowerCase().includes(needle)) : tiers;
	return filtered.slice(0, limit);
}

export function formatGcpSqlTierSpecs(tier: HostGcpSqlTierInfo): string {
	const parts: string[] = [];
	if (tier.ramBytes !== undefined) {
		const gb = tier.ramBytes / (1024 * 1024 * 1024);
		parts.push(gb >= 1 ? `${gb % 1 === 0 ? gb.toFixed(0) : gb.toFixed(1)} GB RAM` : `${Math.round(tier.ramBytes / (1024 * 1024))} MB RAM`);
	}
	if (tier.diskQuotaBytes !== undefined) {
		const tb = tier.diskQuotaBytes / (1024 * 1024 * 1024 * 1024);
		parts.push(tb >= 1 ? `${tb.toFixed(1)} TB max disk` : `${Math.round(tier.diskQuotaBytes / (1024 * 1024 * 1024))} GB max disk`);
	}
	return parts.join(' · ');
}

export function gcpSqlTiersStatusNotice(payload: HostGcpSqlTiersPayload | undefined): string | undefined {
	if (!payload) { return undefined; }
	if (payload.status !== 'ok') { return payload.detail ?? 'Could not query GCP Cloud SQL tiers.'; }
	const trunc = payload.truncated ? ' (capped at 200)' : '';
	return `${payload.tiers.length} Cloud SQL tiers in ${payload.location}${trunc} · session-only · does not guarantee deployment capacity.`;
}

export function applyGcpSqlTierToBlocks(blocks: readonly ResourceBlock[], tierName: string, newBlockId: string): ResourceBlock[] {
	const existingIndex = blocks.findIndex(block => block.type === 'settings');
	if (existingIndex >= 0) {
		return blocks.map((block, index) => index === existingIndex ? { ...block, values: { ...block.values, tier: tierName } } : block);
	}
	return [...blocks, { id: newBlockId, type: 'settings', values: { tier: tierName }, blocks: [] }];
}
