/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Where each planned resource deploys, for the Deployment Studio globe. Read from the same saved
 * resource values the FinOps estimate uses (`readResourceValues`, literals and `var.x` defaults
 * only): the resource's own region or location, its resource group's location, a zone it names,
 * else the region on the linked cloud account (AWS and Google resources usually take the region
 * from the provider block, which the service does not return). Nothing else is guessed.
 */

import type { CostInput } from '../finops/inputs.ts';
import { regionOfZone, str } from '../finops/inputs.ts';

export interface Placement {
	readonly region?: string;
	readonly zone?: string;
	/** Where the region came from; `account` = the linked account's default region. */
	readonly from: CostInput['regionFrom'] | 'account';
}

export interface AccountRegions {
	readonly aws?: string;
	readonly google?: string;
}

const MAX = 2048;
const REGION = /^[a-z0-9][a-z0-9 -]{1,40}$/i;

/** `eu-west-2b` → `eu-west-2`. */
export function regionOfAwsZone(zone: string): string | undefined {
	return /^([a-z]{2}(?:-gov)?-[a-z]+-\d)[a-z]$/.exec(zone.trim().toLowerCase())?.[1];
}

/** `module.app.aws_instance.web[0]` → `module.app.aws_instance.web`: plan instances share their block's place. */
export function configAddress(address: string): string {
	return address.replace(/\[[^\]]*\]/g, '');
}

export function placementsFromInputs(inputs: readonly CostInput[], accounts: AccountRegions = {}): Record<string, Placement> {
	const out: Record<string, Placement> = {};
	for (const input of inputs.slice(0, MAX)) {
		if (input.cloud === 'other') { continue; }
		const zoneValue = str(input, 'availability_zone') ?? str(input, 'zone') ?? str(input, 'zones');
		const zone = zoneValue && zoneValue.length <= 40 ? zoneValue.trim() : undefined;
		let region = input.region;
		let from: Placement['from'] = input.regionFrom;
		if (!region && zone) {
			region = input.cloud === 'aws' ? regionOfAwsZone(zone) : input.cloud === 'google' ? regionOfZone(zone.toLowerCase()) : undefined;
			if (region) { from = 'zone'; }
		}
		if (!region) {
			const account = input.cloud === 'aws' ? accounts.aws : input.cloud === 'google' ? accounts.google : undefined;
			if (account && REGION.test(account)) { region = account; from = 'account'; }
		}
		out[configAddress(input.address)] = { ...(region && REGION.test(region) ? { region } : {}), ...(zone ? { zone } : {}), from: region ? from : 'missing' };
	}
	return out;
}
