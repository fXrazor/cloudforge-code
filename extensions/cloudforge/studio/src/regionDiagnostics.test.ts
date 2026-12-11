/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { architectureDiagnostics, effectiveLocation, regionMismatchFindings } from './diagnostics.ts';
import { sampleArchitecture } from './fixture.ts';
import type { Architecture, Resource } from './model.ts';

test('Azure child location differing from its container warns; matching or inherited does not', () => {
	const architecture = sampleArchitecture();
	const network = architecture.resources.find(resource => resource.id === 'network')!;
	const subnet = architecture.resources.find(resource => resource.id === 'subnet')!;
	network.settings = { ...network.settings, location: 'uksouth' };

	subnet.settings = { ...subnet.settings, location: 'westeurope' };
	const mismatched = regionMismatchFindings(architecture).filter(finding => finding.resourceId === 'subnet' && finding.path === 'location');
	assert.equal(mismatched.length, 1);
	assert.match(mismatched[0].message, /westeurope/);
	assert.match(mismatched[0].message, /uksouth/);
	assert.ok(architectureDiagnostics(architecture).some(finding => finding.resourceId === 'subnet' && finding.path === 'location' && finding.severity === 'warning'));

	subnet.settings = { ...subnet.settings, location: 'UK South' };
	assert.deepEqual(regionMismatchFindings(architecture).filter(finding => finding.resourceId === 'subnet'), [], 'display label and code name the same region');

	const inherited = { ...subnet.settings };
	delete inherited.location;
	subnet.settings = inherited;
	assert.deepEqual(regionMismatchFindings(architecture).filter(finding => finding.resourceId === 'subnet'), [], 'inherited location cannot mismatch');
	assert.equal(effectiveLocation(architecture, subnet), 'uksouth');
});

test('GCP instance zone outside its subnetwork region warns; inside does not', () => {
	const base = sampleArchitecture();
	const subnetTemplate = base.resources.find(resource => resource.id === 'subnet')!;
	const vmTemplate = base.resources.find(resource => resource.id === 'vm')!;
	const gcpResource = (template: Resource, id: string, type: string, settings: Record<string, string>, parentId?: string): Resource => ({
		...structuredClone(template), id, parentId, kind: 'generic', provider: 'gcp',
		catalogue: { type, label: type, service: 'Test', category: 'Test', icon: '', fields: [] },
		settings, blocks: [], region: 'europe-west1',
	});
	const network: Resource = { ...gcpResource(subnetTemplate, 'gcp-network', 'google_compute_network', {}, undefined), parentId: undefined };
	const subnet = gcpResource(subnetTemplate, 'gcp-subnet', 'google_compute_subnetwork', { region: 'europe-west1', ip_cidr_range: '10.10.0.0/24' }, 'gcp-network');
	const instance = gcpResource(vmTemplate, 'gcp-instance', 'google_compute_instance', { zone: 'us-central1-a' }, 'gcp-subnet');
	const architecture: Architecture = { ...base, resources: [network, subnet, instance] };

	const mismatched = regionMismatchFindings(architecture);
	assert.equal(mismatched.length, 1);
	assert.equal(mismatched[0].resourceId, 'gcp-instance');
	assert.equal(mismatched[0].path, 'zone');
	assert.match(mismatched[0].message, /us-central1-a/);
	assert.match(mismatched[0].message, /europe-west1/);

	instance.settings = { zone: 'europe-west1-b' };
	assert.deepEqual(regionMismatchFindings(architecture), [], 'zone inside the subnetwork region is fine');
});
