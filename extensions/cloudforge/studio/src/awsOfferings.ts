import type { HostAwsEksVersionsPayload, HostAwsInstanceTypeInfo, HostAwsInstanceTypesPayload } from './webviewBridge.ts';

export function normalizeAwsRegion(raw: string | undefined): string {
	const value = (raw ?? '').trim().toLowerCase();
	if (value.length < 4 || value.length > 32 || !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(value) || !value.includes('-') || value.includes('--')) {
		return '';
	}
	return value;
}

export function isAwsEc2InstanceTypeResource(typeName: string): boolean {
	return typeName === 'aws_instance' || typeName === 'aws_launch_template';
}

export function filterAwsInstanceTypes(
	items: readonly HostAwsInstanceTypeInfo[],
	query: string,
	limit = 50,
): readonly HostAwsInstanceTypeInfo[] {
	const q = query.trim().toLowerCase();
	const out: HostAwsInstanceTypeInfo[] = [];
	for (const item of items) {
		if (q && !item.name.toLowerCase().includes(q) && !(item.family ?? '').toLowerCase().includes(q)) {
			continue;
		}
		out.push(item);
		if (out.length >= limit) { break; }
	}
	return out;
}

export function awsInstanceTypesStatusNotice(payload: HostAwsInstanceTypesPayload | undefined): string | undefined {
	if (!payload) { return undefined; }
	if (payload.status === 'ok') {
		const count = payload.instanceTypes.length;
		const suffix = payload.truncated ? ' (capped)' : '';
		return `Live from AWS CLI (${payload.region}): ${count} instance type${count === 1 ? '' : 's'}${suffix} · session-only · does not guarantee deployment capacity`;
	}
	return payload.detail || 'Could not load live AWS EC2 instance types.';
}

export function awsEksVersionsStatusNotice(payload: HostAwsEksVersionsPayload | undefined): string | undefined {
	if (!payload) { return undefined; }
	if (payload.status === 'ok') {
		const count = payload.versions.length;
		const suffix = payload.truncated ? ' (capped)' : '';
		return `Live from AWS CLI (${payload.region}): ${count} EKS version${count === 1 ? '' : 's'}${suffix} · session-only · regional availability may change`;
	}
	return payload.detail || 'Could not load live AWS EKS versions.';
}

export function awsEksVersionSupportWarning(payload: HostAwsEksVersionsPayload | undefined, selected: string): string | undefined {
	if (!payload || payload.status !== 'ok') { return undefined; }
	const trimmed = selected.trim();
	if (!trimmed) { return undefined; }
	const match = payload.versions.find(v => v.version === trimmed);
	if (!match) { return undefined; }
	if (match.status === 'EXTENDED_SUPPORT') {
		return `EKS ${match.version} is in Extended Support in ${payload.region} (additional AWS support charges apply).`;
	}
	if (match.status === 'UNSUPPORTED') {
		return `EKS ${match.version} is marked unsupported in ${payload.region}.`;
	}
	return undefined;
}
