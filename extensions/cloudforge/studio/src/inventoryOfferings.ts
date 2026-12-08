import type {
	HostAwsVpcInfo,
	HostAwsVpcsPayload,
	HostAzureResourceGroupInfo,
	HostAzureResourceGroupsPayload,
	HostGcpNetworkInfo,
	HostGcpNetworksPayload,
} from './webviewBridge.ts';

export function filterAzureResourceGroups(
	groups: readonly HostAzureResourceGroupInfo[],
	query: string,
	limit = 60,
): readonly HostAzureResourceGroupInfo[] {
	const needle = query.trim().toLowerCase();
	const filtered = needle
		? groups.filter(g => g.name.toLowerCase().includes(needle) || g.location.toLowerCase().includes(needle))
		: groups;
	return filtered.slice(0, limit);
}

export function azureResourceGroupsNotice(payload: HostAzureResourceGroupsPayload | undefined): string | undefined {
	if (!payload) { return undefined; }
	if (payload.status !== 'ok') { return payload.detail ?? 'Could not list Azure Resource Groups.'; }
	const trunc = payload.truncated ? ' (capped at 200)' : '';
	return `${payload.groups.length} existing Resource Groups${trunc} · session-only · read-only.`;
}

export function filterAwsVpcs(
	vpcs: readonly HostAwsVpcInfo[],
	query: string,
	limit = 60,
): readonly HostAwsVpcInfo[] {
	const needle = query.trim().toLowerCase();
	const filtered = needle
		? vpcs.filter(v =>
			v.vpcId.toLowerCase().includes(needle) ||
			(v.name ?? '').toLowerCase().includes(needle) ||
			(v.cidrBlock ?? '').toLowerCase().includes(needle),
		)
		: vpcs;
	return filtered.slice(0, limit);
}

export function awsVpcsNotice(payload: HostAwsVpcsPayload | undefined): string | undefined {
	if (!payload) { return undefined; }
	if (payload.status !== 'ok') { return payload.detail ?? 'Could not list AWS VPCs.'; }
	const trunc = payload.truncated ? ' (capped at 200)' : '';
	return `${payload.vpcs.length} existing VPCs in ${payload.region}${trunc} · session-only · read-only.`;
}

export function filterGcpNetworks(
	networks: readonly HostGcpNetworkInfo[],
	query: string,
	limit = 60,
): readonly HostGcpNetworkInfo[] {
	const needle = query.trim().toLowerCase();
	const filtered = needle
		? networks.filter(n => n.name.toLowerCase().includes(needle) || (n.routingMode ?? '').toLowerCase().includes(needle))
		: networks;
	return filtered.slice(0, limit);
}

export function gcpNetworksNotice(payload: HostGcpNetworksPayload | undefined): string | undefined {
	if (!payload) { return undefined; }
	if (payload.status !== 'ok') { return payload.detail ?? 'Could not list GCP VPC Networks.'; }
	const trunc = payload.truncated ? ' (capped at 200)' : '';
	return `${payload.networks.length} existing GCP Networks${trunc} · session-only · read-only.`;
}
