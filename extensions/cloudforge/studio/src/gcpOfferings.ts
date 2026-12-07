import type { HostGcpGkeVersionsPayload, HostGcpMachineTypeInfo, HostGcpMachineTypesPayload } from './webviewBridge.ts';

export function normalizeGcpLocation(raw: string | undefined): string {
	const value = (raw ?? '').trim().toLowerCase();
	if (value.length < 4 || value.length > 40 || !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(value) || !value.includes('-') || value.includes('--')) {
		return '';
	}
	return value;
}

export function isGcpComputeInstanceResource(typeName: string): boolean {
	return typeName === 'google_compute_instance' || typeName === 'google_compute_instance_template';
}

export function filterGcpMachineTypes(
	items: readonly HostGcpMachineTypeInfo[],
	query: string,
	limit = 50,
): readonly HostGcpMachineTypeInfo[] {
	const q = query.trim().toLowerCase();
	const out: HostGcpMachineTypeInfo[] = [];
	for (const item of items) {
		if (q && !item.name.toLowerCase().includes(q) && !(item.description ?? '').toLowerCase().includes(q)) {
			continue;
		}
		out.push(item);
		if (out.length >= limit) { break; }
	}
	return out;
}

export function formatGcpMachineSpecs(item: HostGcpMachineTypeInfo): string {
	const parts: string[] = [];
	if (item.guestCpus !== undefined) {
		parts.push(`${item.guestCpus} vCPU${item.guestCpus === 1 ? '' : 's'}`);
	}
	if (item.memoryMb !== undefined) {
		const gb = item.memoryMb / 1024;
		parts.push(`${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`);
	}
	if (item.isSharedCpu) {
		parts.push('Shared');
	}
	return parts.join(' · ');
}

export function gcpMachineTypesStatusNotice(payload: HostGcpMachineTypesPayload | undefined): string | undefined {
	if (!payload) { return undefined; }
	if (payload.status === 'ok') {
		const count = payload.machineTypes.length;
		const suffix = payload.truncated ? ' (capped)' : '';
		return `Live from gcloud (${payload.location}): ${count} machine type${count === 1 ? '' : 's'}${suffix} · session-only · does not guarantee deployment capacity`;
	}
	return payload.detail || 'Could not load live GCP machine types.';
}

export function gcpGkeVersionsStatusNotice(payload: HostGcpGkeVersionsPayload | undefined): string | undefined {
	if (!payload) { return undefined; }
	if (payload.status === 'ok') {
		const count = payload.versions.length;
		const suffix = payload.truncated ? ' (capped)' : '';
		return `Live from gcloud (${payload.location}): ${count} GKE version${count === 1 ? '' : 's'}${suffix} · session-only · regional availability may change`;
	}
	return payload.detail || 'Could not load live GCP GKE versions.';
}

export function gcpGkeRapidWarning(payload: HostGcpGkeVersionsPayload | undefined, selected: string): string | undefined {
	if (!payload || payload.status !== 'ok') { return undefined; }
	const trimmed = selected.trim();
	if (!trimmed) { return undefined; }
	const match = payload.versions.find(v => v.version === trimmed);
	if (match?.channel === 'RAPID') {
		return `GKE ${match.version} is on the RAPID release channel in ${payload.location} (earlier upgrades; not covered by standard SLA).`;
	}
	return undefined;
}
