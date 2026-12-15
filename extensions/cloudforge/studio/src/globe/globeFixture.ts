/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Browser preview sample for the Globe layout (`?sample=globe`): the multi-cloud estate spread
 * over several regions and zones, so cross-region peering and transit links draw as arcs.
 */

import { estateArchitecture } from '../estateFixture.ts';
import type { Architecture } from '../model.ts';

const AZURE: Readonly<Record<string, string>> = { prod: 'UK South', stage: 'West Europe', dev: 'East US 2' };

export function globeSampleArchitecture(): Architecture {
	const architecture = estateArchitecture();
	let zone = 0;
	const resources = architecture.resources.map(resource => {
		const id = resource.id;
		let region = resource.region;
		const settings = { ...resource.settings };
		if (resource.provider === 'azure') {
			const env = /-(prod|stage|dev)(?:-|$)/.exec(id)?.[1];
			region = env ? AZURE[env] : id === 'kv-shared' || id === 'log' || id === 'rg-shared' ? 'North Europe' : 'UK South';
			if (/^(vm|nic|aks)-/.test(id)) { settings.zone = String(zone++ % 3 + 1); }
		} else if (resource.provider === 'aws') {
			region = id.endsWith('-shared') || id.startsWith('sn-shared') ? 'us-east-1' : 'eu-west-2';
			const az = /^sn-\w+-([abc])$/.exec(id)?.[1];
			if (az) { settings.availability_zone = region + az; }
			if (id === 'eks-prod') { settings.availability_zone = 'eu-west-2a'; }
			if (id === 'rds-prod') { settings.availability_zone = 'eu-west-2c'; }
		} else if (resource.provider === 'gcp') {
			region = id.includes('analytics') || id === 'sql' ? 'us-central1' : id.endsWith('euw1') ? 'europe-west1' : 'asia-northeast1';
			if (id === 'gke') { settings.zone = 'asia-northeast1-b'; }
			if (id === 'sql') { settings.zone = 'us-central1-c'; }
		}
		return { ...resource, region, settings };
	});
	return { ...architecture, name: 'Multi-cloud estate (regions)', resources, defaultRegions: { azure: 'UK South', aws: 'eu-west-2', gcp: 'asia-northeast1' } };
}
