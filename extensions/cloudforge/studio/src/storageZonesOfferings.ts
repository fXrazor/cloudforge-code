import type {
	HostAwsAvailabilityZonesPayload,
	HostAzureStorageSkuInfo,
	HostAzureStorageSkusPayload,
	HostGcpZonesPayload,
} from './webviewBridge.ts';

export const AWS_AZ_RESOURCE_TYPES = new Set([
	'aws_subnet',
	'aws_ebs_volume',
	'aws_instance',
	'aws_db_instance',
]);

export const GCP_ZONE_RESOURCE_TYPES = new Set([
	'google_compute_instance',
	'google_compute_disk',
	'google_compute_instance_template',
]);

export function filterAzureStorageSkus(
	skus: readonly HostAzureStorageSkuInfo[],
	tierFilter: string | undefined,
	kindFilter: string | undefined,
	query: string,
	limit = 60,
): readonly HostAzureStorageSkuInfo[] {
	const needle = query.trim().toLowerCase();
	const tier = (tierFilter ?? '').trim().toLowerCase();
	const kind = (kindFilter ?? '').trim().toLowerCase();
	const filtered = skus.filter(s => {
		if (tier && s.tier.toLowerCase() !== tier) { return false; }
		if (kind && s.kind.toLowerCase() !== kind) { return false; }
		if (needle && !s.name.toLowerCase().includes(needle) && !s.kind.toLowerCase().includes(needle) && !s.replication.toLowerCase().includes(needle)) {
			return false;
		}
		return true;
	});
	return (filtered.length > 0 ? filtered : skus).slice(0, limit);
}

export function azureStorageSkusStatusNotice(payload: HostAzureStorageSkusPayload | undefined): string | undefined {
	if (!payload) { return undefined; }
	if (payload.status !== 'ok') { return payload.detail ?? 'Could not query Azure Storage SKUs.'; }
	const trunc = payload.truncated ? ' (capped at 200)' : '';
	return `${payload.skus.length} Storage SKUs in ${payload.location}${trunc} · session-only · does not guarantee deployment capacity.`;
}

export function awsAzsStatusNotice(payload: HostAwsAvailabilityZonesPayload | undefined): string | undefined {
	if (!payload) { return undefined; }
	if (payload.status !== 'ok') { return payload.detail ?? 'Could not query AWS availability zones.'; }
	return `${payload.zones.length} available zones in ${payload.region} · session-only.`;
}

export function gcpZonesStatusNotice(payload: HostGcpZonesPayload | undefined): string | undefined {
	if (!payload) { return undefined; }
	if (payload.status !== 'ok') { return payload.detail ?? 'Could not query GCP zones.'; }
	return `${payload.zones.length} zones in ${payload.location} · session-only.`;
}
