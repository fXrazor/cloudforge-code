import test from 'node:test';
import assert from 'node:assert/strict';
import {
	filterGcpMachineTypes,
	formatGcpMachineSpecs,
	gcpGkeRapidWarning,
	gcpGkeVersionsStatusNotice,
	gcpMachineTypesStatusNotice,
	isGcpComputeInstanceResource,
	normalizeGcpLocation,
} from './gcpOfferings.ts';

test('normalizeGcpLocation validates GCP region/zone format and rejects metacharacters', () => {
	assert.equal(normalizeGcpLocation(' US-Central1-A '), 'us-central1-a');
	assert.equal(normalizeGcpLocation('europe-west2'), 'europe-west2');
	assert.equal(normalizeGcpLocation('uscentral1'), '');
	assert.equal(normalizeGcpLocation('us-central1; whoami'), '');
	assert.equal(normalizeGcpLocation('us--central1'), '');
});

test('filterGcpMachineTypes and formatGcpMachineSpecs work cleanly', () => {
	const items = [
		{ name: 'e2-micro', guestCpus: 2, memoryMb: 1024, isSharedCpu: true },
		{ name: 'n2-standard-4', guestCpus: 4, memoryMb: 16384, isSharedCpu: false },
	];
	assert.equal(isGcpComputeInstanceResource('google_compute_instance'), true);
	assert.equal(isGcpComputeInstanceResource('google_compute_instance_template'), true);
	assert.equal(isGcpComputeInstanceResource('google_storage_bucket'), false);
	assert.deepEqual(filterGcpMachineTypes(items, 'n2').map(i => i.name), ['n2-standard-4']);
	assert.equal(formatGcpMachineSpecs(items[0]), '2 vCPUs · 1 GB · Shared');
	assert.equal(formatGcpMachineSpecs(items[1]), '4 vCPUs · 16 GB');
});

test('GCP status notices and RAPID channel warning are honest and non-blocking', () => {
	assert.match(
		gcpMachineTypesStatusNotice({
			status: 'ok',
			location: 'us-central1-a',
			refreshedAt: '2026-12-07T00:00:00Z',
			machineTypes: [{ name: 'n2-standard-4', guestCpus: 4, memoryMb: 16384, isSharedCpu: false }],
			truncated: false,
		}) ?? '',
		/session-only · does not guarantee deployment capacity/,
	);
	const gke = {
		status: 'ok' as const,
		location: 'us-central1',
		refreshedAt: '2026-12-07T00:00:00Z',
		versions: [
			{ version: '1.32.1-gke.200', isDefault: false, channel: 'RAPID' },
			{ version: '1.31.4-gke.100', isDefault: true, channel: 'REGULAR' },
		],
		truncated: false,
	};
	assert.match(gcpGkeVersionsStatusNotice(gke) ?? '', /2 GKE versions/);
	assert.equal(gcpGkeRapidWarning(gke, '1.31.4-gke.100'), undefined);
	assert.match(gcpGkeRapidWarning(gke, '1.32.1-gke.200') ?? '', /RAPID release channel/);
});
